-- =====================================================================
-- GestorMayorista: esquema de base de datos (solo estructura, sin datos)
-- Fuente: respaldo de producción del 10/12/2026 (MySQL 8.4).
--
-- Para crear una base nueva de desarrollo:
--   mysql -u USUARIO -p NOMBRE_BASE < backend/db/schema.sql
--   y luego aplicar en orden los archivos de backend/db/migrations/
--
-- No incluye las tablas wa_mensajes, whatsapp_handoffs y whatsapp_tenants:
-- pertenecen al bot de WhatsApp multi-rubro externo que comparte esta base.
-- =====================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS `audit_logs`;
CREATE TABLE `audit_logs` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `usuario_id` int unsigned DEFAULT NULL,
  `accion` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entidad` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entidad_id` int unsigned DEFAULT NULL,
  `detalle` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_dist_fecha` (`distribuidora_id`,`created_at`),
  CONSTRAINT `fk_audit_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `categorias`;
CREATE TABLE `categorias` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `nombre` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `orden` int NOT NULL DEFAULT '0',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_cat_tenant` (`distribuidora_id`,`is_active`,`deleted_at`),
  CONSTRAINT `fk_cat_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `clientes_comercios`;
CREATE TABLE `clientes_comercios` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `codigo_interno` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `nombre_fantasia` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `razon_social` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `cuit` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `telefono` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `direccion` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `zona_reparto` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lista_precio_default` enum('MINORISTA','MAYORISTA','ESPECIAL') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'MAYORISTA',
  `credit_limit` decimal(14,2) NOT NULL DEFAULT '0.00',
  `current_balance` decimal(14,2) NOT NULL DEFAULT '0.00',
  `web_access_enabled` tinyint(1) NOT NULL DEFAULT '0',
  `web_pin_hash` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_clientes_tenant_busqueda` (`distribuidora_id`,`is_active`,`deleted_at`,`nombre_fantasia`),
  KEY `idx_clientes_zona` (`distribuidora_id`,`zona_reparto`),
  CONSTRAINT `fk_clientes_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `comprobantes_fiscales`;
CREATE TABLE `comprobantes_fiscales` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `pedido_id` int unsigned NOT NULL,
  `cliente_comercio_id` int unsigned DEFAULT NULL,
  `punto_venta` int unsigned NOT NULL DEFAULT '1',
  `tipo_comprobante` enum('FACTURA_A','FACTURA_B','NOTA_CREDITO_A','NOTA_CREDITO_B') COLLATE utf8mb4_unicode_ci NOT NULL,
  `numero_comprobante` bigint unsigned NOT NULL,
  `cuit_receptor` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `razon_social_receptor` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `importe_neto` decimal(14,2) NOT NULL,
  `importe_iva` decimal(14,2) NOT NULL,
  `importe_total` decimal(14,2) NOT NULL,
  `cae` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `cae_vencimiento` date NOT NULL,
  `estado` enum('AUTORIZADO','RECHAZADO') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'AUTORIZADO',
  `lote_uuid` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_cf_dist_pto_tipo_num` (`distribuidora_id`,`punto_venta`,`tipo_comprobante`,`numero_comprobante`),
  KEY `fk_cf_ped` (`pedido_id`),
  KEY `idx_cf_dist_ped` (`distribuidora_id`,`pedido_id`),
  CONSTRAINT `fk_cf_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cf_ped` FOREIGN KEY (`pedido_id`) REFERENCES `pedidos` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `cuenta_corriente_movimientos`;
CREATE TABLE `cuenta_corriente_movimientos` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `cliente_comercio_id` int unsigned NOT NULL,
  `pedido_id` int unsigned DEFAULT NULL,
  `registrado_por_user_id` int unsigned DEFAULT NULL,
  `tipo` enum('DEBITO_PEDIDO','CREDITO_PAGO','NOTA_CREDITO_DEVOLUCION','AJUSTE_MANUAL') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `metodo_pago` enum('EFECTIVO','TRANSFERENCIA','CHEQUE','OTRO') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `monto` decimal(14,2) NOT NULL,
  `saldo_anterior` decimal(14,2) NOT NULL,
  `saldo_posterior` decimal(14,2) NOT NULL,
  `referencia_comprobante` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `observaciones` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_cc_tenant_cliente` (`distribuidora_id`,`cliente_comercio_id`,`created_at`),
  KEY `fk_cc_cliente` (`cliente_comercio_id`),
  KEY `fk_cc_pedido` (`pedido_id`),
  KEY `fk_cc_user` (`registrado_por_user_id`),
  CONSTRAINT `fk_cc_cliente` FOREIGN KEY (`cliente_comercio_id`) REFERENCES `clientes_comercios` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_cc_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cc_pedido` FOREIGN KEY (`pedido_id`) REFERENCES `pedidos` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_cc_user` FOREIGN KEY (`registrado_por_user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `distribuidora_settings`;
CREATE TABLE `distribuidora_settings` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `logo_url` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `banner_url` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `primary_color` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#1E3A8A',
  `secondary_color` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#0F172A',
  `accent_color` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#F59E0B',
  `bg_color` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#F8FAFC',
  `surface_color` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#FFFFFF',
  `text_color` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '#0F172A',
  `whatsapp_pedidos` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bank_alias` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bank_cbu` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bank_titular` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `min_order_web` decimal(12,2) NOT NULL DEFAULT '0.00',
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_settings_dist` (`distribuidora_id`),
  CONSTRAINT `fk_settings_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `distribuidoras`;
CREATE TABLE `distribuidoras` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `razon_social` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `nombre_fantasia` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `cuit` varchar(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `slug` varchar(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `custom_domain` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `plan_type` enum('CORE','FULL') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CORE',
  `has_web_portal` tinyint(1) NOT NULL DEFAULT '0',
  `has_ai_addon` tinyint(1) NOT NULL DEFAULT '0',
  `max_preventistas` int unsigned NOT NULL DEFAULT '2',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_dist_slug` (`slug`),
  UNIQUE KEY `uq_dist_domain` (`custom_domain`),
  KEY `idx_dist_active` (`is_active`,`deleted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `pedido_devoluciones`;
CREATE TABLE `pedido_devoluciones` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `pedido_id` int unsigned NOT NULL,
  `usuario_id` int unsigned NOT NULL,
  `motivo` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `monto_acreditado` decimal(12,2) NOT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_dev_ped` (`pedido_id`),
  KEY `fk_dev_usr` (`usuario_id`),
  KEY `idx_dev_dist_ped` (`distribuidora_id`,`pedido_id`),
  CONSTRAINT `fk_dev_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_dev_ped` FOREIGN KEY (`pedido_id`) REFERENCES `pedidos` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_dev_usr` FOREIGN KEY (`usuario_id`) REFERENCES `users` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `pedido_items`;
CREATE TABLE `pedido_items` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `pedido_id` int unsigned NOT NULL,
  `producto_id` int unsigned NOT NULL,
  `sku_snapshot` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `nombre_snapshot` varchar(180) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `unidad_snapshot` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `cantidad` int unsigned NOT NULL,
  `precio_unitario` decimal(12,2) NOT NULL,
  `subtotal` decimal(14,2) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_items_pedido` (`pedido_id`),
  KEY `fk_items_prod` (`producto_id`),
  CONSTRAINT `fk_items_ped` FOREIGN KEY (`pedido_id`) REFERENCES `pedidos` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_items_prod` FOREIGN KEY (`producto_id`) REFERENCES `productos` (`id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `pedidos`;
CREATE TABLE `pedidos` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `numero_pedido` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `cliente_comercio_id` int unsigned DEFAULT NULL,
  `preventista_id` int unsigned DEFAULT NULL,
  `origen` enum('CALLE_APP','WEB_B2B','WEB_MINORISTA','ADMIN_MANUAL','WHATSAPP_IA') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `lista_aplicada` enum('MINORISTA','MAYORISTA','ESPECIAL') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `estado` enum('PENDIENTE_APROBACION','CONFIRMADO','EN_PREPARACION','DESPACHADO','ENTREGADO','CANCELADO') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CONFIRMADO',
  `condicion_pago` enum('CUENTA_CORRIENTE','CONTADO_ENTREGA','TRANSFERENCIA') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'CUENTA_CORRIENTE',
  `guest_nombre` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `guest_telefono` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `guest_direccion` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `notas` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
  `total` decimal(14,2) NOT NULL,
  `fecha_entrega_estimada` date DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` timestamp NULL DEFAULT NULL,
  `camion_asignado` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_pedido_numero` (`distribuidora_id`,`numero_pedido`),
  KEY `idx_pedidos_tenant_estado` (`distribuidora_id`,`estado`,`created_at`),
  KEY `idx_pedidos_cliente` (`distribuidora_id`,`cliente_comercio_id`),
  KEY `fk_ped_cliente` (`cliente_comercio_id`),
  KEY `fk_ped_user` (`preventista_id`),
  CONSTRAINT `fk_ped_cliente` FOREIGN KEY (`cliente_comercio_id`) REFERENCES `clientes_comercios` (`id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_ped_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ped_user` FOREIGN KEY (`preventista_id`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `productos`;
CREATE TABLE `productos` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `categoria_id` int unsigned DEFAULT NULL,
  `sku` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `nombre` varchar(180) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `marca` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `unidad_venta` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'Bulto',
  `image_url` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `precio_minorista` decimal(12,2) NOT NULL,
  `precio_mayorista` decimal(12,2) NOT NULL,
  `precio_especial` decimal(12,2) NOT NULL,
  `costo_reposicion` decimal(12,2) DEFAULT '0.00',
  `stock_actual` int NOT NULL DEFAULT '0',
  `stock_minimo` int NOT NULL DEFAULT '5',
  `visible_en_web` tinyint(1) NOT NULL DEFAULT '1',
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_prod_tenant_sku` (`distribuidora_id`,`sku`),
  KEY `idx_prod_tenant_catalogo` (`distribuidora_id`,`is_active`,`deleted_at`,`categoria_id`),
  KEY `fk_prod_cat` (`categoria_id`),
  CONSTRAINT `fk_prod_cat` FOREIGN KEY (`categoria_id`) REFERENCES `categorias` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_prod_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `reparto_rendiciones`;
CREATE TABLE `reparto_rendiciones` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned NOT NULL,
  `usuario_id` int unsigned NOT NULL,
  `camion_asignado` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `fecha_reparto` date NOT NULL,
  `total_esperado` decimal(14,2) NOT NULL DEFAULT '0.00',
  `efectivo_rendido` decimal(14,2) NOT NULL DEFAULT '0.00',
  `transferencia_rendida` decimal(14,2) NOT NULL DEFAULT '0.00',
  `cheques_rendidos` decimal(14,2) NOT NULL DEFAULT '0.00',
  `diferencia_caja` decimal(14,2) NOT NULL DEFAULT '0.00',
  `observaciones` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_rend_dist_fecha` (`distribuidora_id`,`fecha_reparto`),
  CONSTRAINT `fk_rend_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS `users`;
CREATE TABLE `users` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `distribuidora_id` int unsigned DEFAULT NULL,
  `full_name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `email` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `password_hash` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('SUPERADMIN','ADMIN','PREVENTISTA','DEPOSITO') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `phone` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `deleted_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  KEY `idx_users_tenant_role` (`distribuidora_id`,`role`,`is_active`),
  CONSTRAINT `fk_users_dist` FOREIGN KEY (`distribuidora_id`) REFERENCES `distribuidoras` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
