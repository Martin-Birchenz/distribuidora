const jwt = require("jsonwebtoken");

const STAFF_ROLES = ["SUPERADMIN", "ADMIN", "DEPOSITO", "PREVENTISTA", "REPARTIDOR"];
const ADMIN_ROLES = ["SUPERADMIN", "ADMIN"];

function unauthorized(message) {
  const error = new Error(message);
  error.statusCode = 401;
  return error;
}

function readBearer(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  return authHeader.slice(7).trim() || null;
}

/**
 * Autenticación del personal de la distribuidora (panel interno y SuperAdmin).
 * Rechaza explícitamente los tokens de comercios del portal B2B: comparten
 * JWT_SECRET, así que sin este control un comercio podría operar el panel.
 */
const authenticate = (req, res, next) => {
  try {
    const token = readBearer(req);
    if (!token) throw unauthorized("Token de autenticación no proporcionado");

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      throw unauthorized("Sesión inválida o expirada");
    }

    const esTokenStaff =
      (decoded.type === undefined || decoded.type === "STAFF") &&
      STAFF_ROLES.includes(decoded.role) &&
      Number.isInteger(decoded.userId);

    if (!esTokenStaff) throw unauthorized("Sesión inválida o expirada");

    req.user = {
      userId: decoded.userId,
      distribuidoraId: decoded.distribuidoraId ?? null,
      role: decoded.role,
    };

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Lee (si existe) el token de un comercio B2B del portal público.
 * Nunca falla: un token ausente, vencido o de otra distribuidora deja
 * req.comercio en null y la request sigue como invitado.
 */
const optionalComercio = (req, res, next) => {
  req.comercio = null;
  const token = readBearer(req);
  if (!token) return next();
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (
      decoded.type === "COMERCIO_B2B" &&
      Number(decoded.distribuidoraId) === Number(req.distribuidoraId) &&
      Number.isInteger(decoded.comercioId)
    ) {
      req.comercio = { comercioId: decoded.comercioId };
    }
  } catch {
    // Token inválido o vencido: se continúa como invitado.
  }
  next();
};

const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "Acceso denegado: permisos insuficientes para esta operación",
      });
    }
    next();
  };
};

module.exports = {
  authenticate,
  optionalComercio,
  requireRole,
  STAFF_ROLES,
  ADMIN_ROLES,
};
