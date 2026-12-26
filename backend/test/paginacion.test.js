const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { leerPaginacion, patronLike, fechaValida } = require("../src/utils/paginacion");

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  h.tenantActivo();
});

test("sin página, pedidos responde como antes (array, últimos 200)", async () => {
  h.db.on(/FROM pedidos p LEFT JOIN clientes_comercios c ON p.cliente_comercio_id/, [{ id: 1 }]);
  const res = await h.request("GET", "/internal/pedidos", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.data));
  assert.match(h.db.queries(/FROM pedidos p/)[0].sql, /LIMIT 200$/);
});

test("pedidos paginados: total, resumen de todo el filtro y LIMIT/OFFSET", async () => {
  h.db.on(/^SELECT COUNT\(\*\) AS total, COUNT\(DISTINCT/, [
    { total: 123, comercios: 17, importe_vigente: "4500000.50" },
  ]);
  h.db.on(/LIMIT \? OFFSET \?$/, [{ id: 51 }, { id: 52 }]);
  const res = await h.request(
    "GET",
    "/internal/pedidos?pagina=2&por_pagina=50&estado=CONFIRMADO&q=esquina&desde=2026-12-01&hasta=2026-12-13",
    { token: h.staffToken("DEPOSITO") },
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.total, 123);
  assert.equal(d.paginas, 3);
  assert.equal(d.pagina, 2);
  assert.deepEqual(d.resumen, { comercios: 17, importe_vigente: 4500000.5 });
  assert.equal(d.items.length, 2);

  const lista = h.db.queries(/LIMIT \? OFFSET \?$/)[0];
  assert.deepEqual(lista.params.slice(-2), [50, 50]);
  assert.ok(lista.params.includes("%esquina%"));
  assert.ok(lista.params.includes("2026-12-01 00:00:00"));
  assert.match(lista.sql, /p\.created_at < CONVERT_TZ\(DATE_ADD\(\?, INTERVAL 1 DAY\), '-03:00', @@session\.time_zone\)/);
  assert.equal(lista.params[0], 1, "siempre filtra por la distribuidora del usuario");
});

test("el tamaño de página tiene tope y las fechas inválidas se ignoran", async () => {
  h.db.on(/^SELECT COUNT\(\*\) AS total, COUNT\(DISTINCT/, [{ total: 0, comercios: 0, importe_vigente: 0 }]);
  const res = await h.request("GET", "/internal/pedidos?pagina=1&por_pagina=5000&desde=2026-13-45", {
    token: h.staffToken("ADMIN"),
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.por_pagina, 200);
  const lista = h.db.queries(/LIMIT \? OFFSET \?$/)[0];
  assert.doesNotMatch(lista.sql, /created_at >=/);
});

test("artículos paginados con filtro de stock bajo", async () => {
  h.db.on(/^SELECT COUNT\(\*\) AS total FROM productos p/, [{ total: 7 }]);
  h.db.on(/FROM productos p LEFT JOIN categorias c .* LIMIT \? OFFSET \?$/, [{ id: 30 }]);
  const res = await h.request("GET", "/internal/productos?pagina=1&por_pagina=5&stock=bajo&q=yerba", {
    token: h.staffToken("ADMIN"),
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.total, 7);
  assert.equal(res.body.data.paginas, 2);
  assert.match(h.db.queries(/LIMIT \? OFFSET \?$/)[0].sql, /p\.stock_actual <= p\.stock_minimo/);
});

test("sin página, artículos sigue devolviendo el catálogo completo (preventa sin señal)", async () => {
  h.db.on(/FROM productos p LEFT JOIN categorias c/, [{ id: 1 }, { id: 2 }]);
  const res = await h.request("GET", "/internal/productos?solo_con_stock=true", {
    token: h.staffToken("PREVENTISTA"),
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 2);
  assert.doesNotMatch(h.db.queries(/FROM productos p/)[0].sql, /LIMIT/);
});

test("utilidades: comodines escapados, fechas y valores por defecto", () => {
  assert.equal(patronLike("50%_x"), "%50\\%\\_x%");
  assert.equal(fechaValida("2026-02-30"), null);
  assert.equal(fechaValida("2026-02-28"), "2026-02-28");
  assert.equal(leerPaginacion({}), null);
  assert.deepEqual(leerPaginacion({ pagina: "-3", por_pagina: "abc" }), { pagina: 1, porPagina: 50, offset: 0 });
});
