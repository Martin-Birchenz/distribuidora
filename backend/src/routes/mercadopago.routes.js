const express = require("express");
const { requireRole } = require("../middlewares/auth.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { auditar } = require("../services/audit.service");
const mp = require("../services/mercadopago.service");

const urlPublica = (req) => (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");

/** Panel: conectar la cuenta (Administración) y cobrar la cuenta corriente (quienes cobran). */
function internas() {
  const router = express.Router();
  const admin = requireRole("SUPERADMIN", "ADMIN");
  const cobra = requireRole("SUPERADMIN", "ADMIN", "PREVENTISTA", "REPARTIDOR");
  const ok = (fn) => async (req, res, next) => {
    try {
      return sendSuccess(res, await fn(req));
    } catch (error) {
      next(error);
    }
  };
  const comercioId = (req) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw Object.assign(new Error("Comercio inválido"), { statusCode: 400 });
    return id;
  };

  router.get("/mercadopago", admin, ok((req) => mp.conexion(req.distribuidoraId)));
  router.post("/mercadopago/conectar", admin, ok(async (req) => {
    const url = await mp.urlConexion(req.distribuidoraId, urlPublica(req));
    auditar(req, "MP_CONECTAR", "distribuidora", req.distribuidoraId, "Empezó a conectar una cuenta de Mercado Pago");
    return { url };
  }));
  router.delete("/mercadopago", admin, ok(async (req) => {
    await mp.desconectar(req.distribuidoraId);
    auditar(req, "MP_DESCONECTADO", "distribuidora", req.distribuidoraId, "Desconectó la cuenta de Mercado Pago");
    return { conectado: false };
  }));
  router.get("/cuentas-corrientes/:id/mercadopago", cobra, ok((req) => mp.estadoComercio(req.distribuidoraId, comercioId(req))));
  router.post("/cuentas-corrientes/:id/mercadopago", cobra, ok(async (req) => {
    const id = comercioId(req);
    const link = await mp.crearLink(req.distribuidoraId, req.user.userId, id, req.body?.monto, urlPublica(req));
    auditar(req, "MP_LINK", "cliente_comercio", id, `Link de Mercado Pago por $${link.monto}`);
    return link;
  }));
  return router;
}

/** Sin sesión: vuelta de la autorización (la distribuidora sale del "state" firmado) y avisos de pago. */
const publicas = express.Router();
publicas.get("/conexion", async (req, res) => {
  let resultado = "ok";
  try {
    if (!req.query.code) throw new Error(String(req.query.error || "sin autorización"));
    await mp.completarConexion({ code: req.query.code, state: req.query.state, base: urlPublica(req) });
  } catch (e) {
    console.error("[mercadopago] No se pudo conectar la cuenta:", e.message);
    resultado = "error";
  }
  res.redirect(`${mp.urlFront()}/app/configuracion?mp=${resultado}#mercadopago`);
});
publicas.post("/aviso", async (req, res) => {
  res.status(200).json({ success: true }); // Mercado Pago reintenta si se tarda: se responde ya y se acredita después
  const tipo = req.query.type || req.query.topic || req.body?.type;
  const pagoId = String(req.query["data.id"] || req.query.id || req.body?.data?.id || "");
  if (tipo !== "payment" || !/^\d+$/.test(pagoId)) return;
  try {
    await mp.recibirAviso(String(req.query.cobro || ""), pagoId);
  } catch (e) {
    console.error("[mercadopago] No se pudo acreditar el pago", pagoId, e.message);
  }
});

module.exports = { internas, publicas };
