const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas, existeColumna } = require("../utils/esquema");
const precios = require("./precios.service");

/**
 * Costos en dólares (migración 019). Cada artículo puede tener su costo en USD; con la
 * cotización que carga la distribuidora se recalcula el costo en pesos y, si se elige,
 * los precios manteniendo el margen. Siempre con vista previa y se puede deshacer.
 * La cotización se carga a mano o se trae de dolarapi.com (gratis, sin clave). Con la
 * migración 022 se puede seguir el dólar sola, una vez por día hábil.
 */
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

// Cotizaciones de referencia: dolarapi.com (servicio gratuito, sin clave). DOLAR_API_URL=off lo apaga.
const CASAS = { oficial: "Oficial", mayorista: "Mayorista", blue: "Blue", bolsa: "MEP (bolsa)" };
let referencias = { datos: null, en: 0 };

async function traerReferencias({ forzar = false } = {}) {
  const url = process.env.DOLAR_API_URL || "https://dolarapi.com/v1/dolares";
  if (url === "off") throw error(503, "La consulta automática del dólar está apagada en este servidor");
  if (!forzar && referencias.datos && Date.now() - referencias.en < 10 * 60 * 1000) return referencias.datos;
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
  } catch {
    throw error(502, "No se pudo consultar la cotización del dólar ahora. Probá en un rato o cargala a mano.");
  }
  if (!res.ok) throw error(502, "El servicio de cotizaciones no respondió bien. Cargala a mano.");
  const lista = await res.json().catch(() => null);
  if (!Array.isArray(lista)) throw error(502, "El servicio de cotizaciones devolvió algo inesperado. Cargala a mano.");
  const datos = lista
    .filter((x) => CASAS[x.casa] && Number(x.venta) > 0)
    .map((x) => ({ casa: x.casa, nombre: CASAS[x.casa], compra: Number(x.compra) || null, venta: Number(x.venta), fecha: x.fechaActualizacion || null }));
  if (!datos.length) throw error(502, "El servicio de cotizaciones no trajo valores. Cargala a mano.");
  referencias = { datos, en: Date.now() };
  return datos;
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

  /** Cotizaciones del día para elegir (oficial, mayorista, blue, MEP). Valor de venta. */
  async referencias() {
    return { cotizaciones: await traerReferencias(), fuente: "dolarapi.com" };
  }

  // ───── Seguir el dólar automáticamente (migración 022) ─────

  autoHabilitado() {
    return existenTablas(["dolar_automatico"]);
  }

  async automatico(distribuidoraId) {
    if (!(await this.autoHabilitado())) throw error(503, "Para seguir el dólar automáticamente hay que aplicar la migración 022", { codigo: "FALTA_MIGRACION" });
    const [[a]] = await pool.query(`SELECT * FROM dolar_automatico WHERE distribuidora_id = ?`, [distribuidoraId]);
    return a
      ? {
          activo: Boolean(a.activo),
          casa: a.casa,
          mantener_margen: Boolean(a.mantener_margen),
          redondeo: Number(a.redondeo),
          umbral_pct: Number(a.umbral_pct),
          ultima_ejecucion: a.ultima_ejecucion,
          ultimo_resultado: a.ultimo_resultado,
          ultimo_lote: a.ultimo_lote,
        }
      : { activo: false, casa: "oficial", mantener_margen: true, redondeo: 10, umbral_pct: 1, ultima_ejecucion: null, ultimo_resultado: null, ultimo_lote: null };
  }

  async guardarAutomatico(distribuidoraId, body) {
    await this._exigir();
    await this.automatico(distribuidoraId);
    const d = z
      .object({
        activo: z.boolean(),
        casa: z.enum(["oficial", "mayorista", "blue", "bolsa"]).default("oficial"),
        mantener_margen: z.boolean().default(true),
        redondeo: z.coerce.number().refine((n) => [0, 1, 10, 50, 100].includes(n)).default(10),
        umbral_pct: z.coerce.number().min(0).max(50).default(1),
      })
      .parse(body || {});
    await pool.query(
      `INSERT INTO dolar_automatico (distribuidora_id, activo, casa, mantener_margen, redondeo, umbral_pct) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE activo = VALUES(activo), casa = VALUES(casa), mantener_margen = VALUES(mantener_margen),
                               redondeo = VALUES(redondeo), umbral_pct = VALUES(umbral_pct)`,
      [distribuidoraId, d.activo ? 1 : 0, d.casa, d.mantener_margen ? 1 : 0, d.redondeo, d.umbral_pct],
    );
    return this.automatico(distribuidoraId);
  }

  /**
   * Corre el seguimiento para las distribuidoras que lo tienen prendido: una vez por día hábil,
   * después de las 12 (hora de Argentina). Cada una se "reserva" con un UPDATE para que dos
   * servidores no la actualicen dos veces.
   */
  async correrAutomatico(ahora = new Date()) {
    if (!(await this.autoHabilitado()) || !(await this.habilitado())) return [];
    const ar = new Date(ahora.getTime() - 3 * 3600 * 1000);
    const hoy = ar.toISOString().slice(0, 10);
    const dia = ar.getUTCDay();
    if (dia === 0 || dia === 6 || ar.getUTCHours() < 12) return [];
    const [pendientes] = await pool.query(
      `SELECT * FROM dolar_automatico WHERE activo = 1 AND (ultima_ejecucion IS NULL OR ultima_ejecucion < ?)`,
      [hoy],
    );
    if (!pendientes.length) return [];
    let cotis;
    try {
      cotis = await traerReferencias({ forzar: true });
    } catch (e) {
      console.error("[dólar automático]", e.message);
      return [];
    }
    const resultados = [];
    for (const a of pendientes) {
      const [claim] = await pool.query(
        `UPDATE dolar_automatico SET ultima_ejecucion = ? WHERE distribuidora_id = ? AND (ultima_ejecucion IS NULL OR ultima_ejecucion < ?)`,
        [hoy, a.distribuidora_id, hoy],
      );
      if (!claim.affectedRows) continue;
      const ref = cotis.find((c) => c.casa === a.casa);
      let texto;
      let lote = null;
      try {
        if (!ref) throw new Error(`no vino la cotización ${a.casa}`);
        const anterior = await this.actual(a.distribuidora_id);
        const variacion = anterior ? Math.abs(ref.venta / anterior.valor - 1) * 100 : Infinity;
        if (anterior && variacion < Number(a.umbral_pct)) {
          texto = `Dólar ${CASAS[a.casa]} a $${ref.venta.toLocaleString("es-AR")}: se movió ${variacion.toFixed(2).replace(".", ",")}%, menos del ${Number(a.umbral_pct).toLocaleString("es-AR")}%. Sin cambios.`;
        } else {
          const r = await this.actualizar(a.distribuidora_id, null, {
            cotizacion: ref.venta,
            mantener_margen: Boolean(a.mantener_margen),
            redondeo: Number(a.redondeo),
            confirmar: true,
          });
          lote = r.lote;
          texto = `Automático: ${r.motivo}. ${r.aplicados} valores actualizados.`;
          await require("./audit.service").registrarAuditoria({ distribuidoraId: a.distribuidora_id, accion: "DOLAR_AUTOMATICO", entidad: "precios", detalle: texto });
        }
      } catch (e) {
        texto = `No se pudo actualizar: ${e.message}`.slice(0, 200);
      }
      await pool.query(`UPDATE dolar_automatico SET ultimo_resultado = ?, ultimo_lote = COALESCE(?, ultimo_lote) WHERE distribuidora_id = ?`, [
        texto.slice(0, 200),
        lote,
        a.distribuidora_id,
      ]);
      resultados.push({ distribuidora_id: a.distribuidora_id, texto, lote });
    }
    return resultados;
  }

  /** Arranca el reloj: revisa cada hora (y a los 2 minutos de prender el servidor). */
  iniciarAutomatico() {
    if (process.env.DOLAR_API_URL === "off" || process.env.NODE_ENV === "test") return;
    const correr = () => this.correrAutomatico().catch((e) => console.error("[dólar automático]", e.message));
    setTimeout(correr, 2 * 60 * 1000).unref();
    setInterval(correr, 60 * 60 * 1000).unref();
  }

  /** Costo en pesos de un artículo en dólares con la cotización del día (o null si no hay). */
  async costoEnPesos(distribuidoraId, costoUsd, db = pool) {
    if (costoUsd === null || costoUsd === undefined || costoUsd === "" || !(Number(costoUsd) > 0)) return null;
    const c = await this.actual(distribuidoraId, db);
    return c ? r2(Number(costoUsd) * c.valor) : null;
  }
}

module.exports = new DolarService();
module.exports._reiniciarReferencias = () => {
  referencias = { datos: null, en: 0 };
};
