const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");

/**
 * Comisiones de vendedores (migración 010).
 * Bases posibles:
 *  - VENTA: total de los pedidos que tomó (no cancelados ni pendientes), creados en el período.
 *  - COBRANZA: lo que cobró él mismo en el período (cobranzas registradas con su usuario).
 *  - MARGEN: venta menos el costo de lo vendido, en sus pedidos del período.
 * Una liquidación queda fija y no se puede repetir un período ya liquidado para el mismo vendedor.
 */

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const fechaOk = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null);
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const BASES = ["VENTA", "COBRANZA", "MARGEN"];

const periodo = ({ desde, hasta } = {}) => {
  const hoy = hoyAR();
  const d = fechaOk(desde) || `${hoy.slice(0, 7)}-01`;
  const h = fechaOk(hasta) || hoy;
  if (h < d) throw httpError(400, "La fecha final es anterior a la inicial");
  return [d, h];
};

class ComisionesService {
  /** Ventas, cobranza y margen de cada vendedor en el período. Devuelve un Map por usuario. */
  async _montos(distribuidoraId, d, h, soloUsuario = null) {
    const filtroU = soloUsuario ? " AND p.preventista_id = ?" : "";
    const paramsU = soloUsuario ? [soloUsuario] : [];
    const [ventas] = await pool.query(
      `SELECT p.preventista_id AS usuario_id, COUNT(*) AS pedidos, COALESCE(SUM(p.total), 0) AS venta
       FROM pedidos p
       WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL AND p.preventista_id IS NOT NULL
         AND p.estado IN ('CONFIRMADO','EN_PREPARACION','DESPACHADO','ENTREGADO')
         AND p.created_at >= ? AND p.created_at < DATE_ADD(?, INTERVAL 1 DAY)${filtroU}
       GROUP BY p.preventista_id`,
      [distribuidoraId, d, h, ...paramsU],
    );
    const conCosto = await existenTablas(["gastos"]);
    const [costos] = await pool.query(
      `SELECT p.preventista_id AS usuario_id,
              COALESCE(SUM(pi.cantidad * COALESCE(${conCosto ? "pi.costo_unitario, " : ""}pr.costo_reposicion, 0)), 0) AS costo
       FROM pedido_items pi
       JOIN pedidos p ON p.id = pi.pedido_id
       LEFT JOIN productos pr ON pr.id = pi.producto_id
       WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL AND p.preventista_id IS NOT NULL
         AND p.estado IN ('CONFIRMADO','EN_PREPARACION','DESPACHADO','ENTREGADO')
         AND p.created_at >= ? AND p.created_at < DATE_ADD(?, INTERVAL 1 DAY)${filtroU}
       GROUP BY p.preventista_id`,
      [distribuidoraId, d, h, ...paramsU],
    );
    const [cobros] = await pool.query(
      `SELECT m.registrado_por_user_id AS usuario_id, COALESCE(SUM(m.monto), 0) AS cobrado
       FROM cuenta_corriente_movimientos m
       WHERE m.distribuidora_id = ? AND m.tipo = 'CREDITO_PAGO' AND m.registrado_por_user_id IS NOT NULL
         AND m.created_at >= ? AND m.created_at < DATE_ADD(?, INTERVAL 1 DAY)${soloUsuario ? " AND m.registrado_por_user_id = ?" : ""}
       GROUP BY m.registrado_por_user_id`,
      [distribuidoraId, d, h, ...paramsU],
    );
    const montos = new Map();
    const de = (id) => {
      if (!montos.has(Number(id))) montos.set(Number(id), { pedidos: 0, venta: 0, costo: 0, cobranza: 0 });
      return montos.get(Number(id));
    };
    for (const v of ventas) Object.assign(de(v.usuario_id), { pedidos: Number(v.pedidos), venta: r2(v.venta) });
    for (const c of costos) de(c.usuario_id).costo = r2(c.costo);
    for (const c of cobros) de(c.usuario_id).cobranza = r2(c.cobrado);
    for (const m of montos.values()) m.margen = r2(m.venta - m.costo);
    return montos;
  }

  _comision(montos, cfg) {
    if (!cfg || !cfg.activo) return { base_monto: 0, comision: 0 };
    const base_monto = { VENTA: montos.venta, COBRANZA: montos.cobranza, MARGEN: Math.max(0, montos.margen) }[cfg.base] || 0;
    return { base_monto: r2(base_monto), comision: r2((base_monto * Number(cfg.porcentaje)) / 100) };
  }

  /** Resumen del período para todos los vendedores (con o sin comisión configurada). */
  async resumen(distribuidoraId, filtros = {}) {
    const [d, h] = periodo(filtros);
    const [usuarios] = await pool.query(
      `SELECT u.id, u.full_name, u.role, u.is_active, c.base, c.porcentaje, c.activo
       FROM users u
       LEFT JOIN comision_config c ON c.usuario_id = u.id AND c.distribuidora_id = u.distribuidora_id
       WHERE u.distribuidora_id = ? AND u.deleted_at IS NULL AND (u.role = 'PREVENTISTA' OR c.usuario_id IS NOT NULL)
       ORDER BY u.full_name`,
      [distribuidoraId],
    );
    const montos = await this._montos(distribuidoraId, d, h);
    const [liqs] = await pool.query(
      `SELECT usuario_id, MIN(desde) AS desde, MAX(hasta) AS hasta, SUM(comision) AS total
       FROM comision_liquidaciones WHERE distribuidora_id = ? AND desde <= ? AND hasta >= ?
       GROUP BY usuario_id`,
      [distribuidoraId, h, d],
    );
    const liquidado = new Map(liqs.map((l) => [Number(l.usuario_id), { desde: iso(l.desde), hasta: iso(l.hasta), total: r2(l.total) }]));
    const vacio = { pedidos: 0, venta: 0, costo: 0, cobranza: 0, margen: 0 };
    const vendedores = usuarios.map((u) => {
      const m = montos.get(Number(u.id)) || vacio;
      const cfg = u.base ? { base: u.base, porcentaje: Number(u.porcentaje), activo: Boolean(u.activo) } : null;
      return {
        usuario_id: u.id,
        nombre: u.full_name,
        rol: u.role,
        activo: Boolean(u.is_active),
        config: cfg,
        ...m,
        ...this._comision(m, cfg),
        liquidado: liquidado.get(Number(u.id)) || null,
      };
    });
    return {
      desde: d,
      hasta: h,
      vendedores,
      total_comisiones: r2(vendedores.reduce((a, v) => a + (v.liquidado ? 0 : v.comision), 0)),
    };
  }

  async configurar(distribuidoraId, usuarioId, body) {
    const d = z
      .object({
        base: z.enum(BASES),
        porcentaje: z.coerce.number().min(0).max(50, "La comisión no puede pasar del 50%"),
        activo: z.boolean().default(true),
      })
      .parse(body);
    const [[u]] = await pool.query(`SELECT id FROM users WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [usuarioId, distribuidoraId]);
    if (!u) throw httpError(404, "Usuario no encontrado");
    await pool.query(
      `INSERT INTO comision_config (distribuidora_id, usuario_id, base, porcentaje, activo) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE base = VALUES(base), porcentaje = VALUES(porcentaje), activo = VALUES(activo)`,
      [distribuidoraId, usuarioId, d.base, r2(d.porcentaje), d.activo ? 1 : 0],
    );
    return { usuario_id: usuarioId, ...d };
  }

  /** Liquida la comisión de un vendedor en un período. Opcionalmente la carga como gasto. */
  async liquidar(distribuidoraId, userId, body) {
    const d = z
      .object({
        usuario_id: z.coerce.number().int().positive(),
        desde: z.string(),
        hasta: z.string(),
        cargar_gasto: z.boolean().default(true),
        medio_pago: z.enum(["EFECTIVO", "TRANSFERENCIA"]).default("TRANSFERENCIA"),
      })
      .parse(body);
    const [desde, hasta] = periodo(d);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[u]] = await conn.query(
        `SELECT u.id, u.full_name, c.base, c.porcentaje, c.activo
         FROM users u LEFT JOIN comision_config c ON c.usuario_id = u.id AND c.distribuidora_id = u.distribuidora_id
         WHERE u.id = ? AND u.distribuidora_id = ? FOR UPDATE`,
        [d.usuario_id, distribuidoraId],
      );
      if (!u) throw httpError(404, "Usuario no encontrado");
      if (!u.base || !u.activo) throw httpError(400, `${u.full_name} no tiene comisión configurada`);
      const [[solapa]] = await conn.query(
        `SELECT desde, hasta FROM comision_liquidaciones WHERE distribuidora_id = ? AND usuario_id = ? AND desde <= ? AND hasta >= ? LIMIT 1`,
        [distribuidoraId, d.usuario_id, hasta, desde],
      );
      if (solapa) {
        throw httpError(409, `Ya hay una liquidación de ${u.full_name} del ${iso(solapa.desde).split("-").reverse().join("/")} al ${iso(solapa.hasta).split("-").reverse().join("/")}`);
      }
      const m = (await this._montos(distribuidoraId, desde, hasta, d.usuario_id)).get(Number(d.usuario_id)) || { venta: 0, cobranza: 0, margen: 0 };
      const cfg = { base: u.base, porcentaje: Number(u.porcentaje), activo: true };
      const { base_monto, comision } = this._comision(m, cfg);
      if (!(comision > 0)) throw httpError(400, "No hay comisión para liquidar en ese período");
      let gastoId = null;
      if (d.cargar_gasto && (await existenTablas(["gastos"]))) {
        const [g] = await conn.query(
          `INSERT INTO gastos (distribuidora_id, fecha, categoria, descripcion, monto, medio_pago, usuario_id)
           VALUES (?, ?, 'Sueldos y cargas', ?, ?, ?, ?)`,
          [distribuidoraId, hoyAR(), `Comisión ${u.full_name} ${desde.split("-").reverse().join("/")} al ${hasta.split("-").reverse().join("/")}`.slice(0, 150), comision, d.medio_pago, userId],
        );
        gastoId = g.insertId;
      }
      const [res] = await conn.query(
        `INSERT INTO comision_liquidaciones (distribuidora_id, usuario_id, desde, hasta, base, base_monto, porcentaje, comision, gasto_id, creado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [distribuidoraId, d.usuario_id, desde, hasta, cfg.base, base_monto, cfg.porcentaje, comision, gastoId, userId],
      );
      await conn.commit();
      return { id: res.insertId, vendedor: u.full_name, desde, hasta, base: cfg.base, base_monto, porcentaje: cfg.porcentaje, comision, gasto_id: gastoId };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async liquidaciones(distribuidoraId, { usuario } = {}) {
    const [rows] = await pool.query(
      `SELECT l.*, u.full_name AS vendedor, c.full_name AS creado_por_nombre
       FROM comision_liquidaciones l
       JOIN users u ON u.id = l.usuario_id
       LEFT JOIN users c ON c.id = l.creado_por
       WHERE l.distribuidora_id = ?${usuario ? " AND l.usuario_id = ?" : ""}
       ORDER BY l.created_at DESC LIMIT 100`,
      usuario ? [distribuidoraId, Number(usuario)] : [distribuidoraId],
    );
    return rows.map((l) => ({ ...l, desde: iso(l.desde), hasta: iso(l.hasta), base_monto: Number(l.base_monto), porcentaje: Number(l.porcentaje), comision: Number(l.comision) }));
  }

  /** Anula una liquidación (y su gasto, si se puede borrar). */
  async anular(distribuidoraId, id) {
    const [[l]] = await pool.query(`SELECT id, gasto_id FROM comision_liquidaciones WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    if (!l) throw httpError(404, "Liquidación no encontrada");
    if (l.gasto_id) {
      const finanzas = require("./finanzas.service");
      try {
        await finanzas.borrarGasto(distribuidoraId, l.gasto_id);
      } catch (err) {
        if (err.statusCode !== 404) throw err;
      }
    }
    await pool.query(`DELETE FROM comision_liquidaciones WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    return { id };
  }

  /** Para el vendedor: cómo viene el mes (lo que lleva vendido y la comisión estimada). */
  async miMes(distribuidoraId, usuarioId) {
    const [d, h] = periodo();
    const [[cfg]] = await pool.query(`SELECT base, porcentaje, activo FROM comision_config WHERE distribuidora_id = ? AND usuario_id = ?`, [distribuidoraId, usuarioId]);
    const m = (await this._montos(distribuidoraId, d, h, usuarioId)).get(Number(usuarioId)) || { pedidos: 0, venta: 0, cobranza: 0, margen: 0 };
    const config = cfg ? { base: cfg.base, porcentaje: Number(cfg.porcentaje), activo: Boolean(cfg.activo) } : null;
    return { desde: d, hasta: h, pedidos: m.pedidos, venta: m.venta, cobranza: m.cobranza, config, ...this._comision(m, config) };
  }
}

module.exports = new ComisionesService();
