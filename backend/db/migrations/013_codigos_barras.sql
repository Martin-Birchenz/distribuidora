-- 013: más de un código de barras por artículo.
--
-- Para qué sirve: el mismo artículo suele tener el código de la unidad (EAN-13) y el de
-- la caja o el bulto (DUN-14). Cada código extra dice cuántas unidades de venta suma
-- al escanearlo (por ejemplo, la caja de 12 suma 12).
-- El código principal sigue en productos.codigo_barras (migración 009, necesaria antes).
--
-- No destructiva: solo crea una tabla nueva. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS producto_codigos (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  producto_id INT UNSIGNED NOT NULL,
  codigo VARCHAR(32) NOT NULL,
  cantidad INT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Unidades de venta que suma cada lectura',
  descripcion VARCHAR(40) NULL COMMENT 'Ej.: Caja x 12, Display, Unidad suelta',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_prodcod (distribuidora_id, codigo),
  KEY idx_prodcod_prod (producto_id),
  CONSTRAINT fk_prodcod_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_prodcod_prod FOREIGN KEY (producto_id) REFERENCES productos (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
