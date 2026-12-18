const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");

before(() => h.start());
after(() => h.stop());
const superToken = () => h.staffToken("SUPERADMIN", { distribuidoraId: null });

function escenario({ migracion = true, uso = { productos: 0, pedidos: 0, comercios: 0 }, marca = null } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : 0 }]);
  h.db.on(/SELECT id, nombre_fantasia FROM distribuidoras WHERE id = \?/, [{ id: 5, nombre_fantasia: "Distribuidora Mayer" }]);
  h.db.on(/SELECT \(SELECT COUNT\(\*\) FROM productos/, [uso]);
  h.db.on(/LEFT JOIN demo_cargas/, [{ nombre_fantasia: "Distribuidora Mayer", estado: marca }]);
}
beforeEach(() => escenario());

test("demo: solo el SuperAdmin puede cargarla o borrarla", async () => {
  for (const [m, u] of [
    ["POST", "/superadmin/distribuidoras/5/demo"],
    ["POST", "/superadmin/distribuidoras/5/demo/borrar"],
  ]) {
    const res = await h.request(m, u, { token: h.staffToken("ADMIN"), body: { confirmacion: "Distribuidora Mayer" } });
    assert.equal(res.status, 403, u);
  }
  assert.equal(h.db.queries(/demo_cargas/).length, 0);
});

test("demo: no se carga en una distribuidora que ya tiene datos", async () => {
  escenario({ uso: { productos: 3, pedidos: 0, comercios: 0 } });
  const res = await h.request("POST", "/superadmin/distribuidoras/5/demo", { token: superToken() });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /vacía/);
  assert.equal(h.db.queries(/INSERT INTO demo_cargas/).length, 0);
});

test("demo: sin la migración 023 avisa que falta", async () => {
  escenario({ migracion: false });
  const res = await h.request("POST", "/superadmin/distribuidoras/5/demo", { token: superToken() });
  assert.equal(res.status, 503);
  assert.equal(res.body.codigo, "FALTA_MIGRACION");
});

test("demo: una segunda carga en la misma cuenta se rechaza", async () => {
  h.db.on(/INSERT INTO demo_cargas/, () => {
    const e = new Error("dup");
    e.code = "ER_DUP_ENTRY";
    throw e;
  });
  const res = await h.request("POST", "/superadmin/distribuidoras/5/demo", { token: superToken() });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /primero borrala/);
});

test("demo: borrar exige que la cuenta tenga la demo y el nombre exacto", async () => {
  escenario({ marca: null });
  let res = await h.request("POST", "/superadmin/distribuidoras/5/demo/borrar", { token: superToken(), body: { confirmacion: "Distribuidora Mayer" } });
  assert.equal(res.status, 409);

  escenario({ marca: "CARGANDO" });
  res = await h.request("POST", "/superadmin/distribuidoras/5/demo/borrar", { token: superToken(), body: { confirmacion: "Distribuidora Mayer" } });
  assert.equal(res.status, 409);

  escenario({ marca: "LISTA" });
  res = await h.request("POST", "/superadmin/distribuidoras/5/demo/borrar", { token: superToken(), body: { confirmacion: "Mayer" } });
  assert.equal(res.status, 400);
  assert.equal(h.db.queries(/^\s*DELETE/).length, 0);
});
