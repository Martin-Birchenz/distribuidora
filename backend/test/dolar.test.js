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
  h.db.on(/information_schema\.COLUMNS/, [{ n: migracion ? 1 : 0 }]);
}
beforeEach(() => escenario());

const ARTICULOS = [
  { id: 1, sku: "WH", nombre: "Whisky importado", costo_usd: "10.0000", costo_reposicion: "10000.00", precio_minorista: "16000", precio_mayorista: "13000", precio_especial: "12500" },
  { id: 2, sku: "NUEVO", nombre: "Sin costo", costo_usd: "5.0000", costo_reposicion: "0", precio_minorista: "9000", precio_mayorista: "8000", precio_especial: "7500" },
];

test("vista previa: costo = USD × cotización y precios con el mismo margen, redondeados", async () => {
  h.db.on(/costo_usd IS NOT NULL AND costo_usd > 0\s+ORDER BY nombre/, ARTICULOS);
  h.db.on(/FROM cotizaciones_dolar WHERE distribuidora_id = \? ORDER BY/, [{ valor: "1000.0000", created_at: new Date() }]);
  const res = await h.request("POST", "/internal/dolar/actualizar", { token: h.staffToken("ADMIN"), body: { cotizacion: 1100, redondeo: 10 } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.vista_previa, true);
  assert.equal(d.anterior, 1000);
  const wh = d.articulos[0];
  assert.equal(wh.costo_nuevo, 11000);
  assert.equal(wh.precio_mayorista.nuevo, 14300);
  assert.equal(wh.precio_minorista.nuevo, 17600);
  const sinCosto = d.articulos[1];
  assert.equal(sinCosto.sin_margen, true);
  assert.equal(sinCosto.costo_nuevo, 5500);
  assert.equal(sinCosto.precio_mayorista.nuevo, 8000);
  assert.equal(h.db.queries(/INSERT INTO cotizaciones_dolar/).length, 0);
  assert.equal(h.db.queries(/UPDATE productos/).length, 0);
});

test("confirmar: guarda la cotización y aplica con historial para deshacer", async () => {
  h.db.on(/costo_usd IS NOT NULL AND costo_usd > 0\s+ORDER BY nombre/, [ARTICULOS[0]]);
  h.db.on(/FROM cotizaciones_dolar WHERE distribuidora_id = \? ORDER BY/, []);
  h.db.on(/SELECT id, costo_reposicion, precio_minorista, precio_mayorista, precio_especial FROM productos/, [ARTICULOS[0]]);
  const res = await h.request("POST", "/internal/dolar/actualizar", { token: h.staffToken("ADMIN"), body: { cotizacion: 1200, mantener_margen: false, confirmar: true } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(h.db.queries(/INSERT INTO cotizaciones_dolar/)[0].params[1], 1200);
  const upd = h.db.queries(/UPDATE productos SET costo_reposicion = \?/);
  assert.equal(upd.length, 1);
  assert.equal(upd[0].params[0], 12000);
  assert.equal(h.db.queries(/INSERT INTO precios_historial/).length, 1);
  assert.equal(h.db.queries(/UPDATE productos SET precio_/).length, 0);
  assert.ok(res.body.data.lote);
});

test("ficha del artículo: al cargar el costo en dólares, el costo en pesos sale de la cotización", async () => {
  h.db.on(/FROM cotizaciones_dolar WHERE distribuidora_id = \? ORDER BY/, [{ valor: "1150", created_at: new Date() }]);
  h.db.on(/^UPDATE productos SET costo_usd/, { affectedRows: 1 });
  const res = await h.request("PATCH", "/internal/productos/1", { token: h.staffToken("ADMIN"), body: { costo_usd: 8.5 } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [u] = h.db.queries(/^UPDATE productos SET costo_usd/);
  assert.match(u.sql, /costo_reposicion = \?/);
  assert.deepEqual(u.params.slice(0, 2), [8.5, 9775]);
});

test("solo administración; sin la migración 019 avisa", async () => {
  let res = await h.request("GET", "/internal/dolar", { token: h.staffToken("PREVENTISTA") });
  assert.equal(res.status, 403);
  escenario({ migracion: false });
  res = await h.request("GET", "/internal/dolar", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 503);
  assert.match(res.body.message, /019/);
  res = await h.request("PATCH", "/internal/productos/1", { token: h.staffToken("ADMIN"), body: { costo_usd: 3 } });
  assert.equal(res.status, 503);
});
