-- 025: evita facturar dos veces si se corta la conexión con ARCA.
--
-- arca_intentos: el comprobante que se le está pidiendo a ARCA, guardado ANTES de pedirlo. Si la
--   respuesta no llega, la próxima emisión le pregunta a ARCA por ese número y lo recupera.
--   Hay uno por distribuidora como máximo, porque emiten de a una.
-- No destructiva: solo crea una tabla. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS arca_intentos (
  distribuidora_id INT UNSIGNED NOT NULL,
  emision JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (distribuidora_id),
  CONSTRAINT fk_intento_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
