-- =====================================================================
-- Verificación de esquema (SOLO LECTURA: no modifica nada)
--
-- El repositorio no tiene el esquema de la base versionado. Este script
-- compara las columnas que usa el código contra la base real.
-- Ejecutarlo conectado a la base de producción (o a una copia):
--   mysql -h HOST -u USUARIO -p NOMBRE_BASE < backend/db/verificar_esquema.sql
-- =====================================================================

-- 1) Columnas que el código usa y NO existen en la base (debería devolver 0 filas)
SELECT e.tabla, e.columna
FROM (
  SELECT 'distribuidoras' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'razon_social' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'nombre_fantasia' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'cuit' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'slug' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'plan_type' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'has_web_portal' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'has_ai_addon' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'max_preventistas' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'is_active' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'created_at' AS columna
UNION ALL
  SELECT 'distribuidoras' AS tabla, 'deleted_at' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'logo_url' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'banner_url' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'primary_color' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'secondary_color' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'accent_color' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'bg_color' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'surface_color' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'text_color' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'whatsapp_pedidos' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'bank_alias' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'bank_cbu' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'bank_titular' AS columna
UNION ALL
  SELECT 'distribuidora_settings' AS tabla, 'min_order_web' AS columna
UNION ALL
  SELECT 'users' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'users' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'users' AS tabla, 'full_name' AS columna
UNION ALL
  SELECT 'users' AS tabla, 'email' AS columna
UNION ALL
  SELECT 'users' AS tabla, 'password_hash' AS columna
UNION ALL
  SELECT 'users' AS tabla, 'role' AS columna
UNION ALL
  SELECT 'users' AS tabla, 'is_active' AS columna
UNION ALL
  SELECT 'users' AS tabla, 'deleted_at' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'codigo_interno' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'nombre_fantasia' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'razon_social' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'cuit' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'telefono' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'direccion' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'zona_reparto' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'lista_precio_default' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'credit_limit' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'current_balance' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'web_access_enabled' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'web_pin_hash' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'is_active' AS columna
UNION ALL
  SELECT 'clientes_comercios' AS tabla, 'deleted_at' AS columna
UNION ALL
  SELECT 'categorias' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'categorias' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'categorias' AS tabla, 'nombre' AS columna
UNION ALL
  SELECT 'categorias' AS tabla, 'orden' AS columna
UNION ALL
  SELECT 'categorias' AS tabla, 'is_active' AS columna
UNION ALL
  SELECT 'categorias' AS tabla, 'deleted_at' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'categoria_id' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'sku' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'nombre' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'marca' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'unidad_venta' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'image_url' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'precio_minorista' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'precio_mayorista' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'precio_especial' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'costo_reposicion' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'stock_actual' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'stock_minimo' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'visible_en_web' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'is_active' AS columna
UNION ALL
  SELECT 'productos' AS tabla, 'deleted_at' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'numero_pedido' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'cliente_comercio_id' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'preventista_id' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'origen' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'lista_aplicada' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'estado' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'condicion_pago' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'guest_nombre' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'guest_telefono' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'guest_direccion' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'notas' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'fecha_entrega_estimada' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'total' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'camion_asignado' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'created_at' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'updated_at' AS columna
UNION ALL
  SELECT 'pedidos' AS tabla, 'deleted_at' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'pedido_id' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'producto_id' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'sku_snapshot' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'nombre_snapshot' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'unidad_snapshot' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'cantidad' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'precio_unitario' AS columna
UNION ALL
  SELECT 'pedido_items' AS tabla, 'subtotal' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'cliente_comercio_id' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'pedido_id' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'registrado_por_user_id' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'tipo' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'metodo_pago' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'monto' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'saldo_anterior' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'saldo_posterior' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'referencia_comprobante' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'observaciones' AS columna
UNION ALL
  SELECT 'cuenta_corriente_movimientos' AS tabla, 'created_at' AS columna
UNION ALL
  SELECT 'pedido_devoluciones' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'pedido_devoluciones' AS tabla, 'pedido_id' AS columna
UNION ALL
  SELECT 'pedido_devoluciones' AS tabla, 'usuario_id' AS columna
UNION ALL
  SELECT 'pedido_devoluciones' AS tabla, 'motivo' AS columna
UNION ALL
  SELECT 'pedido_devoluciones' AS tabla, 'monto_acreditado' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'usuario_id' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'camion_asignado' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'fecha_reparto' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'total_esperado' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'efectivo_rendido' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'transferencia_rendida' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'cheques_rendidos' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'diferencia_caja' AS columna
UNION ALL
  SELECT 'reparto_rendiciones' AS tabla, 'observaciones' AS columna
UNION ALL
  SELECT 'audit_logs' AS tabla, 'id' AS columna
UNION ALL
  SELECT 'audit_logs' AS tabla, 'distribuidora_id' AS columna
UNION ALL
  SELECT 'audit_logs' AS tabla, 'usuario_id' AS columna
UNION ALL
  SELECT 'audit_logs' AS tabla, 'accion' AS columna
UNION ALL
  SELECT 'audit_logs' AS tabla, 'entidad' AS columna
UNION ALL
  SELECT 'audit_logs' AS tabla, 'entidad_id' AS columna
UNION ALL
  SELECT 'audit_logs' AS tabla, 'detalle' AS columna
UNION ALL
  SELECT 'audit_logs' AS tabla, 'created_at' AS columna
) AS e
LEFT JOIN information_schema.columns c
  ON c.table_schema = DATABASE()
 -- CONVERT/COLLATE explícitos: evitan "Illegal mix of collations" con information_schema
 AND CONVERT(c.table_name USING utf8mb4) COLLATE utf8mb4_general_ci = CONVERT(e.tabla USING utf8mb4) COLLATE utf8mb4_general_ci
 AND CONVERT(c.column_name USING utf8mb4) COLLATE utf8mb4_general_ci = CONVERT(e.columna USING utf8mb4) COLLATE utf8mb4_general_ci
WHERE c.column_name IS NULL
ORDER BY e.tabla, e.columna;

-- 1b) Opcional (migrations/002): pedidos.client_ref evita duplicados de la preventa sin conexión
SELECT COUNT(*) AS tiene_client_ref FROM information_schema.columns
WHERE table_schema = DATABASE() AND table_name = 'pedidos' AND column_name = 'client_ref';

-- 2) Valores permitidos en columnas ENUM que el código escribe.
--    Revisar que incluyan:
--    cuenta_corriente_movimientos.tipo: DEBITO_PEDIDO, CREDITO_PAGO, NOTA_CREDITO_DEVOLUCION, AJUSTE_MANUAL
--    cuenta_corriente_movimientos.metodo_pago: EFECTIVO, TRANSFERENCIA, CHEQUE, OTRO
--    pedidos.estado: PENDIENTE_APROBACION, CONFIRMADO, EN_PREPARACION, DESPACHADO, ENTREGADO, CANCELADO
--    pedidos.origen: CALLE_APP, ADMIN_MANUAL, WEB_B2B, WEB_MINORISTA
--    users.role: SUPERADMIN, ADMIN, DEPOSITO, PREVENTISTA (REPARTIDOR llega con migrations/001)
SELECT table_name AS tabla, column_name AS columna, column_type AS tipo
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND data_type = 'enum'
ORDER BY table_name, column_name;

-- 3) Comprobantes generados por la facturación ARCA simulada (CAE inventado).
--    Si devuelve filas, esos comprobantes NO tienen validez fiscal y deben revisarse
--    con el contador de cada distribuidora. (Puede fallar si la tabla no existe.)
SELECT distribuidora_id, COUNT(*) AS comprobantes_sin_validez, MIN(created_at) AS desde, MAX(created_at) AS hasta
FROM comprobantes_fiscales
WHERE estado = 'AUTORIZADO'
GROUP BY distribuidora_id;

-- 4) Pedidos en cuenta corriente que nunca debitaron la cuenta del comercio
--    (por ejemplo, cargados directo en la base por el bot de WhatsApp externo).
SELECT p.id, p.numero_pedido, p.estado, p.origen, p.total, c.nombre_fantasia
FROM pedidos p
JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
WHERE p.condicion_pago = 'CUENTA_CORRIENTE'
  AND p.estado NOT IN ('PENDIENTE_APROBACION')
  AND p.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM cuenta_corriente_movimientos m
    WHERE m.pedido_id = p.id AND m.tipo = 'DEBITO_PEDIDO'
  );

-- 5) Comercios cuyo saldo no coincide con el último movimiento registrado
SELECT c.id, c.nombre_fantasia, c.current_balance,
       (SELECT m.saldo_posterior FROM cuenta_corriente_movimientos m
        WHERE m.cliente_comercio_id = c.id ORDER BY m.id DESC LIMIT 1) AS saldo_ultimo_movimiento
FROM clientes_comercios c
WHERE c.deleted_at IS NULL
HAVING saldo_ultimo_movimiento IS NOT NULL AND saldo_ultimo_movimiento <> current_balance;
