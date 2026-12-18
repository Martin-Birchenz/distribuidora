-- 011: varios depósitos (o sucursales) con stock separado y traspasos entre ellos.
--
-- No destructiva: agrega columnas vacías (solo si no existen) y crea tablas nuevas.
-- Se puede correr más de una vez. El stock total de cada artículo sigue siendo
-- productos.stock_actual; el depósito principal tiene lo que no está en los otros.
-- La tabla traspasos se crea al final: si existe, el resto ya se aplicó.

-- De qué depósito sale cada pedido (vacío = principal)
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pedidos' AND COLUMN_NAME = 'deposito_id');
SET @sql := IF(@existe = 0,
  'ALTER TABLE pedidos ADD COLUMN deposito_id INT UNSIGNED NULL',
  'SELECT ''pedidos.deposito_id ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

-- A qué depósito entra cada compra (solo si está la migración 004)
SET @tabla := (SELECT COUNT(*) FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'compras');
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'compras' AND COLUMN_NAME = 'deposito_id');
SET @sql := IF(@tabla = 1 AND @existe = 0,
  'ALTER TABLE compras ADD COLUMN deposito_id INT UNSIGNED NULL',
  'SELECT ''compras.deposito_id ya existe o no hay compras'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

CREATE TABLE IF NOT EXISTS depositos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  nombre VARCHAR(80) NOT NULL,
  direccion VARCHAR(160) NULL,
  es_principal TINYINT(1) NOT NULL DEFAULT 0,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_deposito_nombre (distribuidora_id, nombre),
  CONSTRAINT fk_depo_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Stock de los depósitos que no son el principal
CREATE TABLE IF NOT EXISTS stock_deposito (
  distribuidora_id INT UNSIGNED NOT NULL,
  deposito_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  cantidad INT NOT NULL DEFAULT 0,
  PRIMARY KEY (deposito_id, producto_id),
  KEY idx_sd_prod (distribuidora_id, producto_id),
  CONSTRAINT fk_sd_depo FOREIGN KEY (deposito_id) REFERENCES depositos (id) ON DELETE CASCADE,
  CONSTRAINT fk_sd_prod FOREIGN KEY (producto_id) REFERENCES productos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS traspaso_items (
  traspaso_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  cantidad INT UNSIGNED NOT NULL,
  PRIMARY KEY (traspaso_id, producto_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS traspasos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  origen_id INT UNSIGNED NOT NULL,
  destino_id INT UNSIGNED NOT NULL,
  nota VARCHAR(150) NULL,
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_trasp (distribuidora_id, created_at),
  CONSTRAINT fk_trasp_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
