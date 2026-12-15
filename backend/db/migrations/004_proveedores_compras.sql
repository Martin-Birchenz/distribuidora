-- 004: proveedores, listas de precios de proveedores, compras (órdenes y recepción),
-- cuenta corriente con proveedores, movimientos de stock e historial de cambios de precios.
--
-- No destructiva: solo crea tablas nuevas (CREATE TABLE IF NOT EXISTS). No toca datos
-- existentes. Se puede correr más de una vez. Mientras no se aplique, las pantallas de
-- Compras y Proveedores avisan que falta esta migración y el resto del sistema sigue igual.

CREATE TABLE IF NOT EXISTS proveedores (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  razon_social VARCHAR(180) NOT NULL,
  nombre_fantasia VARCHAR(180) NULL,
  cuit VARCHAR(20) NULL,
  condicion_iva VARCHAR(40) NULL,
  telefono VARCHAR(40) NULL,
  email VARCHAR(120) NULL,
  direccion VARCHAR(255) NULL,
  contacto VARCHAR(120) NULL,
  plazo_pago_dias SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  demora_entrega_dias SMALLINT UNSIGNED NOT NULL DEFAULT 7,
  notas VARCHAR(500) NULL,
  saldo DECIMAL(14,2) NOT NULL DEFAULT 0.00 COMMENT 'Lo que se le debe al proveedor',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at TIMESTAMP NULL DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_prov_tenant (distribuidora_id, is_active, deleted_at),
  CONSTRAINT fk_prov_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Lista de precios que manda cada proveedor (se importa desde Excel)
CREATE TABLE IF NOT EXISTS proveedor_lista_precios (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  proveedor_id INT UNSIGNED NOT NULL,
  codigo VARCHAR(80) NOT NULL,
  descripcion VARCHAR(255) NOT NULL,
  marca VARCHAR(100) NULL,
  presentacion VARCHAR(60) NULL,
  costo DECIMAL(14,2) NOT NULL,
  costo_anterior DECIMAL(14,2) NULL,
  iva_incluido_pct DECIMAL(5,2) NOT NULL DEFAULT 0.00 COMMENT 'IVA que ya trae el precio de la lista (0 = sin IVA)',
  actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lista_prov_codigo (proveedor_id, codigo),
  KEY idx_lista_tenant (distribuidora_id, proveedor_id),
  CONSTRAINT fk_lista_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_lista_prov FOREIGN KEY (proveedor_id) REFERENCES proveedores (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Qué artículo propio corresponde a qué renglón de la lista del proveedor.
-- factor: cuántas unidades del proveedor forman una unidad de venta propia
-- (ej.: el proveedor cotiza por unidad y uno vende el bulto x12 → factor 12).
CREATE TABLE IF NOT EXISTS producto_proveedor (
  producto_id INT UNSIGNED NOT NULL,
  proveedor_id INT UNSIGNED NOT NULL,
  distribuidora_id INT UNSIGNED NOT NULL,
  lista_item_id INT UNSIGNED NULL,
  factor DECIMAL(10,3) NOT NULL DEFAULT 1.000,
  es_principal TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (producto_id, proveedor_id),
  KEY idx_pp_prov (proveedor_id),
  KEY idx_pp_lista (lista_item_id),
  CONSTRAINT fk_pp_prod FOREIGN KEY (producto_id) REFERENCES productos (id) ON DELETE CASCADE,
  CONSTRAINT fk_pp_prov FOREIGN KEY (proveedor_id) REFERENCES proveedores (id) ON DELETE CASCADE,
  CONSTRAINT fk_pp_lista FOREIGN KEY (lista_item_id) REFERENCES proveedor_lista_precios (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Compras: orden de compra (PEDIDA), recibida (suma stock) o anulada
CREATE TABLE IF NOT EXISTS compras (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  proveedor_id INT UNSIGNED NOT NULL,
  numero VARCHAR(20) NOT NULL,
  estado ENUM('PEDIDA','RECIBIDA','ANULADA') NOT NULL DEFAULT 'PEDIDA',
  tipo_comprobante VARCHAR(20) NULL,
  numero_comprobante VARCHAR(40) NULL,
  fecha DATE NOT NULL,
  fecha_vencimiento DATE NULL,
  condicion ENUM('CONTADO','CUENTA_CORRIENTE') NOT NULL DEFAULT 'CUENTA_CORRIENTE',
  subtotal DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  iva DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  otros_impuestos DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  total DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  notas VARCHAR(500) NULL,
  registrado_por INT UNSIGNED NULL,
  recibida_en TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_compra_numero (distribuidora_id, numero),
  KEY idx_compra_prov (distribuidora_id, proveedor_id, fecha),
  KEY idx_compra_estado (distribuidora_id, estado),
  CONSTRAINT fk_compra_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_compra_prov FOREIGN KEY (proveedor_id) REFERENCES proveedores (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS compra_items (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  compra_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  descripcion VARCHAR(255) NOT NULL,
  cantidad INT NOT NULL,
  cantidad_recibida INT NOT NULL DEFAULT 0,
  costo_unitario DECIMAL(14,2) NOT NULL,
  subtotal DECIMAL(14,2) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_ci_compra (compra_id),
  KEY idx_ci_prod (producto_id),
  CONSTRAINT fk_ci_compra FOREIGN KEY (compra_id) REFERENCES compras (id) ON DELETE CASCADE,
  CONSTRAINT fk_ci_prod FOREIGN KEY (producto_id) REFERENCES productos (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cuenta corriente con proveedores (lo que se les debe)
CREATE TABLE IF NOT EXISTS proveedor_movimientos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  proveedor_id INT UNSIGNED NOT NULL,
  tipo ENUM('COMPRA','PAGO','NOTA_CREDITO','AJUSTE') NOT NULL,
  compra_id INT UNSIGNED NULL,
  monto DECIMAL(14,2) NOT NULL,
  saldo_anterior DECIMAL(14,2) NOT NULL,
  saldo_posterior DECIMAL(14,2) NOT NULL,
  metodo_pago VARCHAR(20) NULL,
  referencia VARCHAR(80) NULL,
  observaciones VARCHAR(255) NULL,
  registrado_por INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pm_prov (distribuidora_id, proveedor_id, created_at),
  CONSTRAINT fk_pm_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_pm_prov FOREIGN KEY (proveedor_id) REFERENCES proveedores (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Movimientos de stock con su origen (para saber por qué cambió el stock)
CREATE TABLE IF NOT EXISTS stock_movimientos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  tipo VARCHAR(30) NOT NULL COMMENT 'COMPRA, ANULACION_COMPRA, AJUSTE, ...',
  cantidad INT NOT NULL,
  stock_anterior INT NOT NULL,
  stock_posterior INT NOT NULL,
  referencia_tipo VARCHAR(30) NULL,
  referencia_id INT UNSIGNED NULL,
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sm_prod (distribuidora_id, producto_id, created_at),
  CONSTRAINT fk_sm_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_sm_prod FOREIGN KEY (producto_id) REFERENCES productos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Historial de cambios masivos de precios y costos (para poder deshacerlos)
CREATE TABLE IF NOT EXISTS precios_historial (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  lote VARCHAR(40) NOT NULL,
  motivo VARCHAR(160) NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  campo ENUM('costo_reposicion','precio_minorista','precio_mayorista','precio_especial') NOT NULL,
  anterior DECIMAL(14,2) NOT NULL,
  nuevo DECIMAL(14,2) NOT NULL,
  usuario_id INT UNSIGNED NULL,
  deshecho_en TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ph_lote (distribuidora_id, lote),
  KEY idx_ph_fecha (distribuidora_id, created_at),
  CONSTRAINT fk_ph_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_ph_prod FOREIGN KEY (producto_id) REFERENCES productos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
