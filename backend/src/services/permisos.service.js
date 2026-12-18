const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");

/**
 * Permisos finos por usuario. Cada rol trae sus permisos de fábrica (los mismos que el
 * sistema tenía antes, salvo ver costos, que ahora solo ven administración y depósito);
 * el administrador puede darle o sacarle a cada usuario lo que haga falta (migración 017).
 * Administración y SuperAdmin tienen siempre todo.
 */
const CATALOGO = [
  {
    clave: "ver_costos",
    tipo: "si_no",
    titulo: "Ver costos y márgenes",
    detalle: "Costo de reposición de cada artículo. Si no lo tiene, el catálogo y el escáner no se lo muestran.",
    fabrica: { DEPOSITO: true, PREVENTISTA: false, REPARTIDOR: false },
  },
  {
    clave: "elegir_lista",
    tipo: "si_no",
    titulo: "Elegir la lista de precios al vender",
    detalle: "Si no lo tiene, se aplica siempre la lista asignada al comercio.",
    fabrica: { DEPOSITO: false, PREVENTISTA: false, REPARTIDOR: false },
  },
  {
    clave: "descuento_max",
    tipo: "porcentaje",
    titulo: "Descuento máximo en presupuestos",
    detalle: "Hasta qué porcentaje puede descontar por artículo.",
    fabrica: { DEPOSITO: 0, PREVENTISTA: 10, REPARTIDOR: 0 },
    max: 50,
  },
  {
    clave: "ver_presupuestos_de_otros",
    tipo: "si_no",
    titulo: "Ver presupuestos de otros vendedores",
    detalle: "Si no lo tiene, ve solo los presupuestos que hizo.",
    fabrica: { DEPOSITO: false, PREVENTISTA: false, REPARTIDOR: false },
  },
  {
    clave: "aprobar_pedidos",
    tipo: "si_no",
    titulo: "Aprobar pedidos que pasan el tope de crédito",
    detalle: "Libera los pedidos retenidos por crédito.",
    fabrica: { DEPOSITO: false, PREVENTISTA: false, REPARTIDOR: false },
  },
  {
    clave: "anular_pedidos",
    tipo: "si_no",
    titulo: "Anular pedidos",
    detalle: "Anular un pedido devuelve el stock y saca el cargo de la cuenta del comercio.",
    fabrica: { DEPOSITO: true, PREVENTISTA: false, REPARTIDOR: false },
  },
];
const POR_CLAVE = new Map(CATALOGO.map((p) => [p.clave, p]));
const esAdmin = (rol) => rol === "ADMIN" || rol === "SUPERADMIN";

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

const leerValor = (p, v) => (p.tipo === "si_no" ? v === "1" || v === "true" : Math.max(0, Math.min(p.max ?? 100, Number(v) || 0)));
const deFabrica = (p, rol) => (esAdmin(rol) ? (p.tipo === "si_no" ? true : p.max ?? 100) : p.fabrica[rol] ?? (p.tipo === "si_no" ? false : 0));

// Cache corta por usuario: los permisos se consultan en cada pedido o listado
const cache = new Map();
const VIDA = 30_000;

class PermisosService {
  catalogo() {
    return CATALOGO.map(({ clave, tipo, titulo, detalle, max }) => ({ clave, tipo, titulo, detalle, max }));
  }

  habilitado() {
    return existenTablas(["usuario_permisos"]);
  }

  /** Permisos efectivos de un usuario: los de fábrica de su rol más sus excepciones. */
  async deUsuario(distribuidoraId, userId, rol) {
    const base = Object.fromEntries(CATALOGO.map((p) => [p.clave, deFabrica(p, rol)]));
    if (esAdmin(rol) || !userId) return base;
    const k = `${distribuidoraId}:${userId}:${rol}`;
    const c = cache.get(k);
    if (c && Date.now() - c.en < VIDA) return c.valor;
    let valor = base;
    if (await this.habilitado()) {
      const [rows] = await pool.query(`SELECT clave, valor FROM usuario_permisos WHERE distribuidora_id = ? AND user_id = ?`, [distribuidoraId, userId]);
      valor = { ...base };
      for (const r of rows) {
        const p = POR_CLAVE.get(r.clave);
        if (p) valor[r.clave] = leerValor(p, r.valor);
      }
    }
    cache.set(k, { valor, en: Date.now() });
    return valor;
  }

  /** Atajo para rutas: permisos de quien hace el pedido. */
  deReq(req) {
    return this.deUsuario(req.distribuidoraId, req.user?.userId, req.user?.role);
  }

  async deUsuarioParaEditar(distribuidoraId, userId) {
    const [[u]] = await pool.query(`SELECT id, full_name, role FROM users WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [
      userId,
      distribuidoraId,
    ]);
    if (!u) throw error(404, "Usuario no encontrado");
    const efectivos = await this.deUsuario(distribuidoraId, u.id, u.role);
    return {
      usuario: { id: u.id, nombre: u.full_name, rol: u.role },
      editable: !esAdmin(u.role),
      habilitado: await this.habilitado(),
      permisos: CATALOGO.map((p) => ({
        clave: p.clave,
        tipo: p.tipo,
        titulo: p.titulo,
        detalle: p.detalle,
        max: p.max,
        valor: efectivos[p.clave],
        de_fabrica: deFabrica(p, u.role),
      })),
    };
  }

  /** Guarda las excepciones: lo que queda igual al de fábrica no se guarda. */
  async guardar(distribuidoraId, userId, body) {
    if (!(await this.habilitado())) throw error(503, "Para guardar permisos por usuario hay que aplicar la migración 017", { codigo: "FALTA_MIGRACION" });
    const { permisos } = z.object({ permisos: z.record(z.string(), z.union([z.boolean(), z.number()])) }).parse(body || {});
    const [[u]] = await pool.query(`SELECT id, role FROM users WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [userId, distribuidoraId]);
    if (!u) throw error(404, "Usuario no encontrado");
    if (esAdmin(u.role)) throw error(400, "Administración tiene siempre todos los permisos");
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (const [clave, v] of Object.entries(permisos)) {
        const p = POR_CLAVE.get(clave);
        if (!p) throw error(400, `Permiso desconocido: ${clave}`);
        const valor = p.tipo === "si_no" ? Boolean(v) : Number(v);
        if (p.tipo === "porcentaje" && (!Number.isFinite(valor) || valor < 0 || valor > p.max)) throw error(400, `${p.titulo}: entre 0 y ${p.max}%`);
        if (valor === deFabrica(p, u.role)) {
          await conn.query(`DELETE FROM usuario_permisos WHERE user_id = ? AND distribuidora_id = ? AND clave = ?`, [u.id, distribuidoraId, clave]);
        } else {
          await conn.query(
            `INSERT INTO usuario_permisos (distribuidora_id, user_id, clave, valor) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE valor = VALUES(valor)`,
            [distribuidoraId, u.id, clave, p.tipo === "si_no" ? (valor ? "1" : "0") : String(valor)],
          );
        }
      }
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    for (const k of cache.keys()) if (k.startsWith(`${distribuidoraId}:${u.id}:`)) cache.delete(k);
    return this.deUsuarioParaEditar(distribuidoraId, u.id);
  }

  _limpiarCache() {
    cache.clear();
  }
}

module.exports = new PermisosService();
module.exports.CATALOGO = CATALOGO;
