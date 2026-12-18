-- 016: presupuestos (cotizaciones) que se pueden pasar a pedido.
--
-- No destructiva: solo crea tablas nuevas. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS presupuestos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  numero INT UNSIGNED NOT NULL COMMENT 'Correlativo por distribuidora: PR-000001',
  cliente_comercio_id INT UNSIGNED NULL COMMENT 'Vacío: cliente que todavía no está cargado',
  cliente_nombre VARCHAR(150) NULL,
  cliente_telefono VARCHAR(40) NULL,
  referencia VARCHAR(120) NULL COMMENT 'Obra, sucursal o lo que sirva para identificarlo',
  lista_precio ENUM('MINORISTA','MAYORISTA','ESPECIAL') NOT NULL DEFAULT 'MAYORISTA',
  fecha DATE NOT NULL,
  validez_dias SMALLINT UNSIGNED NOT NULL DEFAULT 7,
  vence_el DATE NOT NULL,
  estado ENUM('ABIERTO','ACEPTADO','NO_ACEPTADO','ANULADO') NOT NULL DEFAULT 'ABIERTO',
  total DECIMAL(14,2) NOT NULL DEFAULT 0,
  observaciones VARCHAR(500) NULL,
  pedido_id INT UNSIGNED NULL COMMENT 'Pedido en el que se convirtió',
  creado_por INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_presup_numero (distribuidora_id, numero),
  KEY idx_presup_estado (distribuidora_id, estado, vence_el),
  KEY idx_presup_cliente (distribuidora_id, cliente_comercio_id),
  CONSTRAINT fk_presup_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS presupuesto_items (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  presupuesto_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  sku VARCHAR(60) NOT NULL,
  nombre VARCHAR(180) NOT NULL,
  unidad VARCHAR(40) NULL,
  cantidad INT UNSIGNED NOT NULL,
  precio_lista DECIMAL(14,2) NOT NULL COMMENT 'Precio de la lista ese día',
  descuento_pct DECIMAL(5,2) NOT NULL DEFAULT 0,
  precio_unitario DECIMAL(14,2) NOT NULL COMMENT 'Con promociones y descuento',
  subtotal DECIMAL(14,2) NOT NULL,
  promo_texto VARCHAR(120) NULL,
  PRIMARY KEY (id),
  KEY idx_presup_items (presupuesto_id),
  CONSTRAINT fk_presupi_presup FOREIGN KEY (presupuesto_id) REFERENCES presupuestos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
