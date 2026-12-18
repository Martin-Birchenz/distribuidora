const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const permisos = require("../src/services/permisos.service");

before(() => h.start());
after(() => h.stop());
function escenario({ migracion = true, excepciones = [] } = {}) {
  h.db.reset();
  _limpiarCache();
  permisos._limpiarCache();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : 0 }]);
  h.db.on(/FROM usuario_permisos WHERE distribuidora_id = \? AND user_id = \?/, excepciones);
}
beforeEach(() => escenario());

test("de fábrica: administración todo; preventista sin costos, 10% de descuento y solo sus presupuestos", async () => {
  const admin = await permisos.deUsuario(1, 7, "ADMIN");
  assert.equal(admin.ver_costos, true);
  assert.equal(admin.aprobar_pedidos, true);
  assert.equal(admin.descuento_max, 50);
  const prev = await permisos.deUsuario(1, 7, "PREVENTISTA");
  assert.equal(prev.ver_costos, false);
  assert.equal(prev.descuento_max, 10);
  assert.equal(prev.ver_presupuestos_de_otros, false);
  const depo = await permisos.deUsuario(1, 7, "DEPOSITO");
  assert.equal(depo.ver_costos, true);
  assert.equal(depo.anular_pedidos, true);
});

test("las excepciones del usuario pisan las de fábrica", async () => {
  escenario({ excepciones: [{ clave: "aprobar_pedidos", valor: "1" }, { clave: "descuento_max", valor: "25" }, { clave: "inventado", valor: "1" }] });
  const p = await permisos.deUsuario(1, 7, "PREVENTISTA");
  assert.equal(p.aprobar_pedidos, true);
  assert.equal(p.descuento_max, 25);
  assert.equal(p.inventado, undefined);
});

test("catálogo: sin permiso de costos, el costo no sale del servidor", async () => {
  h.db.on(/FROM productos p/, [{ id: 1, sku: "A", nombre: "Yerba", costo_reposicion: "800.00", precio_mayorista: "1000" }]);
  let res = await h.request("GET", "/internal/productos", { token: h.staffToken("PREVENTISTA") });
  assert.equal(res.status, 200);
  const fila = (res.body.data.items || res.body.data)[0];
  assert.equal(fila.costo_reposicion, undefined);
  assert.equal(fila.precio_mayorista, "1000");

  escenario();
  h.db.on(/FROM productos p/, [{ id: 1, sku: "A", nombre: "Yerba", costo_reposicion: "800.00" }]);
  res = await h.request("GET", "/internal/productos", { token: h.staffToken("DEPOSITO") });
  assert.equal((res.body.data.items || res.body.data)[0].costo_reposicion, "800.00");
});

test("aprobar pedidos retenidos: el depósito no puede salvo que tenga el permiso", async () => {
  const pedido = [{ id: 9, estado: "PENDIENTE_APROBACION", numero_pedido: "P-000009", cliente_comercio_id: 3, total: "100", condicion_pago: "CUENTA_CORRIENTE" }];
  h.db.on(/FROM pedidos\s+WHERE id = \? AND distribuidora_id = \?/, pedido);
  let res = await h.request("PATCH", "/internal/pedidos/9/estado", { token: h.staffToken("DEPOSITO"), body: { estado: "CONFIRMADO" } });
  assert.equal(res.status, 403);
  assert.match(res.body.message, /Administrador/);

  escenario({ excepciones: [{ clave: "aprobar_pedidos", valor: "1" }] });
  h.db.on(/FROM pedidos\s+WHERE id = \? AND distribuidora_id = \?/, pedido);
  res = await h.request("PATCH", "/internal/pedidos/9/estado", { token: h.staffToken("DEPOSITO"), body: { estado: "CONFIRMADO" } });
  assert.notEqual(res.status, 403, JSON.stringify(res.body));
});

test("anular pedidos: si al depósito le sacan el permiso, no puede", async () => {
  escenario({ excepciones: [{ clave: "anular_pedidos", valor: "0" }] });
  h.db.on(/FROM pedidos\s+WHERE id = \? AND distribuidora_id = \?/, [{ id: 9, estado: "CONFIRMADO", numero_pedido: "P-000009" }]);
  const res = await h.request("PATCH", "/internal/pedidos/9/estado", { token: h.staffToken("DEPOSITO"), body: { estado: "CANCELADO" } });
  assert.equal(res.status, 403);
  assert.match(res.body.message, /anular/);
});

test("presupuestos: el preventista no puede pasar su tope de descuento", async () => {
  h.db.on(/FROM productos WHERE distribuidora_id = \? AND id IN/, [{ id: 10, sku: "Y", nombre: "Yerba", stock_actual: 5, is_active: 1, precio: "1000" }]);
  const res = await h.request("POST", "/internal/presupuestos/calcular", {
    token: h.staffToken("PREVENTISTA"),
    body: { items: [{ producto_id: 10, cantidad: 1, descuento_pct: 15 }] },
  });
  assert.equal(res.status, 403);
  assert.match(res.body.message, /10%/);
});

test("presupuestos: sin ver los de otros, el listado se filtra por quien los hizo", async () => {
  h.db.on(/FROM presupuestos p\s+LEFT JOIN clientes_comercios c/, []);
  h.db.on(/FROM presupuestos WHERE distribuidora_id = \?/, [{}]);
  await h.request("GET", "/internal/presupuestos", { token: h.staffToken("PREVENTISTA") });
  const [q] = h.db.queries(/FROM presupuestos p\s+LEFT JOIN clientes_comercios c/);
  assert.match(q.sql, /p\.creado_por = \?/);
  assert.ok(q.params.includes(7));

  escenario();
  h.db.on(/FROM presupuestos p\s+LEFT JOIN clientes_comercios c/, []);
  h.db.on(/FROM presupuestos WHERE distribuidora_id = \?/, [{}]);
  await h.request("GET", "/internal/presupuestos", { token: h.staffToken("ADMIN") });
  assert.doesNotMatch(h.db.queries(/FROM presupuestos p\s+LEFT JOIN clientes_comercios c/)[0].sql, /creado_por = \?/);
});

test("guardar: solo lo distinto a fábrica queda guardado; al admin no se le tocan permisos", async () => {
  h.db.on(/SELECT id, role FROM users WHERE id = \?/, [{ id: 20, role: "PREVENTISTA" }]);
  h.db.on(/SELECT id, full_name, role FROM users WHERE id = \?/, [{ id: 20, full_name: "Lucía", role: "PREVENTISTA" }]);
  let res = await h.request("PUT", "/internal/usuarios/20/permisos", {
    token: h.staffToken("ADMIN"),
    body: { permisos: { ver_costos: false, aprobar_pedidos: true, descuento_max: 20 } },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const ins = h.db.queries(/INSERT INTO usuario_permisos/).map((q) => [q.params[2], q.params[3]]);
  assert.deepEqual(ins, [
    ["aprobar_pedidos", "1"],
    ["descuento_max", "20"],
  ]);
  assert.equal(h.db.queries(/DELETE FROM usuario_permisos/).length, 1); // ver_costos igual a fábrica

  escenario();
  h.db.on(/SELECT id, role FROM users WHERE id = \?/, [{ id: 21, role: "ADMIN" }]);
  res = await h.request("PUT", "/internal/usuarios/21/permisos", { token: h.staffToken("ADMIN"), body: { permisos: { ver_costos: false } } });
  assert.equal(res.status, 400);

  res = await h.request("PUT", "/internal/usuarios/20/permisos", { token: h.staffToken("PREVENTISTA"), body: { permisos: {} } });
  assert.equal(res.status, 403);

  escenario({ migracion: false });
  res = await h.request("PUT", "/internal/usuarios/20/permisos", { token: h.staffToken("ADMIN"), body: { permisos: { aprobar_pedidos: true } } });
  assert.equal(res.status, 503);
});
