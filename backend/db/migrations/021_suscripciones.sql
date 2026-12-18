-- 021: suscripción de cada distribuidora al sistema (lo que le cobra MB Software).
--
-- plataforma_config: precios de cada plan y módulo y datos para transferir (los edita el SuperAdmin).
-- suscripciones: una fila por distribuidora con su vencimiento. Sin fila, la distribuidora no
--   tiene control de vencimiento (como hasta ahora): nada cambia hasta que el SuperAdmin la cargue.
-- suscripcion_pagos: cada pago registrado (extiende el vencimiento).
-- suscripcion_avisos: los "ya transferí" que informa la distribuidora, para revisar.
-- No destructiva: solo crea tablas. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS plataforma_config (
  clave VARCHAR(40) NOT NULL,
  valor VARCHAR(255) NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (clave)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suscripciones (
  distribuidora_id INT UNSIGNED NOT NULL,
  vence_el DATE NOT NULL,
  en_prueba TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Período de prueba hasta vence_el',
  precio_especial DECIMAL(14,2) NULL COMMENT 'Precio congelado: reemplaza la suma del plan y los módulos',
  descuento_pct DECIMAL(5,2) NOT NULL DEFAULT 0,
  notas VARCHAR(255) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (distribuidora_id),
  CONSTRAINT fk_susc_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suscripcion_pagos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  monto DECIMAL(14,2) NOT NULL,
  medio ENUM('TRANSFERENCIA','EFECTIVO','MERCADO_PAGO','OTRO') NOT NULL DEFAULT 'TRANSFERENCIA',
  meses TINYINT UNSIGNED NOT NULL DEFAULT 1,
  cubre_desde DATE NOT NULL,
  cubre_hasta DATE NOT NULL,
  comprobante VARCHAR(80) NULL,
  registrado_por INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_susc_pagos (distribuidora_id, created_at),
  CONSTRAINT fk_suscpago_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS suscripcion_avisos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  monto DECIMAL(14,2) NOT NULL,
  fecha DATE NOT NULL,
  referencia VARCHAR(120) NULL COMMENT 'N.º de operación o comentario',
  usuario_id INT UNSIGNED NULL,
  estado ENUM('PENDIENTE','ACREDITADO','RECHAZADO') NOT NULL DEFAULT 'PENDIENTE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_susc_avisos (estado, created_at),
  CONSTRAINT fk_suscaviso_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
