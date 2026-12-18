const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");

before(() => h.start());
after(() => h.stop());
function escenario({ tablas = true, columna = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: tablas ? params[0].length : 0 }]);
  h.db.on(/information_schema\.COLUMNS/, [{ n: columna ? 1 : 0 }]);
}
beforeEach(() => escenario());

test("avisos: el admin ve lo urgente primero y la campanita cuenta lo que hay que resolver", async () => {
  h.db.on(/estado = 'PENDIENTE_APROBACION'/, [{ n: 2, monto: 30000 }]);
  h.db.on(/SUM\(stock_actual <= 0\)/, [{ sin: 0, bajo: 3 }]);
  h.db.on(/current_balance > credit_limit/, [{ n: 1, exceso: 5000 }]);
  const res = await h.request("GET", "/internal/avisos", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200);
  const { avisos, pendientes } = res.body.data;
  assert.equal(avisos[0].id, "pedidos-aprobacion");
  assert.equal(avisos[0].nivel, "urgente");
  assert.match(avisos[0].titulo, /2 pedidos esperan/);
  assert.ok(avisos.some((a) => a.id === "stock" && a.nivel === "info" && a.ir === "/app/catalogo?stock=bajo"));
  assert.ok(avisos.some((a) => a.id === "comercios-tope" && /Se pasa \$5\.000/.test(a.detalle)));
  assert.equal(pendientes, 2);
});

test("avisos: el preventista solo ve los comercios pasados de tope", async () => {
  h.db.on(/current_balance > credit_limit/, [{ n: 3, exceso: 9000 }]);
  const res = await h.request("GET", "/internal/avisos", { token: h.staffToken("PREVENTISTA") });
  assert.deepEqual(res.body.data.avisos.map((a) => a.id), ["comercios-tope"]);
  assert.equal(h.db.queries(/FROM cheques/).length, 0);
  assert.equal(h.db.queries(/FROM caja_sesiones/).length, 0);
});

test("avisos: sin las migraciones de cada módulo, sus avisos no aparecen ni rompen", async () => {
  escenario({ tablas: false, columna: false });
  h.db.on(/SUM\(stock_actual <= 0\)/, [{ sin: 4, bajo: 0 }]);
  const res = await h.request("GET", "/internal/avisos", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.avisos.map((a) => a.id), ["stock"]);
  assert.equal(h.db.queries(/FROM lotes/).length, 0);
  assert.equal(h.db.queries(/FIND_IN_SET/).length, 0);
});

test("avisos: si un control falla, los demás igual se muestran", async () => {
  h.db.on(/estado = 'PENDIENTE_APROBACION'/, () => {
    throw new Error("se cayó");
  });
  h.db.on(/current_balance > credit_limit/, [{ n: 1, exceso: 100 }]);
  const res = await h.request("GET", "/internal/avisos", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200);
  assert.ok(res.body.data.avisos.some((a) => a.id === "comercios-tope"));
});

test("cheques: avisa urgente cuando faltan menos de 5 días para que no se puedan depositar", async () => {
  h.db.on(/FROM cheques WHERE distribuidora_id = \? AND estado = 'EN_CARTERA'/, [{ n: 2, monto: 80000, por_vencer: 1 }]);
  const res = await h.request("GET", "/internal/avisos", { token: h.staffToken("ADMIN") });
  const c = res.body.data.avisos.find((a) => a.id === "cheques");
  assert.equal(c.nivel, "urgente");
  assert.match(c.detalle, /30/);
});

test("proveedores: los días de visita se ordenan y se guardan; sin la migración 014, avisa", async () => {
  h.db.on(/^UPDATE proveedores SET dias_visita/, { affectedRows: 1 });
  h.db.on(/SELECT \* FROM proveedores WHERE id = \?/, [{ id: 4, razon_social: "Molinos", saldo: "0", is_active: 1, dias_visita: "1,4" }]);
  let res = await h.request("PATCH", "/internal/proveedores/4", { token: h.staffToken("ADMIN"), body: { dias_visita: "4,1" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [upd] = h.db.queries(/^UPDATE proveedores SET dias_visita/);
  assert.equal(upd.params[0], "1,4");

  escenario({ columna: false });
  res = await h.request("PATCH", "/internal/proveedores/4", { token: h.staffToken("ADMIN"), body: { dias_visita: "2" } });
  assert.equal(res.status, 503);
  assert.equal(res.body.codigo, "FALTA_MIGRACION");

  escenario();
  res = await h.request("PATCH", "/internal/proveedores/4", { token: h.staffToken("ADMIN"), body: { dias_visita: "8" } });
  assert.equal(res.status, 400);
});
