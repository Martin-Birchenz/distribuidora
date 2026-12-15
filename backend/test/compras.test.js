const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { escribirXlsx } = require("../src/utils/planilla");
const { _limpiarCache } = require("../src/utils/esquema");
const proveedores = require("../src/services/proveedores.service");
const compras = require("../src/services/compras.service");
const precios = require("../src/services/precios.service");

before(() => h.start());
after(() => h.stop());

// Base simulada con estado: stock, costos, precios y saldo del proveedor
let prod;
let saldoProv;
let historial;
function escenario({ migrada = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  prod = {
    10: { id: 10, sku: "ALM-201", nombre: "Yerba Mate Suave 1kg", marca: "Playadito", stock_actual: 5, costo_reposicion: 20000, precio_minorista: 30000, precio_mayorista: 26000, precio_especial: 25000 },
    20: { id: 20, sku: "BEB-103", nombre: "Gaseosa Cola 2,25L", marca: "Cola", stock_actual: 2, costo_reposicion: 0, precio_minorista: 9000, precio_mayorista: 8400, precio_especial: 8000 },
  };
  saldoProv = 0;
  historial = [];
  h.db.on(/information_schema\.TABLES/, [{ n: migrada ? 8 : 3 }]);
  h.db.on(/FROM proveedores WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, () => [{ id: 3, saldo: saldoProv }]);
  h.db.on(/^UPDATE proveedores SET saldo = \?/, (params) => {
    saldoProv = params[0];
    return { affectedRows: 1 };
  });
  h.db.on(/^SELECT \* FROM proveedores WHERE id = \?/, () => [{ id: 3, razon_social: "Molinos del Litoral SA", nombre_fantasia: "Molinos", saldo: saldoProv, is_active: 1, plazo_pago_dias: 30 }]);
  h.db.on(/SELECT id, plazo_pago_dias FROM proveedores/, [{ id: 3, plazo_pago_dias: 30 }]);
  h.db.on(/SELECT stock_actual FROM productos WHERE id = \? AND distribuidora_id = \? FOR UPDATE/, (params) => [{ stock_actual: prod[params[0]].stock_actual }]);
  h.db.on(/SELECT stock_actual, nombre FROM productos WHERE id = \? FOR UPDATE/, (params) => [{ stock_actual: prod[params[0]].stock_actual, nombre: prod[params[0]].nombre }]);
  h.db.on(/^UPDATE productos SET stock_actual = \? WHERE id = \?/, (params) => {
    prod[params[1]].stock_actual = params[0];
    return { affectedRows: 1 };
  });
  h.db.on(/SELECT id, nombre FROM productos WHERE distribuidora_id = \? AND id IN/, (params) => params[1].map((i) => ({ id: i, nombre: prod[i].nombre })));
  h.db.on(/SELECT id, costo_reposicion, precio_minorista, precio_mayorista, precio_especial FROM productos/, (params) =>
    params[1].map((i) => ({ ...prod[i] })),
  );
  h.db.on(/^UPDATE productos SET (costo_reposicion|precio_\w+) = \?/, (params, sql) => {
    const campo = sql.match(/SET (\w+) =/)[1];
    prod[params[1]][campo] = params[0];
    return { affectedRows: 1 };
  });
  h.db.on(/^INSERT INTO precios_historial/, (params) => {
    historial.push({ lote: params[1], producto_id: params[3], campo: params[4], anterior: params[5], nuevo: params[6] });
    return { insertId: historial.length };
  });
  h.db.on(/COALESCE\(MAX\(CAST\(SUBSTRING\(numero/, [{ ultimo: 41 }]);
  h.db.on(/^INSERT INTO compras /, { insertId: 900 });
}
beforeEach(() => escenario());

const compraGuardada = (extra = {}) => ({
  id: 900, numero: "C-000042", estado: "PEDIDA", proveedor_id: 3, proveedor: "Molinos", condicion: "CUENTA_CORRIENTE",
  subtotal: 0, iva: 0, otros_impuestos: 0, total: 0, ...extra,
});

test("sin la migración 004 las pantallas avisan en lugar de romperse", async () => {
  escenario({ migrada: false });
  const res = await h.request("GET", "/internal/proveedores", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 503);
  assert.equal(res.body.codigo, "FALTA_MIGRACION");
  assert.match(res.body.message, /migración 004/);
});

test("permisos: preventa no entra; depósito ve compras pero no paga a proveedores", async () => {
  h.db.on(/FROM proveedores p WHERE p\.distribuidora_id/, []);
  assert.equal((await h.request("GET", "/internal/proveedores", { token: h.staffToken("PREVENTISTA") })).status, 403);
  assert.equal((await h.request("GET", "/internal/proveedores", { token: h.staffToken("DEPOSITO") })).status, 200);
  const pago = await h.request("POST", "/internal/proveedores/3/pagos", { token: h.staffToken("DEPOSITO"), body: { monto: 100 } });
  assert.equal(pago.status, 403);
});

test("lista del proveedor: reconoce columnas, muestra qué cambia y solo guarda al confirmar", async () => {
  h.db.on(/SELECT id, codigo, costo FROM proveedor_lista_precios/, [{ id: 1, codigo: "Y-1", costo: "20000" }, { id: 2, codigo: "G-9", costo: "7000" }]);
  const archivo = escribirXlsx([
    { "Cód.": "Y-1", Descripción: "Yerba Playadito 1kg x10", "Precio Lista": "22.000,00" },
    { "Cód.": "G-9", Descripción: "Cola 2,25 x6", "Precio Lista": 6650 },
    { "Cód.": "N-5", Descripción: "Fideos nuevos", "Precio Lista": 1500 },
    { "Cód.": "", Descripción: "TOTAL", "Precio Lista": 30150 },
    { "Cód.": "X-0", Descripción: "Sin precio", "Precio Lista": "" },
  ]);
  const vista = await proveedores.importarLista(1, 3, archivo, "lista.xlsx", { confirmar: false, iva_incluido_pct: 21 });
  assert.deepEqual([vista.filas, vista.nuevos, vista.suben, vista.bajan], [3, 1, 1, 1]);
  assert.equal(vista.variacion_promedio_pct, 2.5, "(+10% y −5%) / 2");
  assert.equal(vista.cantidad_errores, 1);
  assert.equal(h.db.queries(/^INSERT INTO proveedor_lista_precios/).length, 0, "la vista previa no guarda");

  await proveedores.importarLista(1, 3, archivo, "lista.xlsx", { confirmar: true, iva_incluido_pct: 21 });
  const ins = h.db.queries(/^INSERT INTO proveedor_lista_precios/)[0];
  assert.match(ins.sql, /costo_anterior = IF\(costo <> VALUES\(costo\), costo, costo_anterior\)/);
  assert.deepEqual(ins.params[0][0], [1, 3, "Y-1", "Yerba Playadito 1kg x10", null, null, 22000, 21]);
});

test("un archivo sin columnas reconocibles explica qué títulos usar", async () => {
  const archivo = escribirXlsx([{ A: "x", B: "y" }]);
  await assert.rejects(() => proveedores.importarLista(1, 3, archivo, "l.xlsx"), /Columnas del archivo: A, B/);
});

test("costos desde la lista: neto de IVA × factor, y precios con el mismo margen y redondeo", async () => {
  h.db.on(/FROM producto_proveedor pp JOIN productos pr/, () => [
    // lista 24.200 con IVA 21% → neto 20.000 → +0%: no cambia
    { ...prod[10], costo_lista: 24200, iva_incluido_pct: 21, factor: 1, codigo: "Y-1" },
    // lista 1.210 por unidad con IVA, pack x6 → neto 6.000; sin costo previo: no se puede mantener margen
    { ...prod[20], costo_lista: 1210, iva_incluido_pct: 21, factor: 6, codigo: "G-9" },
  ]);
  let r = await proveedores.previsualizarCostos(1, 3, { mantener_margen: true, redondeo: 0 });
  assert.equal(r.filas.length, 1);
  assert.equal(r.filas[0].costo_nuevo, 6000);
  assert.equal(r.filas[0].margen_desconocido, true);

  prod[10].costo_reposicion = 18000;
  r = await proveedores.previsualizarCostos(1, 3, { mantener_margen: true, redondeo: 100 });
  const yerba = r.filas.find((f) => f.producto_id === 10);
  // costo 18.000 → 20.000 (+11,11%): 30.000 × 1,1111 = 33.333,33 → redondeo a 100 = 33.400
  assert.equal(yerba.variacion_pct, 11.11);
  assert.deepEqual(yerba.precios_nuevos, { precio_minorista: 33400, precio_mayorista: 28900, precio_especial: 27800 });
});

test("aplicar y deshacer: el deshacer no pisa lo que se cambió después", async () => {
  const { lote, aplicados } = await precios.aplicarCambios(1, 4, "Prueba", [
    { producto_id: 10, campo: "precio_minorista", nuevo: 33000 },
    { producto_id: 20, campo: "precio_minorista", nuevo: 9900 },
  ]);
  assert.equal(aplicados, 2);
  assert.equal(prod[10].precio_minorista, 33000);
  // alguien cambia a mano la gaseosa después
  prod[20].precio_minorista = 9500;
  h.db.on(/FROM precios_historial WHERE distribuidora_id = \? AND lote = \? AND deshecho_en IS NULL/, () =>
    historial.filter((x) => x.lote === lote).map((x, i) => ({ id: i + 1, ...x })),
  );
  const d = await precios.deshacer(1, lote);
  assert.deepEqual(d, { revertidos: 1, omitidos: 1 });
  assert.equal(prod[10].precio_minorista, 30000);
  assert.equal(prod[20].precio_minorista, 9500, "no se pisa el cambio manual");
});

test("compra recibida a cuenta corriente: suma stock, deja el movimiento, actualiza costo y genera la deuda", async () => {
  let estado = "PEDIDA";
  // la compra simulada devuelve el IVA que se guardó al crearla
  h.db.on(/FROM compras c JOIN proveedores p ON p\.id = c\.proveedor_id WHERE c\.id = \?/, () => [
    compraGuardada({ estado, iva: Number(h.db.queries(/^INSERT INTO compras /)[0]?.params[9] || 0) }),
  ]);
  h.db.on(/FROM compra_items i JOIN productos pr/, [
    { id: 1, producto_id: 10, cantidad: 10, cantidad_recibida: 0, costo_unitario: "21000", subtotal: "210000", descripcion: "Yerba" },
  ]);
  h.db.on(/^UPDATE compras SET estado = 'RECIBIDA'/, () => {
    estado = "RECIBIDA";
    return { affectedRows: 1 };
  });
  const res = await h.request("POST", "/internal/compras", {
    token: h.staffToken("DEPOSITO"),
    body: { proveedor_id: 3, estado: "RECIBIDA", condicion: "CUENTA_CORRIENTE", iva: 44100, items: [{ producto_id: 10, cantidad: 10, costo_unitario: 21000 }] },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(prod[10].stock_actual, 15);
  const mov = h.db.queries(/^INSERT INTO stock_movimientos/)[0];
  assert.deepEqual(mov.params.slice(2, 6), ["COMPRA", 10, 5, 15]);
  assert.equal(saldoProv, 254100, "210.000 + IVA 44.100");
  assert.equal(prod[10].costo_reposicion, 21000, "costo de reposición al día");
  const compra = h.db.queries(/^INSERT INTO compras /)[0];
  assert.equal(compra.params[2], "C-000042");
  assert.equal(compra.params[6], new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10), "vence según el plazo del proveedor");
});

test("compra de contado: queda la compra y el pago, el saldo no cambia", async () => {
  h.db.on(/FROM compras c JOIN proveedores p ON p\.id = c\.proveedor_id WHERE c\.id = \?/, () => [compraGuardada({ condicion: "CONTADO" })]);
  h.db.on(/FROM compra_items i JOIN productos pr/, [{ id: 1, producto_id: 20, cantidad: 6, cantidad_recibida: 0, costo_unitario: "6000", subtotal: "36000" }]);
  await compras.recibir(1, 4, 900, { actualizar_costos: false });
  const tipos = h.db.queries(/^INSERT INTO proveedor_movimientos/).map((q) => q.params[2]);
  assert.deepEqual(tipos, ["COMPRA", "PAGO"]);
  assert.equal(saldoProv, 0);
  assert.equal(prod[20].costo_reposicion, 0, "sin actualizar costos");
});

test("recepción parcial: solo suma lo que llegó y la deuda es por lo recibido", async () => {
  h.db.on(/FROM compras c JOIN proveedores p ON p\.id = c\.proveedor_id WHERE c\.id = \?/, () => [compraGuardada()]);
  h.db.on(/FROM compra_items i JOIN productos pr/, [
    { id: 1, producto_id: 10, cantidad: 10, cantidad_recibida: 0, costo_unitario: "20000", subtotal: "200000" },
    { id: 2, producto_id: 20, cantidad: 12, cantidad_recibida: 0, costo_unitario: "6000", subtotal: "72000" },
  ]);
  await compras.recibir(1, 4, 900, { items: [{ producto_id: 10, cantidad_recibida: 8 }, { producto_id: 20, cantidad_recibida: 0 }] });
  assert.equal(prod[10].stock_actual, 13);
  assert.equal(prod[20].stock_actual, 2);
  assert.equal(saldoProv, 160000);
});

test("anular una compra recibida que ya se vendió no deja stock negativo", async () => {
  h.db.on(/FROM compras c JOIN proveedores p ON p\.id = c\.proveedor_id WHERE c\.id = \?/, () => [compraGuardada({ estado: "RECIBIDA", total: 120000 })]);
  h.db.on(/FROM compra_items i JOIN productos pr/, [{ id: 1, producto_id: 20, cantidad: 10, cantidad_recibida: 10, costo_unitario: "12000" }]);
  const res = await h.request("POST", "/internal/compras/900/anular", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /quedan 2 y la compra sumó 10/);
});

test("vencimientos: el saldo cubre las compras más nuevas; las viejas se consideran pagas", async () => {
  const hace = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
  const en = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
  h.db.on(/WHERE c\.distribuidora_id = \? AND c\.estado = 'RECIBIDA' AND c\.condicion = 'CUENTA_CORRIENTE'/, [
    { id: 3, numero: "C-3", fecha: hace(2), fecha_vencimiento: en(3), total: 50000, proveedor_id: 3, proveedor: "Molinos", saldo: 80000 },
    { id: 2, numero: "C-2", fecha: hace(40), fecha_vencimiento: hace(10), total: 60000, proveedor_id: 3, proveedor: "Molinos", saldo: 80000 },
    { id: 1, numero: "C-1", fecha: hace(70), fecha_vencimiento: hace(40), total: 90000, proveedor_id: 3, proveedor: "Molinos", saldo: 80000 },
  ]);
  const v = await proveedores.vencimientos(1, { dias: 7 });
  assert.deepEqual(v.proximas.map((c) => [c.numero, c.pendiente]), [["C-3", 50000]]);
  assert.deepEqual(v.vencidas.map((c) => [c.numero, c.pendiente]), [["C-2", 30000]]);
  assert.equal(v.total_vencido, 30000);
});

test("parecido de nombres para sugerir vínculos", () => {
  assert.ok(proveedores.constructor && require("../src/services/proveedores.service").parecido("Yerba Mate Suave 1kg Playadito", "YERBA PLAYADITO SUAVE 1 KG") > 0.45);
  assert.ok(require("../src/services/proveedores.service").parecido("Yerba Mate 1kg", "Aceite Girasol 900ml") < 0.2);
});
