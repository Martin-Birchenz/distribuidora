const crypto = require("node:crypto");
const pool = require("../config/db");

/**
 * Autenticación del bot de WhatsApp (servidor a servidor).
 *
 * El motor de chatbots manda `Authorization: Bearer <BOT_API_KEY>`. La clave es la
 * misma variable en los dos servidores y nunca viaja al navegador. Además verifica
 * que la distribuidora de la ruta exista y esté activa.
 */
function claveValida(recibida) {
  const esperada = process.env.BOT_API_KEY;
  if (!esperada || esperada.length < 32 || typeof recibida !== "string") return false;
  const a = crypto.createHash("sha256").update(recibida).digest();
  const b = crypto.createHash("sha256").update(esperada).digest();
  return crypto.timingSafeEqual(a, b);
}

async function botAuth(req, res, next) {
  if (!process.env.BOT_API_KEY) {
    return res.status(503).json({ success: false, message: "La conexión con el bot no está configurada (falta BOT_API_KEY)." });
  }
  const [tipo, clave] = String(req.headers.authorization || "").split(" ");
  if (tipo !== "Bearer" || !claveValida(clave)) {
    return res.status(401).json({ success: false, message: "Clave del bot inválida" });
  }
  const id = Number.parseInt(req.params.distribuidoraId, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ success: false, message: "Distribuidora inválida" });
  }
  try {
    const [[dist]] = await pool.query(
      "SELECT id, nombre_fantasia, is_active FROM distribuidoras WHERE id = ? AND deleted_at IS NULL LIMIT 1",
      [id],
    );
    if (!dist || !Number(dist.is_active)) {
      return res.status(404).json({ success: false, message: "Distribuidora inexistente o inactiva" });
    }
    req.distribuidoraId = id;
    req.distribuidora = dist;
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = { botAuth };
