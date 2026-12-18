-- 015: cobranza por WhatsApp.
--
-- mensaje_plantillas: textos de los mensajes que arma el sistema (por ahora el recordatorio de deuda),
--   editables por cada distribuidora. Sin fila, se usa el texto de fábrica.
-- cobranza_recordatorios: cada recordatorio enviado, para saber a quién se le avisó y cuándo.
--
-- No destructiva: solo crea tablas nuevas. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS mensaje_plantillas (
  distribuidora_id INT UNSIGNED NOT NULL,
  clave VARCHAR(40) NOT NULL,
  texto TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (distribuidora_id, clave),
  CONSTRAINT fk_plantilla_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cobranza_recordatorios (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  cliente_comercio_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED NULL,
  saldo DECIMAL(14,2) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_recordatorio (distribuidora_id, cliente_comercio_id, created_at),
  CONSTRAINT fk_record_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_record_cli FOREIGN KEY (cliente_comercio_id) REFERENCES clientes_comercios (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
