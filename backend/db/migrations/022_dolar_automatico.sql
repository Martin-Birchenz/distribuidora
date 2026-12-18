-- 022: seguir el dólar automáticamente.
--
-- Por distribuidora: qué cotización seguir (oficial, mayorista, blue, MEP), si mover los precios
-- con el mismo margen, el redondeo y desde qué variación actualizar. Una vez por día hábil
-- (después del mediodía) el sistema trae la cotización de dolarapi.com (gratis, sin clave) y,
-- si cambió lo suficiente, aplica igual que "Dólar" en Precios y promos: con historial para deshacer.
-- Necesita la migración 019. No destructiva: solo crea una tabla. Se puede correr más de una vez.

CREATE TABLE IF NOT EXISTS dolar_automatico (
  distribuidora_id INT UNSIGNED NOT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 0,
  casa ENUM('oficial','mayorista','blue','bolsa') NOT NULL DEFAULT 'oficial',
  mantener_margen TINYINT(1) NOT NULL DEFAULT 1,
  redondeo SMALLINT UNSIGNED NOT NULL DEFAULT 10,
  umbral_pct DECIMAL(5,2) NOT NULL DEFAULT 1.00 COMMENT 'Solo actualiza si el dólar se movió al menos este %',
  ultima_ejecucion DATE NULL,
  ultimo_resultado VARCHAR(200) NULL,
  ultimo_lote VARCHAR(40) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (distribuidora_id),
  CONSTRAINT fk_dolarauto_dist FOREIGN KEY (distribuidora_id) REFERENCES distribuidoras (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
