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
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : 0 }]);
  h.db.on(/SELECT p\.preventista_id AS usuario_id, COUNT\(\*\) AS pedidos/, [
    { usuario_id: 9, pedidos: 12, venta: "1000000.00" },
    { usuario_id: 10, pedidos: 4, venta: "200000.00" },
  ]);
  h.db.on(/SELECT p\.preventista_id AS usuario_id,\s+COALESCE\(SUM\(pi\.cantidad/, [
    { usuario_id: 9, costo: "780000.00" },
    { usuario_id: 10, costo: "150000.00" },
  ]);
  h.db.on(/SELECT m\.registrado_por_user_id AS usuario_id/, [{ usuario_id: 10, cobrado: "300000.00" }]);
}
beforeEach(() => escenario());
const admin = () => h.staffToken("ADMIN");

test("resumen: cada vendedor con su base (venta, cobranza o margen) y lo ya liquidado", async () => {
  h.db.on(/FROM users u\s+LEFT JOIN comision_config c/, [
    { id: 9, full_name: "Lucía", role: "PREVENTISTA", is_active: 1, base: "VENTA", porcentaje: "3.00", activo: 1 },
    { id: 10, full_name: "Mario", role: "PREVENTISTA", is_active: 1, base: "COBRANZA", porcentaje: "2.50", activo: 1 },
    { id: 11, full_name: "Ana", role: "PREVENTISTA", is_active: 1, base: null, porcentaje: null, activo: null },
  ]);
  h.db.on(/FROM comision_liquidaciones WHERE distribuidora_id = \? AND desde <= \?/, [{ usuario_id: 10, desde: "2026-12-01", hasta: "2026-12-15", total: "7500.00" }]);
  const res = await h.request("GET", "/internal/comisiones?desde=2026-12-01&hasta=2026-12-15", { token: admin() });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [lucia, mario, ana] = res.body.data.vendedores;
  assert.equal(lucia.comision, 30000);
  assert.equal(lucia.margen, 220000);
  assert.equal(mario.base_monto, 300000);
  assert.equal(mario.comision, 7500);
  assert.equal(mario.liquidado.total, 7500);
  assert.equal(ana.comision, 0);
  assert.equal(ana.venta, 0);
  assert.equal(res.body.data.total_comisiones, 30000); // la de Mario ya está liquidada
});

test("liquidar: guarda la liquidación y la carga como gasto; no se liquida dos veces el mismo período", async () => {
  h.db.on(/FROM users u LEFT JOIN comision_config c ON c\.usuario_id = u\.id AND c\.distribuidora_id = u\.distribuidora_id\s+WHERE u\.id = \?/, [
    { id: 9, full_name: "Lucía", base: "MARGEN", porcentaje: "10.00", activo: 1 },
  ]);
  h.db.on(/SELECT desde, hasta FROM comision_liquidaciones/, []);
  h.db.on(/^INSERT INTO gastos/, { insertId: 55 });
  h.db.on(/^INSERT INTO comision_liquidaciones/, { insertId: 3 });
  const body = { usuario_id: 9, desde: "2026-12-01", hasta: "2026-12-15" };
  let res = await h.request("POST", "/internal/comisiones/liquidar", { token: admin(), body });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.comision, 22000); // 10% de 220.000 de margen
  const g = h.db.queries(/^INSERT INTO gastos/)[0].params;
  assert.equal(g[3], 22000);
  assert.match(g[2], /Comisión Lucía 01\/12\/2026 al 15\/12\/2026/);
  assert.deepEqual(h.db.queries(/^INSERT INTO comision_liquidaciones/)[0].params.slice(4, 9), ["MARGEN", 220000, 10, 22000, 55]);

  escenario();
  h.db.on(/FROM users u LEFT JOIN comision_config c ON c\.usuario_id = u\.id AND c\.distribuidora_id = u\.distribuidora_id\s+WHERE u\.id = \?/, [
    { id: 9, full_name: "Lucía", base: "VENTA", porcentaje: "3.00", activo: 1 },
  ]);
  h.db.on(/SELECT desde, hasta FROM comision_liquidaciones/, [{ desde: "2026-12-10", hasta: "2026-12-31" }]);
  res = await h.request("POST", "/internal/comisiones/liquidar", { token: admin(), body });
  assert.equal(res.status, 409);
  assert.equal(h.db.queries(/^INSERT INTO/).length, 0);
});

test("configurar: tope del 50%; el vendedor ve su mes pero no el de los demás", async () => {
  h.db.on(/SELECT id FROM users WHERE id = \? AND distribuidora_id = \?/, [{ id: 9 }]);
  let res = await h.request("PUT", "/internal/comisiones/config/9", { token: admin(), body: { base: "VENTA", porcentaje: 60 } });
  assert.equal(res.status, 400);
  res = await h.request("PUT", "/internal/comisiones/config/9", { token: admin(), body: { base: "VENTA", porcentaje: 3 } });
  assert.equal(res.status, 200);

  const prev = h.staffToken("PREVENTISTA");
  assert.equal((await h.request("GET", "/internal/comisiones", { token: prev })).status, 403);
  h.db.on(/SELECT base, porcentaje, activo FROM comision_config/, [{ base: "VENTA", porcentaje: "3.00", activo: 1 }]);
  res = await h.request("GET", "/internal/comisiones/mi-mes", { token: prev });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.margen, undefined); // el vendedor no ve costos
  const q = h.db.queries(/SELECT p\.preventista_id AS usuario_id, COUNT\(\*\) AS pedidos/)[0];
  assert.match(q.sql, /p\.preventista_id = \?/);
});

test("sin la migración 010 avisa", async () => {
  escenario({ migracion: false });
  const res = await h.request("GET", "/internal/comisiones", { token: admin() });
  assert.equal(res.status, 503);
});
