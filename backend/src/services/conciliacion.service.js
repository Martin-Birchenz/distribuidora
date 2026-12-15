const crypto = require("node:crypto");
const { z } = require("zod");
const pool = require("../config/db");
const { leerFilas } = require("../utils/planilla");
const { parseNumeroFlexible } = require("../schemas/catalogo.schema");
const { cuitsEnTexto } = require("../utils/cuit");
const { parecido } = require("./proveedores.service");
const cuentaCorriente = require("./cuentaCorriente.service");

/**
 * Conciliación de transferencias: se importa el extracto del banco (Excel o CSV que baja
 * cualquier home banking), y el sistema propone a qué comercio corresponde cada ingreso
 * (por CUIT, por nombre, por importe, y por lo que se concilió antes), o con qué
 * transferencia ya cargada por un preventista o repartidor coincide.
 * Necesita la migración 006.
 */

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const norm = (s) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");

const ALIAS = {
  fecha: ["fecha", "fechamovimiento", "fechamov", "fechaoperacion", "fechadeoperacion", "fechavalor", "fechacontable", "date"],
  descripcion: ["descripcion", "concepto", "detalle", "movimiento", "leyenda", "descripciondelmovimiento", "operacion", "observaciones", "originante", "ordenante"],
  referencia: ["referencia", "comprobante", "nrocomprobante", "numerodecomprobante", "nrodecomprobante", "ref", "idoperacion", "nroreferencia", "codigo"],
  credito: ["credito", "creditos", "haber", "ingreso", "ingresos", "acreditacion", "creditoenpesos", "importecredito"],
  debito: ["debito", "debitos", "debe", "egreso", "egresos", "debitoenpesos", "importedebito"],
  importe: ["importe", "monto", "importeenpesos", "montoenpesos", "importepesos", "valor", "montoars", "importears"],
};

function columna(titulos, alias) {
  for (const a of alias) {
    const i = titulos.findIndex((t) => t === a);
    if (i !== -1) return i;
  }
  for (const a of alias) {
    const i = titulos.findIndex((t) => t.startsWith(a));
    if (i !== -1) return i;
  }
  return -1;
}

/** Fecha del extracto: Date de Excel, dd/mm/aaaa, dd-mm-aa o aaaa-mm-dd. */
function leerFecha(v) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/);
  if (m) {
    const anio = m[3].length === 2 ? `20${m[3]}` : m[3];
    const mes = m[2].padStart(2, "0");
    const dia = m[1].padStart(2, "0");
    if (Number(mes) >= 1 && Number(mes) <= 12 && Number(dia) >= 1 && Number(dia) <= 31) return `${anio}-${mes}-${dia}`;
  }
  return null;
}

const numero = (v) => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return v;
  const s = String(v).trim();
  const negativo = /^\(.*\)$/.test(s) || /-\s*$/.test(s) || /^-/.test(s.replace(/[$\s]/g, ""));
  const n = Math.abs(parseNumeroFlexible(s.replace(/[()]/g, "").replace(/-\s*$/, ""), 0));
  return negativo ? -n : n;
};

/**
 * Busca la fila de títulos (la primera que tenga fecha y algún importe) y lee los ingresos.
 * @returns {{ lineas: Array<{fecha, descripcion, referencia, importe}>, egresos: number, sinFecha: number }}
 */
function interpretarExtracto(hojas) {
  for (const { filas } of hojas) {
    for (let i = 0; i < Math.min(filas.length, 40); i++) {
      const titulos = (filas[i] || []).map(norm);
      const c = Object.fromEntries(Object.entries(ALIAS).map(([k, a]) => [k, columna(titulos, a)]));
      if (c.fecha === -1 || (c.credito === -1 && c.importe === -1)) continue;
      const lineas = [];
      let egresos = 0;
      let sinFecha = 0;
      for (const fila of filas.slice(i + 1)) {
        if (!fila || fila.every((x) => x === null || x === undefined || String(x).trim() === "")) continue;
        const fecha = leerFecha(fila[c.fecha]);
        let importe;
        if (c.credito !== -1) {
          importe = numero(fila[c.credito]);
          if (!importe && c.importe !== -1 && c.debito === -1) importe = numero(fila[c.importe]);
        } else importe = numero(fila[c.importe]);
        if (!(importe > 0)) {
          if (importe < 0 || (c.debito !== -1 && numero(fila[c.debito]))) egresos++;
          continue;
        }
        if (!fecha) {
          sinFecha++;
          continue;
        }
        const descripcion = c.descripcion !== -1 ? String(fila[c.descripcion] ?? "").trim() : "";
        if (/^saldo/i.test(descripcion)) continue;
        lineas.push({
          fecha,
          descripcion: (descripcion || "Crédito").replace(/\s+/g, " ").slice(0, 255),
          referencia: c.referencia !== -1 ? String(fila[c.referencia] ?? "").trim().slice(0, 80) || null : null,
          importe: r2(importe),
        });
      }
      return { lineas, egresos, sinFecha };
    }
  }
  throw httpError(
    400,
    'No encontré las columnas del extracto. Tiene que tener una columna "Fecha" y una de "Crédito" o "Importe" (como lo baja el home banking).',
  );
}

const fechaISO = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const diasEntre = (a, b) => Math.abs(new Date(`${fechaISO(a)}T12:00:00Z`) - new Date(`${fechaISO(b)}T12:00:00Z`)) / 86400000;

class ConciliacionService {
  async importar(distribuidoraId, buffer, nombreArchivo) {
    const { lineas, egresos, sinFecha } = interpretarExtracto(await leerFilas(buffer, nombreArchivo));
    if (!lineas.length) throw httpError(400, "El extracto no tiene ingresos (créditos) para conciliar.");
    const lote = new Date().toISOString().slice(0, 19);
    const repetidas = new Map();
    let nuevas = 0;
    for (const l of lineas) {
      // Dos ingresos idénticos el mismo día son dos líneas distintas: se numeran
      const base = `${l.fecha}|${l.importe.toFixed(2)}|${norm(l.descripcion)}|${norm(l.referencia)}`;
      const n = (repetidas.get(base) || 0) + 1;
      repetidas.set(base, n);
      const huella = crypto.createHash("sha1").update(`${base}|${n}`).digest("hex");
      const cuit = cuitsEnTexto(`${l.descripcion} ${l.referencia || ""}`)[0] || null;
      const [res] = await pool.query(
        `INSERT IGNORE INTO banco_movimientos
           (distribuidora_id, fecha, descripcion, referencia, importe, cuit_detectado, huella, lote)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [distribuidoraId, l.fecha, l.descripcion, l.referencia, l.importe, cuit, huella, lote],
      );
      if (res.affectedRows) nuevas++;
    }
    const fechas = lineas.map((l) => l.fecha).sort();
    return {
      leidas: lineas.length,
      nuevas,
      ya_importadas: lineas.length - nuevas,
      egresos_ignorados: egresos,
      sin_fecha: sinFecha,
      desde: fechas[0],
      hasta: fechas[fechas.length - 1],
    };
  }

  /** Ingresos pendientes con las sugerencias para cada uno. */
  async pendientes(distribuidoraId) {
    const [lineas] = await pool.query(
      `SELECT id, fecha, descripcion, referencia, importe, cuit_detectado
       FROM banco_movimientos WHERE distribuidora_id = ? AND estado = 'PENDIENTE'
       ORDER BY fecha DESC, id DESC LIMIT 300`,
      [distribuidoraId],
    );
    if (!lineas.length) return [];

    const [cargadas] = await pool.query(
      `SELECT m.id, m.monto, m.created_at, m.referencia_comprobante, m.cliente_comercio_id,
              c.nombre_fantasia, c.cuit, u.full_name AS registrado_por
       FROM cuenta_corriente_movimientos m
       JOIN clientes_comercios c ON c.id = m.cliente_comercio_id
       LEFT JOIN users u ON u.id = m.registrado_por_user_id
       LEFT JOIN banco_movimientos b ON b.distribuidora_id = m.distribuidora_id AND b.movimiento_id = m.id
       WHERE m.distribuidora_id = ? AND m.tipo = 'CREDITO_PAGO' AND m.metodo_pago = 'TRANSFERENCIA'
         AND b.id IS NULL AND m.created_at >= NOW() - INTERVAL 120 DAY`,
      [distribuidoraId],
    );
    const [comercios] = await pool.query(
      `SELECT id, nombre_fantasia, razon_social, cuit, current_balance
       FROM clientes_comercios WHERE distribuidora_id = ? AND deleted_at IS NULL`,
      [distribuidoraId],
    );
    // Lo aprendido: CUIT o texto del banco que antes se concilió con un comercio
    const [aprendidos] = await pool.query(
      `SELECT cuit_detectado, descripcion, cliente_comercio_id FROM banco_movimientos
       WHERE distribuidora_id = ? AND estado = 'CONCILIADO' AND cliente_comercio_id IS NOT NULL
       ORDER BY conciliado_at DESC LIMIT 2000`,
      [distribuidoraId],
    );
    const porCuitAprendido = new Map();
    const porTextoAprendido = new Map();
    for (const a of aprendidos) {
      if (a.cuit_detectado && !porCuitAprendido.has(a.cuit_detectado)) porCuitAprendido.set(a.cuit_detectado, a.cliente_comercio_id);
      const t = norm(a.descripcion).replace(/\d+/g, "");
      if (t.length >= 6 && !porTextoAprendido.has(t)) porTextoAprendido.set(t, a.cliente_comercio_id);
    }
    const comercioPorId = new Map(comercios.map((c) => [c.id, c]));
    const usadas = new Set();

    return lineas.map((l) => {
      const importe = Number(l.importe);
      const cuitLinea = l.cuit_detectado;

      // 1) Coincide con una transferencia que ya se cargó (mismo importe, ±5 días)
      const cobranzas = cargadas
        .filter((m) => !usadas.has(m.id) && Math.abs(Number(m.monto) - importe) < 0.01 && diasEntre(m.created_at, l.fecha) <= 5)
        .map((m) => ({
          m,
          puntos: (cuitLinea && m.cuit && m.cuit.replace(/\D/g, "") === cuitLinea ? 2 : 0) + parecido(l.descripcion, m.nombre_fantasia) - diasEntre(m.created_at, l.fecha) / 10,
        }))
        .sort((a, b) => b.puntos - a.puntos);
      if (cobranzas.length) usadas.add(cobranzas[0].m.id);

      // 2) Comercios posibles
      const puntaje = new Map();
      const sumar = (id, p, motivo) => {
        if (!comercioPorId.has(id)) return;
        const x = puntaje.get(id) || { puntos: 0, motivos: [] };
        x.puntos += p;
        if (!x.motivos.includes(motivo)) x.motivos.push(motivo);
        puntaje.set(id, x);
      };
      if (cuitLinea) {
        for (const c of comercios) if (c.cuit && c.cuit.replace(/\D/g, "") === cuitLinea) sumar(c.id, 3, "CUIT");
        if (porCuitAprendido.has(cuitLinea)) sumar(porCuitAprendido.get(cuitLinea), 2.5, "ya conciliado antes");
      }
      const texto = norm(l.descripcion).replace(/\d+/g, "");
      if (porTextoAprendido.has(texto)) sumar(porTextoAprendido.get(texto), 2, "ya conciliado antes");
      for (const c of comercios) {
        const p = Math.max(parecido(l.descripcion, c.nombre_fantasia), parecido(l.descripcion, c.razon_social));
        if (p >= 0.2) sumar(c.id, p * 2, "nombre");
        if (puntaje.has(c.id) && Math.abs(Number(c.current_balance) - importe) < 0.01) sumar(c.id, 0.5, "paga el saldo justo");
      }
      // Solo por importe: si un único comercio debe exactamente eso
      if (!puntaje.size) {
        const justos = comercios.filter((c) => Math.abs(Number(c.current_balance) - importe) < 0.01);
        if (justos.length === 1) sumar(justos[0].id, 0.6, "debe exactamente ese importe");
      }
      const sugeridos = [...puntaje.entries()]
        .sort((a, b) => b[1].puntos - a[1].puntos)
        .slice(0, 3)
        .map(([id, x]) => {
          const c = comercioPorId.get(id);
          return {
            cliente_comercio_id: id,
            nombre: c.nombre_fantasia,
            saldo: Number(c.current_balance),
            motivos: x.motivos,
            seguro: x.puntos >= 2.5,
          };
        });

      return {
        ...l,
        fecha: fechaISO(l.fecha),
        importe,
        cobranza_cargada: cobranzas.length
          ? {
              movimiento_id: cobranzas[0].m.id,
              comercio: cobranzas[0].m.nombre_fantasia,
              cliente_comercio_id: cobranzas[0].m.cliente_comercio_id,
              fecha: fechaISO(cobranzas[0].m.created_at),
              registrado_por: cobranzas[0].m.registrado_por,
            }
          : null,
        sugeridos,
      };
    });
  }

  async resumen(distribuidoraId) {
    const [[p]] = await pool.query(
      `SELECT
         SUM(estado = 'PENDIENTE') AS pendientes,
         COALESCE(SUM(CASE WHEN estado = 'PENDIENTE' THEN importe END), 0) AS total_pendiente,
         SUM(estado = 'CONCILIADO' AND conciliado_at >= DATE_FORMAT(NOW(), '%Y-%m-01')) AS conciliados_mes,
         MAX(fecha) AS ultimo_extracto
       FROM banco_movimientos WHERE distribuidora_id = ?`,
      [distribuidoraId],
    );
    const [sin] = await this.sinConfirmar(distribuidoraId);
    return {
      pendientes: Number(p?.pendientes || 0),
      total_pendiente: Number(p?.total_pendiente || 0),
      conciliados_mes: Number(p?.conciliados_mes || 0),
      ultimo_extracto: p?.ultimo_extracto ? fechaISO(p.ultimo_extracto) : null,
      sin_confirmar: sin,
    };
  }

  /** Transferencias cargadas a mano que todavía no aparecieron en un extracto (desde el primer extracto importado). */
  async sinConfirmar(distribuidoraId) {
    const [rows] = await pool.query(
      `SELECT m.id, m.monto, m.created_at, m.referencia_comprobante, c.nombre_fantasia AS comercio, u.full_name AS registrado_por
       FROM cuenta_corriente_movimientos m
       JOIN clientes_comercios c ON c.id = m.cliente_comercio_id
       LEFT JOIN users u ON u.id = m.registrado_por_user_id
       LEFT JOIN banco_movimientos b ON b.distribuidora_id = m.distribuidora_id AND b.movimiento_id = m.id
       WHERE m.distribuidora_id = ? AND m.tipo = 'CREDITO_PAGO' AND m.metodo_pago = 'TRANSFERENCIA' AND b.id IS NULL
         AND m.created_at >= GREATEST(NOW() - INTERVAL 60 DAY,
               COALESCE((SELECT MIN(fecha) FROM banco_movimientos WHERE distribuidora_id = ?), NOW()))
       ORDER BY m.created_at DESC LIMIT 200`,
      [distribuidoraId, distribuidoraId],
    );
    const lista = rows.map((m) => ({ ...m, monto: Number(m.monto), fecha: fechaISO(m.created_at) }));
    return [{ cantidad: lista.length, total: r2(lista.reduce((a, m) => a + m.monto, 0)) }, lista];
  }

  async _linea(conn, distribuidoraId, id) {
    const [[l]] = await conn.query(
      `SELECT * FROM banco_movimientos WHERE id = ? AND distribuidora_id = ? FOR UPDATE`,
      [id, distribuidoraId],
    );
    if (!l) throw httpError(404, "Línea del extracto no encontrada");
    if (l.estado !== "PENDIENTE") throw httpError(409, "Esa línea del extracto ya está conciliada o descartada");
    return l;
  }

  async _tx(fn) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const r = await fn(conn);
      await conn.commit();
      return r;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  /** Confirma que el ingreso del banco es una transferencia que ya estaba cargada. */
  async vincular(distribuidoraId, userId, id, body) {
    const { movimiento_id } = z.object({ movimiento_id: z.coerce.number().int().positive() }).parse(body);
    return this._tx(async (conn) => {
      const l = await this._linea(conn, distribuidoraId, id);
      const [[m]] = await conn.query(
        `SELECT m.id, m.monto, m.cliente_comercio_id, c.nombre_fantasia
         FROM cuenta_corriente_movimientos m JOIN clientes_comercios c ON c.id = m.cliente_comercio_id
         WHERE m.id = ? AND m.distribuidora_id = ? AND m.tipo = 'CREDITO_PAGO'`,
        [movimiento_id, distribuidoraId],
      );
      if (!m) throw httpError(404, "Cobranza no encontrada");
      if (Math.abs(Number(m.monto) - Number(l.importe)) >= 0.01) {
        throw httpError(400, "El importe del banco no coincide con el de la cobranza cargada");
      }
      const [[ya]] = await conn.query(
        `SELECT id FROM banco_movimientos WHERE distribuidora_id = ? AND movimiento_id = ?`,
        [distribuidoraId, movimiento_id],
      );
      if (ya) throw httpError(409, "Esa cobranza ya está conciliada con otra línea del banco");
      await conn.query(
        `UPDATE banco_movimientos SET estado = 'CONCILIADO', movimiento_id = ?, cliente_comercio_id = ?,
           conciliado_por = ?, conciliado_at = NOW() WHERE id = ?`,
        [movimiento_id, m.cliente_comercio_id, userId, id],
      );
      return { id, movimiento_id, comercio: m.nombre_fantasia };
    });
  }

  /** Registra la cobranza en la cuenta del comercio y la deja conciliada con el ingreso del banco. */
  async cobrar(distribuidoraId, userId, id, body) {
    const { cliente_comercio_id } = z.object({ cliente_comercio_id: z.coerce.number().int().positive("Elegí el comercio") }).parse(body);
    return this._tx(async (conn) => {
      const l = await this._linea(conn, distribuidoraId, id);
      const r = await cuentaCorriente.imputarPago(conn, distribuidoraId, userId, {
        cliente_comercio_id,
        metodo_pago: "TRANSFERENCIA",
        monto: Number(l.importe),
        referencia_comprobante: (l.referencia || `Banco ${fechaISO(l.fecha)}`).slice(0, 120),
        observaciones: `Transferencia conciliada: ${l.descripcion}`.slice(0, 255),
      });
      await conn.query(
        `UPDATE banco_movimientos SET estado = 'CONCILIADO', movimiento_id = ?, cliente_comercio_id = ?,
           conciliado_por = ?, conciliado_at = NOW() WHERE id = ?`,
        [r.recibo_id, cliente_comercio_id, userId, id],
      );
      return { id, ...r };
    });
  }

  /** No es un cobro de un comercio (préstamo, reintegro, etc.): se aparta de la lista. */
  async ignorar(distribuidoraId, userId, id) {
    return this._tx(async (conn) => {
      await this._linea(conn, distribuidoraId, id);
      await conn.query(
        `UPDATE banco_movimientos SET estado = 'IGNORADO', conciliado_por = ?, conciliado_at = NOW() WHERE id = ?`,
        [userId, id],
      );
      return { id };
    });
  }

  /** Devuelve a pendientes una línea descartada por error. */
  async restaurar(distribuidoraId, id) {
    const [res] = await pool.query(
      `UPDATE banco_movimientos SET estado = 'PENDIENTE', conciliado_por = NULL, conciliado_at = NULL
       WHERE id = ? AND distribuidora_id = ? AND estado = 'IGNORADO'`,
      [id, distribuidoraId],
    );
    if (!res.affectedRows) throw httpError(409, "Solo se pueden restaurar líneas descartadas");
    return { id };
  }

  async historial(distribuidoraId, { estado = "CONCILIADO" } = {}) {
    const est = ["CONCILIADO", "IGNORADO"].includes(estado) ? estado : "CONCILIADO";
    const [rows] = await pool.query(
      `SELECT b.id, b.fecha, b.descripcion, b.referencia, b.importe, b.estado, b.movimiento_id, b.conciliado_at,
              c.nombre_fantasia AS comercio, u.full_name AS conciliado_por
       FROM banco_movimientos b
       LEFT JOIN clientes_comercios c ON c.id = b.cliente_comercio_id
       LEFT JOIN users u ON u.id = b.conciliado_por
       WHERE b.distribuidora_id = ? AND b.estado = ?
       ORDER BY b.conciliado_at DESC, b.id DESC LIMIT 200`,
      [distribuidoraId, est],
    );
    return rows.map((b) => ({ ...b, fecha: fechaISO(b.fecha), importe: Number(b.importe) }));
  }
}

module.exports = new ConciliacionService();
module.exports.interpretarExtracto = interpretarExtracto;
module.exports.leerFecha = leerFecha;
