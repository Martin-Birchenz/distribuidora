-- 012: orden de reparto. Ubicación de cada comercio (la toma el celular en el lugar),
-- recorrido habitual, orden de las paradas de cada pedido y punto de salida del reparto.
--
-- No destructiva: agrega columnas vacías (solo si no existen) y una tabla nueva.
-- Se puede correr más de una vez. La tabla reparto_base va al final: si existe, ya se aplicó todo.

SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clientes_comercios' AND COLUMN_NAME = 'lat');
SET @sql := IF(@existe = 0,
  'ALTER TABLE clientes_comercios ADD COLUMN lat DECIMAL(10,7) NULL, ADD COLUMN lng DECIMAL(10,7) NULL, ADD COLUMN orden_ruta INT NULL',
  'SELECT ''clientes_comercios.lat ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pedidos' AND COLUMN_NAME = 'orden_reparto');
SET @sql := IF(@existe = 0,
  'ALTER TABLE pedidos ADD COLUMN orden_reparto INT NULL',
  'SELECT ''pedidos.orden_reparto ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

-- Desde dónde sale el reparto (el depósito)
CREATE TABLE IF NOT EXISTS reparto_base (
  distribuidora_id INT UNSIGNED NOT NULL,
  lat DECIMAL(10,7) NOT NULL,
  lng DECIMAL(10,7) NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (distribuidora_id),
  CONSTRAINT fk_rbase_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
