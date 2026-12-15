-- 005: facturación electrónica con ARCA (WSFEv1).
--
-- No destructiva: crea dos tablas nuevas y agrega dos columnas con valor por defecto
-- (alícuota de IVA de cada artículo y condición frente al IVA de cada comercio).
-- No toca los datos existentes. Se puede correr más de una vez.
--
-- La tabla vieja `comprobantes_fiscales` (de la versión que generaba CAE inventados)
-- queda como está: las facturas reales se guardan en `facturas_arca`.

-- Datos fiscales de cada distribuidora (los carga el cliente, el ambiente lo define el SuperAdmin)
CREATE TABLE IF NOT EXISTS arca_config (
  distribuidora_id INT UNSIGNED NOT NULL,
  cuit VARCHAR(13) NULL,
  razon_social VARCHAR(180) NULL,
  domicilio_fiscal VARCHAR(255) NULL,
  condicion_iva ENUM('RESPONSABLE_INSCRIPTO','MONOTRIBUTO','EXENTO') NOT NULL DEFAULT 'RESPONSABLE_INSCRIPTO',
  ingresos_brutos VARCHAR(40) NULL,
  inicio_actividades DATE NULL,
  punto_venta SMALLINT UNSIGNED NULL,
  delegacion_confirmada TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'El cliente indica que delegó el servicio en ARCA',
  ambiente ENUM('HOMO','PROD') NOT NULL DEFAULT 'HOMO',
  habilitada TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Solo el SuperAdmin la habilita',
  actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (distribuidora_id),
  CONSTRAINT fk_arca_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Comprobantes autorizados por ARCA (facturas y notas de crédito)
CREATE TABLE IF NOT EXISTS facturas_arca (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  ambiente ENUM('HOMO','PROD') NOT NULL,
  pedido_id INT UNSIGNED NULL,
  asociada_id INT UNSIGNED NULL COMMENT 'Factura que anula una nota de crédito',
  cbte_tipo SMALLINT UNSIGNED NOT NULL COMMENT '1/6/11 factura A/B/C, 3/8/13 nota de crédito A/B/C',
  punto_venta SMALLINT UNSIGNED NOT NULL,
  numero INT UNSIGNED NOT NULL,
  fecha DATE NOT NULL,
  cliente_comercio_id INT UNSIGNED NULL,
  receptor_nombre VARCHAR(180) NULL,
  receptor_domicilio VARCHAR(255) NULL,
  receptor_doc_tipo SMALLINT UNSIGNED NOT NULL,
  receptor_doc_nro VARCHAR(20) NOT NULL,
  receptor_cond_iva SMALLINT UNSIGNED NOT NULL,
  neto DECIMAL(14,2) NOT NULL,
  iva DECIMAL(14,2) NOT NULL,
  total DECIMAL(14,2) NOT NULL,
  iva_detalle JSON NULL,
  items JSON NULL,
  cae VARCHAR(14) NOT NULL,
  cae_vencimiento DATE NOT NULL,
  observaciones VARCHAR(500) NULL,
  emitida_por INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_fa_numero (distribuidora_id, ambiente, punto_venta, cbte_tipo, numero),
  KEY idx_fa_pedido (distribuidora_id, pedido_id),
  KEY idx_fa_fecha (distribuidora_id, fecha),
  CONSTRAINT fk_fa_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Alícuota de IVA de cada artículo (21 por defecto, 10,5 para muchos alimentos)
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'productos' AND COLUMN_NAME = 'alicuota_iva');
SET @sql := IF(@existe = 0,
  'ALTER TABLE productos ADD COLUMN alicuota_iva DECIMAL(4,2) NOT NULL DEFAULT 21.00',
  'SELECT ''productos.alicuota_iva ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

-- Condición frente al IVA de cada comercio (decide factura A o B)
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'clientes_comercios' AND COLUMN_NAME = 'condicion_iva');
SET @sql := IF(@existe = 0,
  'ALTER TABLE clientes_comercios ADD COLUMN condicion_iva ENUM(''RESPONSABLE_INSCRIPTO'',''MONOTRIBUTO'',''EXENTO'',''CONSUMIDOR_FINAL'') NULL',
  'SELECT ''clientes_comercios.condicion_iva ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
