/**
 * Utilidades de test: reemplaza el pool de MySQL por uno simulado y levanta
 * la app en un puerto efímero. No requiere base de datos real.
 *
 * Cada test registra "handlers": { match: RegExp, result: rows | fn(params, sql) }.
 * Toda consulta ejecutada queda en `db.log` para poder verificar el SQL emitido.
 */
const path = require("path");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = "test-secret-con-longitud-suficiente-para-pruebas-123";
process.env.NODE_ENV = "test";
process.env.TRUST_PROXY = "0";

const db = {
  handlers: [],
  log: [],
  reset() {
    this.handlers = [];
    this.log = [];
  },
  on(match, result) {
    this.handlers.push({ match, result });
    return this;
  },
  async run(sql, params = []) {
    const flat = sql.replace(/\s+/g, " ").trim();
    this.log.push({ sql: flat, params });
    for (const h of this.handlers) {
      if (h.match.test(flat)) {
        const out =
          typeof h.result === "function" ? h.result(params, flat) : h.result;
        return [out, []];
      }
    }
    // Por defecto: SELECT sin filas, escritura sin efecto
    if (/^\s*SELECT/i.test(flat)) return [[], []];
    return [{ affectedRows: 1, insertId: 1 }, []];
  },
  queries(regex) {
    return this.log.filter((q) => regex.test(q.sql));
  },
};

const fakeConnection = {
  query: (sql, params) => db.run(sql, params),
  beginTransaction: async () => db.log.push({ sql: "BEGIN", params: [] }),
  commit: async () => db.log.push({ sql: "COMMIT", params: [] }),
  rollback: async () => db.log.push({ sql: "ROLLBACK", params: [] }),
  release: () => {},
};

const fakePool = {
  query: (sql, params) => db.run(sql, params),
  getConnection: async () => fakeConnection,
};

const dbPath = path.resolve(__dirname, "../src/config/db.js");
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: fakePool,
};

const app = require("../src/app");

let server;
let baseUrl;

async function start() {
  if (server) return baseUrl;
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  return baseUrl;
}

async function stop() {
  if (server) await new Promise((r) => server.close(r));
  server = null;
}

async function request(method, url, { body, token, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${url}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

const staffToken = (role = "ADMIN", extra = {}) =>
  jwt.sign(
    { userId: 7, distribuidoraId: 1, role, type: "STAFF", ...extra },
    process.env.JWT_SECRET,
  );

const comercioToken = (comercioId = 50, distribuidoraId = 1) =>
  jwt.sign(
    { comercioId, distribuidoraId, type: "COMERCIO_B2B" },
    process.env.JWT_SECRET,
  );

/** Distribuidora activa para requireInternalTenant / resolvePublicTenant */
function tenantActivo(overrides = {}, usuario = {}) {
  const row = {
    id: 1,
    nombre_fantasia: "Distri Test",
    slug: "distri-test",
    plan_type: "FULL",
    has_web_portal: 1,
    has_ai_addon: 1,
    max_preventistas: 3,
    is_active: 1,
    ...overrides,
  };
  db.on(/FROM distribuidoras WHERE slug = \?/, [row]);
  // Panel interno: distribuidora + estado del usuario (por defecto activo, rol del token)
  db.on(/FROM distribuidoras d LEFT JOIN users u/, () => [
    { ...row, usuario_activo: usuario.activo ?? 1, usuario_rol: usuario.rol },
  ]);
  return row;
}

module.exports = {
  db,
  start,
  stop,
  request,
  staffToken,
  comercioToken,
  tenantActivo,
};
