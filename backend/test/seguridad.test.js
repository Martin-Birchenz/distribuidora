const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const h = require("./helpers");
const { loginLimiter, pinLimiter } = require("../src/middlewares/rateLimit.middleware");

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  loginLimiter.reset();
  pinLimiter.reset();
});

test("un token de comercio B2B no puede usar el panel interno", async () => {
  h.tenantActivo();
  const token = h.comercioToken();

  for (const [method, url, body] of [
    ["GET", "/internal/clientes"],
    ["GET", "/internal/pedidos"],
    ["GET", "/internal/productos"],
    [
      "POST",
      "/internal/cuentas-corrientes/cobranzas",
      { cliente_comercio_id: 50, metodo_pago: "EFECTIVO", monto: 100000 },
    ],
    ["POST", "/internal/reparto/cobros", { cliente_comercio_id: 50, monto: 5000 }],
  ]) {
    const res = await h.request(method, url, { token, body });
    assert.equal(res.status, 401, `${method} ${url} debería rechazarse`);
  }
  assert.equal(
    h.db.queries(/clientes_comercios|cuenta_corriente/).length,
    0,
    "no debe tocar la base con un token de comercio",
  );
});

test("un token de personal emitido antes del cambio (sin type) sigue funcionando", async () => {
  h.tenantActivo();
  const legacy = jwt.sign(
    { userId: 3, distribuidoraId: 1, role: "PREVENTISTA" },
    process.env.JWT_SECRET,
  );
  const res = await h.request("GET", "/internal/clientes", { token: legacy });
  assert.equal(res.status, 200);
});

test("tokens con rol desconocido o firma inválida se rechazan", async () => {
  h.tenantActivo();
  const rolRaro = h.staffToken("HACKER");
  assert.equal((await h.request("GET", "/internal/clientes", { token: rolRaro })).status, 401);

  const otraFirma = jwt.sign({ userId: 1, distribuidoraId: 1, role: "ADMIN" }, "otra-clave");
  assert.equal((await h.request("GET", "/internal/clientes", { token: otraFirma })).status, 401);
});

test("distribuidora suspendida bloquea al personal pero no al SuperAdmin en modo soporte", async () => {
  h.tenantActivo({ is_active: 0 });
  const admin = await h.request("GET", "/internal/clientes", { token: h.staffToken("ADMIN") });
  assert.equal(admin.status, 403);

  const soporte = await h.request("GET", "/internal/clientes", {
    token: h.staffToken("SUPERADMIN", { distribuidoraId: null }),
    headers: { "x-distribuidora-id": "1" },
  });
  assert.equal(soporte.status, 200);
});

test("login interno limita intentos por IP y email", async () => {
  let ultimo;
  for (let i = 0; i < 11; i++) {
    ultimo = await h.request("POST", "/auth/login", {
      body: { email: "admin@x.com", password: "incorrecta" },
    });
  }
  assert.equal(ultimo.status, 429);
});

test("login interno no revela si el usuario existe o está deshabilitado", async () => {
  h.db.on(/FROM users u/, [
    { id: 1, password_hash: "$2b$10$abcdefghijklmnopqrstuuJ0vLqgYFh3Aqf5Hk1x2b0oYmT7k3V2e", is_active: 0, role: "ADMIN", distribuidora_activa: 1 },
  ]);
  const res = await h.request("POST", "/auth/login", {
    body: { email: "deshabilitado@x.com", password: "cualquiera" },
  });
  assert.equal(res.status, 401);
  assert.equal(res.body.message, "Credenciales inválidas");
});

test("login por PIN del portal está limitado a 5 intentos", async () => {
  h.tenantActivo();
  let ultimo;
  for (let i = 0; i < 6; i++) {
    ultimo = await h.request("POST", "/public/t/distri-test/login-comercio", {
      body: { identificador: "20-12345678-9", pin: "0000" },
    });
  }
  assert.equal(ultimo.status, 429);
});

test("el catálogo público solo expone un precio: minorista para invitados", async () => {
  h.tenantActivo();
  h.db.on(/FROM productos p/, [{ id: 1, nombre: "Yerba", precio: 100, stock_actual: 5 }]);
  const res = await h.request("GET", "/public/t/distri-test/catalogo");
  assert.equal(res.status, 200);
  assert.equal(res.body.data.lista_aplicada, "MINORISTA");

  const [q] = h.db.queries(/FROM productos p/);
  assert.match(q.sql, /p\.precio_minorista AS precio/);
  assert.doesNotMatch(q.sql, /precio_especial|precio_mayorista|costo_reposicion/);
});

test("el catálogo público usa la lista asignada al comercio logueado", async () => {
  h.tenantActivo();
  h.db.on(/SELECT lista_precio_default FROM clientes_comercios/, [
    { lista_precio_default: "ESPECIAL" },
  ]);
  const res = await h.request("GET", "/public/t/distri-test/catalogo", {
    token: h.comercioToken(50),
  });
  assert.equal(res.body.data.lista_aplicada, "ESPECIAL");
  const [q] = h.db.queries(/FROM productos p/);
  assert.match(q.sql, /p\.precio_especial AS precio/);
});

test("un token de comercio de otra distribuidora se trata como invitado", async () => {
  h.tenantActivo();
  const res = await h.request("GET", "/public/t/distri-test/catalogo", {
    token: h.comercioToken(50, 999),
  });
  assert.equal(res.body.data.lista_aplicada, "MINORISTA");
});

test("las funciones de IA requieren el add-on contratado", async () => {
  h.tenantActivo({ has_ai_addon: 0 });
  const res = await h.request("POST", "/internal/pedidos/parse-whatsapp", {
    token: h.staffToken("PREVENTISTA"),
    body: { texto: "2 yerbas" },
  });
  assert.equal(res.status, 402);
});

test("sin facturación ARCA configurada no se escribe ningún comprobante (ni se inventa un CAE)", async () => {
  h.tenantActivo();
  require("../src/utils/esquema")._limpiarCache();
  const res = await h.request("POST", "/internal/facturacion/lote", {
    token: h.staffToken("ADMIN"),
    body: { pedido_ids: [1, 2] },
  });
  assert.ok([409, 503].includes(res.status) || res.body.data?.emitidas === 0, JSON.stringify(res.body));
  assert.equal(h.db.queries(/INSERT INTO (comprobantes_fiscales|facturas_arca)/).length, 0);
});

test("rutas inexistentes de la API devuelven 404 JSON", async () => {
  const res = await h.request("GET", "/no-existe");
  assert.equal(res.status, 404);
  assert.equal(res.body.success, false);
});

test("JSON mal formado devuelve 400", async () => {
  const res = await fetch(`${await h.start()}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{no es json",
  });
  assert.equal(res.status, 400);
});

test("portal: el comercio ve sus últimos pedidos para repetirlos; un invitado no", async () => {
  h.db.reset();
  h.tenantActivo();
  let res = await h.request("GET", "/public/t/distri-test/mis-pedidos");
  assert.equal(res.status, 401);
  h.db.on(/FROM pedidos WHERE distribuidora_id = \? AND cliente_comercio_id = \?/, [{ id: 7, numero_pedido: "P-000007", estado: "ENTREGADO", total: "5000.00", created_at: new Date() }]);
  h.db.on(/FROM pedido_items WHERE pedido_id IN/, [{ pedido_id: 7, producto_id: 3, nombre_snapshot: "Yerba", cantidad: 4 }]);
  res = await h.request("GET", "/public/t/distri-test/mis-pedidos", { token: h.comercioToken(50) });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data[0].items, [{ producto_id: 3, nombre: "Yerba", cantidad: 4 }]);
  const q = h.db.queries(/FROM pedidos WHERE distribuidora_id = \? AND cliente_comercio_id = \?/)[0];
  assert.deepEqual(q.params, [1, 50]);
});
