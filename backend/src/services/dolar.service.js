const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas, existeColumna } = require("../utils/esquema");
const precios = require("./precios.service");

/**
 * Costos en dólares (migración 019). Cada artículo puede tener su costo en USD; con la
 * cotización que carga la distribuidora se recalcula el costo en pesos y, si se elige,
 * los precios manteniendo el margen. Siempre con vista previa y se puede deshacer.
 * La cotización se carga a mano: no se consulta ningún servicio externo.
 */
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

class DolarService {
  async habilitado() {
    return (await existenTablas(["cotizaciones_dolar", "precios_historial"])) && (await existeColumna("productos", "costo_usd"));
  }

  async _exigir() {
    if (!(await this.habilitado())) throw error(503, "Para cargar costos en dólares hay que aplicar la migración 019", { codigo: "FALTA_MIGRACION" });
  }

  /** Última cotización cargada (o null). */
  async actual(distribuidoraId, db = pool) {
    if (!(await this.habilitado())) return null;
    const [[c]] = await db.query(
      `SELECT valor, created_at FROM cotizaciones_dolar WHERE distribuidora_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
      [distribuidoraId],
    );
    return c ? { valor: Number(c.valor), fecha: c.created_at } : null;
  }

  async resumen(distribuidoraId) {
    await this._exigir();
    const actual = await this.actual(distribuidoraId);
    const [historial] = await pool.query(
      `SELECT c.valor, c.created_at, u.full_name AS usuario FROM cotizaciones_dolar c LEFT JOIN users u ON u.id = c.usuario_id
       WHERE c.distribuidora_id = ? ORDER BY c.created_at DESC, c.id DESC LIMIT 10`,
      [distribuidoraId],
    );
    const [[cuenta]] = await pool.query(
      `SELECT COUNT(*) AS n FROM productos WHERE distribuidora_id = ? AND deleted_at IS NULL AND costo_usd IS NOT NULL AND costo_usd > 0`,
      [distribuidoraId],
    );
    return {
      actual,
      articulos_en_dolares: Number(cuenta.n),
      historial: historial.map((h) => ({ valor: Number(h.valor), fecha: h.created_at, usuario: h.usuario })),
    };
  }

  /**
   * Con una cotización nueva: costo en pesos = costo USD × cotización, y (si se elige) cada lista
   * de precios sube o baja en la misma proporción que el costo. Sin `confirmar`, vista previa.
   */
  async actualizar(distribuidoraId, userId, body) {
    await this._exigir();
    const d = z
      .object({
        cotizacion: z.coerce.number().positive("La cotización tiene que ser mayor a 0").max(1000000),
        mantener_margen: z.boolean().default(true),
        redondeo: z.coerce.number().refine((n) => [0, 1, 10, 50, 100].includes(n)).default(10),
        confirmar: z.boolean().default(false),
      })
      .parse(body || {});
    const [prods] = await pool.query(
      `SELECT id, sku, nombre, costo_usd, costo_reposicion, precio_minorista, precio_mayorista, precio_especial
       FROM productos WHERE distribuidora_id = ? AND deleted_at IS NULL AND costo_usd IS NOT NULL AND costo_usd > 0
       ORDER BY nombre LIMIT 5000`,
      [distribuidoraId],
    );
    const filas = [];
    const cambios = [];
    for (const p of prods) {
      const costoNuevo = r2(Number(p.costo_usd) * d.cotizacion);
      const nuevos = d.mantener_margen ? precios.preciosConMismoMargen(p, costoNuevo, d.redondeo) : null;
      const fila = {
        id: p.id,
        sku: p.sku,
        nombre: p.nombre,
        costo_usd: Number(p.costo_usd),
        costo_actual: Number(p.costo_reposicion),
        costo_nuevo: costoNuevo,
        ...Object.fromEntries(precios.LISTAS.map((c) => [c, { actual: Number(p[c]), nuevo: nuevos ? nuevos[c] : Number(p[c]) }])),
        sin_margen: d.mantener_margen && !nuevos,
      };
      filas.push(fila);
      if (costoNuevo !== Number(p.costo_reposicion)) cambios.push({ producto_id: p.id, campo: "costo_reposicion", nuevo: costoNuevo });
      if (nuevos) for (const c of precios.LISTAS) if (nuevos[c] !== Number(p[c])) cambios.push({ producto_id: p.id, campo: c, nuevo: nuevos[c] });
    }
    const anterior = await this.actual(distribuidoraId);
    if (!d.confirmar) {
      return { vista_previa: true, cotizacion: d.cotizacion, anterior: anterior?.valor ?? null, articulos: filas, cambios: cambios.length };
    }
    await pool.query(`INSERT INTO cotizaciones_dolar (distribuidora_id, valor, usuario_id) VALUES (?, ?, ?)`, [distribuidoraId, d.cotizacion, userId || null]);
    if (!cambios.length) return { cotizacion: d.cotizacion, aplicados: 0, lote: null, motivo: `Dólar a $${d.cotizacion.toLocaleString("es-AR")}` };
    const motivo = `Dólar a $${d.cotizacion.toLocaleString("es-AR")}${d.mantener_margen ? " (precios con el mismo margen)" : " (solo costos)"}`;
    const r = await precios.aplicarCambios(distribuidoraId, userId, motivo, cambios);
    return { cotizacion: d.cotizacion, aplicados: r.aplicados, lote: r.lote, motivo, articulos: filas.length };
  }

  /** Costo en pesos de un artículo en dólares con la cotización del día (o null si no hay). */
  async costoEnPesos(distribuidoraId, costoUsd, db = pool) {
    if (costoUsd === null || costoUsd === undefined || costoUsd === "" || !(Number(costoUsd) > 0)) return null;
    const c = await this.actual(distribuidoraId, db);
    return c ? r2(Number(costoUsd) * c.valor) : null;
  }
}

module.exports = new DolarService();
