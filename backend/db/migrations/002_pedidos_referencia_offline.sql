-- 002: referencia única de pedidos tomados sin conexión (preventa offline)
-- Seguro: agrega una columna opcional (NULL) y un índice único. No modifica
-- ni borra datos. Los pedidos existentes quedan con client_ref = NULL, y
-- MySQL admite varios NULL en un índice único.
-- Para qué sirve: si el celular envía un pedido, se corta la señal antes de
-- recibir la respuesta y lo reintenta, el servidor reconoce la referencia y
-- no lo carga dos veces.
ALTER TABLE `pedidos`
  ADD COLUMN `client_ref` VARCHAR(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL AFTER `numero_pedido`,
  ADD UNIQUE KEY `uq_pedido_client_ref` (`distribuidora_id`, `client_ref`);
