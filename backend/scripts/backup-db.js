// Respaldo completo de la base de datos en un archivo .sql.gz (no necesita mysqldump).
//
// Uso (desde la carpeta backend, con el .env que apunta a la base que querés respaldar):
//   node scripts/backup-db.js                 -> guarda en backend/backups/gestormayorista-AAAA-MM-DD_HHMM.sql.gz
//   node scripts/backup-db.js --carpeta=D:\respaldos --guardar=8
//
// El archivo trae las tablas y todos sus datos. Para volver atrás se ejecuta como cualquier
// script SQL (ver backend/scripts/RESPALDO.md). El script SOLO LEE la base: no modifica nada.

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const LOTE = 200;
const MARCA_FINAL = "-- FIN DEL RESPALDO";

const escapar = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (Buffer.isBuffer(v)) return v.length ? `X'${v.toString("hex")}'` : "''";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof Date) return `'${v.toISOString().slice(0, 19).replace("T", " ")}'`;
  const texto = typeof v === "object" ? JSON.stringify(v) : String(v);
  return `'${texto
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\0/g, "\\0")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\x1a/g, "\\Z")}'`;
};
const nombreSeguro = (t) => `\`${String(t).replace(/`/g, "``")}\``;

// Escribe el respaldo en `salida` (algo con .write). `conn` es una conexión mysql2/promise.
async function escribirRespaldo(conn, salida, { baseDatos = "", ahora = new Date() } = {}) {
  const resumen = { tablas: 0, filas: 0 };
  // Aiven usa el modo ANSI: sin esto las tablas salen con comillas dobles y el respaldo no se puede restaurar.
  await conn.query("SET SESSION sql_mode = ''");
  // Una sola foto de toda la base: lo que se cargue mientras tanto no deja tablas desparejas
  await conn.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
  salida.write(`-- Respaldo de ${baseDatos || "la base"} - ${ahora.toISOString()}\n`);
  salida.write("SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS=0;\nSET UNIQUE_CHECKS=0;\nSET SQL_MODE='NO_AUTO_VALUE_ON_ZERO';\n\n");
  const [lista] = await conn.query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'");
  const tablas = lista.map((r) => Object.values(r)[0]).sort();
  for (const tabla of tablas) {
    const q = nombreSeguro(tabla);
    const [[crear]] = await conn.query(`SHOW CREATE TABLE ${q}`);
    const ddl = crear["Create Table"] || Object.values(crear)[1];
    salida.write(`-- Tabla ${tabla}\nDROP TABLE IF EXISTS ${q};\n${ddl};\n`);
    let desde = 0;
    for (;;) {
      const [filas] = await conn.query(`SELECT * FROM ${q} LIMIT ${LOTE} OFFSET ${desde}`);
      if (!filas.length) break;
      const columnas = Object.keys(filas[0]).map(nombreSeguro).join(", ");
      const valores = filas.map((f) => `(${Object.values(f).map(escapar).join(", ")})`).join(",\n");
      salida.write(`INSERT INTO ${q} (${columnas}) VALUES\n${valores};\n`);
      resumen.filas += filas.length;
      desde += filas.length;
      if (filas.length < LOTE) break;
    }
    salida.write("\n");
    resumen.tablas += 1;
  }
  salida.write(`SET FOREIGN_KEY_CHECKS=1;\nSET UNIQUE_CHECKS=1;\n${MARCA_FINAL}\n`);
  return resumen;
}

function opcion(nombre, porDefecto) {
  const arg = process.argv.find((a) => a.startsWith(`--${nombre}=`));
  return arg ? arg.slice(nombre.length + 3) : porDefecto;
}

async function main() {
  require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });
  const mysql = require("mysql2/promise");
  for (const v of ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"]) {
    if (!process.env[v]) throw new Error(`Falta ${v} en el archivo .env`);
  }
  const carpeta = path.resolve(opcion("carpeta", path.join(__dirname, "..", "backups")));
  const guardar = Math.max(1, Number(opcion("guardar", "8")) || 8);
  fs.mkdirSync(carpeta, { recursive: true });

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : undefined,
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    charset: "utf8mb4",
  });
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, "0");
  const nombre = `gestormayorista-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}.sql.gz`;
  const destino = path.join(carpeta, nombre);
  const gz = zlib.createGzip();
  const archivo = fs.createWriteStream(destino);
  gz.pipe(archivo);
  const terminado = new Promise((ok, mal) => { archivo.on("finish", ok); archivo.on("error", mal); gz.on("error", mal); });
  try {
    const r = await escribirRespaldo(conn, gz, { baseDatos: process.env.DB_NAME, ahora: d });
    gz.end();
    await terminado;
    // Verificación: se vuelve a leer el archivo y se comprueba que llegó hasta el final.
    const texto = zlib.gunzipSync(fs.readFileSync(destino)).toString("utf8");
    if (!texto.trimEnd().endsWith(MARCA_FINAL)) throw new Error("El respaldo quedó incompleto");
    const mb = (fs.statSync(destino).size / 1024 / 1024).toFixed(2);
    console.log(`Respaldo listo: ${destino}\n${r.tablas} tablas, ${r.filas} filas, ${mb} MB (comprimido).`);
    // Se conservan solo los últimos `guardar` respaldos de esta carpeta.
    const viejos = fs.readdirSync(carpeta).filter((f) => /^gestormayorista-.*\.sql\.gz$/.test(f)).sort().reverse().slice(guardar);
    for (const f of viejos) fs.unlinkSync(path.join(carpeta, f));
    if (viejos.length) console.log(`Se borraron ${viejos.length} respaldos viejos (se guardan los últimos ${guardar}).`);
  } catch (e) {
    gz.destroy();
    try { fs.unlinkSync(destino); } catch { /* no se llegó a crear */ }
    throw e;
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(`No se pudo hacer el respaldo: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { escribirRespaldo, escapar };
