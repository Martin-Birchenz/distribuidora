const express = require("express");
const { requireRole } = require("../middlewares/auth.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const { requiereMigracion } = require("../utils/esquema");
const promociones = require("../services/promociones.service");
const pool = require("../config/db");

/** Promociones y bonificaciones por comercio. Se monta dentro de /internal (migración 007). */
module.exports = function promocionesRoutes() {
  const router = express.Router();
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const migracion = requiereMigracion(["promociones"], "007");
  const id = (req) => Number.parseInt(req.params.id, 10);
  const ok = (fn, mensaje, status = 200) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req), mensaje, status);
    } catch (error) {
      next(error);
    }
  };

  // Para la preventa (también sin conexión): promos de hoy y bonificaciones de los comercios
  router.get(
    "/promociones/vigentes",
    ok(async (req) => {
      const habilitadas = await promociones.habilitadas();
      if (!habilitadas) return { habilitadas, promos: [], bonificaciones: {} };
      const [bon] = await pool.query(
        `SELECT id, bonificacion_pct FROM clientes_comercios
         WHERE distribuidora_id = ? AND deleted_at IS NULL AND bonificacion_pct > 0`,
        [req.distribuidoraId],
      );
      return {
        habilitadas,
        promos: await promociones.vigentes(req.distribuidoraId),
        bonificaciones: Object.fromEntries(bon.map((b) => [b.id, Number(b.bonificacion_pct)])),
      };
    }),
  );

  router.use("/promociones", admin, migracion);
  router.get("/promociones", ok((req) => promociones.listar(req.distribuidoraId)));
  router.get("/promociones/bonificaciones", ok((req) => promociones.bonificaciones(req.distribuidoraId, req.query)));
  router.put(
    "/promociones/bonificaciones/:id",
    ok(async (req) => {
      const r = await promociones.fijarBonificacion(req.distribuidoraId, id(req), req.body);
      auditar(req, "BONIFICACION_COMERCIO", "cliente_comercio", id(req), `Bonificación ${r.bonificacion_pct}%`);
      return r;
    }, "Bonificación guardada"),
  );
  router.post(
    "/promociones",
    ok(async (req) => {
      const r = await promociones.crear(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "PROMO_CREADA", "promocion", r.id, req.body?.nombre || req.body?.tipo);
      return r;
    }, "Promoción creada", 201),
  );
  router.put("/promociones/:id", ok((req) => promociones.actualizar(req.distribuidoraId, id(req), req.body), "Promoción guardada"));
  router.patch(
    "/promociones/:id/activa",
    ok((req) => promociones.activar(req.distribuidoraId, id(req), Boolean(req.body?.activa)), "Listo"),
  );
  router.delete(
    "/promociones/:id",
    ok(async (req) => {
      const r = await promociones.eliminar(req.distribuidoraId, id(req), req.user.userId);
      auditar(req, "PROMO_ELIMINADA", "promocion", r.id, "");
      return r;
    }, "Promoción eliminada"),
  );
  return router;
};
