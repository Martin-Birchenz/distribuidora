const { Router } = require("express");
const superAdminController = require("../controllers/superadmin.controller");
const superAdminService = require("../services/superadmin.service");
const { sendSuccess } = require("../middlewares/response.middleware");
const { validate } = require("../middlewares/validate.middleware");
const { authenticate, requireRole } = require("../middlewares/auth.middleware");
const {
  createDistribuidoraSchema,
  updateDistribuidoraStatusSchema,
} = require("../schemas/superadmin.schema");

const router = Router();

router.use(authenticate, requireRole("SUPERADMIN"));

router.get("/distribuidoras", superAdminController.listar);

// Facturación ARCA: solo el SuperAdmin pasa una distribuidora a producción o la habilita
const facturacion = require("../services/arca/facturacion.service");
const { requiereMigracion } = require("../utils/esquema");
router.get("/distribuidoras/:id/arca", requiereMigracion(["arca_config", "facturas_arca"], "005"), async (req, res, next) => {
  try {
    const c = await facturacion.config(Number(req.params.id));
    return sendSuccess(res, { ...c, faltantes: facturacion.faltantes(c) });
  } catch (error) {
    next(error);
  }
});
router.patch("/distribuidoras/:id/arca", requiereMigracion(["arca_config", "facturas_arca"], "005"), async (req, res, next) => {
  try {
    const c = await facturacion.definirAmbiente(Number(req.params.id), { ambiente: req.body?.ambiente, habilitada: Boolean(req.body?.habilitada) });
    return sendSuccess(res, c, `Facturación ${c.habilitada ? "habilitada" : "deshabilitada"} en ${c.ambiente === "PROD" ? "producción" : "homologación"}`);
  } catch (error) {
    next(error);
  }
});

// Métricas de uso y salud de cada distribuidora
router.get("/metricas", async (req, res, next) => {
  try {
    return sendSuccess(res, await superAdminService.metricas(), "Métricas de uso");
  } catch (error) {
    next(error);
  }
});
router.post(
  "/distribuidoras",
  validate(createDistribuidoraSchema),
  superAdminController.crear,
);
router.patch(
  "/distribuidoras/:id",
  validate(updateDistribuidoraStatusSchema),
  superAdminController.actualizar,
);

module.exports = router;
