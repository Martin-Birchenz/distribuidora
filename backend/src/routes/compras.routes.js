const express = require("express");
const { requireRole } = require("../middlewares/auth.middleware");
const { bloqueaSiVencida } = require("../middlewares/suscripcion.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const { requiereMigracion } = require("../utils/esquema");
const proveedores = require("../services/proveedores.service");
const compras = require("../services/compras.service");
const precios = require("../services/precios.service");

/**
 * Proveedores, listas de precios, compras y cambios de precios.
 * Se monta dentro de /internal (ya autenticado y con la distribuidora resuelta).
 * Necesita la migración 004; si falta, responde 503 con el aviso.
 */
module.exports = function comprasRoutes(upload) {
  const router = express.Router();
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const depositoOAdmin = requireRole("SUPERADMIN", "ADMIN", "DEPOSITO");
  const migracion = requiereMigracion(
    ["proveedores", "proveedor_lista_precios", "producto_proveedor", "compras", "compra_items", "proveedor_movimientos", "stock_movimientos", "precios_historial"],
    "004",
  );
  const id = (req) => Number.parseInt(req.params.id, 10);
  const ok = (fn, mensaje) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req), mensaje);
    } catch (error) {
      next(error);
    }
  };

  router.use(["/proveedores", "/compras", "/precios"], migracion);

  // Proveedores
  router.get("/proveedores", depositoOAdmin, ok((req) => proveedores.listar(req.distribuidoraId, req.query)));
  router.get("/proveedores/vencimientos", admin, ok((req) => proveedores.vencimientos(req.distribuidoraId, req.query)));
  router.get("/proveedores/:id", depositoOAdmin, ok((req) => proveedores.obtener(req.distribuidoraId, id(req))));
  router.post(
    "/proveedores",
    admin,
    ok(async (req) => {
      const p = await proveedores.crear(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, "PROVEEDOR_CREADO", "proveedor", p.id, p.razon_social);
      return p;
    }, "Proveedor creado"),
  );
  router.patch("/proveedores/:id", admin, ok((req) => proveedores.actualizar(req.distribuidoraId, id(req), req.body), "Proveedor actualizado"));
  router.get("/proveedores/:id/movimientos", admin, ok((req) => proveedores.movimientos(req.distribuidoraId, id(req))));
  router.post(
    "/proveedores/:id/pagos",
    admin,
    ok(async (req) => {
      const r = await proveedores.registrarPago(req.distribuidoraId, req.user.userId, id(req), req.body);
      auditar(req, "PAGO_PROVEEDOR", "proveedor", id(req), `Pago $${r.monto}. Saldo: $${r.saldo_posterior}`);
      return r;
    }, "Pago registrado"),
  );

  // Lista de precios del proveedor
  router.get("/proveedores/:id/lista", depositoOAdmin, ok((req) => proveedores.lista(req.distribuidoraId, id(req), req.query)));
  router.post(
    "/proveedores/:id/lista/importar",
    admin,
    upload.single("file"),
    ok(async (req) => {
      if (!req.file) {
        const e = new Error("Adjuntá la lista del proveedor (Excel .xlsx o .csv)");
        e.statusCode = 400;
        throw e;
      }
      const r = await proveedores.importarLista(req.distribuidoraId, id(req), req.file.buffer, req.file.originalname, {
        confirmar: req.body?.confirmar === "1" || req.body?.confirmar === "true",
        iva_incluido_pct: req.body?.iva_incluido_pct,
      });
      if (r.confirmado) {
        auditar(req, "LISTA_PROVEEDOR", "proveedor", id(req), `${r.filas} renglones: ${r.nuevos} nuevos, ${r.suben} suben, ${r.bajan} bajan (prom. ${r.variacion_promedio_pct}%)`);
      }
      return r;
    }),
  );
  router.get("/proveedores/:id/vinculos/sugerencias", admin, ok((req) => proveedores.sugerenciasVinculo(req.distribuidoraId, id(req))));
  router.post("/proveedores/:id/vinculos", admin, ok((req) => proveedores.vincular(req.distribuidoraId, id(req), req.body), "Artículo vinculado"));
  router.delete(
    "/proveedores/:id/vinculos/:productoId",
    admin,
    ok((req) => proveedores.desvincular(req.distribuidoraId, id(req), Number.parseInt(req.params.productoId, 10)), "Vínculo quitado"),
  );
  router.post(
    "/proveedores/:id/costos/previsualizar",
    admin,
    ok((req) => proveedores.previsualizarCostos(req.distribuidoraId, id(req), req.body || {})),
  );
  router.post(
    "/proveedores/:id/costos/aplicar",
    admin,
    ok(async (req) => {
      const r = await proveedores.aplicarCostos(req.distribuidoraId, req.user.userId, id(req), req.body || {});
      auditar(req, "COSTOS_ACTUALIZADOS", "proveedor", id(req), `${r.productos} artículos actualizados desde la lista (lote ${r.lote.slice(0, 8)})`);
      return r;
    }, "Costos actualizados"),
  );

  // Compras
  router.get("/compras", depositoOAdmin, ok((req) => compras.listar(req.distribuidoraId, req.query)));
  router.post(
    "/compras/costos-sugeridos",
    depositoOAdmin,
    ok((req) =>
      compras.costosSugeridos(
        req.distribuidoraId,
        Number(req.body?.proveedor_id),
        (req.body?.productos || []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500),
      ),
    ),
  );
  router.get("/compras/:id", depositoOAdmin, ok((req) => compras.obtener(req.distribuidoraId, id(req))));
  router.post(
    "/compras",
    bloqueaSiVencida(),
    depositoOAdmin,
    ok(async (req) => {
      const c = await compras.crear(req.distribuidoraId, req.user.userId, req.body);
      auditar(req, c.estado === "PEDIDA" ? "ORDEN_COMPRA" : "COMPRA_RECIBIDA", "compra", c.id, `${c.numero} a ${c.proveedor} por $${c.total}`);
      return c;
    }, "Compra registrada"),
  );
  router.post(
    "/compras/:id/recibir",
    depositoOAdmin,
    ok(async (req) => {
      const c = await compras.recibir(req.distribuidoraId, req.user.userId, id(req), req.body || {});
      auditar(req, "COMPRA_RECIBIDA", "compra", c.id, `${c.numero} de ${c.proveedor} por $${c.total}`);
      return c;
    }, "Mercadería recibida"),
  );
  router.post(
    "/compras/:id/anular",
    admin,
    ok(async (req) => {
      const c = await compras.anular(req.distribuidoraId, req.user.userId, id(req));
      auditar(req, "COMPRA_ANULADA", "compra", c.id, `${c.numero} de ${c.proveedor}`);
      return c;
    }, "Compra anulada"),
  );

  // Aumentos masivos (con vista previa) y cambios con historial para deshacer
  router.post(
    "/precios/aumento",
    admin,
    ok(async (req) => {
      const r = await precios.aumento(req.distribuidoraId, req.user.userId, req.body);
      if (req.body?.confirmar) auditar(req, "PRECIOS_AUMENTO", "precios", null, `${r.motivo}: ${r.aplicados} precios`);
      return r;
    }),
  );
  router.get("/precios/cambios", admin, ok((req) => precios.ultimosLotes(req.distribuidoraId)));
  router.post(
    "/precios/cambios/:lote/deshacer",
    admin,
    ok(async (req) => {
      const r = await precios.deshacer(req.distribuidoraId, String(req.params.lote).slice(0, 40));
      auditar(req, "PRECIOS_DESHECHOS", "precios", null, `Lote ${String(req.params.lote).slice(0, 8)}: ${r.revertidos} valores revertidos`);
      return r;
    }, "Cambio deshecho"),
  );

  // Costos en dólares (migración 019): cotización cargada a mano, vista previa y aplicar
  const dolar = require("../services/dolar.service");
  router.get("/dolar", admin, ok((req) => dolar.resumen(req.distribuidoraId)));
  // Solo la cotización (para la ficha del artículo); sin la migración devuelve null
  router.get("/dolar/cotizacion", requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"), ok((req) => dolar.actual(req.distribuidoraId)));
  router.get("/dolar/referencias", admin, ok(() => dolar.referencias()));
  router.get("/dolar/automatico", admin, ok((req) => dolar.automatico(req.distribuidoraId)));
  router.put(
    "/dolar/automatico",
    admin,
    ok(async (req) => {
      const r = await dolar.guardarAutomatico(req.distribuidoraId, req.body);
      auditar(req, "DOLAR_AUTOMATICO_CONFIG", "precios", null, r.activo ? `Sigue el dólar ${r.casa} (desde ${r.umbral_pct}% de variación)` : "Seguimiento automático apagado");
      return r;
    }, "Guardado"),
  );
  router.post(
    "/dolar/actualizar",
    admin,
    ok(async (req) => {
      const r = await dolar.actualizar(req.distribuidoraId, req.user.userId, req.body);
      if (req.body?.confirmar) auditar(req, "DOLAR_COTIZACION", "precios", null, `${r.motivo}: ${r.aplicados} valores cambiados`);
      return r;
    }),
  );

  return router;
};
