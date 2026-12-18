const { z } = require("zod");
const pool = require("../config/db");
const depositosService = require("./depositos.service");
const { netoDebitadoPedido } = require("./cuentaCorrienteHelpers");

const registrarDevolucionSchema = z.object({
  motivo: z.string().trim().min(3, "Indicá el motivo de la devolución").max(200),
  items: z
    .array(
      z.object({
        producto_id: z.number().int().positive(),
        cantidad_devuelta: z.number().int().positive(),
      }),
    )
    .min(1, "Seleccioná al menos un producto para devolver"),
});

class DevolucionService {
  async procesarDevolucion(distribuidoraId, pedidoId, usuarioId, payload) {
    const data = registrarDevolucionSchema.parse(payload);
    const connection = await pool.getConnection();

    try {
      await connection.beginTransaction();

      const [pedRows] = await connection.query(
        `SELECT *
         FROM pedidos
         WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL
         FOR UPDATE`,
        [pedidoId, distribuidoraId],
      );

      if (pedRows.length === 0) {
        const err = new Error("Pedido no encontrado");
        err.statusCode = 404;
        throw err;
      }

      const pedido = pedRows[0];
      const depositoPedido = await depositosService.resolver(connection, distribuidoraId, pedido.deposito_id);
      if (["CANCELADO", "PENDIENTE_APROBACION"].includes(pedido.estado)) {
        const err = new Error(
          `No se puede registrar devolución en un pedido con estado ${pedido.estado}`,
        );
        err.statusCode = 400;
        throw err;
      }

      const [itemsPedido] = await connection.query(
        `SELECT id, producto_id, nombre_snapshot, cantidad, precio_unitario, subtotal
         FROM pedido_items
         WHERE pedido_id = ?
         FOR UPDATE`,
        [pedidoId],
      );

      const mapItems = new Map(itemsPedido.map((it) => [it.producto_id, it]));
      let montoAcreditado = 0;

      for (const devItem of data.items) {
        const orig = mapItems.get(devItem.producto_id);
        if (!orig) {
          const err = new Error(
            `El producto ID ${devItem.producto_id} no pertenece a este pedido`,
          );
          err.statusCode = 400;
          throw err;
        }
        if (devItem.cantidad_devuelta > orig.cantidad) {
          const err = new Error(
            `No podés devolver ${devItem.cantidad_devuelta} de "${orig.nombre_snapshot}" (pedido original: ${orig.cantidad})`,
          );
          err.statusCode = 400;
          throw err;
        }

        const nuevaCantidad = orig.cantidad - devItem.cantidad_devuelta;
        const nuevoSubtotal = Number(
          (Number(orig.precio_unitario) * nuevaCantidad).toFixed(2),
        );
        // Se acredita la diferencia de subtotales: si se devuelve todo, vuelve el renglón
        // completo aunque el precio unitario tenga redondeo (promos tipo 12x11)
        const importeItem = Number(orig.subtotal) - nuevoSubtotal;
        montoAcreditado += importeItem;
        orig.cantidad = nuevaCantidad;
        orig.subtotal = nuevoSubtotal;

        await connection.query(
          `UPDATE pedido_items SET cantidad = ?, subtotal = ? WHERE id = ?`,
          [nuevaCantidad, nuevoSubtotal, orig.id],
        );

        await connection.query(
          `UPDATE productos
           SET stock_actual = stock_actual + ?
           WHERE id = ? AND distribuidora_id = ?`,
          [devItem.cantidad_devuelta, devItem.producto_id, distribuidoraId],
        );
        // Lo devuelto vuelve al depósito del que salió el pedido (migración 011)
        await depositosService.mover(connection, distribuidoraId, devItem.producto_id, depositoPedido, devItem.cantidad_devuelta);
      }

      const nuevoTotalPedido = Math.max(
        0,
        Number((Number(pedido.total) - montoAcreditado).toFixed(2)),
      );
      const nuevoEstado = nuevoTotalPedido === 0 ? "CANCELADO" : pedido.estado;

      await connection.query(
        `UPDATE pedidos SET total = ?, estado = ? WHERE id = ? AND distribuidora_id = ?`,
        [nuevoTotalPedido, nuevoEstado, pedidoId, distribuidoraId],
      );

      montoAcreditado = Number(montoAcreditado.toFixed(2));
      let saldoResultante = null;

      // En cuenta corriente solo se acredita lo que el pedido efectivamente debitó
      const creditoCuenta =
        pedido.condicion_pago === "CUENTA_CORRIENTE" && pedido.cliente_comercio_id
          ? Math.min(
              montoAcreditado,
              await netoDebitadoPedido(connection, distribuidoraId, pedidoId),
            )
          : 0;

      if (creditoCuenta > 0) {
        const [cliRows] = await connection.query(
          `SELECT current_balance FROM clientes_comercios
           WHERE id = ? AND distribuidora_id = ? FOR UPDATE`,
          [pedido.cliente_comercio_id, distribuidoraId],
        );

        if (cliRows.length > 0) {
          const saldoAnterior = Number(cliRows[0].current_balance);
          const saldoPosterior = Number(
            (saldoAnterior - creditoCuenta).toFixed(2),
          );
          saldoResultante = saldoPosterior;

          await connection.query(
            `UPDATE clientes_comercios SET current_balance = ?
             WHERE id = ? AND distribuidora_id = ?`,
            [saldoPosterior, pedido.cliente_comercio_id, distribuidoraId],
          );

          await connection.query(
            `INSERT INTO cuenta_corriente_movimientos (
              distribuidora_id, cliente_comercio_id, pedido_id, registrado_por_user_id,
              tipo, monto, saldo_anterior, saldo_posterior, observaciones
            ) VALUES (?, ?, ?, ?, 'NOTA_CREDITO_DEVOLUCION', ?, ?, ?, ?)`,
            [
              distribuidoraId,
              pedido.cliente_comercio_id,
              pedidoId,
              usuarioId,
              creditoCuenta,
              saldoAnterior,
              saldoPosterior,
              `Devolución Pedido ${pedido.numero_pedido}: ${data.motivo}`.slice(
                0,
                255,
              ),
            ],
          );
        }
      }

      await connection.query(
        `INSERT INTO pedido_devoluciones
         (distribuidora_id, pedido_id, usuario_id, motivo, monto_acreditado)
         VALUES (?, ?, ?, ?, ?)`,
        [distribuidoraId, pedidoId, usuarioId, data.motivo, montoAcreditado],
      );

      await connection.commit();

      return {
        pedido_id: pedidoId,
        numero_pedido: pedido.numero_pedido,
        monto_acreditado: montoAcreditado,
        credito_cuenta_corriente: creditoCuenta,
        saldo_cuenta_corriente: saldoResultante,
        nuevo_total_pedido: nuevoTotalPedido,
        nuevo_estado: nuevoEstado,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = new DevolucionService();
