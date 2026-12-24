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
    require("../services/audit.service").auditar({ distribuidoraId: Number(req.params.id), user: req.user }, "ARCA_AMBIENTE", "distribuidora", Number(req.params.id), `Facturación ${c.habilitada ? "habilitada" : "deshabilitada"} en ${c.ambiente === "PROD" ? "producción" : "pruebas"} desde la consola`);
    return sendSuccess(res, c, `Facturación ${c.habilitada ? "habilitada" : "deshabilitada"} en ${c.ambiente === "PROD" ? "producción" : "homologación"}`);
  } catch (error) {
    next(error);
  }
});

router.get("/auditoria", async (req, res, next) => {
  try {
    return sendSuccess(res, await require("../services/auditoria.service").listar({ ...req.query, distribuidoraId: req.query.distribuidora_id || null }));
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

// Datos de demostración (migración 023): llenar una distribuidora vacía y borrarlos después
const demo = require("../services/demo.service");
const origenFrontend = (req) => {
  const permitidos = String(process.env.FRONTEND_URL || "").split(",").map((x) => x.trim().replace(/\/+$/, "")).filter(Boolean);
  const origen = String(req.headers.origin || "").replace(/\/+$/, "");
  // Las fotos quedan apuntando a la web principal (no a un preview que después desaparece)
  if (permitidos.includes(origen)) return origen;
  if (permitidos.length) return permitidos[0];
  return /^https?:\/\/[^/]+$/.test(origen) ? origen : "";
};
router.get("/demo", async (req, res, next) => {
  try {
    return sendSuccess(res, await demo.estados());
  } catch (error) {
    next(error);
  }
});
router.post("/distribuidoras/:id/demo", async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const r = await demo.iniciar(id, req.user.userId, origenFrontend(req));
    return sendSuccess(res, r, `Cargando la demo en ${r.distribuidora}: tarda unos minutos`, 202);
  } catch (error) {
    next(error);
  }
});
router.get("/distribuidoras/:id/demo", async (req, res, next) => {
  try {
    return sendSuccess(res, await demo.estado(Number.parseInt(req.params.id, 10)));
  } catch (error) {
    next(error);
  }
});
router.post("/distribuidoras/:id/demo/borrar", async (req, res, next) => {
  try {
    const r = await demo.borrar(Number.parseInt(req.params.id, 10), req.body?.confirmacion);
    return sendSuccess(res, r, `Se borraron los datos de ${r.distribuidora}`);
  } catch (error) {
    next(error);
  }
});

// Suscripciones (migración 021): cobro del sistema a cada distribuidora
const suscripciones = require("../services/suscripciones.service");
const conSuscripcion = (fn, status = 200, mensaje = "Listo") => async (req, res, next) => {
  try {
    return sendSuccess(res, await fn(req), mensaje, status);
  } catch (error) {
    next(error);
  }
};
const idDist = (req) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    const e = new Error("Distribuidora inválida");
    e.statusCode = 400;
    throw e;
  }
  return id;
};
router.get("/suscripciones", conSuscripcion(() => suscripciones.panel()));
router.put("/suscripciones/config", conSuscripcion((req) => suscripciones.guardarConfig(req.body), 200, "Datos guardados"));
router.put("/suscripciones/:id", conSuscripcion((req) => suscripciones.configurar(idDist(req), req.body), 200, "Suscripción actualizada"));
router.delete("/suscripciones/:id", conSuscripcion((req) => suscripciones.quitarControl(idDist(req)), 200, "Sin control de vencimiento"));
router.post("/suscripciones/:id/pagos", conSuscripcion((req) => suscripciones.registrarPago(idDist(req), req.user.userId, req.body), 201, "Pago registrado"));
router.get("/suscripciones/:id/recordatorio", conSuscripcion((req) => suscripciones.recordatorio(idDist(req))));
router.post(
  "/suscripciones/avisos/:id/rechazar",
  conSuscripcion((req) => suscripciones.rechazarAviso(Number.parseInt(req.params.id, 10)), 200, "Aviso rechazado"),
);

module.exports = router;
