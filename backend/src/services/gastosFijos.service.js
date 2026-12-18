const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");

/**
 * Gastos fijos (migración 018): alquiler, servicios, impuestos, contador… con su vencimiento.
 * Al pagar, se carga el gasto (en "Gastos", y si es en efectivo sale de la caja) y el
 * vencimiento pasa al período siguiente. También el punto de equilibrio: cuánto hay que
 * vender por día para cubrir los gastos fijos con el margen que se viene teniendo.
 */

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);
const masDias = (fecha, n) => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** El mismo día del mes, `meses` después; si el mes es más corto, el último día. */
function sumarMeses(fecha, meses, dia) {
  const [a, m] = fecha.split("-").map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

/** Días de lunes a sábado de un mes (los días en que se vende y se reparte). */
function diasHabiles(anio, mes, hastaDia = 31) {
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  let n = 0;
  for (let d = 1; d <= Math.min(ultimo, hastaDia); d++) if (new Date(Date.UTC(anio, mes - 1, d)).getUTCDay() !== 0) n++;
  return n;
}

const MEDIOS = ["EFECTIVO", "TRANSFERENCIA", "TARJETA", "CHEQUE", "DEBITO_AUTOMATICO"];
const fijoSchema = z.object({
  nombre: z.string().trim().min(2, "Poné un nombre").max(100),
  categoria: z.string().trim().min(2, "Elegí la categoría").max(40),
  monto: z.coerce.number().positive("El importe tiene que ser mayor a 0").max(9999999999),
  frecuencia_meses: z.coerce.number().int().refine((n) => [1, 2, 3, 6, 12].includes(n), "Frecuencia inválida").default(1),
  proximo_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  medio_pago: z.enum(MEDIOS).default("TRANSFERENCIA"),
  aviso_dias: z.coerce.number().int().min(0).max(30).default(3),
  notas: z.string().trim().max(200).nullable().optional(),
});

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

function estadoDe(f, hoy) {
  const prox = iso(f.proximo_vencimiento);
  const faltan = diasEntre(hoy, prox);
  if (faltan < 0) return { estado: "VENCIDO", faltan };
  if (faltan <= Number(f.aviso_dias)) return { estado: "POR_VENCER", faltan };
  return { estado: "AL_DIA", faltan };
}

class GastosFijosService {
  habilitado() {
    return existenTablas(["gastos_fijos", "gasto_fijo_pagos", "gastos"]);
  }

  async _exigir() {
    if (!(await this.habilitado())) throw error(503, "Para cargar gastos fijos hay que aplicar la migración 018", { codigo: "FALTA_MIGRACION" });
  }

  async listar(distribuidoraId) {
    await this._exigir();
    const hoy = hoyAR();
    const [rows] = await pool.query(
      `SELECT f.*, (SELECT MAX(p.created_at) FROM gasto_fijo_pagos p WHERE p.gasto_fijo_id = f.id) AS ultimo_pago,
              (SELECT p.monto FROM gasto_fijo_pagos p WHERE p.gasto_fijo_id = f.id ORDER BY p.id DESC LIMIT 1) AS ultimo_monto
       FROM gastos_fijos f WHERE f.distribuidora_id = ? AND f.activo = 1
       ORDER BY f.proximo_vencimiento, f.nombre`,
      [distribuidoraId],
    );
    const lista = rows.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      categoria: f.categoria,
      monto: Number(f.monto),
      frecuencia_meses: Number(f.frecuencia_meses),
      dia_vencimiento: Number(f.dia_vencimiento),
      proximo_vencimiento: iso(f.proximo_vencimiento),
      medio_pago: f.medio_pago,
      aviso_dias: Number(f.aviso_dias),
      notas: f.notas,
      ultimo_pago: f.ultimo_pago,
      ultimo_monto: f.ultimo_monto === null ? null : Number(f.ultimo_monto),
      mensual: r2(Number(f.monto) / Number(f.frecuencia_meses)),
      ...estadoDe(f, hoy),
    }));
    return {
      hoy,
      fijos: lista,
      total_mensual: r2(lista.reduce((a, f) => a + f.mensual, 0)),
      vencidos: lista.filter((f) => f.estado === "VENCIDO").length,
      por_vencer: lista.filter((f) => f.estado === "POR_VENCER").length,
    };
  }

  async crear(distribuidoraId, body) {
    await this._exigir();
    const d = fijoSchema.parse(body || {});
    const [res] = await pool.query(
      `INSERT INTO gastos_fijos (distribuidora_id, nombre, categoria, monto, frecuencia_meses, dia_vencimiento, proximo_vencimiento, medio_pago, aviso_dias, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [distribuidoraId, d.nombre, d.categoria, r2(d.monto), d.frecuencia_meses, Number(d.proximo_vencimiento.slice(8, 10)), d.proximo_vencimiento, d.medio_pago, d.aviso_dias, d.notas || null],
    );
    return { id: res.insertId, nombre: d.nombre };
  }

  async actualizar(distribuidoraId, id, body) {
    await this._exigir();
    const d = fijoSchema.parse(body || {});
    const [r] = await pool.query(
      `UPDATE gastos_fijos SET nombre = ?, categoria = ?, monto = ?, frecuencia_meses = ?, dia_vencimiento = ?, proximo_vencimiento = ?,
              medio_pago = ?, aviso_dias = ?, notas = ?
       WHERE id = ? AND distribuidora_id = ? AND activo = 1`,
      [d.nombre, d.categoria, r2(d.monto), d.frecuencia_meses, Number(d.proximo_vencimiento.slice(8, 10)), d.proximo_vencimiento, d.medio_pago, d.aviso_dias, d.notas || null, id, distribuidoraId],
    );
    if (!r.affectedRows) throw error(404, "Gasto fijo no encontrado");
    return { id, nombre: d.nombre };
  }

  /** Dejar de seguirlo: lo pagado sigue en Gastos. */
  async desactivar(distribuidoraId, id) {
    await this._exigir();
    const [[f]] = await pool.query(`SELECT nombre FROM gastos_fijos WHERE id = ? AND distribuidora_id = ? AND activo = 1`, [id, distribuidoraId]);
    if (!f) throw error(404, "Gasto fijo no encontrado");
    await pool.query(`UPDATE gastos_fijos SET activo = 0 WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    return { id, nombre: f.nombre };
  }

  /**
   * Pagar el vencimiento actual: carga el gasto (con fecha de hoy o la que se indique) y pasa
   * al siguiente. Con `saltear`, avanza sin cargar gasto (ese mes no correspondía).
   */
  async pagar(distribuidoraId, userId, id, body, { saltear = false } = {}) {
    await this._exigir();
    const hoy = hoyAR();
    const d = z
      .object({
        monto: z.coerce.number().positive("El importe tiene que ser mayor a 0").max(9999999999).optional(),
        medio_pago: z.enum(MEDIOS).optional(),
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        comprobante: z.string().trim().max(60).nullable().optional(),
      })
      .parse(body || {});
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[f]] = await conn.query(`SELECT * FROM gastos_fijos WHERE id = ? AND distribuidora_id = ? AND activo = 1 FOR UPDATE`, [id, distribuidoraId]);
      if (!f) throw error(404, "Gasto fijo no encontrado");
      const venc = iso(f.proximo_vencimiento);
      const monto = saltear ? 0 : r2(d.monto ?? f.monto);
      const medio = d.medio_pago || f.medio_pago;
      let gastoId = null;
      if (!saltear) {
        const [g] = await conn.query(
          `INSERT INTO gastos (distribuidora_id, fecha, categoria, descripcion, monto, medio_pago, comprobante, usuario_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [distribuidoraId, d.fecha || hoy, f.categoria, `${f.nombre} (vence ${venc.split("-").reverse().join("/")})`.slice(0, 150), monto, medio, d.comprobante || null, userId || null],
        );
        gastoId = g.insertId;
      }
      try {
        await conn.query(
          `INSERT INTO gasto_fijo_pagos (distribuidora_id, gasto_fijo_id, vencimiento, gasto_id, monto, usuario_id) VALUES (?, ?, ?, ?, ?, ?)`,
          [distribuidoraId, id, venc, gastoId, monto, userId || null],
        );
      } catch (e) {
        if (e.code === "ER_DUP_ENTRY") throw error(409, "Ese vencimiento ya está pagado");
        throw e;
      }
      const siguiente = sumarMeses(venc, Number(f.frecuencia_meses), Number(f.dia_vencimiento));
      await conn.query(`UPDATE gastos_fijos SET proximo_vencimiento = ? WHERE id = ?`, [siguiente, id]);
      await conn.commit();
      return { id, nombre: f.nombre, vencimiento: venc, monto, medio_pago: medio, gasto_id: gastoId, siguiente, salteado: saltear };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  /**
   * Punto de equilibrio: gastos fijos del mes ÷ margen bruto de los últimos 30 días = lo que hay
   * que vender en el mes; dividido los días de lunes a sábado, lo de cada día.
   */
  async equilibrio(distribuidoraId) {
    const hoy = hoyAR();
    const [anio, mes, dia] = hoy.split("-").map(Number);
    const finanzas = require("./finanzas.service");
    const [ult30, delMes] = await Promise.all([
      finanzas.rentabilidad(distribuidoraId, { desde: masDias(hoy, -29), hasta: hoy }),
      finanzas.rentabilidad(distribuidoraId, { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy }),
    ]);
    let fijos = null;
    let origen = "fijos";
    if (await this.habilitado()) {
      const [[r]] = await pool.query(
        `SELECT COALESCE(SUM(monto / frecuencia_meses), 0) AS mensual, COUNT(*) AS n FROM gastos_fijos WHERE distribuidora_id = ? AND activo = 1`,
        [distribuidoraId],
      );
      if (Number(r.n)) fijos = r2(r.mensual);
    }
    if (fijos === null) {
      // Sin gastos fijos cargados, se toma lo gastado los últimos 30 días como referencia
      fijos = r2(ult30.gastos);
      origen = "gastos_30_dias";
    }
    const margenPct = ult30.ventas > 0 ? ult30.margen_pct : null;
    const habiles = diasHabiles(anio, mes);
    const transcurridos = diasHabiles(anio, mes, dia);
    const necesarioMes = margenPct && margenPct > 0 ? r2(fijos / (margenPct / 100)) : null;
    const porDia = necesarioMes !== null && habiles ? r2(necesarioMes / habiles) : null;
    const esperadoHoy = porDia !== null ? r2(porDia * transcurridos) : null;
    return {
      hoy,
      gastos_fijos_mes: fijos,
      origen_gastos: origen,
      margen_pct_30_dias: margenPct,
      ventas_necesarias_mes: necesarioMes,
      ventas_necesarias_dia: porDia,
      dias_habiles_mes: habiles,
      dias_habiles_transcurridos: transcurridos,
      vendido_mes: delMes.ventas,
      esperado_a_hoy: esperadoHoy,
      avance_pct: necesarioMes ? r2((delMes.ventas / necesarioMes) * 100) : null,
      margen_mes: delMes.margen_bruto,
      gastos_mes: delMes.gastos,
      mermas_mes: delMes.mermas,
      resultado_mes: delMes.resultado,
      sin_iva: delMes.sin_iva,
    };
  }
}

module.exports = new GastosFijosService();
module.exports.sumarMeses = sumarMeses;
module.exports.diasHabiles = diasHabiles;
