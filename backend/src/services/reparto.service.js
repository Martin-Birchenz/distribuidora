const { z } = require("zod");
const pool = require("../config/db");
const chequesModulo = require("./cheques.service");

const registrarCobroSchema = z.object({
  cliente_comercio_id: z.coerce.number().int().positive(),
  pedido_id: z.coerce.number().int().positive().optional().nullable(),
  monto: z.coerce.number().positive("El monto cobrado debe ser mayor a 0"),
  metodo_pago: z
    .enum(["EFECTIVO", "TRANSFERENCIA", "CHEQUE"])
    .default("EFECTIVO"),
  notas: z.string().trim().max(150).optional().nullable(),
  cheques: z.array(z.record(z.string(), z.any())).max(20).optional(),
});

const asignarCamionSchema = z.object({
  pedido_ids: z.array(z.coerce.number().int().positive()).min(1).max(500),
  camion_asignado: z.string().trim().min(2, "Indicá el camión o chofer").max(80),
});

const cerrarRendicionSchema = z.object({
  camion_asignado: z.string().min(1),
  fecha_reparto: z.string().optional(),
  efectivo_rendido: z.coerce.number().min(0),
  transferencia_rendida: z.coerce.number().min(0),
  cheques_rendidos: z.coerce.number().min(0),
  observaciones: z.string().max(255).optional().nullable(),
});

class RepartoService {
  async obtenerHojaDeRuta(distribuidoraId, fecha = null) {
    const filtroFecha = fecha ? "AND DATE(p.created_at) = ?" : "";
    const params = fecha ? [distribuidoraId, fecha] : [distribuidoraId];

    const [rows] = await pool.query(
      `SELECT p.id AS pedido_id,
              p.numero_pedido,
              p.estado,
              p.condicion_pago,
              p.total,
              p.notas,
              p.camion_asignado,
              p.created_at,
              p.cliente_comercio_id,
              COALESCE(c.nombre_fantasia, p.guest_nombre, 'Cliente Mostrador') AS comercio_nombre,
              COALESCE(c.direccion, p.guest_direccion, 'Sin dirección') AS direccion,
              COALESCE(c.telefono, p.guest_telefono, '') AS telefono,
              COALESCE(NULLIF(TRIM(c.zona_reparto), ''), 'General') AS zona_reparto,
              COALESCE(c.current_balance, 0) AS saldo_cuenta_corriente
       FROM pedidos p
       LEFT JOIN clientes_comercios c ON p.cliente_comercio_id = c.id
       WHERE p.distribuidora_id = ?
         AND p.deleted_at IS NULL
         AND p.estado IN ('CONFIRMADO', 'EN_PREPARACION', 'DESPACHADO')
         ${filtroFecha}
       ORDER BY p.id DESC`,
      params,
    );

    const zonasMap = new Map();

    for (const row of rows) {
      const camionLabel = row.camion_asignado
        ? ` [${row.camion_asignado}]`
        : "";
      const claveGrupo = `${row.zona_reparto || "General"}${camionLabel}`;

      if (!zonasMap.has(claveGrupo)) {
        zonasMap.set(claveGrupo, {
          zona: claveGrupo,
          zona_base: row.zona_reparto || "General",
          camion_asignado: row.camion_asignado || "Sin camión asignado",
          cantidad_paradas: 0,
          total_reparto_zona: 0,
          paradas: [],
        });
      }

      const parada = {
        ...row,
        total: Number(row.total || 0),
        saldo_cuenta_corriente: Number(row.saldo_cuenta_corriente || 0),
      };

      const grupo = zonasMap.get(claveGrupo);
      grupo.cantidad_paradas += 1;
      grupo.total_reparto_zona += parada.total;
      grupo.paradas.push(parada);
    }

    return Array.from(zonasMap.values()).sort((a, b) =>
      a.zona.localeCompare(b.zona),
    );
  }

  async asignarCamionLote(distribuidoraId, payload) {
    const data = asignarCamionSchema.parse(payload);
    const [res] = await pool.query(
      `UPDATE pedidos
       SET camion_asignado = ?
       WHERE distribuidora_id = ? AND id IN (?) AND deleted_at IS NULL
         AND estado NOT IN ('ENTREGADO', 'CANCELADO')`,
      [data.camion_asignado, distribuidoraId, data.pedido_ids],
    );
    return {
      actualizados: res.affectedRows,
      camion_asignado: data.camion_asignado,
    };
  }

  async registrarCobroEnCalle(distribuidoraId, usuarioId, payload) {
    const data = registrarCobroSchema.parse(payload);
    const cheques = data.cheques?.length ? data.cheques : null;
    if (cheques) {
      if (data.metodo_pago !== "CHEQUE") {
        const err = new Error("Los datos de cheques van solo con el medio de pago Cheque");
        err.statusCode = 400;
        throw err;
      }
      await chequesModulo.exigirTabla();
      chequesModulo.controlarSuma(cheques, data.monto);
    }
    const connection = await pool.getConnection();

    try {
      await connection.beginTransaction();

      const [cliRows] = await connection.query(
        `SELECT id, nombre_fantasia, current_balance
         FROM clientes_comercios
         WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL
         FOR UPDATE`,
        [data.cliente_comercio_id, distribuidoraId],
      );

      if (cliRows.length === 0) {
        const err = new Error("Comercio cliente no encontrado");
        err.statusCode = 404;
        throw err;
      }

      const comercio = cliRows[0];

      if (data.pedido_id) {
        const [pedRows] = await connection.query(
          `SELECT id, condicion_pago, cliente_comercio_id FROM pedidos
           WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL LIMIT 1`,
          [data.pedido_id, distribuidoraId],
        );
        const ped = pedRows[0];
        if (!ped || ped.cliente_comercio_id !== comercio.id) {
          const err = new Error("El pedido no corresponde a este comercio");
          err.statusCode = 400;
          throw err;
        }
        if (ped.condicion_pago !== "CUENTA_CORRIENTE") {
          const err = new Error(
            "Este pedido es de contado: el cobro se rinde en el cierre de caja del camión, no en la cuenta corriente.",
          );
          err.statusCode = 400;
          throw err;
        }
      }

      const saldoAnterior = Number(comercio.current_balance);
      const nuevoSaldo = Number((saldoAnterior - data.monto).toFixed(2));

      await connection.query(
        `UPDATE clientes_comercios SET current_balance = ? WHERE id = ? AND distribuidora_id = ?`,
        [nuevoSaldo, comercio.id, distribuidoraId],
      );

      const [movRes] = await connection.query(
        `INSERT INTO cuenta_corriente_movimientos (
          distribuidora_id, cliente_comercio_id, pedido_id, registrado_por_user_id,
          tipo, metodo_pago, monto, saldo_anterior, saldo_posterior, observaciones
        ) VALUES (?, ?, ?, ?, 'CREDITO_PAGO', ?, ?, ?, ?, ?)`,
        [
          distribuidoraId,
          comercio.id,
          data.pedido_id || null,
          usuarioId,
          data.metodo_pago,
          data.monto,
          saldoAnterior,
          nuevoSaldo,
          `Cobro en calle (${data.metodo_pago})${data.notas ? ` - ${data.notas}` : ""}`,
        ],
      );

      let chequeIds;
      if (cheques) {
        chequeIds = await chequesModulo.guardarCheques(connection, {
          distribuidoraId,
          clienteId: comercio.id,
          movimientoId: movRes.insertId,
          userId: usuarioId,
          cheques,
        });
      }

      await connection.commit();

      return {
        recibo_id: movRes.insertId,
        cheques: chequeIds,
        comercio_id: comercio.id,
        comercio_nombre: comercio.nombre_fantasia,
        monto_cobrado: data.monto,
        saldo_anterior: saldoAnterior,
        nuevo_saldo: nuevoSaldo,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async cerrarRendicionReparto(distribuidoraId, usuarioId, payload) {
    const data = cerrarRendicionSchema.parse(payload);
    const fecha = data.fecha_reparto || new Date().toISOString().slice(0, 10);

    // Calcular total esperado de pedidos entregados contra entrega o cobrados hoy para ese camión
    const [[esperadoRow]] = await pool.query(
      `SELECT COALESCE(SUM(total), 0) AS total_contado
       FROM pedidos
       WHERE distribuidora_id = ?
         AND deleted_at IS NULL
         AND estado = 'ENTREGADO'
         AND condicion_pago IN ('CONTADO_ENTREGA', 'TRANSFERENCIA')
         AND COALESCE(camion_asignado, 'Sin camión asignado') = ?
         AND DATE(updated_at) = ?`,
      [distribuidoraId, data.camion_asignado, fecha],
    );

    // Cobros de cuenta corriente hechos en la calle sobre pedidos de ese camión
    const [[cobrosRow]] = await pool.query(
      `SELECT COALESCE(SUM(m.monto), 0) AS total_cobros
       FROM cuenta_corriente_movimientos m
       INNER JOIN pedidos p ON p.id = m.pedido_id AND p.distribuidora_id = m.distribuidora_id
       WHERE m.distribuidora_id = ?
         AND m.tipo = 'CREDITO_PAGO'
         AND m.observaciones LIKE 'Cobro en calle%'
         AND COALESCE(p.camion_asignado, 'Sin camión asignado') = ?
         AND DATE(m.created_at) = ?`,
      [distribuidoraId, data.camion_asignado, fecha],
    );

    const totalContado = Number(esperadoRow.total_contado || 0);
    const totalCobrosCC = Number(cobrosRow.total_cobros || 0);
    const totalEsperado = Number((totalContado + totalCobrosCC).toFixed(2));
    const totalRendido =
      data.efectivo_rendido +
      data.transferencia_rendida +
      data.cheques_rendidos;
    const diferenciaCaja = Number((totalRendido - totalEsperado).toFixed(2));

    const [insertRes] = await pool.query(
      `INSERT INTO reparto_rendiciones
       (distribuidora_id, usuario_id, camion_asignado, fecha_reparto, total_esperado,
        efectivo_rendido, transferencia_rendida, cheques_rendidos, diferencia_caja, observaciones)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        distribuidoraId,
        usuarioId,
        data.camion_asignado,
        fecha,
        totalEsperado,
        data.efectivo_rendido,
        data.transferencia_rendida,
        data.cheques_rendidos,
        diferenciaCaja,
        data.observaciones || null,
      ],
    );

    return {
      rendicion_id: insertRes.insertId,
      camion_asignado: data.camion_asignado,
      fecha_reparto: fecha,
      total_esperado: totalEsperado,
      detalle_esperado: { pedidos_contado: totalContado, cobros_cuenta_corriente: totalCobrosCC },
      total_rendido: totalRendido,
      diferencia_caja: diferenciaCaja,
    };
  }
}

module.exports = new RepartoService();
