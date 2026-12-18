const pool = require("../config/db");

/**
 * Detecta si una migración opcional ya se aplicó (si existen sus tablas), para que
 * las funciones nuevas avisen "falta aplicar la migración" en lugar de romperse.
 * El resultado positivo se guarda; el negativo se vuelve a consultar cada minuto.
 */
const cache = new Map();

async function existenTablas(tablas) {
  const clave = tablas.join(",");
  const c = cache.get(clave);
  if (c && (c.ok || Date.now() - c.en < 60_000)) return c.ok;
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (?)`,
    [tablas],
  );
  const ok = Number(rows[0]?.n) === tablas.length;
  cache.set(clave, { ok, en: Date.now() });
  return ok;
}

/** Igual que existenTablas, para una columna agregada por una migración (ALTER TABLE). */
async function existeColumna(tabla, columna) {
  const clave = `col:${tabla}.${columna}`;
  const c = cache.get(clave);
  if (c && (c.ok || Date.now() - c.en < 60_000)) return c.ok;
  const [rows] = await pool.query(
    `SELECT COUNT(*) AS n FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tabla, columna],
  );
  const ok = Number(rows[0]?.n) === 1;
  cache.set(clave, { ok, en: Date.now() });
  return ok;
}

function requiereMigracion(tablas, migracion) {
  return async (req, res, next) => {
    try {
      if (await existenTablas(tablas)) return next();
      return res.status(503).json({
        success: false,
        codigo: "FALTA_MIGRACION",
        message: `Esta función necesita aplicar la migración ${migracion} en la base de datos (ver backend/db/migrations).`,
      });
    } catch (err) {
      return next(err);
    }
  };
}

const _limpiarCache = () => cache.clear();

module.exports = { existenTablas, existeColumna, requiereMigracion, _limpiarCache };
