const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");

before(() => h.start());
after(() => h.stop());
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : params[0].filter((t) => t !== "papelera").length }]);
}
beforeEach(() => escenario());

test("artículo con stock: no se elimina (se sugiere desactivar)", async () => {
  h.db.on(/SELECT id, nombre, sku, stock_actual FROM productos/, [{ id: 3, nombre: "Yerba", sku: "Y1", stock_actual: 5 }]);
  const res = await h.request("DELETE", "/internal/productos/3", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /stock/);
  assert.equal(h.db.queries(/SET deleted_at = NOW\(\)/).length, 0);
});

test("artículo sin stock ni pedidos: va a la papelera y se puede restaurar", async () => {
  h.db.on(/SELECT id, nombre, sku, stock_actual FROM productos/, [{ id: 3, nombre: "Yerba", sku: "Y1", stock_actual: 0 }]);
  h.db.on(/COUNT\(DISTINCT pe\.id\)/, [{ n: 0 }]);
  h.db.on(/INSERT INTO papelera/, { insertId: 50 });
  let res = await h.request("DELETE", "/internal/productos/3", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.papelera_id, 50);
  assert.equal(h.db.queries(/UPDATE productos SET deleted_at = NOW\(\)/).length, 1);

  escenario();
  h.db.on(/SELECT \* FROM papelera WHERE id = \?/, [{ id: 50, tipo: "PRODUCTO", ref_id: 3, nombre: "Yerba (Y1)", datos: null }]);
  h.db.on(/SELECT sku FROM productos WHERE id = \?/, [{ sku: "Y1" }]);
  h.db.on(/SELECT nombre FROM productos WHERE distribuidora_id = \? AND sku = \?/, []);
  res = await h.request("POST", "/internal/papelera/50/restaurar", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(h.db.queries(/UPDATE productos SET deleted_at = NULL/).length, 1);
  assert.equal(h.db.queries(/UPDATE papelera SET restaurado_at = NOW\(\)/).length, 1);
});

test("restaurar un artículo cuyo SKU ya usa otro: 409", async () => {
  h.db.on(/SELECT \* FROM papelera WHERE id = \?/, [{ id: 50, tipo: "PRODUCTO", ref_id: 3, nombre: "Yerba (Y1)", datos: null }]);
  h.db.on(/SELECT sku FROM productos WHERE id = \?/, [{ sku: "Y1" }]);
  h.db.on(/SELECT nombre FROM productos WHERE distribuidora_id = \? AND sku = \?/, [{ nombre: "Yerba nueva" }]);
  const res = await h.request("POST", "/internal/papelera/50/restaurar", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /Yerba nueva/);
});

test("comercio con saldo o proveedor con deuda: no se eliminan", async () => {
  h.db.on(/SELECT id, nombre_fantasia, current_balance FROM clientes_comercios/, [{ id: 4, nombre_fantasia: "La Esquina", current_balance: "1500.00" }]);
  let res = await h.request("DELETE", "/internal/clientes/4", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 409);
  h.db.on(/COALESCE\(nombre_fantasia, razon_social\) AS nombre, saldo FROM proveedores/, [{ id: 2, nombre: "Molinos", saldo: "300.00" }]);
  res = await h.request("DELETE", "/internal/proveedores/2", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /le debés/);
});

test("gasto borrado: queda la copia y vuelve con sus datos; en efectivo de caja cerrada, no", async () => {
  const gasto = { id: 9, fecha: "2026-12-10", categoria: "Combustible", descripcion: "Camión 1", monto: 30000, medio_pago: "TRANSFERENCIA", created_at: "2026-12-10T12:00:00.000Z" };
  h.db.on(/SELECT \* FROM papelera WHERE id = \?/, [{ id: 7, tipo: "GASTO", ref_id: 9, nombre: "Combustible", datos: JSON.stringify(gasto) }]);
  h.db.on(/^INSERT INTO gastos/, { insertId: 99 });
  let res = await h.request("POST", "/internal/papelera/7/restaurar", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [ins] = h.db.queries(/^INSERT INTO gastos/);
  assert.deepEqual(ins.params.slice(1, 6), ["2026-12-10", "Combustible", "Camión 1", 30000, "TRANSFERENCIA"]);

  escenario();
  h.db.on(/SELECT \* FROM papelera WHERE id = \?/, [{ id: 7, tipo: "GASTO", ref_id: 9, nombre: "Combustible", datos: JSON.stringify({ ...gasto, medio_pago: "EFECTIVO" }) }]);
  h.db.on(/FROM caja_sesiones WHERE distribuidora_id = \? AND estado = 'ABIERTA'/, [{ abierta_at: new Date("2026-12-15T09:00:00Z") }]);
  res = await h.request("POST", "/internal/papelera/7/restaurar", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 409);
  assert.equal(h.db.queries(/^INSERT INTO gastos/).length, 0);
});

test("solo administración; sin la migración 020 no se elimina", async () => {
  let res = await h.request("DELETE", "/internal/productos/3", { token: h.staffToken("DEPOSITO") });
  assert.equal(res.status, 403);
  escenario({ migracion: false });
  res = await h.request("DELETE", "/internal/productos/3", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 503);
  assert.match(res.body.message, /020/);
});
