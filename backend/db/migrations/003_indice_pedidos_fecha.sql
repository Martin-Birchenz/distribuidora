-- 003: índice para listar pedidos por fecha (pantalla Pedidos con "Todos" y filtros por fecha).
-- Opcional y no destructiva: solo agrega un índice, no modifica datos.
-- En tablas chicas tarda segundos; MySQL 8 lo crea sin bloquear escrituras (ALGORITHM=INPLACE).

-- Se puede correr más de una vez: si el índice ya existe, no hace nada.
SET @existe := (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pedidos' AND INDEX_NAME = 'idx_pedidos_tenant_fecha');
SET @sql := IF(@existe = 0,
  'ALTER TABLE pedidos ADD INDEX idx_pedidos_tenant_fecha (distribuidora_id, created_at), ALGORITHM=INPLACE, LOCK=NONE',
  'SELECT ''idx_pedidos_tenant_fecha ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
