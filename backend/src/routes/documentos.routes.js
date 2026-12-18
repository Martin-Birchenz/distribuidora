const express = require("express");
const documentosPdfService = require("../services/documentosPdf.service");
const { verificarEnlace } = require("../utils/enlaceDocumento");
const { rateLimit } = require("../middlewares/rateLimit.middleware");
const pool = require("../config/db");

/**
 * Descarga pública de un documento por enlace firmado (el que se manda por WhatsApp).
 * No requiere usuario: el enlace firmado es el permiso. Vence a los 30 días.
 */
const router = express.Router();
const limitador = rateLimit({ windowMs: 60_000, max: 30, message: "Demasiadas descargas. Probá en un minuto." });

router.get("/:token", limitador, async (req, res, next) => {
  try {
    const datos = verificarEnlace(req.params.token);
    if (!datos) {
      return res
        .status(410)
        .type("text/plain; charset=utf-8")
        .send("Este enlace venció o no es válido. Pedile a la distribuidora que te lo reenvíe.");
    }
    // La distribuidora tiene que seguir activa
    const [[dist]] = await pool.query(
      "SELECT id FROM distribuidoras WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1",
      [datos.d],
    );
    if (!dist) return res.status(410).type("text/plain; charset=utf-8").send("Documento no disponible.");

    let buffer;
    let nombre;
    if (datos.t === "remito") {
      buffer = await documentosPdfService.remito(datos.d, datos.i, datos.f === "ticket" ? "ticket" : "a4");
      nombre = `remito-${datos.i}.pdf`;
    } else if (datos.t === "presupuesto") {
      const r = await documentosPdfService.presupuesto(datos.d, datos.i);
      buffer = r.buffer;
      nombre = `presupuesto-${r.numero}.pdf`;
    } else if (datos.t === "recibo") {
      buffer = await documentosPdfService.recibo(datos.d, datos.i);
      nombre = `recibo-${datos.i}.pdf`;
    } else {
      const r = await documentosPdfService.estadoCuenta(datos.d, datos.i, { desde: datos.de, hasta: datos.ha });
      buffer = r.buffer;
      nombre = `estado-de-cuenta-${r.hasta}.pdf`;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${nombre}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    return res.send(buffer);
  } catch (error) {
    if (error.statusCode === 404) {
      return res.status(410).type("text/plain; charset=utf-8").send("Documento no disponible.");
    }
    next(error);
  }
});

module.exports = router;
