const { Router } = require("express");
const authController = require("../controllers/auth.controller");
const { validate } = require("../middlewares/validate.middleware");
const { resolvePublicTenant } = require("../middlewares/tenant.middleware");
const { optionalComercio } = require("../middlewares/auth.middleware");
const {
  pinLimiter,
  publicOrderLimiter,
} = require("../middlewares/rateLimit.middleware");
const { portalComercioLoginSchema } = require("../schemas/auth.schema");
const catalogoController = require("../controllers/catalogo.controller");
const pedidoController = require("../controllers/pedido.controller");
const { crearPedidoPublicoSchema } = require("../schemas/pedido.schema");

const router = Router({ mergeParams: true });

router.use(resolvePublicTenant);

router.get("/bootstrap", authController.getPublicBootstrap);
router.post(
  "/login-comercio",
  pinLimiter,
  validate(portalComercioLoginSchema),
  authController.loginPublicComercio,
);
router.get("/catalogo", optionalComercio, catalogoController.getCatalogoPublico);
router.post(
  "/pedidos",
  publicOrderLimiter,
  optionalComercio,
  validate(crearPedidoPublicoSchema),
  pedidoController.crearPublico,
);

module.exports = router;
