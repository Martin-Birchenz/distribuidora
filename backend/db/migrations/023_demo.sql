-- 023: datos de demostración. Marca qué distribuidoras se llenaron con datos de ejemplo
-- (desde la consola SuperAdmin), para poder borrarlos después. Solo esas se pueden borrar.
-- No destructiva: solo crea una tabla. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS demo_cargas (
  distribuidora_id INT UNSIGNED NOT NULL,
  estado ENUM('CARGANDO','LISTA','ERROR') NOT NULL DEFAULT 'CARGANDO',
  detalle VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  terminado_at TIMESTAMP NULL,
  PRIMARY KEY (distribuidora_id),
  CONSTRAINT fk_demo_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
