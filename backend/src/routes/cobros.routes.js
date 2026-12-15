const express = require("express");
const { requireRole } = require("../middlewares/auth.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const { requiereMigracion } = require("../utils/esquema");
const cheques = require("../services/cheques.service");
const conciliacion = require("../services/conciliacion.service");

/**
 * Cartera de cheques y conciliación de transferencias con el extracto del banco.
 * Se monta dentro de /internal. Necesita la migración 006.
 */
module.exports = function cobrosRoutes(upload) {
  const router = express.Router();
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const migracion = requiereMigracion(["cheques", "banco_movimientos"], "006");
  const id = (req) => Number.parseInt(req.params.id, 10);
  const ok = (fn, mensaje) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req), mensaje);
    } catch (error) {
      next(error);
    }
  };

  router.use(["/cheques", "/conciliacion"], admin, migracion);

  // Cheques
  router.get("/cheques", ok((req) => cheques.listar(req.distribuidoraId, req.query)));
  router.get("/cheques/resumen", ok((req) => cheques.resumen(req.distribuidoraId)));
  router.post(
    "/cheques",
    ok(async (req) => {
      const r = await cheques.cargar(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "CHEQUES_CARGADOS", "cheque", r.ids[0], `${r.cantidad} cheque(s) cargados en cartera`);
      return r;
    }, "Cheques cargados en cartera"),
  );
  router.post(
    "/cheques/depositar",
    ok(async (req) => {
      const r = await cheques.depositar(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "CHEQUES_DEPOSITADOS", "cheque", req.body.ids?.[0], `${r.cantidad} cheque(s) por $${r.total}`);
      return r;
    }, "Cheques depositados"),
  );
  router.post("/cheques/acreditar", ok((req) => cheques.acreditar(req.distribuidoraId, req.user.userId, req.body), "Cheques acreditados"));
  router.post(
    "/cheques/endosar",
    ok(async (req) => {
      const r = await cheques.endosar(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "CHEQUES_ENDOSADOS", "proveedor", req.body.proveedor_id, `${r.cantidad} cheque(s) por $${r.total} a ${r.proveedor}`);
      return r;
    }, "Cheques endosados"),
  );
  router.post(
    "/cheques/:id/rechazo",
    ok(async (req) => {
      const r = await cheques.rechazar(req.distribuidoraId, req.user.userId, id(req), req.body);
      auditar(req, "CHEQUE_RECHAZADO", "cheque", id(req), `Rechazado: ${req.body.motivo}. Debitado $${r.debitado_al_comercio}`);
      return r;
    }, "Cheque rechazado y debitado al comercio"),
  );
  router.post(
    "/cheques/:id/deshacer",
    ok(async (req) => {
      const r = await cheques.deshacer(req.distribuidoraId, req.user.userId, id(req));
      auditar(req, "CHEQUE_DESHECHO", "cheque", id(req), `Vuelve a ${r.estado}`);
      return r;
    }, "Listo, se deshizo el último paso"),
  );

  // Conciliación bancaria
  router.get("/conciliacion/resumen", ok((req) => conciliacion.resumen(req.distribuidoraId)));
  router.get("/conciliacion/pendientes", ok((req) => conciliacion.pendientes(req.distribuidoraId)));
  router.get("/conciliacion/sin-confirmar", ok(async (req) => (await conciliacion.sinConfirmar(req.distribuidoraId))[1]));
  router.get("/conciliacion/historial", ok((req) => conciliacion.historial(req.distribuidoraId, req.query)));
  router.post(
    "/conciliacion/extracto",
    upload.single("file"),
    ok(async (req) => {
      if (!req.file) {
        const e = new Error("Subí el extracto del banco (.xlsx o .csv)");
        e.statusCode = 400;
        throw e;
      }
      const r = await conciliacion.importar(req.distribuidoraId, req.file.buffer, req.file.originalname);
      auditar(req, "EXTRACTO_IMPORTADO", "banco", null, `${r.nuevas} ingresos nuevos (${r.desde} a ${r.hasta})`);
      return r;
    }, "Extracto importado"),
  );
  router.post(
    "/conciliacion/:id/vincular",
    ok(async (req) => {
      const r = await conciliacion.vincular(req.distribuidoraId, req.user.userId, id(req), req.body);
      auditar(req, "TRANSFERENCIA_CONCILIADA", "cuenta_corriente", r.movimiento_id, `Confirmada en el banco (${r.comercio})`);
      return r;
    }, "Transferencia confirmada"),
  );
  router.post(
    "/conciliacion/:id/cobrar",
    ok(async (req) => {
      const r = await conciliacion.cobrar(req.distribuidoraId, req.user.userId, id(req), req.body);
      auditar(req, "COBRANZA", "cliente_comercio", req.body.cliente_comercio_id, `Transferencia conciliada $${r.monto_abonado} a ${r.comercio}. Saldo: $${r.saldo_actual}`);
      return r;
    }, "Cobro registrado y conciliado"),
  );
  router.post("/conciliacion/:id/ignorar", ok((req) => conciliacion.ignorar(req.distribuidoraId, req.user.userId, id(req)), "Descartada"));
  router.post("/conciliacion/:id/restaurar", ok((req) => conciliacion.restaurar(req.distribuidoraId, id(req)), "Vuelve a pendientes"));

  return router;
};
