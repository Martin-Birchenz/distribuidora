const pool = require("../config/db");

/**
 * Registro de auditoría. Nunca interrumpe la operación principal:
 * si falla la escritura, solo se informa en el log del servidor.
 */
async function registrarAuditoria({
  distribuidoraId,
  usuarioId = null,
  accion,
  entidad,
  entidadId = null,
  detalle,
}) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (distribuidora_id, usuario_id, accion, entidad, entidad_id, detalle)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        distribuidoraId,
        usuarioId || null,
        accion,
        entidad,
        entidadId || null,
        String(detalle || "").slice(0, 500),
      ],
    );
  } catch (err) {
    console.error("[audit_logs] No se pudo registrar:", err.message);
  }
}

/** Atajo para usar desde rutas: toma tenant y usuario de la request. */
function auditar(req, accion, entidad, entidadId, detalle) {
  return registrarAuditoria({
    distribuidoraId: req.distribuidoraId,
    usuarioId: req.user?.userId,
    accion,
    entidad,
    entidadId,
    detalle,
  });
}

module.exports = { registrarAuditoria, auditar };
