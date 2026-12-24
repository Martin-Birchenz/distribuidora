const express = require("express");
const { z } = require("zod");
const { requireRole } = require("../middlewares/auth.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const { requiereMigracion } = require("../utils/esquema");
const facturacion = require("../services/arca/facturacion.service");
const facturaPdf = require("../services/arca/facturaPdf.service");

const notaCreditoSchema = z.object({
  items: z
    .array(z.object({ renglon: z.number().int().nonnegative(), cantidad: z.number().int().positive() }))
    .min(1, "Elegí qué se devuelve")
    .refine((l) => new Set(l.map((i) => i.renglon)).size === l.length, "Hay un renglón repetido")
    .optional(),
});

/**
 * Facturación electrónica ARCA. Se monta dentro de /internal.
 * Configurar, probar y emitir: Administración. Ver el PDF: también Preventa y Reparto.
 */
module.exports = function facturacionRoutes() {
  const router = express.Router();
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const id = (req) => Number.parseInt(req.params.id, 10);
  const ok = (fn, mensaje) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req), mensaje);
    } catch (error) {
      next(error);
    }
  };
  router.use("/facturacion", requiereMigracion(["arca_config", "facturas_arca"], "005"));

  router.get(
    "/facturacion/config",
    admin,
    ok(async (req) => {
      const c = await facturacion.config(req.distribuidoraId);
      return { ...c, faltantes: facturacion.faltantes(c) };
    }),
  );
  router.put(
    "/facturacion/config",
    admin,
    ok(async (req) => {
      const c = await facturacion.guardarConfig(req.distribuidoraId, req.body, req.user.role);
      auditar(req, "ARCA_DATOS", "distribuidora", req.distribuidoraId, `Datos fiscales: CUIT ${c.cuit || "-"}, PV ${c.punto_venta || "-"}`);
      return { ...c, faltantes: facturacion.faltantes(c) };
    }, "Datos fiscales guardados"),
  );
  router.post(
    "/facturacion/activar",
    admin,
    ok(async (req) => {
      if (req.body?.confirmo !== true) {
        const e = new Error("Confirmá que las facturas van a ser reales.");
        e.statusCode = 400;
        throw e;
      }
      const r = await facturacion.activar(req.distribuidoraId, req.user.role);
      if (r.activada) auditar(req, "ARCA_ACTIVADA", "distribuidora", req.distribuidoraId, "Activó la facturación electrónica real (ARCA)");
      return r;
    }),
  );
  router.post("/facturacion/diagnostico", admin, ok((req) => facturacion.diagnostico(req.distribuidoraId)));
  router.get("/facturacion", admin, ok((req) => facturacion.listar(req.distribuidoraId, req.query)));
  router.get("/facturacion/pendientes", admin, ok((req) => facturacion.pendientes(req.distribuidoraId)));
  router.get("/facturacion/libro-iva", admin, async (req, res, next) => {
    try {
      const csv = await facturacion.libroIva(req.distribuidoraId, req.query.mes);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="libro-iva-ventas-${req.query.mes}.csv"`);
      return res.send(csv);
    } catch (error) {
      next(error);
    }
  });
  router.get(
    "/facturacion/pedidos/:id/vista-previa",
    admin,
    ok((req) => facturacion.vistaPrevia(req.distribuidoraId, id(req), { receptor_cond_iva: req.query.receptor_cond_iva })),
  );
  router.post(
    "/facturacion/pedidos/:id",
    admin,
    ok(async (req) => {
      const f = await facturacion.facturarPedido(req.distribuidoraId, req.user.userId, id(req), req.body || {});
      auditar(req, "FACTURA_EMITIDA", "factura", f.id, `${f.tipo.nombre} ${f.tipo.letra} ${f.numero_completo} por $${f.total} (CAE ${f.cae})`);
      return f;
    }, "Factura autorizada por ARCA"),
  );
  // Varios pedidos: se emiten de a uno y se informa el resultado de cada uno
  router.post(
    "/facturacion/lote",
    admin,
    ok(async (req) => {
      const ids = [...new Set((req.body?.pedido_ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
      const resultados = [];
      for (const pid of ids) {
        try {
          const f = await facturacion.facturarPedido(req.distribuidoraId, req.user.userId, pid);
          auditar(req, "FACTURA_EMITIDA", "factura", f.id, `${f.tipo.nombre} ${f.tipo.letra} ${f.numero_completo} por $${f.total}`);
          resultados.push({ pedido_id: pid, ok: true, factura_id: f.id, numero: f.numero_completo, letra: f.tipo.letra });
        } catch (err) {
          resultados.push({ pedido_id: pid, ok: false, error: err.message });
          // Si ARCA no responde o falta configurar, no tiene sentido seguir
          if ([409, 502, 503, 504].includes(err.statusCode)) break;
        }
      }
      return { resultados, emitidas: resultados.filter((r) => r.ok).length };
    }),
  );
  router.get("/facturacion/:id/acreditable", admin, ok((req) => facturacion.acreditable(req.distribuidoraId, id(req))));
  router.post(
    "/facturacion/:id/nota-credito",
    admin,
    ok(async (req) => {
      const nc = await facturacion.notaCredito(req.distribuidoraId, req.user.userId, id(req), notaCreditoSchema.parse(req.body || {}).items);
      auditar(req, "NOTA_CREDITO_EMITIDA", "factura", nc.id, `${nc.tipo.nombre} ${nc.tipo.letra} ${nc.numero_completo} por $${nc.total}`);
      return nc;
    }, "Nota de crédito autorizada por ARCA"),
  );
  router.get("/facturacion/:id/pdf", requireRole("SUPERADMIN", "ADMIN", "PREVENTISTA", "REPARTIDOR"), async (req, res, next) => {
    try {
      const { buffer, nombre } = await facturaPdf.generar(req.distribuidoraId, id(req));
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${nombre}"`);
      res.setHeader("Cache-Control", "private, no-store");
      return res.send(buffer);
    } catch (error) {
      next(error);
    }
  });
  return router;
};
