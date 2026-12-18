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
const pool = require("../config/db");
const { crearPedidoPublicoSchema } = require("../schemas/pedido.schema");

const router = Router({ mergeParams: true });

router.use(resolvePublicTenant);
const { bloqueaSiVencida } = require("../middlewares/suscripcion.middleware");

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
  bloqueaSiVencida("publico"),
  optionalComercio,
  validate(crearPedidoPublicoSchema),
  pedidoController.crearPublico,
);

// Últimos pedidos del comercio logueado, para repetirlos con un toque
router.get("/mis-pedidos", optionalComercio, async (req, res, next) => {
  try {
    if (!req.comercio) {
      return res.status(401).json({ success: false, message: "Ingresá con tu comercio para ver tus pedidos" });
    }
    const [pedidos] = await pool.query(
      `SELECT id, numero_pedido, estado, total, created_at
       FROM pedidos
       WHERE distribuidora_id = ? AND cliente_comercio_id = ? AND deleted_at IS NULL AND estado <> 'CANCELADO'
       ORDER BY created_at DESC LIMIT 5`,
      [req.distribuidoraId, req.comercio.comercioId],
    );
    if (!pedidos.length) return res.json({ success: true, data: [] });
    const [items] = await pool.query(
      `SELECT pedido_id, producto_id, nombre_snapshot, cantidad FROM pedido_items WHERE pedido_id IN (?) AND cantidad > 0 ORDER BY id`,
      [pedidos.map((p) => p.id)],
    );
    return res.json({
      success: true,
      data: pedidos.map((p) => ({
        id: p.id,
        numero_pedido: p.numero_pedido,
        estado: p.estado,
        total: Number(p.total),
        fecha: p.created_at,
        items: items.filter((i) => i.pedido_id === p.id).map((i) => ({ producto_id: i.producto_id, nombre: i.nombre_snapshot, cantidad: Number(i.cantidad) })),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
