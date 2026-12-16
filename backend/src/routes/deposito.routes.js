const express = require("express");
const { requireRole } = require("../middlewares/auth.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const { requiereMigracion } = require("../utils/esquema");
const deposito = require("../services/deposito.service");

/** Vencimientos, ajustes y conteos de stock, y envases retornables. Dentro de /internal (migración 008). */
module.exports = function depositoRoutes() {
  const router = express.Router();
  const depo = requireRole("SUPERADMIN", "ADMIN", "DEPOSITO");
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const calle = requireRole("SUPERADMIN", "ADMIN", "DEPOSITO", "REPARTIDOR", "PREVENTISTA");
  const migracion = requiereMigracion(["lotes", "stock_ajustes", "envases", "producto_envases", "envase_movimientos"], "008");
  const id = (req) => Number.parseInt(req.params.id, 10);
  const ok = (fn, mensaje, status = 200) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req), mensaje, status);
    } catch (error) {
      next(error);
    }
  };

  router.use("/deposito", migracion);

  // Vencimientos
  router.get("/deposito/vencimientos", depo, ok((req) => deposito.vencimientos(req.distribuidoraId, req.query)));
  router.get("/deposito/productos/:id/lotes", depo, ok((req) => deposito.lotesDeProducto(req.distribuidoraId, id(req))));
  router.post("/deposito/lotes", depo, ok((req) => deposito.cargarLote(req.distribuidoraId, req.user.userId, req.body), "Vencimiento cargado", 201));
  router.delete("/deposito/lotes/:id", depo, ok((req) => deposito.eliminarLote(req.distribuidoraId, id(req)), "Lote borrado"));

  // Ajustes y conteos
  router.get("/deposito/ajustes", depo, ok((req) => deposito.ajustes(req.distribuidoraId, req.query)));
  router.post(
    "/deposito/ajustes",
    depo,
    ok(async (req) => {
      const r = await deposito.ajustar(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "AJUSTE_STOCK", "producto", r.id, `${r.nombre}: ${r.stock_anterior} → ${r.stock_actual} (${req.body.motivo})`);
      return r;
    }, "Stock actualizado"),
  );
  router.get("/deposito/conteo", depo, ok((req) => deposito.paraContar(req.distribuidoraId, req.query)));
  router.post(
    "/deposito/conteo",
    depo,
    ok(async (req) => {
      const r = await deposito.aplicarConteo(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "CONTEO_INVENTARIO", "productos", null, `${r.conteo}: ${r.ajustados} ajustes, faltante $${r.faltante}, sobrante $${r.sobrante}`);
      return r;
    }, "Conteo aplicado"),
  );

  // Envases
  router.get("/deposito/envases", calle, ok((req) => deposito.envases(req.distribuidoraId)));
  router.post("/deposito/envases", admin, ok((req) => deposito.guardarEnvase(req.distribuidoraId, null, req.body), "Envase creado", 201));
  router.put("/deposito/envases/:id", admin, ok((req) => deposito.guardarEnvase(req.distribuidoraId, id(req), req.body), "Envase guardado"));
  router.post("/deposito/envases/:id/productos", admin, ok((req) => deposito.vincular(req.distribuidoraId, id(req), req.body), "Artículo vinculado"));
  router.delete(
    "/deposito/envases/:id/productos/:productoId",
    admin,
    ok((req) => deposito.desvincular(req.distribuidoraId, id(req), Number(req.params.productoId)), "Listo"),
  );
  router.get("/deposito/envases/saldos", calle, ok((req) => deposito.saldos(req.distribuidoraId, req.query)));
  router.post(
    "/deposito/envases/movimientos",
    calle,
    ok(async (req) => {
      const soloDevolucion = ["REPARTIDOR", "PREVENTISTA"].includes(req.user.role);
      const r = await deposito.movimiento(req.distribuidoraId, req.user.userId, req.body, { soloDevolucion });
      auditar(req, "ENVASES", "cliente_comercio", r.cliente_comercio_id, `${req.body.tipo} ${Math.abs(r.cantidad)} (envase ${r.envase_id})`);
      return r;
    }, "Envases registrados"),
  );
  return router;
};
