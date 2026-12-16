const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const motor = require("../src/utils/promos");

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
});

const yerba = { id: 1, categoria_id: 3, marca: "Playadito" };
const PROMOS = [
  { id: 10, tipo: "DESCUENTO", alcance: "PRODUCTO", producto_id: 1, porcentaje: 5, cantidad_minima: 6 },
  { id: 11, tipo: "DESCUENTO", alcance: "PRODUCTO", producto_id: 1, porcentaje: 10, cantidad_minima: 12 },
  { id: 12, tipo: "LLEVA_PAGA", alcance: "MARCA", marca: "playadito ", lleva: 12, paga: 11, listas: ["MINORISTA"] },
  { id: 13, tipo: "DESCUENTO", alcance: "CATEGORIA", categoria_id: 9, porcentaje: 50, cantidad_minima: 1 },
];

// ───────────── Motor ─────────────

test("escalas: se aplica la mejor escala alcanzada; debajo del mínimo, precio de lista", () => {
  assert.equal(motor.precioRenglon({ producto: yerba, cantidad: 5, precio: 1000, promos: PROMOS }).subtotal, 5000);
  const seis = motor.precioRenglon({ producto: yerba, cantidad: 6, precio: 1000, promos: PROMOS, lista: "MAYORISTA" });
  assert.equal(seis.subtotal, 5700);
  assert.equal(seis.promo.texto, "5% desde 6 u.");
  const doce = motor.precioRenglon({ producto: yerba, cantidad: 12, precio: 1000, promos: PROMOS, lista: "MAYORISTA" });
  assert.equal(doce.subtotal, 10800);
  assert.equal(doce.precio_unitario, 900);
  assert.equal(doce.ahorro, 1200);
});

test("lleva 12 paga 11: por cada 12 se regala 1, solo en la lista que corresponde (y la marca sin importar mayúsculas)", () => {
  const promos = [PROMOS[2]];
  const r = motor.precioRenglon({ producto: yerba, cantidad: 25, precio: 1000, promos, lista: "MINORISTA" });
  assert.equal(r.subtotal, 23000);
  assert.equal(r.precio_unitario, 920);
  assert.equal(r.promo.texto, "Lleva 12 paga 11");
  assert.equal(motor.precioRenglon({ producto: yerba, cantidad: 25, precio: 1000, promos, lista: "MAYORISTA" }).promo, null);
});

test("no se acumulan: gana la que más le conviene al cliente (promo o bonificación del comercio)", () => {
  const con8 = motor.precioRenglon({ producto: yerba, cantidad: 6, precio: 1000, promos: PROMOS, bonificacion: 8 });
  assert.equal(con8.subtotal, 5520);
  assert.equal(con8.promo.tipo, "BONIFICACION");
  assert.equal(con8.promo.texto, "Bonificación 8%");
  const con3 = motor.precioRenglon({ producto: yerba, cantidad: 12, precio: 1000, promos: PROMOS, bonificacion: 3 });
  assert.equal(con3.promo.id, 11);
});

test("próxima escala: avisa cuántas faltan para la siguiente", () => {
  assert.deepEqual(motor.proximaEscala({ producto: yerba, cantidad: 4, precio: 1000, promos: PROMOS }), {
    faltan: 2,
    texto: "5% desde 6 u.",
    ahorro_extra: 300,
  });
  assert.equal(motor.proximaEscala({ producto: yerba, cantidad: 9, precio: 1000, promos: PROMOS }).faltan, 3);
  assert.equal(motor.proximaEscala({ producto: { id: 2 }, cantidad: 9, precio: 1000, promos: PROMOS }), null);
});

test("motor de promos igual en backend y frontend", async () => {
  const front = await import(pathToFileURL(path.join(__dirname, "../../frontend/src/utils/promos.js")).href);
  const casos = [];
  for (const cantidad of [1, 5, 6, 11, 12, 13, 24, 25, 100])
    for (const lista of ["MINORISTA", "MAYORISTA"])
      for (const bonificacion of [0, 4, 12])
        casos.push({ producto: yerba, cantidad, precio: 1234.56, lista, promos: PROMOS, bonificacion });
  for (const c of casos) {
    assert.deepEqual(front.precioRenglon(c), motor.precioRenglon(c));
    assert.deepEqual(front.proximaEscala(c), motor.proximaEscala(c));
  }
});

// ───────────── Pedido ─────────────

function escenarioPedido({ migracion = true } = {}) {
  h.db.on(/information_schema\.TABLES/, () => [{ n: migracion ? 1 : 0 }]);
  h.db.on(/FROM clientes_comercios WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 50, nombre_fantasia: "Almacén", credit_limit: 0, current_balance: 0, is_active: 1, lista_precio_default: "MAYORISTA" },
  ]);
  h.db.on(/SELECT \* FROM promociones/, [
    { id: 11, tipo: "DESCUENTO", alcance: "PRODUCTO", producto_id: 1, porcentaje: "10.00", cantidad_minima: 12, listas: null, activa: 1 },
    { id: 12, tipo: "LLEVA_PAGA", alcance: "CATEGORIA", categoria_id: 7, lleva: 12, paga: 11, cantidad_minima: 1, listas: "MAYORISTA,ESPECIAL", activa: 1 },
  ]);
  h.db.on(/SELECT bonificacion_pct FROM clientes_comercios/, [{ bonificacion_pct: "0.00" }]);
  h.db.on(/FROM productos WHERE id = \? AND distribuidora_id = \?/, (params) => [
    params[0] === 1
      ? { id: 1, sku: "Y1", nombre: "Yerba 1kg", marca: "X", categoria_id: 3, unidad_venta: "Bulto", stock_actual: 100, is_active: 1, precio_lista: "1000.00" }
      : { id: 2, sku: "G1", nombre: "Galletitas", marca: "Y", categoria_id: 7, unidad_venta: "Caja", stock_actual: 100, is_active: 1, precio_lista: "333.33" },
  ]);
  h.db.on(/AS total_pendiente/, [{ total_pendiente: 0 }]);
  h.db.on(/^INSERT INTO pedidos/, { insertId: 900, affectedRows: 1 });
}

test("pedido: aplica las promos del día y guarda precio de lista y promo de cada renglón", async () => {
  escenarioPedido();
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("ADMIN"),
    body: {
      cliente_comercio_id: 50,
      lista_aplicada: "MAYORISTA",
      condicion_pago: "CONTADO_ENTREGA",
      items: [
        { producto_id: 1, cantidad: 12 },
        { producto_id: 2, cantidad: 13 },
      ],
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  // 12 × 1000 − 10% = 10800; 13 galletitas 12x11 → se cobran 12 × 333,33 = 3999,96
  assert.equal(res.body.data.total, 14799.96);
  const items = h.db.queries(/^INSERT INTO pedido_items/);
  assert.match(items[0].sql, /precio_lista, promo_texto/);
  assert.deepEqual(items[0].params.slice(5, 10), [12, 900, 10800, 1000, "10% desde 12 u."]);
  assert.deepEqual(items[1].params.slice(5, 10), [13, 307.69, 3999.96, 333.33, "Lleva 12 paga 11"]);
});

test("pedido sin la migración 007: precio de lista, como siempre", async () => {
  escenarioPedido({ migracion: false });
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("ADMIN"),
    body: { cliente_comercio_id: 50, lista_aplicada: "MAYORISTA", condicion_pago: "CONTADO_ENTREGA", items: [{ producto_id: 1, cantidad: 12 }] },
  });
  assert.equal(res.body.data.total, 12000);
  assert.doesNotMatch(h.db.queries(/^INSERT INTO pedido_items/)[0].sql, /promo_texto/);
  assert.equal(h.db.queries(/FROM promociones/).length, 0);
});

// ───────────── ABM y permisos ─────────────

test("promociones: valida lleva/paga y alcance; el preventista ve las vigentes pero no las edita", async () => {
  h.db.on(/information_schema\.TABLES/, () => [{ n: 1 }]);
  h.db.on(/^INSERT INTO promociones/, { insertId: 5 });
  h.db.on(/SELECT id FROM productos WHERE id = \?/, [{ id: 1 }]);
  h.db.on(/SELECT \* FROM promociones/, []);
  h.db.on(/SELECT id, bonificacion_pct FROM clientes_comercios/, [{ id: 50, bonificacion_pct: "5.00" }]);
  const admin = h.staffToken("ADMIN");
  let res = await h.request("POST", "/internal/promociones", { token: admin, body: { tipo: "LLEVA_PAGA", alcance: "TODOS", lleva: 6, paga: 6 } });
  assert.equal(res.status, 400);
  res = await h.request("POST", "/internal/promociones", { token: admin, body: { tipo: "DESCUENTO", alcance: "PRODUCTO", porcentaje: 10 } });
  assert.equal(res.status, 400);
  res = await h.request("POST", "/internal/promociones", {
    token: admin,
    body: { tipo: "DESCUENTO", alcance: "PRODUCTO", producto_id: 1, porcentaje: 10, cantidad_minima: 12, listas: ["MAYORISTA"], hasta: "2026-12-31" },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const ins = h.db.queries(/^INSERT INTO promociones/)[0].params;
  assert.deepEqual(ins.slice(0, 9), [null, "DESCUENTO", "PRODUCTO", 1, null, null, "MAYORISTA", 10, 12]);

  const prev = h.staffToken("PREVENTISTA");
  assert.equal((await h.request("POST", "/internal/promociones", { token: prev, body: {} })).status, 403);
  res = await h.request("GET", "/internal/promociones/vigentes", { token: prev });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data.bonificaciones, { 50: 5 });
});

test("bonificación del comercio: tope del 50%", async () => {
  h.db.on(/information_schema\.TABLES/, () => [{ n: 1 }]);
  h.db.on(/^UPDATE clientes_comercios SET bonificacion_pct/, { affectedRows: 1 });
  const admin = h.staffToken("ADMIN");
  assert.equal((await h.request("PUT", "/internal/promociones/bonificaciones/50", { token: admin, body: { bonificacion_pct: 60 } })).status, 400);
  const res = await h.request("PUT", "/internal/promociones/bonificaciones/50", { token: admin, body: { bonificacion_pct: 7.5 } });
  assert.equal(res.status, 200);
  assert.deepEqual(h.db.queries(/^UPDATE clientes_comercios SET bonificacion_pct/)[0].params, [7.5, 50, 1]);
});

// ───────────── Aumentos masivos ─────────────

test("aumento por categoría: vista previa sin tocar nada, y al confirmar guarda historial para deshacer", async () => {
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: params[0].length }]);
  h.db.on(/SELECT nombre FROM categorias/, [{ nombre: "Almacén" }]);
  const productos = [
    { id: 1, sku: "A", nombre: "Arroz", costo_reposicion: "500", precio_minorista: "1000.00", precio_mayorista: "900.00", precio_especial: "0" },
    { id: 2, sku: "B", nombre: "Fideos", costo_reposicion: "300", precio_minorista: "605.00", precio_mayorista: "550.00", precio_especial: "500.00" },
  ];
  h.db.on(/SELECT DISTINCT p\.id/, productos);
  h.db.on(/FROM productos WHERE distribuidora_id = \? AND id IN \(\?\)/, productos);
  const admin = h.staffToken("ADMIN");
  const body = { alcance: "CATEGORIA", categoria_id: 3, porcentaje: 10, campos: ["precio_minorista", "precio_mayorista", "precio_especial"], redondeo: 10 };
  let res = await h.request("POST", "/internal/precios/aumento", { token: admin, body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.articulos, 2);
  assert.equal(res.body.data.cambios, 5); // el precio especial en 0 no se toca
  assert.deepEqual(res.body.data.muestra[0].precio_minorista, { anterior: 1000, nuevo: 1100 });
  assert.deepEqual(res.body.data.muestra[1].precio_minorista, { anterior: 605, nuevo: 670 });
  assert.equal(h.db.queries(/^UPDATE productos/).length, 0);

  res = await h.request("POST", "/internal/precios/aumento", { token: admin, body: { ...body, confirmar: true } });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.aplicados, 5);
  assert.equal(h.db.queries(/^INSERT INTO precios_historial/).length, 5);
  assert.match(h.db.queries(/^INSERT INTO precios_historial/)[0].params[2], /Aumento 10% a categoría Almacén/);

  res = await h.request("POST", "/internal/precios/aumento", { token: admin, body: { ...body, porcentaje: 0 } });
  assert.equal(res.status, 400);
});
