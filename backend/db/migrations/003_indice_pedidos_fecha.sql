-- 003: índice para listar pedidos por fecha (pantalla Pedidos con "Todos" y filtros por fecha).
-- Opcional y no destructiva: solo agrega un índice, no modifica datos.
-- En tablas chicas tarda segundos; MySQL 8 lo crea sin bloquear escrituras (ALGORITHM=INPLACE).

ALTER TABLE pedidos
  ADD INDEX idx_pedidos_tenant_fecha (distribuidora_id, created_at),
  ALGORITHM=INPLACE, LOCK=NONE;
