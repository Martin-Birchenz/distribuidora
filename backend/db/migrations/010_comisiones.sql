-- 010: comisiones de vendedores.
--
-- No destructiva: solo crea tablas nuevas. Se puede correr más de una vez.

-- Cómo cobra comisión cada vendedor
CREATE TABLE IF NOT EXISTS comision_config (
  distribuidora_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED NOT NULL,
  base ENUM('VENTA','COBRANZA','MARGEN') NOT NULL DEFAULT 'VENTA'
    COMMENT 'VENTA: pedidos entregados; COBRANZA: lo que cobró; MARGEN: venta menos costo',
  porcentaje DECIMAL(5,2) NOT NULL DEFAULT 0,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (distribuidora_id, usuario_id),
  CONSTRAINT fk_comcfg_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cada liquidación hecha (queda fija aunque después cambien los pedidos o el porcentaje)
CREATE TABLE IF NOT EXISTS comision_liquidaciones (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  distribuidora_id INT UNSIGNED NOT NULL,
  usuario_id INT UNSIGNED NOT NULL,
  desde DATE NOT NULL,
  hasta DATE NOT NULL,
  base ENUM('VENTA','COBRANZA','MARGEN') NOT NULL,
  base_monto DECIMAL(14,2) NOT NULL,
  porcentaje DECIMAL(5,2) NOT NULL,
  comision DECIMAL(14,2) NOT NULL,
  gasto_id INT UNSIGNED NULL COMMENT 'Gasto cargado por la comisión (migración 009)',
  creado_por INT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_comliq (distribuidora_id, usuario_id, desde, hasta),
  CONSTRAINT fk_comliq_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
