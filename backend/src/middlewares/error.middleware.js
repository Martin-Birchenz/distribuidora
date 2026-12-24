const { ZodError } = require("zod");
const { avisarError } = require("../services/alertas.service");

const errorHandler = (err, req, res, next) => {
  const timestamp = new Date().toISOString();

  if (err instanceof ZodError) {
    const issues = err.issues || [];
    return res.status(400).json({
      success: false,
      message: issues[0]?.message
        ? `Datos inválidos: ${issues[0].message}`
        : "Error de validación en los datos enviados",
      errors: issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
      timestamp,
    });
  }

  // Un id que no es número en la dirección (/pedidos/undefined) llega a MySQL como NaN
  if (err.code === "ER_BAD_FIELD_ERROR" && /Unknown column 'NaN'/.test(err.sqlMessage || err.message || "")) {
    return res.status(400).json({ success: false, message: "Identificador inválido", timestamp });
  }

  // JSON mal formado en el body
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      message: "El cuerpo de la solicitud no es un JSON válido",
      timestamp,
    });
  }

  if (err.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      message: "La solicitud es demasiado grande",
      timestamp,
    });
  }

  // Errores de subida de archivos (multer)
  if (err.name === "MulterError") {
    return res.status(400).json({
      success: false,
      message:
        err.code === "LIMIT_FILE_SIZE"
          ? "El archivo supera el tamaño máximo de 10 MB"
          : "No se pudo procesar el archivo subido",
      timestamp,
    });
  }

  if (err.code === "ER_DUP_ENTRY") {
    return res.status(409).json({
      success: false,
      message:
        "Ya existe un registro con ese identificador único en esta distribuidora",
      timestamp,
    });
  }

  if (err.code === "ER_NO_REFERENCED_ROW_2" || err.code === "ER_NO_REFERENCED_ROW") {
    return res.status(400).json({
      success: false,
      message: "Alguno de los datos relacionados no existe (categoría, comercio o producto)",
      timestamp,
    });
  }

  const statusCode = err.statusCode || 500;
  const message =
    statusCode >= 500 && !err.statusCode
      ? "Error interno del servidor"
      : err.message || "Error interno del servidor";

  if (!err.statusCode || statusCode === 500) {
    console.error(`[Server Error] ${req.method} ${req.originalUrl}:`, err);
    // La ruta sin valores: la dirección completa puede traer datos o enlaces firmados
    avisarError(`${req.method} ${req.route?.path || "ruta sin identificar"}`, err);
  }

  const body = { success: false, message, timestamp };
  // Código de error para la pantalla (por ejemplo FALTA_MIGRACION, que muestra el aviso de migración)
  if (err.statusCode && typeof err.codigo === "string") body.codigo = err.codigo;
  if (Array.isArray(err.validationErrors)) {
    body.errors = err.validationErrors;
  }

  return res.status(statusCode).json(body);
};

module.exports = { errorHandler };
