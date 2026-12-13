-- 001: agrega el rol REPARTIDOR a users.role
-- Seguro: solo agrega un valor al final del ENUM; no modifica ni borra datos.
-- No es necesaria hasta que exista la gestión de usuarios (etapa 2):
-- el código ya soporta el rol, pero hoy no se pueden crear usuarios con él.
ALTER TABLE `users`
  MODIFY `role` ENUM('SUPERADMIN','ADMIN','PREVENTISTA','DEPOSITO','REPARTIDOR')
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL;
