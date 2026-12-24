const clienteService = require("../services/cliente.service");
const { sendSuccess } = require("../middlewares/response.middleware");
const importarComercios = require("../services/importarComercios.service");
const { escribirXlsx } = require("../utils/planilla");
const { auditar } = require("../services/audit.service");

class ClienteController {
  async listar(req, res, next) {
    try {
      const data = await clienteService.listarComercios(
        req.distribuidoraId,
        req.query,
      );
      return sendSuccess(res, data, "Comercios clientes obtenidos");
    } catch (error) {
      next(error);
    }
  }

  async crear(req, res, next) {
    try {
      const data = await clienteService.crearComercio(
        req.distribuidoraId,
        req.user.userId,
        req.body,
      );
      auditar(
        req,
        "CLIENTE_CREADO",
        "cliente_comercio",
        data.id,
        `Alta de ${data.nombre_fantasia}${data.current_balance ? ` con saldo inicial $${data.current_balance}` : ""}`,
      );
      return sendSuccess(res, data, "Comercio cliente registrado", 201);
    } catch (error) {
      next(error);
    }
  }

  plantillaExcel(req, res) {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", 'attachment; filename="plantilla_comercios.xlsx"');
    return res.send(escribirXlsx(importarComercios.PLANTILLA, "Comercios"));
  }

  async importarExcel(req, res, next) {
    try {
      if (!req.file) throw Object.assign(new Error("Adjuntá un archivo Excel (.xlsx) o .csv"), { statusCode: 400 });
      const data = await importarComercios.importar(req.distribuidoraId, req.user.userId, req.file.buffer, req.file.originalname);
      auditar(req, "IMPORTACION_EXCEL", "cliente_comercio", null, `Excel "${req.file.originalname}": ${data.creados} comercios nuevos`);
      return sendSuccess(res, data, `${data.creados} comercios cargados`);
    } catch (error) {
      return next(error);
    }
  }

  async actualizar(req, res, next) {
    try {
      const data = await clienteService.actualizarComercio(
        req.distribuidoraId,
        Number(req.params.id),
        req.body,
      );
      const cambios = Object.keys(req.body)
        .map((k) => (k === "web_pin" ? "PIN web" : k))
        .join(", ");
      auditar(
        req,
        "CLIENTE_ACTUALIZADO",
        "cliente_comercio",
        Number(req.params.id),
        `Comercio #${req.params.id}: ${cambios}${req.body.credit_limit !== undefined ? ` (límite $${req.body.credit_limit})` : ""}`,
      );
      return sendSuccess(res, data, "Comercio cliente actualizado");
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new ClienteController();
