const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { publicOrderLimiter } = require("../src/middlewares/rateLimit.middleware");

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  publicOrderLimiter.reset();
});

const ENUM_ROLES = [
  { Type: "enum('SUPERADMIN','ADMIN','PREVENTISTA','DEPOSITO')" },
];

// ---------- Sesión: usuario desactivado o con rol cambiado ----------

test("un usuario desactivado pierde el acceso aunque su sesión siga vigente", async () => {
  h.tenantActivo({}, { activo: 0 });
  const res = await h.request("GET", "/internal/clientes", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 401);
});

test("el rol vigente es el de la base, no el del token", async () => {
  h.tenantActivo({}, { rol: "PREVENTISTA" });
  const res = await h.request("GET", "/internal/dashboard/resumen", {
    token: h.staffToken("ADMIN"),
  });
  assert.equal(res.status, 403);
});

// ---------- Usuarios ----------

test("solo administración gestiona usuarios", async () => {
  h.tenantActivo();
  const res = await h.request("GET", "/internal/usuarios", { token: h.staffToken("DEPOSITO") });
  assert.equal(res.status, 403);
});

test("listado de usuarios informa el cupo de preventistas y los roles habilitados", async () => {
  h.tenantActivo();
  h.db.on(/SHOW COLUMNS FROM users/, ENUM_ROLES);
  h.db.on(/FROM users WHERE distribuidora_id = \? AND deleted_at IS NULL ORDER BY/, [
    { id: 4, full_name: "Gabriel", role: "ADMIN", is_active: 1 },
    { id: 5, full_name: "Ana", role: "PREVENTISTA", is_active: 1 },
    { id: 6, full_name: "Beto", role: "PREVENTISTA", is_active: 0 },
  ]);
  h.db.on(/SELECT plan_type, max_preventistas FROM distribuidoras/, [
    { plan_type: "FULL", max_preventistas: 3 },
  ]);
  const res = await h.request("GET", "/internal/usuarios", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.plan, {
    plan_type: "FULL",
    max_preventistas: 3,
    preventistas_activos: 1,
  });
  assert.deepEqual(res.body.data.roles_disponibles, ["ADMIN", "DEPOSITO", "PREVENTISTA"]);
});

test("crear un preventista respeta el cupo del plan", async () => {
  h.tenantActivo();
  h.db.on(/SHOW COLUMNS FROM users/, ENUM_ROLES);
  h.db.on(/SELECT max_preventistas FROM distribuidoras WHERE id = \? FOR UPDATE/, [
    { max_preventistas: 2 },
  ]);
  h.db.on(/COUNT\(\*\) AS activos/, [{ activos: 2 }]);
  const res = await h.request("POST", "/internal/usuarios", {
    token: h.staffToken("ADMIN"),
    body: { full_name: "Nuevo", email: "nuevo@x.com", password: "clave-segura", role: "PREVENTISTA" },
  });
  assert.equal(res.status, 402);
  assert.equal(h.db.queries(/^INSERT INTO users/).length, 0);
});

test("crear un usuario guarda la contraseña cifrada y audita", async () => {
  h.tenantActivo();
  h.db.on(/SHOW COLUMNS FROM users/, ENUM_ROLES);
  h.db.on(/^INSERT INTO users/, { insertId: 20, affectedRows: 1 });
  const res = await h.request("POST", "/internal/usuarios", {
    token: h.staffToken("ADMIN"),
    body: { full_name: "Depósito Juan", email: "Juan@X.com", password: "clave-segura", role: "DEPOSITO" },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [ins] = h.db.queries(/^INSERT INTO users/);
  assert.equal(ins.params[2], "juan@x.com");
  assert.match(ins.params[3], /^\$2[aby]\$10\$/);
  assert.notEqual(ins.params[3], "clave-segura");
  assert.equal(res.body.data.password_hash, undefined);
  assert.equal(h.db.queries(/INSERT INTO audit_logs/)[0].params[2], "USUARIO_CREADO");
});

test("email repetido devuelve 409", async () => {
  h.tenantActivo();
  h.db.on(/SHOW COLUMNS FROM users/, ENUM_ROLES);
  h.db.on(/SELECT id FROM users WHERE email = \?/, [{ id: 1 }]);
  const res = await h.request("POST", "/internal/usuarios", {
    token: h.staffToken("ADMIN"),
    body: { full_name: "Otro", email: "gabriel@gmail.com", password: "clave-segura", role: "ADMIN" },
  });
  assert.equal(res.status, 409);
});

test("no se puede crear un repartidor si la base no tiene la migración 001", async () => {
  h.tenantActivo();
  h.db.on(/SHOW COLUMNS FROM users/, ENUM_ROLES);
  const res = await h.request("POST", "/internal/usuarios", {
    token: h.staffToken("ADMIN"),
    body: { full_name: "Chofer", email: "chofer@x.com", password: "clave-segura", role: "REPARTIDOR" },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /migración 001/);
});

test("un administrador no puede desactivarse a sí mismo", async () => {
  h.tenantActivo();
  h.db.on(/SELECT id, role, is_active FROM users/, [{ id: 7, role: "ADMIN", is_active: 1 }]);
  const res = await h.request("PATCH", "/internal/usuarios/7", {
    token: h.staffToken("ADMIN"),
    body: { is_active: false },
  });
  assert.equal(res.status, 400);
});

test("no se puede desactivar al último administrador", async () => {
  h.tenantActivo();
  h.db.on(/SELECT id, role, is_active FROM users/, [{ id: 9, role: "ADMIN", is_active: 1 }]);
  h.db.on(/COUNT\(\*\) AS admins/, [{ admins: 0 }]);
  const res = await h.request("PATCH", "/internal/usuarios/9", {
    token: h.staffToken("SUPERADMIN", { distribuidoraId: null }),
    headers: { "x-distribuidora-id": "1" },
    body: { is_active: false },
  });
  assert.equal(res.status, 400);
  assert.equal(h.db.queries(/^UPDATE users/).length, 0);
});

test("reactivar un preventista verifica el cupo; resetear la contraseña la cifra", async () => {
  h.tenantActivo();
  h.db.on(/SELECT id, role, is_active FROM users/, [{ id: 12, role: "PREVENTISTA", is_active: 0 }]);
  h.db.on(/SELECT max_preventistas FROM distribuidoras WHERE id = \? FOR UPDATE/, [
    { max_preventistas: 3 },
  ]);
  h.db.on(/COUNT\(\*\) AS activos/, [{ activos: 1 }]);
  h.db.on(/SELECT id, full_name, email, role, phone, is_active, created_at FROM users WHERE id/, [
    { id: 12, full_name: "Ana", role: "PREVENTISTA", is_active: 1 },
  ]);
  const res = await h.request("PATCH", "/internal/usuarios/12", {
    token: h.staffToken("ADMIN"),
    body: { is_active: true, password: "otra-clave-123" },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [upd] = h.db.queries(/^UPDATE users SET/);
  assert.match(upd.sql, /is_active = \?, password_hash = \?/);
  assert.match(upd.params[1], /^\$2[aby]\$10\$/);
  assert.deepEqual(res.body.data.cambios, ["is_active", "contraseña"]);
});

// ---------- Configuración ----------

test("la configuración valida colores, URL y CBU", async () => {
  h.tenantActivo();
  for (const body of [
    { primary_color: "rojo" },
    { logo_url: "http://inseguro.com/logo.png" },
    { bank_cbu: "123" },
    { min_order_web: -5 },
  ]) {
    const res = await h.request("PUT", "/internal/configuracion", {
      token: h.staffToken("ADMIN"),
      body,
    });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test("guardar la configuración actualiza solo los campos enviados", async () => {
  h.tenantActivo();
  h.db.on(/FROM distribuidoras d LEFT JOIN distribuidora_settings/, [
    { id: 1, nombre_fantasia: "Distri", min_order_web: "50000.00", has_web_portal: 1 },
  ]);
  const res = await h.request("PUT", "/internal/configuracion", {
    token: h.staffToken("ADMIN"),
    body: { primary_color: "#112233", bank_cbu: "0000003100 012345678901", min_order_web: 50000 },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [ins] = h.db.queries(/INSERT INTO distribuidora_settings/);
  assert.match(ins.sql, /\(distribuidora_id, primary_color, bank_cbu, min_order_web\)/);
  assert.deepEqual(ins.params, [1, "#112233", "0000003100012345678901", 50000]);
  assert.equal(res.body.data.min_order_web, 50000);
});

test("depósito no puede cambiar la configuración", async () => {
  h.tenantActivo();
  const res = await h.request("PUT", "/internal/configuracion", {
    token: h.staffToken("DEPOSITO"),
    body: { primary_color: "#000000" },
  });
  assert.equal(res.status, 403);
});

// ---------- Pedidos: numeración y mínimo web ----------

function clienteYProducto() {
  h.db.on(/FROM clientes_comercios WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 50, nombre_fantasia: "Kiosco", credit_limit: 0, current_balance: 0, is_active: 1, lista_precio_default: "MAYORISTA" },
  ]);
  h.db.on(/FROM productos WHERE id = \? AND distribuidora_id = \?/, (params) => [
    { id: params[0], sku: "S", nombre: "Yerba", unidad_venta: "Bulto", stock_actual: 100, is_active: 1, precio_lista: 1000 },
  ]);
}

test("los pedidos se numeran en forma correlativa por distribuidora", async () => {
  h.tenantActivo();
  clienteYProducto();
  h.db.on(/AS ultimo FROM pedidos/, [{ ultimo: 41 }]);
  h.db.on(/^INSERT INTO pedidos/, { insertId: 99 });
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("ADMIN"),
    body: {
      cliente_comercio_id: 50,
      lista_aplicada: "MAYORISTA",
      condicion_pago: "CONTADO_ENTREGA",
      items: [{ producto_id: 1, cantidad: 1 }],
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.numeroPedido, "P-000042");
  assert.ok(
    h.db.queries(/SELECT id FROM distribuidoras WHERE id = \? FOR UPDATE/).length === 1,
    "la numeración bloquea la distribuidora para evitar duplicados",
  );
});

test("el portal rechaza pedidos por debajo del mínimo configurado", async () => {
  h.tenantActivo();
  clienteYProducto();
  h.db.on(/SELECT min_order_web FROM distribuidora_settings/, [{ min_order_web: "5000.00" }]);
  const res = await h.request("POST", "/public/t/distri-test/pedidos", {
    token: h.comercioToken(50),
    body: { items: [{ producto_id: 1, cantidad: 2 }] },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /pedido mínimo/);
  assert.equal(h.db.queries(/^INSERT INTO pedidos/).length, 0);
});
