const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");
const { patronLike } = require("../utils/paginacion");
const { textoPromo } = require("../utils/promos");

/**
 * Promociones (descuento por cantidad / escalas / lleva X paga Y) y bonificación por comercio.
 * El cálculo está en utils/promos.js. Necesita la migración 007; sin ella los pedidos se
 * calculan a precio de lista, como siempre.
 */

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const LISTAS = ["MINORISTA", "MAYORISTA", "ESPECIAL"];
/** Fecha de hoy en Argentina (YYYY-MM-DD). */
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

const promoSchema = z
  .object({
    nombre: z.string().trim().max(80).optional().nullable(),
    tipo: z.enum(["DESCUENTO", "LLEVA_PAGA"]),
    alcance: z.enum(["TODOS", "CATEGORIA", "MARCA", "PRODUCTO"]),
    producto_id: z.coerce.number().int().positive().optional().nullable(),
    categoria_id: z.coerce.number().int().positive().optional().nullable(),
    marca: z.string().trim().max(100).optional().nullable(),
    listas: z.array(z.enum(LISTAS)).optional().nullable(),
    porcentaje: z.coerce.number().gt(0, "El descuento tiene que ser mayor a 0").lt(100, "El descuento tiene que ser menor a 100").optional().nullable(),
    cantidad_minima: z.coerce.number().int().min(1).max(100000).default(1),
    lleva: z.coerce.number().int().min(2).max(1000).optional().nullable(),
    paga: z.coerce.number().int().min(1).max(999).optional().nullable(),
    desde: fecha.optional().nullable(),
    hasta: fecha.optional().nullable(),
    activa: z.boolean().default(true),
  })
  .superRefine((p, ctx) => {
    if (p.tipo === "DESCUENTO" && !p.porcentaje) ctx.addIssue({ code: "custom", path: ["porcentaje"], message: "Indicá el porcentaje de descuento" });
    if (p.tipo === "LLEVA_PAGA" && !(p.lleva && p.paga && p.paga < p.lleva))
      ctx.addIssue({ code: "custom", path: ["paga"], message: "En «lleva X paga Y», Y tiene que ser menor que X" });
    if (p.alcance === "PRODUCTO" && !p.producto_id) ctx.addIssue({ code: "custom", path: ["producto_id"], message: "Elegí el artículo" });
    if (p.alcance === "CATEGORIA" && !p.categoria_id) ctx.addIssue({ code: "custom", path: ["categoria_id"], message: "Elegí la categoría" });
    if (p.alcance === "MARCA" && !p.marca) ctx.addIssue({ code: "custom", path: ["marca"], message: "Indicá la marca" });
    if (p.desde && p.hasta && p.hasta < p.desde) ctx.addIssue({ code: "custom", path: ["hasta"], message: "La fecha de fin es anterior a la de inicio" });
  });

function normalizar(row) {
  return {
    id: row.id,
    nombre: row.nombre || null,
    tipo: row.tipo,
    alcance: row.alcance,
    producto_id: row.producto_id ?? null,
    categoria_id: row.categoria_id ?? null,
    marca: row.marca || null,
    listas: row.listas ? String(row.listas).split(",").filter(Boolean) : null,
    porcentaje: row.porcentaje != null ? Number(row.porcentaje) : null,
    cantidad_minima: Number(row.cantidad_minima || 1),
    lleva: row.lleva != null ? Number(row.lleva) : null,
    paga: row.paga != null ? Number(row.paga) : null,
    desde: iso(row.desde),
    hasta: iso(row.hasta),
    activa: Boolean(row.activa),
  };
}

function valores(d) {
  return [
    d.nombre || null,
    d.tipo,
    d.alcance,
    d.alcance === "PRODUCTO" ? d.producto_id : null,
    d.alcance === "CATEGORIA" ? d.categoria_id : null,
    d.alcance === "MARCA" ? d.marca : null,
    d.listas?.length ? d.listas.join(",") : null,
    d.tipo === "DESCUENTO" ? d.porcentaje : null,
    d.tipo === "DESCUENTO" ? d.cantidad_minima : 1,
    d.tipo === "LLEVA_PAGA" ? d.lleva : null,
    d.tipo === "LLEVA_PAGA" ? d.paga : null,
    d.desde || null,
    d.hasta || null,
    d.activa ? 1 : 0,
  ];
}

class PromocionesService {
  /** ¿Está aplicada la migración 007? */
  habilitadas() {
    return existenTablas(["promociones"]);
  }

  /**
   * Promos vigentes hoy (para calcular pedidos). `db` puede ser la conexión de la transacción.
   * Devuelve [] si la migración no está aplicada.
   */
  async vigentes(distribuidoraId, db = pool) {
    if (!(await this.habilitadas())) return [];
    const hoy = hoyAR();
    const [rows] = await db.query(
      `SELECT * FROM promociones
       WHERE distribuidora_id = ? AND activa = 1 AND (desde IS NULL OR desde <= ?) AND (hasta IS NULL OR hasta >= ?)`,
      [distribuidoraId, hoy, hoy],
    );
    return rows.map(normalizar);
  }

  /** Bonificación general del comercio (0 si no tiene o falta la migración). */
  async bonificacion(distribuidoraId, clienteId, db = pool) {
    if (!clienteId || !(await this.habilitadas())) return 0;
    const [[c]] = await db.query(`SELECT bonificacion_pct FROM clientes_comercios WHERE id = ? AND distribuidora_id = ?`, [
      clienteId,
      distribuidoraId,
    ]);
    return Number(c?.bonificacion_pct || 0);
  }

  async listar(distribuidoraId) {
    const [rows] = await pool.query(
      `SELECT pr.*, p.nombre AS producto_nombre, c.nombre AS categoria_nombre
       FROM promociones pr
       LEFT JOIN productos p ON p.id = pr.producto_id
       LEFT JOIN categorias c ON c.id = pr.categoria_id
       WHERE pr.distribuidora_id = ?
       ORDER BY pr.activa DESC, pr.created_at DESC`,
      [distribuidoraId],
    );
    const hoy = hoyAR();
    return rows.map((r) => {
      const p = normalizar(r);
      let estado = "VIGENTE";
      if (!p.activa) estado = "PAUSADA";
      else if (p.hasta && p.hasta < hoy) estado = "TERMINADA";
      else if (p.desde && p.desde > hoy) estado = "PROGRAMADA";
      return { ...p, producto_nombre: r.producto_nombre || null, categoria_nombre: r.categoria_nombre || null, estado };
    });
  }

  async _validarReferencias(distribuidoraId, d) {
    if (d.alcance === "PRODUCTO") {
      const [[p]] = await pool.query(`SELECT id FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [
        d.producto_id,
        distribuidoraId,
      ]);
      if (!p) throw httpError(404, "Artículo no encontrado");
    }
    if (d.alcance === "CATEGORIA") {
      const [[c]] = await pool.query(`SELECT id FROM categorias WHERE id = ? AND distribuidora_id = ?`, [d.categoria_id, distribuidoraId]);
      if (!c) throw httpError(404, "Categoría no encontrada");
    }
  }

  async crear(distribuidoraId, userId, body) {
    const d = promoSchema.parse(body);
    await this._validarReferencias(distribuidoraId, d);
    const [res] = await pool.query(
      `INSERT INTO promociones
         (nombre, tipo, alcance, producto_id, categoria_id, marca, listas, porcentaje, cantidad_minima, lleva, paga,
          desde, hasta, activa, distribuidora_id, creada_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...valores(d), distribuidoraId, userId],
    );
    return { id: res.insertId };
  }

  async actualizar(distribuidoraId, id, body) {
    const d = promoSchema.parse(body);
    await this._validarReferencias(distribuidoraId, d);
    const [res] = await pool.query(
      `UPDATE promociones SET nombre = ?, tipo = ?, alcance = ?, producto_id = ?, categoria_id = ?, marca = ?, listas = ?,
         porcentaje = ?, cantidad_minima = ?, lleva = ?, paga = ?, desde = ?, hasta = ?, activa = ?
       WHERE id = ? AND distribuidora_id = ?`,
      [...valores(d), id, distribuidoraId],
    );
    if (!res.affectedRows) throw httpError(404, "Promoción no encontrada");
    return { id };
  }

  async activar(distribuidoraId, id, activa) {
    const [res] = await pool.query(`UPDATE promociones SET activa = ? WHERE id = ? AND distribuidora_id = ?`, [
      activa ? 1 : 0,
      id,
      distribuidoraId,
    ]);
    if (!res.affectedRows) throw httpError(404, "Promoción no encontrada");
    return { id, activa: Boolean(activa) };
  }

  /** Los pedidos guardan el texto de la promo, así que borrarla no cambia nada de lo ya vendido. */
  async eliminar(distribuidoraId, id, userId = null) {
    const [[promo]] = await pool.query(`SELECT * FROM promociones WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    if (!promo) throw httpError(404, "Promoción no encontrada");
    // Queda una copia en la papelera (migración 020) para poder restaurarla
    await require("./papelera.service").guardarCopia(pool, distribuidoraId, userId, "PROMOCION", promo.nombre || textoPromo(promo), promo);
    await pool.query(`DELETE FROM promociones WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    return { id };
  }

  async bonificaciones(distribuidoraId, { q } = {}) {
    const where = ["distribuidora_id = ?", "deleted_at IS NULL"];
    const params = [distribuidoraId];
    if (q) {
      const like = patronLike(String(q).trim().slice(0, 60));
      where.push("(nombre_fantasia LIKE ? OR razon_social LIKE ?)");
      params.push(like, like);
    }
    const [rows] = await pool.query(
      `SELECT id, nombre_fantasia, razon_social, lista_precio_default, bonificacion_pct, zona_reparto
       FROM clientes_comercios WHERE ${where.join(" AND ")}
       ORDER BY bonificacion_pct DESC, nombre_fantasia ASC LIMIT 500`,
      params,
    );
    return rows.map((r) => ({ ...r, bonificacion_pct: Number(r.bonificacion_pct) }));
  }

  async fijarBonificacion(distribuidoraId, clienteId, body) {
    const { bonificacion_pct } = z
      .object({ bonificacion_pct: z.coerce.number().min(0).max(50, "La bonificación no puede pasar del 50%") })
      .parse(body);
    const [res] = await pool.query(
      `UPDATE clientes_comercios SET bonificacion_pct = ? WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
      [Math.round(bonificacion_pct * 100) / 100, clienteId, distribuidoraId],
    );
    if (!res.affectedRows) throw httpError(404, "Comercio no encontrado");
    return { id: clienteId, bonificacion_pct };
  }
}

module.exports = new PromocionesService();
module.exports.promoSchema = promoSchema;
