const express = require("express");
const { requireRole } = require("../middlewares/auth.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const { requiereMigracion } = require("../utils/esquema");
const finanzas = require("../services/finanzas.service");

/** Caja diaria, gastos y rentabilidad. Dentro de /internal, solo Administración (migración 009). */
module.exports = function finanzasRoutes() {
  const router = express.Router();
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const migracion = requiereMigracion(["caja_sesiones", "caja_movimientos", "gastos"], "009");
  const id = (req) => Number.parseInt(req.params.id, 10);
  const ok = (fn, mensaje, status = 200) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req), mensaje, status);
    } catch (error) {
      next(error);
    }
  };
  router.use(["/caja", "/gastos", "/rentabilidad"], admin, migracion);

  router.get("/caja", ok((req) => finanzas.caja(req.distribuidoraId)));
  router.post(
    "/caja/abrir",
    ok(async (req) => {
      const r = await finanzas.abrir(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "CAJA_ABIERTA", "caja", r.id, `Saldo inicial $${r.saldo_inicial}`);
      return r;
    }, "Caja abierta", 201),
  );
  router.post("/caja/movimientos", ok((req) => finanzas.movimientoManual(req.distribuidoraId, req.user.userId, req.body), "Movimiento cargado", 201));
  router.delete("/caja/movimientos/:id", ok((req) => finanzas.borrarMovimiento(req.distribuidoraId, id(req)), "Movimiento borrado"));
  router.post(
    "/caja/cerrar",
    ok(async (req) => {
      const r = await finanzas.cerrar(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "CAJA_CERRADA", "caja", r.id, `Esperado $${r.esperado}, contado $${r.contado}, diferencia $${r.diferencia}`);
      return r;
    }, "Caja cerrada"),
  );

  router.get("/gastos/categorias", ok(() => finanzas.categorias()));
  router.get("/gastos", ok((req) => finanzas.gastos(req.distribuidoraId, req.query)));
  router.post(
    "/gastos",
    ok(async (req) => {
      const r = await finanzas.crearGasto(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "GASTO", "gasto", r.id, `${req.body.categoria} $${req.body.monto}`);
      return r;
    }, "Gasto cargado", 201),
  );
  router.delete(
    "/gastos/:id",
    ok(async (req) => {
      const r = await finanzas.borrarGasto(req.distribuidoraId, id(req));
      auditar(req, "GASTO_BORRADO", "gasto", r.id, "");
      return r;
    }, "Gasto borrado"),
  );

  router.get("/rentabilidad", ok((req) => finanzas.rentabilidad(req.distribuidoraId, req.query)));
  return router;
};
