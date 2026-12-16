-- 007: promociones (descuentos por cantidad, escalas, lleva X paga Y) y bonificación por comercio.
--
-- No destructiva: agrega columnas con valor por defecto (solo si no existen) y una tabla nueva.
-- Se puede correr más de una vez. Mientras no se aplique, los pedidos se calculan como antes.
-- La tabla promociones se crea al final: si existe, el resto de la migración ya se aplicó.

-- Precio de lista y promo aplicada en cada renglón del pedido (el precio_unitario es el final)
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pedido_items' AND COLUMN_NAME = 'precio_lista');
SET @sql := IF(@existe = 0,
  'ALTER TABLE pedido_items ADD COLUMN precio_lista DECIMAL(12,2) NULL, ADD COLUMN promo_texto VARCHAR(120) NULL',
  'SELECT ''pedido_items.precio_lista ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

-- Bonificación general de cada comercio (porcentaje)
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clientes_comercios' AND COLUMN_NAME = 'bonificacion_pct');
SET @sql := IF(@existe = 0,
  'ALTER TABLE clientes_comercios ADD COLUMN bonificacion_pct DECIMAL(5,2) NOT NULL DEFAULT 0',
  'SELECT ''clientes_comercios.bonificacion_pct ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

CREATE TABLE IF NOT EXISTS promociones (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  nombre VARCHAR(80) NULL COMMENT 'Opcional: si no, se arma solo (10% desde 12 u.)',
  tipo ENUM('DESCUENTO','LLEVA_PAGA') NOT NULL,
  alcance ENUM('TODOS','CATEGORIA','MARCA','PRODUCTO') NOT NULL,
  producto_id INT UNSIGNED NULL,
  categoria_id INT UNSIGNED NULL,
  marca VARCHAR(100) NULL,
  listas VARCHAR(60) NULL COMMENT 'MINORISTA,MAYORISTA,ESPECIAL o vacío = todas',
  porcentaje DECIMAL(5,2) NULL,
  cantidad_minima INT UNSIGNED NOT NULL DEFAULT 1,
  lleva INT UNSIGNED NULL,
  paga INT UNSIGNED NULL,
  desde DATE NULL,
  hasta DATE NULL,
  activa TINYINT(1) NOT NULL DEFAULT 1,
  creada_por INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_promo_vigentes (distribuidora_id, activa, desde, hasta),
  CONSTRAINT fk_promo_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
