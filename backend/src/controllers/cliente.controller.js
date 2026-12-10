const clienteService = require("../services/cliente.service");
const { sendSuccess } = require("../middlewares/response.middleware");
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
