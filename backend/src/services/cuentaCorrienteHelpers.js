/**
 * Saldo que un pedido todavía tiene cargado en la cuenta corriente:
 * débitos del pedido menos notas de crédito ya emitidas sobre él.
 *
 * Al cancelar o devolver solo se revierte este importe. Así un pedido que nunca
 * se debitó (por ejemplo, cargado directo en la base por un sistema externo)
 * no genera un crédito a favor del comercio.
 */
async function netoDebitadoPedido(connection, distribuidoraId, pedidoId) {
  const [[row]] = await connection.query(
    `SELECT
       COALESCE(SUM(CASE WHEN tipo = 'DEBITO_PEDIDO' THEN monto ELSE 0 END), 0) -
       COALESCE(SUM(CASE WHEN tipo = 'NOTA_CREDITO_DEVOLUCION' THEN monto ELSE 0 END), 0) AS neto
     FROM cuenta_corriente_movimientos
     WHERE distribuidora_id = ? AND pedido_id = ?`,
    [distribuidoraId, pedidoId],
  );
  return Math.max(0, Number(Number(row?.neto || 0).toFixed(2)));
}

module.exports = { netoDebitadoPedido };
