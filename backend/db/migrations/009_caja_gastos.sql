-- 009: caja diaria (apertura, arqueo y cierre), gastos, costo de cada renglón vendido
-- (para la rentabilidad) y código de barras de los artículos.
--
-- No destructiva: agrega columnas solo si no existen (con valor por defecto o vacías) y
-- crea tablas nuevas. Se puede correr más de una vez.
-- La tabla gastos se crea al final: si existe, el resto de la migración ya se aplicó.

-- Costo de cada renglón al momento de vender (los pedidos viejos quedan vacíos: se estima con el costo actual)
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pedido_items' AND COLUMN_NAME = 'costo_unitario');
SET @sql := IF(@existe = 0,
  'ALTER TABLE pedido_items ADD COLUMN costo_unitario DECIMAL(12,2) NULL',
  'SELECT ''pedido_items.costo_unitario ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

-- Código de barras (EAN) de cada artículo
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'productos' AND COLUMN_NAME = 'codigo_barras');
SET @sql := IF(@existe = 0,
  'ALTER TABLE productos ADD COLUMN codigo_barras VARCHAR(32) NULL, ADD KEY idx_prod_barras (distribuidora_id, codigo_barras)',
  'SELECT ''productos.codigo_barras ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;

-- Cada caja: se abre con un saldo inicial y se cierra contando la plata
CREATE TABLE IF NOT EXISTS caja_sesiones (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  estado ENUM('ABIERTA','CERRADA') NOT NULL DEFAULT 'ABIERTA',
  saldo_inicial DECIMAL(14,2) NOT NULL DEFAULT 0,
  abierta_por INT UNSIGNED NULL,
  abierta_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  esperado DECIMAL(14,2) NULL,
  contado DECIMAL(14,2) NULL,
  diferencia DECIMAL(14,2) NULL,
  cerrada_por INT UNSIGNED NULL,
  cerrada_at TIMESTAMP NULL DEFAULT NULL,
  observaciones VARCHAR(255) NULL,
  PRIMARY KEY (id),
  KEY idx_caja_estado (distribuidora_id, estado, abierta_at),
  CONSTRAINT fk_caja_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Movimientos de efectivo cargados a mano (aportes, retiros, depósitos en el banco)
CREATE TABLE IF NOT EXISTS caja_movimientos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  sesion_id INT UNSIGNED NOT NULL,
  tipo ENUM('APORTE','RETIRO','DEPOSITO_BANCO','OTRO_INGRESO','OTRO_EGRESO') NOT NULL,
  monto DECIMAL(14,2) NOT NULL COMMENT 'Siempre positivo; el tipo dice si entra o sale',
  descripcion VARCHAR(150) NULL,
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_cajamov_sesion (sesion_id),
  CONSTRAINT fk_cajamov_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_cajamov_ses FOREIGN KEY (sesion_id) REFERENCES caja_sesiones (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Gastos del negocio (combustible, sueldos, alquiler, servicios...)
CREATE TABLE IF NOT EXISTS gastos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  fecha DATE NOT NULL,
  categoria VARCHAR(40) NOT NULL,
  descripcion VARCHAR(150) NULL,
  monto DECIMAL(14,2) NOT NULL,
  medio_pago ENUM('EFECTIVO','TRANSFERENCIA','TARJETA','CHEQUE','DEBITO_AUTOMATICO') NOT NULL DEFAULT 'EFECTIVO',
  camion VARCHAR(80) NULL COMMENT 'Para gastos de un vehículo (combustible, service)',
  comprobante VARCHAR(60) NULL,
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_gasto_fecha (distribuidora_id, fecha),
  CONSTRAINT fk_gasto_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
