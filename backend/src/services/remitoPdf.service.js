const documentosPdfService = require("./documentosPdf.service");

/** Compatibilidad: el remito ahora se arma en documentosPdf.service. */
class RemitoPdfService {
  generarRemitoBuffer(distribuidoraId, pedidoId, formato = "a4") {
    return documentosPdfService.remito(distribuidoraId, pedidoId, String(formato).toLowerCase() === "ticket" ? "ticket" : "a4");
  }
}

module.exports = new RemitoPdfService();
