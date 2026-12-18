/**
 * Modo solo lectura por falta de pago (migración 021): desde el día 6 de vencida la
 * suscripción no se cargan pedidos, presupuestos ni compras nuevos. Se puede entrar,
 * consultar y cobrar. El SuperAdmin no queda bloqueado (soporte).
 */
const suscripciones = require("../services/suscripciones.service");

function bloqueaSiVencida(quien = "interno") {
  return async (req, res, next) => {
    try {
      if (req.user?.role === "SUPERADMIN" || !req.distribuidoraId) return next();
      const { estado } = await suscripciones.estado(req.distribuidoraId);
      if (estado !== "SOLO_LECTURA") return next();
      const mensaje =
        quien === "interno"
          ? req.user?.role === "ADMIN"
            ? "El abono del sistema está vencido: está en modo solo lectura. Regularizalo desde Mi suscripción para volver a cargar pedidos."
            : "El sistema está en modo solo lectura. Avisale a Administración."
          : "En este momento no estamos tomando pedidos por acá. Comunicate con la distribuidora.";
      return res.status(402).json({ success: false, codigo: "SUSCRIPCION_VENCIDA", message: mensaje });
    } catch (e) {
      // Si no se puede saber, no se bloquea
      return next();
    }
  };
}

module.exports = { bloqueaSiVencida };
