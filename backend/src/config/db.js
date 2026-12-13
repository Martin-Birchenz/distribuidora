const fs = require("fs");
const mysql = require("mysql2/promise");
require("dotenv").config({ quiet: true });

/**
 * SSL hacia MySQL gestionado (Aiven, PlanetScale, RDS):
 * - DB_SSL=true + DB_SSL_CA=/ruta/ca.pem (o el PEM en DB_SSL_CA_PEM) → verifica el certificado.
 * - DB_SSL=true sin CA → cifra pero no verifica (comportamiento anterior).
 */
function buildSsl() {
  if (process.env.DB_SSL !== "true") return undefined;
  const caPem =
    process.env.DB_SSL_CA_PEM ||
    (process.env.DB_SSL_CA ? fs.readFileSync(process.env.DB_SSL_CA, "utf8") : null);
  if (caPem) return { ca: caPem, rejectUnauthorized: true };
  console.warn(
    "[seguridad] DB_SSL activo sin certificado CA: la conexión no verifica la identidad del servidor. Configurá DB_SSL_CA.",
  );
  return { rejectUnauthorized: false };
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  queueLimit: 0,
  decimalNumbers: true,
  connectionLimit: Number(process.env.DB_POOL_SIZE) || 10,
  ssl: buildSsl(),
});

module.exports = pool;
