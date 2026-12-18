-- 018: gastos fijos y vencimientos (alquiler, servicios, impuestos, contador, seguros…).
--
-- gastos_fijos: cada gasto que se repite, con su próximo vencimiento.
-- gasto_fijo_pagos: cada vencimiento pagado y el gasto que generó (en "gastos").
-- Necesita la migración 009 (gastos). No destructiva: solo crea tablas. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS gastos_fijos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  nombre VARCHAR(100) NOT NULL,
  categoria VARCHAR(40) NOT NULL,
  monto DECIMAL(14,2) NOT NULL COMMENT 'Importe habitual (se puede cambiar al pagar)',
  frecuencia_meses TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '1 mensual, 2 bimestral, 3 trimestral, 6 semestral, 12 anual',
  dia_vencimiento TINYINT UNSIGNED NOT NULL COMMENT 'Día del mes en que vence (si el mes es más corto, vence el último día)',
  proximo_vencimiento DATE NOT NULL,
  medio_pago ENUM('EFECTIVO','TRANSFERENCIA','TARJETA','CHEQUE','DEBITO_AUTOMATICO') NOT NULL DEFAULT 'TRANSFERENCIA',
  aviso_dias TINYINT UNSIGNED NOT NULL DEFAULT 3,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  notas VARCHAR(200) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_gfijo_venc (distribuidora_id, activo, proximo_vencimiento),
  CONSTRAINT fk_gfijo_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS gasto_fijo_pagos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  gasto_fijo_id INT UNSIGNED NOT NULL,
  vencimiento DATE NOT NULL COMMENT 'El vencimiento que se pagó',
  gasto_id INT UNSIGNED NULL,
  monto DECIMAL(14,2) NOT NULL,
  usuario_id INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_gfijo_venc (gasto_fijo_id, vencimiento),
  CONSTRAINT fk_gfpago_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_gfpago_fijo FOREIGN KEY (gasto_fijo_id) REFERENCES gastos_fijos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
