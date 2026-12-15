const { z } = require("zod");
const pool = require("../config/db");
const { cuitValido, soloDigitos } = require("../utils/cuit");
const { existenTablas } = require("../utils/esquema");
const { patronLike } = require("../utils/paginacion");

/**
 * Cartera de cheques (físicos y eCheq): se cargan al cobrar, y después se depositan,
 * se endosan a un proveedor o se registran como rechazados (con el débito al comercio).
 * Necesita la migración 006.
 */

function httpError(status, message, extra) {
  const e = new Error(message);
  e.statusCode = status;
  if (extra) Object.assign(e, extra);
  return e;
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const fechaISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
/** Fecha de hoy en Argentina (YYYY-MM-DD). */
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const sumarDias = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isoDe = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

/** Un cheque se puede depositar hasta 30 días después de su fecha de pago. */
const DIAS_PARA_DEPOSITAR = 30;

const chequeSchema = z.object({
  es_echeq: z.boolean().default(false),
  banco: z.string().trim().min(2, "Indicá el banco del cheque").max(80),
  numero: z.string().trim().min(1, "Indicá el número del cheque").max(40),
  fecha_emision: fechaISO.optional().nullable(),
  fecha_pago: fechaISO,
  monto: z.coerce.number().positive("El importe del cheque tiene que ser mayor a 0").max(999999999),
  librador: z.string().trim().max(160).optional().nullable(),
  cuit_librador: z
    .string()
    .trim()
    .max(13)
    .optional()
    .nullable()
    .refine((v) => !v || cuitValido(v), "CUIT del librador inválido"),
  observaciones: z.string().trim().max(255).optional().nullable(),
});

const cargaSchema = z.object({
  cliente_comercio_id: z.coerce.number().int().positive().optional().nullable(),
  cheques: z.array(chequeSchema).min(1).max(50),
});
const idsSchema = z.object({
  ids: z.array(z.coerce.number().int().positive()).min(1).max(200),
  fecha: fechaISO.optional(),
});
const endosoSchema = z.object({
  ids: z.array(z.coerce.number().int().positive()).min(1).max(50),
  proveedor_id: z.coerce.number().int().positive("Elegí el proveedor"),
});
const rechazoSchema = z.object({
  motivo: z.string().trim().min(2, "Indicá el motivo del rechazo").max(160),
  gastos: z.coerce.number().min(0).max(99999999).default(0),
});

const ESTADOS = ["EN_CARTERA", "DEPOSITADO", "ACREDITADO", "ENDOSADO", "RECHAZADO"];

async function exigirTabla() {
  if (!(await existenTablas(["cheques"]))) {
    throw httpError(503, "Para guardar los datos de los cheques hay que aplicar la migración 006 en la base de datos.", {
      codigo: "FALTA_MIGRACION",
    });
  }
}

/**
 * Guarda los cheques de una cobranza, dentro de la transacción de la cobranza.
 * Rechaza un cheque ya cargado (mismo banco y número) que no esté rechazado.
 */
async function guardarCheques(conn, { distribuidoraId, clienteId = null, movimientoId = null, userId = null, cheques }) {
  const ids = [];
  for (const raw of cheques) {
    const c = chequeSchema.parse(raw);
    const [dup] = await conn.query(
      `SELECT id FROM cheques
       WHERE distribuidora_id = ? AND banco = ? AND numero = ? AND estado <> 'RECHAZADO' LIMIT 1`,
      [distribuidoraId, c.banco, c.numero],
    );
    if (dup.length) throw httpError(409, `El cheque ${c.numero} del ${c.banco} ya está cargado.`);
    const [res] = await conn.query(
      `INSERT INTO cheques
         (distribuidora_id, cliente_comercio_id, movimiento_id, es_echeq, banco, numero, fecha_emision, fecha_pago,
          monto, librador, cuit_librador, estado, observaciones, registrado_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EN_CARTERA', ?, ?)`,
      [
        distribuidoraId,
        clienteId,
        movimientoId,
        c.es_echeq ? 1 : 0,
        c.banco,
        c.numero,
        c.fecha_emision || null,
        c.fecha_pago,
        r2(c.monto),
        c.librador || null,
        c.cuit_librador ? soloDigitos(c.cuit_librador) : null,
        c.observaciones || null,
        userId,
      ],
    );
    ids.push(res.insertId);
  }
  return ids;
}

/** Valida que los cheques sumen el importe cobrado. */
function controlarSuma(cheques, monto) {
  const suma = r2(cheques.reduce((a, c) => a + Number(c.monto || 0), 0));
  if (Math.abs(suma - r2(monto)) > 0.009) {
    throw httpError(400, `Los cheques suman $ ${suma.toLocaleString("es-AR")} y el cobro es de $ ${r2(monto).toLocaleString("es-AR")}.`);
  }
}

function enriquecer(c, hoy = hoyAR()) {
  const pago = isoDe(c.fecha_pago);
  const limite = sumarDias(pago, DIAS_PARA_DEPOSITAR);
  const out = {
    ...c,
    monto: Number(c.monto),
    es_echeq: Boolean(c.es_echeq),
    fecha_pago: pago,
    fecha_emision: isoDe(c.fecha_emision),
    fecha_estado: isoDe(c.fecha_estado),
    limite_deposito: limite,
  };
  if (c.estado === "EN_CARTERA") {
    out.se_puede_depositar = pago <= hoy;
    out.vencido = limite < hoy;
    out.dias_para_vencer = Math.round((new Date(`${limite}T12:00:00Z`) - new Date(`${hoy}T12:00:00Z`)) / 86400000);
  }
  return out;
}

async function bloquear(conn, distribuidoraId, ids) {
  const [rows] = await conn.query(
    `SELECT * FROM cheques WHERE distribuidora_id = ? AND id IN (?) FOR UPDATE`,
    [distribuidoraId, ids],
  );
  if (rows.length !== new Set(ids).size) throw httpError(404, "Algún cheque no existe");
  return rows;
}

async function enTransaccion(fn) {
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

/** Débito o crédito en la cuenta corriente del comercio, como ajuste (dentro de una transacción). */
async function ajustarCuentaComercio(conn, { distribuidoraId, clienteId, userId, importe, observaciones, referencia }) {
  const [[cli]] = await conn.query(
    `SELECT id, current_balance FROM clientes_comercios WHERE id = ? AND distribuidora_id = ? FOR UPDATE`,
    [clienteId, distribuidoraId],
  );
  if (!cli) throw httpError(404, "El comercio del cheque ya no existe");
  const anterior = Number(cli.current_balance);
  const posterior = r2(anterior + importe);
  await conn.query(`UPDATE clientes_comercios SET current_balance = ? WHERE id = ? AND distribuidora_id = ?`, [
    posterior,
    clienteId,
    distribuidoraId,
  ]);
  const [res] = await conn.query(
    `INSERT INTO cuenta_corriente_movimientos
       (distribuidora_id, cliente_comercio_id, registrado_por_user_id, tipo, monto, saldo_anterior, saldo_posterior,
        referencia_comprobante, observaciones)
     VALUES (?, ?, ?, 'AJUSTE_MANUAL', ?, ?, ?, ?, ?)`,
    [distribuidoraId, clienteId, userId, Math.abs(r2(importe)), anterior, posterior, referencia, observaciones.slice(0, 255)],
  );
  return res.insertId;
}

const nombreCheque = (c) => `${c.es_echeq ? "eCheq" : "Cheque"} ${c.numero} ${c.banco}`;

class ChequesService {
  async listar(distribuidoraId, { estado, q, desde, hasta, cliente } = {}) {
    const where = ["ch.distribuidora_id = ?"];
    const params = [distribuidoraId];
    if (estado === "ACTIVOS") where.push("ch.estado IN ('EN_CARTERA','DEPOSITADO')");
    else if (ESTADOS.includes(estado)) {
      where.push("ch.estado = ?");
      params.push(estado);
    }
    if (q) {
      const like = patronLike(String(q).trim().slice(0, 60));
      where.push("(ch.numero LIKE ? OR ch.banco LIKE ? OR ch.librador LIKE ? OR c.nombre_fantasia LIKE ? OR ch.cuit_librador LIKE ?)");
      params.push(like, like, like, like, like);
    }
    if (desde && /^\d{4}-\d{2}-\d{2}$/.test(desde)) {
      where.push("ch.fecha_pago >= ?");
      params.push(desde);
    }
    if (hasta && /^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
      where.push("ch.fecha_pago <= ?");
      params.push(hasta);
    }
    if (cliente) {
      where.push("ch.cliente_comercio_id = ?");
      params.push(Number(cliente));
    }
    const [rows] = await pool.query(
      `SELECT ch.*, c.nombre_fantasia AS comercio, COALESCE(p.nombre_fantasia, p.razon_social) AS proveedor
       FROM cheques ch
       LEFT JOIN clientes_comercios c ON c.id = ch.cliente_comercio_id
       LEFT JOIN proveedores p ON p.id = ch.proveedor_id
       WHERE ${where.join(" AND ")}
       ORDER BY (ch.estado = 'EN_CARTERA') DESC, ch.fecha_pago ASC, ch.id ASC
       LIMIT 500`,
      params,
    ).catch(async (err) => {
      // Sin la migración 004 no existe la tabla de proveedores: se lista sin ese dato
      if (err?.code !== "ER_NO_SUCH_TABLE") throw err;
      return pool.query(
        `SELECT ch.*, c.nombre_fantasia AS comercio, NULL AS proveedor
         FROM cheques ch
         LEFT JOIN clientes_comercios c ON c.id = ch.cliente_comercio_id
         WHERE ${where.join(" AND ")}
         ORDER BY (ch.estado = 'EN_CARTERA') DESC, ch.fecha_pago ASC, ch.id ASC
         LIMIT 500`,
        params,
      );
    });
    const hoy = hoyAR();
    return rows.map((c) => enriquecer(c, hoy));
  }

  /** Totales y calendario de las próximas 8 semanas de cheques en cartera. */
  async resumen(distribuidoraId) {
    const hoy = hoyAR();
    const [rows] = await pool.query(
      `SELECT estado, fecha_pago, monto, fecha_estado FROM cheques
       WHERE distribuidora_id = ? AND (estado IN ('EN_CARTERA','DEPOSITADO') OR fecha_estado >= ?)`,
      [distribuidoraId, `${hoy.slice(0, 7)}-01`],
    );
    const r = {
      hoy,
      en_cartera: { cantidad: 0, total: 0 },
      para_depositar: { cantidad: 0, total: 0 },
      por_vencer: { cantidad: 0, total: 0 },
      vencidos: { cantidad: 0, total: 0 },
      depositados: { cantidad: 0, total: 0 },
      rechazados_mes: { cantidad: 0, total: 0 },
      semanas: [],
    };
    const sumar = (k, m) => {
      r[k].cantidad++;
      r[k].total = r2(r[k].total + m);
    };
    // Semanas desde el lunes de esta semana
    const d = new Date(`${hoy}T12:00:00Z`);
    const lunes = sumarDias(hoy, -((d.getUTCDay() + 6) % 7));
    for (let i = 0; i < 8; i++) r.semanas.push({ desde: sumarDias(lunes, i * 7), hasta: sumarDias(lunes, i * 7 + 6), cantidad: 0, total: 0 });
    for (const c of rows) {
      const m = Number(c.monto);
      const pago = isoDe(c.fecha_pago);
      if (c.estado === "EN_CARTERA") {
        sumar("en_cartera", m);
        const limite = sumarDias(pago, DIAS_PARA_DEPOSITAR);
        if (limite < hoy) sumar("vencidos", m);
        else if (pago <= hoy) {
          sumar("para_depositar", m);
          if (limite <= sumarDias(hoy, 7)) sumar("por_vencer", m);
        }
        const s = r.semanas.find((w) => pago >= w.desde && pago <= w.hasta);
        if (s) {
          s.cantidad++;
          s.total = r2(s.total + m);
        }
      } else if (c.estado === "DEPOSITADO") sumar("depositados", m);
      else if (c.estado === "RECHAZADO") sumar("rechazados_mes", m);
    }
    return r;
  }

  /** Cheques que ya estaban en la cartera antes de usar el sistema (no mueven la cuenta corriente). */
  async cargar(distribuidoraId, userId, body) {
    const data = cargaSchema.parse(body);
    return enTransaccion(async (conn) => {
      if (data.cliente_comercio_id) {
        const [[cli]] = await conn.query(
          `SELECT id FROM clientes_comercios WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
          [data.cliente_comercio_id, distribuidoraId],
        );
        if (!cli) throw httpError(404, "Comercio no encontrado");
      }
      const ids = await guardarCheques(conn, {
        distribuidoraId,
        clienteId: data.cliente_comercio_id || null,
        userId,
        cheques: data.cheques,
      });
      return { ids, cantidad: ids.length };
    });
  }

  async depositar(distribuidoraId, userId, body) {
    const { ids, fecha = hoyAR() } = idsSchema.parse(body);
    return enTransaccion(async (conn) => {
      const rows = await bloquear(conn, distribuidoraId, ids);
      const otros = rows.filter((c) => c.estado !== "EN_CARTERA");
      if (otros.length) throw httpError(409, `${nombreCheque(otros[0])} no está en cartera.`);
      const antes = rows.filter((c) => isoDe(c.fecha_pago) > fecha);
      if (antes.length) {
        throw httpError(400, `${nombreCheque(antes[0])} es diferido: recién se puede depositar desde el ${isoDe(antes[0].fecha_pago).split("-").reverse().join("/")}.`);
      }
      await conn.query(
        `UPDATE cheques SET estado = 'DEPOSITADO', fecha_estado = ? WHERE distribuidora_id = ? AND id IN (?)`,
        [fecha, distribuidoraId, ids],
      );
      return { cantidad: ids.length, total: r2(rows.reduce((a, c) => a + Number(c.monto), 0)) };
    });
  }

  async acreditar(distribuidoraId, userId, body) {
    const { ids, fecha = hoyAR() } = idsSchema.parse(body);
    return enTransaccion(async (conn) => {
      const rows = await bloquear(conn, distribuidoraId, ids);
      const otros = rows.filter((c) => c.estado !== "DEPOSITADO");
      if (otros.length) throw httpError(409, `${nombreCheque(otros[0])} no está depositado.`);
      await conn.query(
        `UPDATE cheques SET estado = 'ACREDITADO', fecha_estado = ? WHERE distribuidora_id = ? AND id IN (?)`,
        [fecha, distribuidoraId, ids],
      );
      return { cantidad: ids.length, total: r2(rows.reduce((a, c) => a + Number(c.monto), 0)) };
    });
  }

  /** Endosar cheques a un proveedor: baja la deuda con el proveedor por el total. */
  async endosar(distribuidoraId, userId, body) {
    const { ids, proveedor_id } = endosoSchema.parse(body);
    if (!(await existenTablas(["proveedores", "proveedor_movimientos"]))) {
      throw httpError(503, "Para endosar a proveedores hay que aplicar la migración 004.", { codigo: "FALTA_MIGRACION" });
    }
    const { moverCuenta } = require("./proveedores.service");
    return enTransaccion(async (conn) => {
      const rows = await bloquear(conn, distribuidoraId, ids);
      const otros = rows.filter((c) => c.estado !== "EN_CARTERA");
      if (otros.length) throw httpError(409, `${nombreCheque(otros[0])} no está en cartera.`);
      const [[prov]] = await conn.query(
        `SELECT id, COALESCE(nombre_fantasia, razon_social) AS nombre FROM proveedores
         WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
        [proveedor_id, distribuidoraId],
      );
      if (!prov) throw httpError(404, "Proveedor no encontrado");
      const total = r2(rows.reduce((a, c) => a + Number(c.monto), 0));
      const mov = await moverCuenta(conn, {
        distribuidoraId,
        proveedorId: proveedor_id,
        tipo: "PAGO",
        monto: total,
        metodo: "CHEQUE",
        referencia: `Ch ${rows.map((c) => c.numero).join(", ")}`.slice(0, 80),
        observaciones: `Endoso de ${rows.length} cheque${rows.length === 1 ? "" : "s"}`,
        userId,
      });
      await conn.query(
        `UPDATE cheques SET estado = 'ENDOSADO', fecha_estado = ?, proveedor_id = ?, proveedor_movimiento_id = ?
         WHERE distribuidora_id = ? AND id IN (?)`,
        [hoyAR(), proveedor_id, mov.id, distribuidoraId, ids],
      );
      return { cantidad: ids.length, total, proveedor: prov.nombre, saldo_proveedor: mov.saldo_posterior };
    });
  }

  /**
   * Cheque rechazado: vuelve a deberlo el comercio (más los gastos del banco, si hay).
   * Si estaba endosado, también vuelve a deberse al proveedor.
   */
  async rechazar(distribuidoraId, userId, id, body) {
    const { motivo, gastos } = rechazoSchema.parse(body);
    return enTransaccion(async (conn) => {
      const [c] = await bloquear(conn, distribuidoraId, [id]);
      if (!["EN_CARTERA", "DEPOSITADO", "ENDOSADO"].includes(c.estado)) {
        throw httpError(409, `${nombreCheque(c)} está ${c.estado.toLowerCase()}: no se puede marcar como rechazado.`);
      }
      const monto = Number(c.monto);
      const estabaEndosado = c.estado === "ENDOSADO";
      let rechazoMov = null;
      if (c.cliente_comercio_id) {
        rechazoMov = await ajustarCuentaComercio(conn, {
          distribuidoraId,
          clienteId: c.cliente_comercio_id,
          userId,
          importe: r2(monto + gastos),
          referencia: `Ch ${c.numero}`.slice(0, 120),
          observaciones: `${nombreCheque(c)} rechazado: ${motivo}${gastos > 0 ? ` (incluye $ ${r2(gastos).toLocaleString("es-AR")} de gastos)` : ""}`,
        });
      }
      if (estabaEndosado && c.proveedor_id) {
        const { moverCuenta } = require("./proveedores.service");
        await moverCuenta(conn, {
          distribuidoraId,
          proveedorId: c.proveedor_id,
          tipo: "AJUSTE",
          monto,
          referencia: `Ch ${c.numero}`.slice(0, 80),
          observaciones: `${nombreCheque(c)} endosado y rechazado: ${motivo}`.slice(0, 255),
          userId,
        });
      }
      await conn.query(
        `UPDATE cheques SET estado = 'RECHAZADO', fecha_estado = ?, motivo_rechazo = ?, rechazo_movimiento_id = ?
         WHERE id = ? AND distribuidora_id = ?`,
        [hoyAR(), motivo, rechazoMov, id, distribuidoraId],
      );
      return {
        id,
        debitado_al_comercio: c.cliente_comercio_id ? r2(monto + gastos) : 0,
        vuelve_a_deberse_al_proveedor: estabaEndosado ? r2(monto) : 0,
      };
    });
  }

  /** Deshace el último paso (depósito, acreditación o endoso) de un cheque. */
  async deshacer(distribuidoraId, userId, id) {
    return enTransaccion(async (conn) => {
      const [c] = await bloquear(conn, distribuidoraId, [id]);
      if (c.estado === "DEPOSITADO") {
        await conn.query(`UPDATE cheques SET estado = 'EN_CARTERA', fecha_estado = NULL WHERE id = ?`, [id]);
        return { id, estado: "EN_CARTERA" };
      }
      if (c.estado === "ACREDITADO") {
        await conn.query(`UPDATE cheques SET estado = 'DEPOSITADO' WHERE id = ?`, [id]);
        return { id, estado: "DEPOSITADO" };
      }
      if (c.estado === "ENDOSADO") {
        const { moverCuenta } = require("./proveedores.service");
        await moverCuenta(conn, {
          distribuidoraId,
          proveedorId: c.proveedor_id,
          tipo: "AJUSTE",
          monto: Number(c.monto),
          referencia: `Ch ${c.numero}`.slice(0, 80),
          observaciones: `Se anuló el endoso del ${nombreCheque(c)}`.slice(0, 255),
          userId,
        });
        await conn.query(
          `UPDATE cheques SET estado = 'EN_CARTERA', fecha_estado = NULL, proveedor_id = NULL, proveedor_movimiento_id = NULL WHERE id = ?`,
          [id],
        );
        return { id, estado: "EN_CARTERA" };
      }
      throw httpError(409, `${nombreCheque(c)} no tiene un paso para deshacer.`);
    });
  }

  /** Cheques de una cobranza (para el recibo). */
  async deMovimiento(distribuidoraId, movimientoId) {
    if (!(await existenTablas(["cheques"]))) return [];
    const [rows] = await pool.query(
      `SELECT es_echeq, banco, numero, fecha_pago, monto FROM cheques
       WHERE distribuidora_id = ? AND movimiento_id = ? ORDER BY id`,
      [distribuidoraId, movimientoId],
    );
    return rows.map((c) => enriquecer(c));
  }
}

module.exports = new ChequesService();
module.exports.chequeSchema = chequeSchema;
module.exports.guardarCheques = guardarCheques;
module.exports.controlarSuma = controlarSuma;
module.exports.exigirTabla = exigirTabla;
module.exports.DIAS_PARA_DEPOSITAR = DIAS_PARA_DEPOSITAR;
