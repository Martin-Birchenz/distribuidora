const pedidoService = require("../services/pedido.service");
const pool = require("../config/db");
const cuentaCorrienteService = require("../services/cuentaCorriente.service");
const { sendSuccess } = require("../middlewares/response.middleware");
const remitoPdfService = require("../services/remitoPdf.service");
const { auditar } = require("../services/audit.service");
const { ADMIN_ROLES } = require("../middlewares/auth.middleware");

class PedidoController {
  async crearInterno(req, res, next) {
    try {
      const esAdmin = ADMIN_ROLES.includes(req.user.role);
      const origen =
        req.user.role === "PREVENTISTA" ? "CALLE_APP" : "ADMIN_MANUAL";
      // Pedido tomado sin conexión: se deja constancia de cuándo lo tomó el preventista
      let notas = req.body.notas || null;
      if (req.body.tomado_en) {
        const cuando = new Date(req.body.tomado_en).toLocaleString("es-AR", {
          timeZone: "America/Argentina/Buenos_Aires",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        });
        notas = `[Tomado sin conexión ${cuando}]${notas ? ` ${notas}` : ""}`.slice(0, 1000);
      }
      const result = await pedidoService.crearPedidoTransaccional({
        distribuidoraId: req.distribuidoraId,
        userId: req.user.userId,
        payload: { ...req.body, notas, origen },
        // Solo quien tiene el permiso "elegir la lista" (Administración siempre) puede
        // aplicar una lista distinta a la asignada al comercio
        usarListaDelCliente: !(esAdmin || (await require("../services/permisos.service").deReq(req)).elegir_lista),
      });
      if (result.duplicado) {
        return sendSuccess(res, result, "Este pedido ya se había recibido", 200);
      }
      auditar(
        req,
        "PEDIDO_CREADO",
        "pedido",
        result.pedidoId,
        `Pedido ${result.numeroPedido} por $${result.total} (${result.listaAplicada}, ${result.estado})`,
      );
      return sendSuccess(res, result, "Pedido registrado correctamente", 201);
    } catch (error) {
      next(error);
    }
  }

  async crearPublico(req, res, next) {
    try {
      const comercioId = req.comercio?.comercioId || null;

      if (!comercioId && (!req.body.guest_nombre || !req.body.guest_telefono)) {
        const err = new Error(
          "Completá tu nombre y un teléfono de contacto para enviar el pedido.",
        );
        err.statusCode = 400;
        throw err;
      }

      const condicionPago =
        comercioId && req.body.condicion_pago === "CUENTA_CORRIENTE"
          ? "CUENTA_CORRIENTE"
          : req.body.condicion_pago === "TRANSFERENCIA"
            ? "TRANSFERENCIA"
            : "CONTADO_ENTREGA";

      const [[settings]] = await pool.query(
        `SELECT min_order_web FROM distribuidora_settings WHERE distribuidora_id = ? LIMIT 1`,
        [req.distribuidoraId],
      );

      const result = await pedidoService.crearPedidoTransaccional({
        distribuidoraId: req.distribuidoraId,
        pedidoMinimo: Number(settings?.min_order_web || 0),
        userId: null,
        payload: {
          ...req.body,
          cliente_comercio_id: comercioId,
          // Invitados compran a precio minorista; los comercios con su lista asignada
          lista_aplicada: "MINORISTA",
          condicion_pago: condicionPago,
          origen: comercioId ? "WEB_B2B" : "WEB_MINORISTA",
        },
        usarListaDelCliente: Boolean(comercioId),
      });

      return sendSuccess(res, result, "Pedido enviado a la distribuidora", 201);
    } catch (error) {
      next(error);
    }
  }

  async listar(req, res, next) {
    try {
      const data = await pedidoService.listarPedidos(
        req.distribuidoraId,
        req.query,
      );
      return sendSuccess(res, data, "Pedidos obtenidos");
    } catch (error) {
      next(error);
    }
  }

  async detalle(req, res, next) {
    try {
      const data = await pedidoService.obtenerDetallePedido(
        req.distribuidoraId,
        Number(req.params.id),
      );
      return sendSuccess(res, data, "Detalle de pedido obtenido");
    } catch (error) {
      next(error);
    }
  }

  async cambiarEstado(req, res, next) {
    try {
      const data = await pedidoService.cambiarEstadoPedido(
        req.distribuidoraId,
        req.user.userId,
        req.user.role,
        Number(req.params.id),
        req.body.estado,
        await require("../services/permisos.service").deReq(req),
      );
      if (data.estado_anterior) {
        auditar(
          req,
          "PEDIDO_ESTADO",
          "pedido",
          data.id,
          `${data.numero_pedido}: ${data.estado_anterior} → ${data.estado}`,
        );
      }
      return sendSuccess(res, data, "Estado del pedido actualizado");
    } catch (error) {
      next(error);
    }
  }

  async hojaCarga(req, res, next) {
    try {
      const data = await pedidoService.generarHojaCargaCamion(
        req.distribuidoraId,
        req.query,
      );
      return sendSuccess(res, data, "Comanda consolidada de carga generada");
    } catch (error) {
      next(error);
    }
  }

  async getCuentaCorrienteCliente(req, res, next) {
    try {
      const data = await cuentaCorrienteService.obtenerMovimientosCliente(
        req.distribuidoraId,
        Number(req.params.clienteId),
      );
      return sendSuccess(res, data, "Cuenta corriente obtenida");
    } catch (error) {
      next(error);
    }
  }

  async postCobranza(req, res, next) {
    try {
      const data = await cuentaCorrienteService.registrarCobranza(
        req.distribuidoraId,
        req.user.userId,
        req.body,
      );
      auditar(
        req,
        "COBRANZA",
        "cliente_comercio",
        req.body.cliente_comercio_id,
        `Cobranza ${req.body.metodo_pago} $${data.monto_abonado} a ${data.comercio}. Saldo: $${data.saldo_actual}`,
      );
      return sendSuccess(
        res,
        data,
        "Cobranza registrada en cuenta corriente",
        201,
      );
    } catch (error) {
      next(error);
    }
  }

  async getResumenDeudores(req, res, next) {
    try {
      const data = await cuentaCorrienteService.resumenSaldosDeudores(
        req.distribuidoraId,
      );
      return sendSuccess(res, data, "Resumen de saldos deudores obtenido");
    } catch (error) {
      next(error);
    }
  }

  async descargarRemitoPdf(req, res, next) {
    try {
      const pedidoId = Number(req.params.id);
      const formato = req.query.formato === "ticket" ? "ticket" : "a4";
      const pdfBuffer = await remitoPdfService.generarRemitoBuffer(
        req.distribuidoraId,
        pedidoId,
        formato,
      );

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `inline; filename="remito_pedido_${pedidoId}_${formato}.pdf"`,
      );
      return res.send(pdfBuffer);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new PedidoController();
