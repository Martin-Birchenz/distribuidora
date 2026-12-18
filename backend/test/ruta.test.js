const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const ruta = require("../src/utils/ruta");

before(() => h.start());
after(() => h.stop());
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion && params[0].includes("reparto_base") ? params[0].length : 0 }]);
}
beforeEach(() => escenario());

// Paradas sobre una misma calle, a 1 km cada una, desordenadas
const base = { lat: -31.7, lng: -60.5 };
const enLinea = [3, 1, 5, 2, 4].map((n) => ({ id: n, lat: -31.7, lng: -60.5 + n * 0.0106 }));

test("optimizador: sobre una calle recta, las ordena de la más cercana a la más lejana", () => {
  const o = ruta.ordenar(base, enLinea);
  assert.deepEqual(o.map((p) => p.id), [1, 2, 3, 4, 5]);
  assert.ok(ruta.largo(base, o) < ruta.largo(base, enLinea));
  assert.ok(Math.abs(ruta.largo(base, o) - 5) < 0.1); // ~5 km
  assert.deepEqual(ruta.ordenar(base, [enLinea[0]]).map((p) => p.id), [3]);
});

test("optimizador: el 2-opt deshace los cruces que deja el vecino más cercano", () => {
  // Cuatro esquinas de un cuadrado de ~1 km: el mejor recorrido no se cruza
  const sq = [
    { id: "a", lat: -31.7, lng: -60.5 },
    { id: "c", lat: -31.709, lng: -60.4895 },
    { id: "b", lat: -31.7, lng: -60.4895 },
    { id: "d", lat: -31.709, lng: -60.5 },
  ];
  const o = ruta.ordenar({ lat: -31.6995, lng: -60.5005 }, sq);
  const largoOptimo = ruta.largo({ lat: -31.6995, lng: -60.5005 }, o);
  assert.ok(largoOptimo < 3.2, `recorrido de ${largoOptimo} km`);
});

test("enlace de Google Maps: salida, hasta 9 intermedias y destino", () => {
  const muchas = Array.from({ length: 14 }, (_, i) => ({ lat: -31.7 - i / 100, lng: -60.5 }));
  const url = new URL(ruta.enlaceMaps(base, muchas));
  assert.equal(url.searchParams.get("origin"), "-31.700000,-60.500000");
  assert.equal(url.searchParams.get("waypoints").split("|").length, 9);
  assert.equal(url.searchParams.get("destination"), "-31.790000,-60.500000");
  assert.equal(ruta.enlaceMaps(base, [{ lat: null, lng: null }]), null);
});

test("ordenar automático: por cercanía, los sin ubicación al final por su recorrido habitual, y lo recuerda", async () => {
  h.db.on(/SELECT lat, lng FROM reparto_base/, [base]);
  h.db.on(/FROM pedidos p LEFT JOIN clientes_comercios c ON c\.id = p\.cliente_comercio_id\s+WHERE p\.distribuidora_id = \? AND p\.id IN/, [
    { id: 13, cliente_comercio_id: 3, lat: -31.7, lng: -60.5 + 3 * 0.0106, orden_ruta: null },
    { id: 11, cliente_comercio_id: 1, lat: -31.7, lng: -60.5 + 1 * 0.0106, orden_ruta: null },
    { id: 20, cliente_comercio_id: 8, lat: null, lng: null, orden_ruta: 50 },
    { id: 19, cliente_comercio_id: 9, lat: null, lng: null, orden_ruta: 10 },
    { id: 12, cliente_comercio_id: 2, lat: -31.7, lng: -60.5 + 2 * 0.0106, orden_ruta: null },
  ]);
  const res = await h.request("POST", "/internal/reparto/ordenar", { token: h.staffToken("REPARTIDOR"), body: { pedido_ids: [13, 11, 20, 19, 12], recordar: true } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.orden, [11, 12, 13, 19, 20]);
  assert.equal(res.body.data.sin_ubicacion, 2);
  assert.ok(res.body.data.km_aprox > 2.9 && res.body.data.km_aprox < 3.3);
  const ord = h.db.queries(/^UPDATE pedidos SET orden_reparto/).map((q) => q.params.slice(0, 2));
  assert.deepEqual(ord, [[1, 11], [2, 12], [3, 13], [4, 19], [5, 20]]);
  assert.deepEqual(h.db.queries(/^UPDATE clientes_comercios SET orden_ruta/)[0].params.slice(0, 2), [10, 1]);
});

test("ordenar a mano respeta el orden recibido; sin la migración avisa", async () => {
  h.db.on(/FROM pedidos p LEFT JOIN clientes_comercios c ON c\.id = p\.cliente_comercio_id\s+WHERE p\.distribuidora_id = \? AND p\.id IN/, [
    { id: 1, cliente_comercio_id: 1, lat: null, lng: null },
    { id: 2, cliente_comercio_id: 2, lat: null, lng: null },
  ]);
  let res = await h.request("POST", "/internal/reparto/ordenar", { token: h.staffToken("ADMIN"), body: { pedido_ids: [2, 1], modo: "manual" } });
  assert.deepEqual(res.body.data.orden, [2, 1]);
  assert.equal(h.db.queries(/^UPDATE clientes_comercios/).length, 0);
  escenario({ migracion: false });
  res = await h.request("POST", "/internal/reparto/ordenar", { token: h.staffToken("ADMIN"), body: { pedido_ids: [2, 1] } });
  assert.equal(res.status, 503);
});

test("ubicación del comercio: coordenadas válidas y solo de la distribuidora", async () => {
  h.db.on(/^UPDATE clientes_comercios SET lat = \?/, { affectedRows: 1 });
  let res = await h.request("PUT", "/internal/clientes/5/ubicacion", { token: h.staffToken("PREVENTISTA"), body: { lat: -95, lng: -60 } });
  assert.equal(res.status, 400);
  res = await h.request("PUT", "/internal/clientes/5/ubicacion", { token: h.staffToken("PREVENTISTA"), body: { lat: -31.73, lng: -60.52 } });
  assert.equal(res.status, 200);
  assert.deepEqual(h.db.queries(/^UPDATE clientes_comercios SET lat/)[0].params, [-31.73, -60.52, 5, 1]);
});

test("hoja de ruta: paradas en el orden elegido, con km aproximados y enlace al mapa", async () => {
  h.db.on(/SELECT lat, lng FROM reparto_base/, [base]);
  h.db.on(/FROM pedidos p\s+LEFT JOIN clientes_comercios c ON p\.cliente_comercio_id = c\.id/, [
    { pedido_id: 3, numero_pedido: "P-3", total: "100", camion_asignado: "C1", zona_reparto: "Centro", lat: -31.7, lng: -60.5 + 2 * 0.0106, orden_ruta: null, orden_reparto: 2 },
    { pedido_id: 4, numero_pedido: "P-4", total: "100", camion_asignado: "C1", zona_reparto: "Centro", lat: null, lng: null, orden_ruta: 5, orden_reparto: null },
    { pedido_id: 5, numero_pedido: "P-5", total: "100", camion_asignado: "C1", zona_reparto: "Centro", lat: -31.7, lng: -60.5 + 0.0106, orden_ruta: null, orden_reparto: 1 },
  ]);
  const res = await h.request("GET", "/internal/reparto/hoja-ruta", { token: h.staffToken("REPARTIDOR") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const g = res.body.data[0];
  assert.deepEqual(g.paradas.map((p) => p.pedido_id), [5, 3, 4]);
  assert.equal(g.con_ubicacion, 2);
  assert.equal(g.km_aprox, 2);
  assert.match(g.mapa, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1/);
});
