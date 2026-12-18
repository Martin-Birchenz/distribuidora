-- 020: papelera. Lo que se elimina (artículos, comercios, proveedores, gastos y promociones)
-- queda acá y se puede restaurar.
--
-- Artículos, comercios y proveedores ya se borraban "lógicamente" (deleted_at): la fila sigue
-- en su tabla y la papelera la apunta. Gastos y promociones se borran de su tabla: la papelera
-- guarda una copia para volver a cargarlos.
-- No destructiva: solo crea una tabla. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS papelera (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  tipo ENUM('PRODUCTO','COMERCIO','PROVEEDOR','GASTO','PROMOCION') NOT NULL,
  ref_id INT UNSIGNED NULL,
  nombre VARCHAR(160) NOT NULL,
  datos JSON NULL COMMENT 'Copia de lo borrado (gastos y promociones)',
  borrado_por INT UNSIGNED NULL,
  borrado_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  restaurado_por INT UNSIGNED NULL,
  restaurado_at TIMESTAMP NULL,
  PRIMARY KEY (id),
  KEY idx_papelera (distribuidora_id, restaurado_at, borrado_at),
  CONSTRAINT fk_papelera_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
