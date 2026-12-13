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
