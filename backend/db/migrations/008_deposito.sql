-- 008: depósito. Vencimientos por lote, ajustes de stock con motivo (mermas y conteos)
-- y envases retornables (cajones, bidones) con el saldo de cada comercio.
--
-- No destructiva: solo crea tablas nuevas (CREATE TABLE IF NOT EXISTS). Se puede correr
-- más de una vez. Mientras no se aplique, el stock funciona como antes.

-- Lotes con fecha de vencimiento (lo que entró; lo que queda se calcula con el stock, el más viejo sale primero)
CREATE TABLE IF NOT EXISTS lotes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  codigo VARCHAR(40) NULL COMMENT 'Número de lote del fabricante (opcional)',
  vencimiento DATE NOT NULL,
  cantidad INT UNSIGNED NOT NULL COMMENT 'Unidades que entraron con este vencimiento',
  origen ENUM('COMPRA','MANUAL') NOT NULL DEFAULT 'MANUAL',
  compra_id INT UNSIGNED NULL,
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_lote_prod (distribuidora_id, producto_id, vencimiento),
  KEY idx_lote_venc (distribuidora_id, vencimiento),
  CONSTRAINT fk_lote_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_lote_prod FOREIGN KEY (producto_id) REFERENCES productos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cada ajuste de stock con su motivo y valor (mermas, roturas, conteos de inventario)
CREATE TABLE IF NOT EXISTS stock_ajustes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  cantidad INT NOT NULL COMMENT 'Negativo = baja',
  motivo ENUM('VENCIDO','ROTO','FALTANTE','CONSUMO_INTERNO','DEVOLUCION_PROVEEDOR','CONTEO','INGRESO','OTRO') NOT NULL,
  detalle VARCHAR(150) NULL,
  costo_unitario DECIMAL(12,2) NOT NULL DEFAULT 0,
  stock_anterior INT NOT NULL,
  stock_posterior INT NOT NULL,
  conteo VARCHAR(40) NULL COMMENT 'Conteo de inventario al que pertenece',
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_aj_fecha (distribuidora_id, created_at),
  KEY idx_aj_prod (distribuidora_id, producto_id),
  CONSTRAINT fk_aj_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tipos de envase retornable (cajón de cerveza, bidón de 20 l, pallet)
CREATE TABLE IF NOT EXISTS envases (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  nombre VARCHAR(80) NOT NULL,
  valor DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT 'Lo que vale reponerlo (referencia)',
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_envase_nombre (distribuidora_id, nombre),
  CONSTRAINT fk_env_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Qué envases lleva cada unidad de venta de un artículo
CREATE TABLE IF NOT EXISTS producto_envases (
  distribuidora_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  envase_id INT UNSIGNED NOT NULL,
  cantidad INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (producto_id, envase_id),
  KEY idx_pe_dist (distribuidora_id),
  CONSTRAINT fk_pe_prod FOREIGN KEY (producto_id) REFERENCES productos (id) ON DELETE CASCADE,
  CONSTRAINT fk_pe_env FOREIGN KEY (envase_id) REFERENCES envases (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Envases que se entregaron y devolvieron (el saldo de cada comercio es la suma)
CREATE TABLE IF NOT EXISTS envase_movimientos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  cliente_comercio_id INT UNSIGNED NOT NULL,
  envase_id INT UNSIGNED NOT NULL,
  tipo ENUM('ENTREGA','DEVOLUCION','AJUSTE') NOT NULL,
  cantidad INT NOT NULL COMMENT 'Positivo = el comercio debe más envases',
  pedido_id INT UNSIGNED NULL,
  detalle VARCHAR(150) NULL,
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_em_cli (distribuidora_id, cliente_comercio_id, envase_id),
  KEY idx_em_pedido (pedido_id),
  CONSTRAINT fk_em_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_em_env FOREIGN KEY (envase_id) REFERENCES envases (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
