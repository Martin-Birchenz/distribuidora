-- 017: permisos finos por usuario (excepciones a lo que trae cada rol).
--
-- Sin filas, cada usuario tiene los permisos de fábrica de su rol. El administrador
-- siempre tiene todos. No destructiva: solo crea una tabla. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS usuario_permisos (
  distribuidora_id INT UNSIGNED NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  clave VARCHAR(40) NOT NULL,
  valor VARCHAR(20) NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, clave),
  KEY idx_permisos_dist (distribuidora_id),
  CONSTRAINT fk_permisos_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE,
  CONSTRAINT fk_permisos_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
