const express = require("express");
const { requireRole } = require("../middlewares/auth.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const { requiereMigracion } = require("../utils/esquema");
const comisiones = require("../services/comisiones.service");

/** Comisiones de vendedores. Dentro de /internal (migración 010). */
module.exports = function comisionesRoutes() {
  const router = express.Router();
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const id = (req) => Number.parseInt(req.params.id, 10);
  const ok = (fn, mensaje, status = 200) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req), mensaje, status);
    } catch (error) {
      next(error);
    }
  };
  router.use("/comisiones", requiereMigracion(["comision_config", "comision_liquidaciones"], "010"));

  // El vendedor ve cómo viene su mes
  router.get("/comisiones/mi-mes", ok((req) => comisiones.miMes(req.distribuidoraId, req.user.userId)));

  router.get("/comisiones", admin, ok((req) => comisiones.resumen(req.distribuidoraId, req.query)));
  router.get("/comisiones/liquidaciones", admin, ok((req) => comisiones.liquidaciones(req.distribuidoraId, req.query)));
  router.put(
    "/comisiones/config/:id",
    admin,
    ok(async (req) => {
      const r = await comisiones.configurar(req.distribuidoraId, id(req), req.body);
      auditar(req, "COMISION_CONFIG", "usuario", id(req), `${r.porcentaje}% sobre ${r.base}`);
      return r;
    }, "Comisión guardada"),
  );
  router.post(
    "/comisiones/liquidar",
    admin,
    ok(async (req) => {
      const r = await comisiones.liquidar(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "COMISION_LIQUIDADA", "usuario", req.body.usuario_id, `${r.vendedor}: $${Number(r.comision).toLocaleString("es-AR")} (del ${r.desde.split("-").reverse().join("/")} al ${r.hasta.split("-").reverse().join("/")})`);
      return r;
    }, "Comisión liquidada", 201),
  );
  router.delete(
    "/comisiones/liquidaciones/:id",
    admin,
    ok(async (req) => {
      const r = await comisiones.anular(req.distribuidoraId, id(req));
      auditar(req, "COMISION_ANULADA", "comision", r.id, "");
      return r;
    }, "Liquidación anulada"),
  );
  return router;
};
