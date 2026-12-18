-- 019: costos en dólares.
--
-- productos.costo_usd: costo del artículo en dólares (vacío = se compra en pesos).
-- cotizaciones_dolar: cada cotización cargada; con ella se recalcula el costo en pesos y,
--   si se elige, los precios manteniendo el margen (con historial para deshacer, migración 004).
-- No destructiva: agrega una columna opcional y una tabla. Se puede correr más de una vez.

SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'productos' AND COLUMN_NAME = 'costo_usd');
SET @sql := IF(@existe = 0,
  'ALTER TABLE productos ADD COLUMN costo_usd DECIMAL(14,4) NULL COMMENT ''Costo en dólares; el costo en pesos sale de la cotización''',
  'SELECT ''productos.costo_usd ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

CREATE TABLE IF NOT EXISTS cotizaciones_dolar (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  valor DECIMAL(12,4) NOT NULL COMMENT 'Pesos por dólar',
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_cotiz_dist (distribuidora_id, created_at),
  CONSTRAINT fk_cotiz_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
