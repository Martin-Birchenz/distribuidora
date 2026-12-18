const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const dolar = require("../src/services/dolar.service");

before(() => h.start());
after(() => h.stop());
const fetchOriginal = global.fetch;
const RESPUESTA = [
  { casa: "oficial", nombre: "Oficial", compra: 1595, venta: 1645, fechaActualizacion: "2026-12-17T18:55:00.000Z" },
  { casa: "blue", nombre: "Blue", compra: 1675, venta: 1695 },
  { casa: "mayorista", nombre: "Mayorista", compra: 1610, venta: 1619 },
  { casa: "tarjeta", nombre: "Tarjeta", compra: 2073, venta: 2138 },
];
let pedidos = 0;
function mockFetch(respuesta = RESPUESTA, ok = true) {
  pedidos = 0;
  global.fetch = async (url, opciones) => {
    if (!String(url).includes("dolarapi")) return fetchOriginal(url, opciones);
    pedidos++;
    return { ok, json: async () => respuesta };
  };
}
function escenario() {
  h.db.reset();
  _limpiarCache();
  dolar._reiniciarReferencias();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: params[0].length }]);
  h.db.on(/information_schema\.COLUMNS/, [{ n: 1 }]);
}
beforeEach(() => {
  escenario();
  mockFetch();
});
after(() => {
  global.fetch = fetchOriginal;
});

test("referencias: trae oficial, mayorista y blue (venta) y descarta las que no se usan", async () => {
  const res = await h.request("GET", "/internal/dolar/referencias", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const cot = res.body.data.cotizaciones;
  assert.deepEqual(cot.map((c) => [c.casa, c.venta]), [["oficial", 1645], ["blue", 1695], ["mayorista", 1619]]);
});

test("referencias: si el servicio falla, 502 con mensaje para cargarla a mano", async () => {
  mockFetch(null, false);
  const res = await h.request("GET", "/internal/dolar/referencias", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 502);
  assert.match(res.body.message, /a mano/);
});

// 2026-12-16 es miércoles; 16:00 UTC = 13:00 en Argentina
const MIERCOLES_13 = new Date("2026-12-16T16:00:00Z");

test("automático: fin de semana o antes del mediodía no hace nada", async () => {
  h.db.on(/FROM dolar_automatico WHERE activo = 1/, [{ distribuidora_id: 1, casa: "oficial", umbral_pct: "1" }]);
  assert.deepEqual(await dolar.correrAutomatico(new Date("2026-12-19T16:00:00Z")), []);
  assert.deepEqual(await dolar.correrAutomatico(new Date("2026-12-16T13:00:00Z")), []);
  assert.equal(pedidos, 0);
});

test("automático: si el dólar se movió menos que el umbral, no cambia precios", async () => {
  h.db.on(/FROM dolar_automatico WHERE activo = 1/, [{ distribuidora_id: 1, casa: "oficial", umbral_pct: "1", mantener_margen: 1, redondeo: 10 }]);
  h.db.on(/UPDATE dolar_automatico SET ultima_ejecucion/, { affectedRows: 1 });
  h.db.on(/FROM cotizaciones_dolar WHERE distribuidora_id = \? ORDER BY/, [{ valor: "1640", created_at: new Date() }]);
  const r = await dolar.correrAutomatico(MIERCOLES_13);
  assert.equal(r.length, 1);
  assert.match(r[0].texto, /Sin cambios/);
  assert.equal(h.db.queries(/INSERT INTO cotizaciones_dolar/).length, 0);
});

test("automático: con variación suficiente aplica la cotización (con historial para deshacer)", async () => {
  h.db.on(/FROM dolar_automatico WHERE activo = 1/, [{ distribuidora_id: 1, casa: "mayorista", umbral_pct: "1", mantener_margen: 1, redondeo: 10 }]);
  h.db.on(/UPDATE dolar_automatico SET ultima_ejecucion/, { affectedRows: 1 });
  h.db.on(/FROM cotizaciones_dolar WHERE distribuidora_id = \? ORDER BY/, [{ valor: "1500", created_at: new Date() }]);
  h.db.on(/costo_usd IS NOT NULL AND costo_usd > 0\s+ORDER BY nombre/, [
    { id: 1, sku: "W", nombre: "Whisky", costo_usd: "10", costo_reposicion: "15000", precio_minorista: "24000", precio_mayorista: "21000", precio_especial: "20000" },
  ]);
  h.db.on(/SELECT id, costo_reposicion, precio_minorista, precio_mayorista, precio_especial FROM productos/, [
    { id: 1, costo_reposicion: "15000", precio_minorista: "24000", precio_mayorista: "21000", precio_especial: "20000" },
  ]);
  const r = await dolar.correrAutomatico(MIERCOLES_13);
  assert.equal(r.length, 1, JSON.stringify(r));
  assert.match(r[0].texto, /Automático/);
  assert.equal(h.db.queries(/INSERT INTO cotizaciones_dolar/)[0].params[1], 1619);
  assert.ok(r[0].lote);
  assert.equal(h.db.queries(/UPDATE productos SET costo_reposicion = \?/)[0].params[0], 16190);
});

test("automático: si otro servidor ya la tomó hoy, no la repite", async () => {
  h.db.on(/FROM dolar_automatico WHERE activo = 1/, [{ distribuidora_id: 1, casa: "oficial", umbral_pct: "0" }]);
  h.db.on(/UPDATE dolar_automatico SET ultima_ejecucion/, { affectedRows: 0 });
  assert.deepEqual(await dolar.correrAutomatico(MIERCOLES_13), []);
});

test("configurar el seguimiento: solo administración", async () => {
  const res = await h.request("PUT", "/internal/dolar/automatico", { token: h.staffToken("DEPOSITO"), body: { activo: true } });
  assert.equal(res.status, 403);
});
