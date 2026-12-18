const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");
const { firmarEnlace, telefonoWhatsApp, DIAS_VALIDEZ } = require("../utils/enlaceDocumento");

/**
 * Cobranza: antigüedad de la deuda de cada comercio y recordatorio por WhatsApp
 * con un texto que cada distribuidora puede editar (migración 015 para guardarlo).
 */

const ahoraAR = () => new Date(Date.now() - 3 * 3600 * 1000);
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const pesos = (n) => `$${Number(n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const diaAR = (fecha) => new Date(new Date(fecha).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const diasEntre = (desde, hasta) => Math.max(0, Math.round((new Date(`${hasta}T12:00:00Z`) - new Date(`${desde}T12:00:00Z`)) / 86400000));

const TRAMOS = [
  { clave: "d0_30", hasta: 30 },
  { clave: "d31_60", hasta: 60 },
  { clave: "d61_90", hasta: 90 },
  { clave: "d90", hasta: Infinity },
];

const PLANTILLA_RECORDATORIO = [
  "Hola {comercio}, te escribimos de {distribuidora}.",
  "Te recordamos que tenés un saldo pendiente de {saldo}.",
  "De ese saldo, {vencido} tiene más de 30 días.",
  "Podés ver el detalle de tu cuenta acá: {enlace}",
  "Para pagar por transferencia, alias: {alias}",
  "CBU: {cbu}",
  "¡Gracias!",
].join("\n");

const DATOS = ["comercio", "distribuidora", "saldo", "vencido", "dias", "enlace", "alias", "cbu", "titular"];

/**
 * Completa el texto. Una línea que usa un dato vacío (por ejemplo el alias si no está cargado,
 * o "vencido" si no hay deuda de más de 30 días) no se manda.
 */
function completar(texto, datos) {
  return String(texto)
    .split("\n")
    .filter((linea) => !DATOS.some((k) => linea.includes(`{${k}}`) && !datos[k]))
    .map((linea) => linea.replace(/\{(\w+)\}/g, (m, k) => (DATOS.includes(k) ? String(datos[k] ?? "") : m)))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

class CobranzaService {
  habilitado() {
    return existenTablas(["mensaje_plantillas", "cobranza_recordatorios"]);
  }

  /**
   * Cuánto debe cada comercio y desde cuándo. El saldo se reparte entre los cargos más
   * nuevos (los pagos cancelan primero lo más viejo); lo que no tiene cargo que lo
   * explique (por ejemplo un saldo inicial) cuenta como de más de 90 días.
   */
  async antiguedad(distribuidoraId) {
    const [comercios] = await pool.query(
      `SELECT id, nombre_fantasia, telefono, zona_reparto, credit_limit, current_balance
       FROM clientes_comercios
       WHERE distribuidora_id = ? AND deleted_at IS NULL AND current_balance > 0
       ORDER BY current_balance DESC`,
      [distribuidoraId],
    );
    const hoy = ahoraAR().toISOString().slice(0, 10);
    const totales = { saldo: 0, d0_30: 0, d31_60: 0, d61_90: 0, d90: 0 };
    if (!comercios.length) return { hoy, comercios: [], totales };

    const ids = comercios.map((c) => c.id);
    const [cargos] = await pool.query(
      `SELECT cliente_comercio_id, created_at, (saldo_posterior - saldo_anterior) AS sube
       FROM cuenta_corriente_movimientos
       WHERE distribuidora_id = ? AND cliente_comercio_id IN (?) AND saldo_posterior > saldo_anterior
       ORDER BY cliente_comercio_id, created_at DESC, id DESC`,
      [distribuidoraId, ids],
    );
    const porComercio = new Map();
    for (const c of cargos) {
      if (!porComercio.has(c.cliente_comercio_id)) porComercio.set(c.cliente_comercio_id, []);
      porComercio.get(c.cliente_comercio_id).push(c);
    }

    const ultimos = new Map();
    if (await this.habilitado()) {
      const [rows] = await pool.query(
        `SELECT cliente_comercio_id, MAX(created_at) AS ultimo, COUNT(*) AS veces FROM cobranza_recordatorios
         WHERE distribuidora_id = ? AND cliente_comercio_id IN (?) GROUP BY cliente_comercio_id`,
        [distribuidoraId, ids],
      );
      for (const r of rows) ultimos.set(r.cliente_comercio_id, { ultimo: r.ultimo, veces: Number(r.veces) });
    }

    const lista = comercios.map((c) => {
      const saldo = r2(c.current_balance);
      const tramos = { d0_30: 0, d31_60: 0, d61_90: 0, d90: 0 };
      let queda = saldo;
      let masVieja = null;
      for (const m of porComercio.get(c.id) || []) {
        if (queda <= 0) break;
        const parte = Math.min(queda, Number(m.sube));
        const dias = diasEntre(diaAR(m.created_at), hoy);
        const tramo = TRAMOS.find((t) => dias <= t.hasta).clave;
        tramos[tramo] = r2(tramos[tramo] + parte);
        queda = r2(queda - parte);
        masVieja = dias;
      }
      if (queda > 0) {
        tramos.d90 = r2(tramos.d90 + queda);
        masVieja = Math.max(masVieja ?? 0, 91);
      }
      for (const k of Object.keys(tramos)) totales[k] = r2(totales[k] + tramos[k]);
      totales.saldo = r2(totales.saldo + saldo);
      const rec = ultimos.get(c.id);
      return {
        id: c.id,
        nombre_fantasia: c.nombre_fantasia,
        telefono: c.telefono,
        tiene_whatsapp: Boolean(telefonoWhatsApp(c.telefono)),
        zona_reparto: c.zona_reparto,
        credit_limit: Number(c.credit_limit),
        saldo,
        ...tramos,
        vencido: r2(tramos.d31_60 + tramos.d61_90 + tramos.d90),
        dias: masVieja ?? 0,
        ultimo_recordatorio: rec?.ultimo || null,
        recordatorios: rec?.veces || 0,
      };
    });
    // Primero los que deben hace más tiempo
    lista.sort((a, b) => b.dias - a.dias || b.saldo - a.saldo);
    return { hoy, comercios: lista, totales };
  }

  async plantilla(distribuidoraId, clave = "recordatorio_deuda") {
    if (await this.habilitado()) {
      const [[p]] = await pool.query(`SELECT texto FROM mensaje_plantillas WHERE distribuidora_id = ? AND clave = ?`, [distribuidoraId, clave]);
      if (p) return { texto: p.texto, propia: true, de_fabrica: PLANTILLA_RECORDATORIO, datos: DATOS };
    }
    return { texto: PLANTILLA_RECORDATORIO, propia: false, de_fabrica: PLANTILLA_RECORDATORIO, datos: DATOS };
  }

  async guardarPlantilla(distribuidoraId, body) {
    if (!(await this.habilitado())) throw error(503, "Para guardar el mensaje hay que aplicar la migración 015", { codigo: "FALTA_MIGRACION" });
    const { texto } = z
      .object({ texto: z.string().trim().max(1500, "El mensaje es muy largo").nullable().optional() })
      .parse(body || {});
    if (!texto) {
      await pool.query(`DELETE FROM mensaje_plantillas WHERE distribuidora_id = ? AND clave = 'recordatorio_deuda'`, [distribuidoraId]);
    } else {
      if (!texto.includes("{saldo}")) throw error(400, "El mensaje tiene que incluir {saldo}");
      await pool.query(
        `INSERT INTO mensaje_plantillas (distribuidora_id, clave, texto) VALUES (?, 'recordatorio_deuda', ?)
         ON DUPLICATE KEY UPDATE texto = VALUES(texto)`,
        [distribuidoraId, texto],
      );
    }
    return this.plantilla(distribuidoraId);
  }

  /** Arma el recordatorio de un comercio y lo deja registrado. */
  async recordatorio(distribuidoraId, userId, comercioId, baseUrl) {
    const { comercios } = await this.antiguedad(distribuidoraId);
    const c = comercios.find((x) => x.id === comercioId);
    if (!c) {
      const [[existe]] = await pool.query(`SELECT id FROM clientes_comercios WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [
        comercioId,
        distribuidoraId,
      ]);
      throw existe ? error(400, "Ese comercio no tiene saldo pendiente") : error(404, "Comercio cliente no encontrado");
    }
    const docs = require("./documentosPdf.service");
    const dist = await docs.distribuidora(distribuidoraId);
    const token = firmarEnlace({ tipo: "estado", distribuidoraId, id: c.id });
    const enlace = `${baseUrl.replace(/\/+$/, "")}/api/v1/public/documentos/${token}`;
    const { texto } = await this.plantilla(distribuidoraId);
    const mensaje = completar(texto, {
      comercio: c.nombre_fantasia,
      distribuidora: dist.nombre_fantasia,
      saldo: pesos(c.saldo),
      vencido: c.vencido > 0 ? pesos(c.vencido) : "",
      dias: c.dias ? String(c.dias) : "",
      enlace,
      alias: dist.bank_alias || "",
      cbu: dist.bank_cbu || "",
      titular: dist.bank_titular || "",
    });
    if (await this.habilitado()) {
      await pool.query(`INSERT INTO cobranza_recordatorios (distribuidora_id, cliente_comercio_id, usuario_id, saldo) VALUES (?, ?, ?, ?)`, [
        distribuidoraId,
        c.id,
        userId || null,
        c.saldo,
      ]);
    }
    const numero = telefonoWhatsApp(c.telefono);
    return {
      comercio: c.nombre_fantasia,
      mensaje,
      telefono_whatsapp: numero,
      enlace_vence_en_dias: DIAS_VALIDEZ,
      whatsapp_url: `https://wa.me/${numero || ""}?text=${encodeURIComponent(mensaje)}`,
    };
  }
}

module.exports = new CobranzaService();
module.exports.completar = completar;
module.exports.PLANTILLA_RECORDATORIO = PLANTILLA_RECORDATORIO;
