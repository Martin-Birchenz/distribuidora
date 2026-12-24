-- 024: cobros con el Mercado Pago de cada distribuidora.
--
-- distribuidora_mercadopago: la cuenta conectada. Los accesos se guardan cifrados.
-- cobros_mp: cada link de pago generado para un comercio. Al acreditarse, el pago queda en
--   cuenta_corriente_movimientos con referencia "MP #<operación>".
-- No destructiva: solo crea tablas. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS distribuidora_mercadopago (
  distribuidora_id INT UNSIGNED NOT NULL,
  mp_user_id VARCHAR(40) NOT NULL,
  acceso TEXT NOT NULL,
  renovacion TEXT NOT NULL,
  vence DATETIME NOT NULL COMMENT 'UTC',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (distribuidora_id),
  CONSTRAINT fk_mp_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cobros_mp (
  referencia VARCHAR(80) NOT NULL,
  distribuidora_id INT UNSIGNED NOT NULL,
  cliente_comercio_id INT UNSIGNED NOT NULL,
  monto DECIMAL(14,2) NOT NULL,
  estado ENUM('PENDIENTE','ACREDITADO','VENCIDO') NOT NULL DEFAULT 'PENDIENTE',
  preferencia VARCHAR(80) NOT NULL,
  url VARCHAR(500) NOT NULL,
  vence DATETIME NOT NULL COMMENT 'UTC',
  creado_por INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (referencia),
  KEY idx_cobros_mp_comercio (distribuidora_id, cliente_comercio_id, created_at),
  CONSTRAINT fk_cobromp_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
