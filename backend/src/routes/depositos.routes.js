const express = require("express");
const { requireRole } = require("../middlewares/auth.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const { requiereMigracion } = require("../utils/esquema");
const depositos = require("../services/depositos.service");

/** Varios depósitos o sucursales y traspasos. Dentro de /internal (migración 011). */
module.exports = function depositosRoutes() {
  const router = express.Router();
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const depo = requireRole("SUPERADMIN", "ADMIN", "DEPOSITO");
  const id = (req) => Number.parseInt(req.params.id, 10);
  const ok = (fn, mensaje, status = 200) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req), mensaje, status);
    } catch (error) {
      next(error);
    }
  };

  // Lista para elegir de dónde sale un pedido: la usan todos. Sin la migración, lista vacía.
  router.get(
    "/depositos",
    ok(async (req) => ((await depositos.habilitado()) ? depositos.listar(req.distribuidoraId) : [])),
  );

  router.use(["/depositos/stock", "/depositos/traspasos"], requiereMigracion(["depositos", "stock_deposito", "traspasos"], "011"));
  router.post(
    "/depositos",
    admin,
    requiereMigracion(["depositos", "stock_deposito", "traspasos"], "011"),
    ok(async (req) => {
      const r = await depositos.guardar(req.distribuidoraId, null, req.body);
      auditar(req, "DEPOSITO_CREADO", "deposito", r.id, req.body?.nombre);
      return r;
    }, "Depósito creado", 201),
  );
  router.put(
    "/depositos/:id",
    admin,
    requiereMigracion(["depositos", "stock_deposito", "traspasos"], "011"),
    ok((req) => depositos.guardar(req.distribuidoraId, id(req), req.body), "Depósito guardado"),
  );
  router.get("/depositos/stock", depo, ok((req) => depositos.stock(req.distribuidoraId, req.query)));
  router.get("/depositos/traspasos", depo, ok((req) => depositos.traspasos(req.distribuidoraId)));
  router.post(
    "/depositos/traspasos",
    depo,
    ok(async (req) => {
      const r = await depositos.traspasar(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "TRASPASO", "deposito", r.id, `${r.unidades} unidades de ${r.origen} a ${r.destino}`);
      return r;
    }, "Traspaso hecho", 201),
  );
  return router;
};
