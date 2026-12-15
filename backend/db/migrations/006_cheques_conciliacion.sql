-- 006: cartera de cheques (físicos y eCheq) y conciliación de transferencias con el extracto del banco.
--
-- No destructiva: solo crea tablas nuevas (CREATE TABLE IF NOT EXISTS). No toca datos
-- existentes. Se puede correr más de una vez. Mientras no se aplique, Cheques y
-- Conciliación avisan que falta esta migración y las cobranzas siguen como antes.

-- Cada cheque recibido de un comercio (o cargado a mano) y lo que pasó con él
CREATE TABLE IF NOT EXISTS cheques (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  cliente_comercio_id INT UNSIGNED NULL,
  movimiento_id INT UNSIGNED NULL COMMENT 'Cobranza de cuenta corriente que lo recibió',
  es_echeq TINYINT(1) NOT NULL DEFAULT 0,
  banco VARCHAR(80) NOT NULL,
  numero VARCHAR(40) NOT NULL,
  fecha_emision DATE NULL,
  fecha_pago DATE NOT NULL COMMENT 'Desde cuándo se puede depositar',
  monto DECIMAL(14,2) NOT NULL,
  librador VARCHAR(160) NULL,
  cuit_librador VARCHAR(13) NULL,
  estado ENUM('EN_CARTERA','DEPOSITADO','ACREDITADO','ENDOSADO','RECHAZADO') NOT NULL DEFAULT 'EN_CARTERA',
  fecha_estado DATE NULL,
  proveedor_id INT UNSIGNED NULL COMMENT 'A quién se endosó',
  proveedor_movimiento_id INT UNSIGNED NULL,
  rechazo_movimiento_id INT UNSIGNED NULL COMMENT 'Débito al comercio por el rechazo',
  motivo_rechazo VARCHAR(160) NULL,
  observaciones VARCHAR(255) NULL,
  registrado_por INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_cheq_estado (distribuidora_id, estado, fecha_pago),
  KEY idx_cheq_cliente (distribuidora_id, cliente_comercio_id),
  KEY idx_cheq_mov (movimiento_id),
  CONSTRAINT fk_cheq_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Créditos del extracto bancario importado (solo ingresos) y con qué cobranza se concilió
CREATE TABLE IF NOT EXISTS banco_movimientos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  fecha DATE NOT NULL,
  descripcion VARCHAR(255) NOT NULL,
  referencia VARCHAR(80) NULL,
  importe DECIMAL(14,2) NOT NULL,
  cuit_detectado VARCHAR(11) NULL,
  huella CHAR(40) NOT NULL COMMENT 'Evita importar dos veces la misma línea',
  estado ENUM('PENDIENTE','CONCILIADO','IGNORADO') NOT NULL DEFAULT 'PENDIENTE',
  movimiento_id INT UNSIGNED NULL COMMENT 'Cobranza de cuenta corriente conciliada',
  cliente_comercio_id INT UNSIGNED NULL,
  lote VARCHAR(40) NULL,
  conciliado_por INT UNSIGNED NULL,
  conciliado_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_banco_huella (distribuidora_id, huella),
  UNIQUE KEY uq_banco_mov (distribuidora_id, movimiento_id),
  KEY idx_banco_estado (distribuidora_id, estado, fecha),
  CONSTRAINT fk_banco_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
