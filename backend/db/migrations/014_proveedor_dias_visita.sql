-- 014: días en que pasa cada proveedor (para el aviso "hoy pasa…").
--
-- No destructiva: agrega una columna opcional. Se puede correr más de una vez.
-- Necesita la migración 004 (proveedores).
SET @existe := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'proveedores' AND COLUMN_NAME = 'dias_visita');
SET @sql := IF(@existe = 0,
  'ALTER TABLE proveedores ADD COLUMN dias_visita VARCHAR(20) NULL COMMENT ''Días de la semana en que pasa: 1 lunes … 7 domingo, separados por coma''',
  'SELECT ''proveedores.dias_visita ya existe'' AS aviso');
PREPARE paso FROM @sql; EXECUTE paso; DEALLOCATE PREPARE paso;
