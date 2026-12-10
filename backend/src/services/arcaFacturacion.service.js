const { z } = require("zod");

const emitirLoteSchema = z.object({
  pedido_ids: z
    .array(z.coerce.number().int().positive())
    .min(1, "Seleccioná al menos un pedido")
    .max(200),
  punto_venta: z.coerce.number().int().positive().default(1),
});

/**
 * Facturación electrónica ARCA (WSAA + WSFEv1).
 *
 * La versión anterior generaba un CAE inventado y guardaba el comprobante como
 * AUTORIZADO sin comunicarse con ARCA. Eso produce comprobantes sin validez
 * fiscal que parecen reales, así que se desactivó.
 *
 * Para habilitarla hace falta la integración real:
 *   1. Certificado X.509 por distribuidora (homologación y producción).
 *   2. Ticket de acceso WSAA (LoginCms) cacheado ~12 h.
 *   3. FECompUltimoAutorizado + FECAESolicitar en WSFEv1 por punto de venta.
 *   4. Guardar el CAE devuelto por ARCA y su vencimiento.
 * Ver docs/AUDITORIA.md, etapa 3.
 */
class ArcaFacturacionService {
  estaHabilitada() {
    return false;
  }

  async emitirLoteFacturas(distribuidoraId, payload) {
    emitirLoteSchema.parse(payload);
    const err = new Error(
      "La facturación electrónica con ARCA todavía no está conectada. No se emitió ningún comprobante: facturá estos pedidos desde tu sistema fiscal habitual.",
    );
    err.statusCode = 501;
    throw err;
  }
}

module.exports = new ArcaFacturacionService();
