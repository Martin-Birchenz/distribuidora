const pool = require("../config/db");
const { enAR } = require("../utils/fechas");

class DashboardService {
  async obtenerResumenEjecutivo(distribuidoraId) {
    // 1. Ventas del día y del mes
    const [[ventasStats]] = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN DATE(${enAR("created_at")}) = DATE(${enAR("NOW()")}) AND estado != 'PENDIENTE_APROBACION' THEN total ELSE 0 END), 0) AS ventas_hoy,
         COUNT(CASE WHEN DATE(${enAR("created_at")}) = DATE(${enAR("NOW()")}) THEN 1 END) AS pedidos_hoy,
         COALESCE(SUM(CASE WHEN DATE_FORMAT(${enAR("created_at")}, '%Y-%m') = DATE_FORMAT(${enAR("NOW()")}, '%Y-%m') AND estado != 'PENDIENTE_APROBACION' THEN total ELSE 0 END), 0) AS ventas_mes,
         COUNT(CASE WHEN estado = 'PENDIENTE_APROBACION' THEN 1 END) AS pendientes_aprobacion
       FROM pedidos
       WHERE distribuidora_id = ? AND deleted_at IS NULL AND estado != 'CANCELADO'`,
      [distribuidoraId],
    );

    // 2. Dinero total en la calle (current_balance) + Comercios excedidos
    const [[carteraStats]] = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN current_balance > 0 THEN current_balance ELSE 0 END), 0) AS total_en_calle,
         COUNT(CASE WHEN current_balance > credit_limit AND credit_limit > 0 THEN 1 END) AS comercios_excedidos
       FROM clientes_comercios
       WHERE distribuidora_id = ? AND deleted_at IS NULL`,
      [distribuidoraId],
    );

    // 3. Top 5 Deudores
    const [topDeudores] = await pool.query(
      `SELECT id,
              nombre_fantasia,
              zona_reparto,
              current_balance AS saldo_actual,
              credit_limit
       FROM clientes_comercios
       WHERE distribuidora_id = ? AND deleted_at IS NULL AND current_balance > 0
       ORDER BY current_balance DESC
       LIMIT 5`,
      [distribuidoraId],
    );

    // 4. Productos en o por debajo de su stock mínimo configurado
    const [stockCritico] = await pool.query(
      `SELECT id, sku, nombre, unidad_venta, stock_actual, stock_minimo
       FROM productos
       WHERE distribuidora_id = ? AND is_active = 1 AND deleted_at IS NULL
         AND stock_actual <= stock_minimo
       ORDER BY stock_actual ASC
       LIMIT 8`,
      [distribuidoraId],
    );

    // 5. Últimos movimientos auditados
    const [ultimosLogs] = await pool.query(
      `SELECT a.id, a.accion, a.entidad, a.detalle, a.created_at, u.full_name AS usuario_nombre
       FROM audit_logs a
       LEFT JOIN users u ON a.usuario_id = u.id
       WHERE a.distribuidora_id = ?
       ORDER BY a.created_at DESC
       LIMIT 10`,
      [distribuidoraId],
    );

    return {
      kpis: {
        ventas_hoy: Number(ventasStats.ventas_hoy),
        pedidos_hoy: Number(ventasStats.pedidos_hoy),
        ventas_mes: Number(ventasStats.ventas_mes),
        pendientes_aprobacion: Number(ventasStats.pendientes_aprobacion),
        total_en_calle: Number(carteraStats.total_en_calle),
        comercios_excedidos: Number(carteraStats.comercios_excedidos),
      },
      top_deudores: topDeudores,
      stock_critico: stockCritico,
      ultimos_logs: ultimosLogs,
    };
  }
}

module.exports = new DashboardService();
