const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const barras = require("../src/utils/barras");

before(() => h.start());
after(() => h.stop());
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  // 009 (gastos) siempre; 013 (producto_codigos) según el caso
  h.db.on(/information_schema\.TABLES/, (params) => {
    const t = params[0];
    const hay = t.filter((x) => x === "gastos" || (migracion && x === "producto_codigos"));
    return [{ n: hay.length }];
  });
}
beforeEach(() => escenario());

test("dígito verificador y validación de EAN-13 / DUN-14", () => {
  assert.equal(barras.digitoVerificador("779089500099"), 7);
  assert.ok(barras.esGtinValido("7790895000997"));
  assert.ok(barras.esGtinValido("17790895000994"));
  assert.ok(!barras.esGtinValido("7790895000990"));
  assert.ok(!barras.esGtinValido("ABC"));
});

test("variantes: el UPC-A de 12 dígitos y el EAN-13 con 0 adelante son el mismo código", () => {
  assert.deepEqual(barras.variantes(" 036000291452 "), ["036000291452", "0036000291452"]);
  assert.deepEqual(barras.variantes("0036000291452"), ["0036000291452", "036000291452"]);
  assert.deepEqual(barras.variantes("AGUA-6"), ["AGUA-6"]);
  assert.deepEqual(barras.variantes(""), []);
});

test("código interno: EAN-13 válido con prefijo 20 y distinto por artículo", () => {
  const a = barras.codigoInterno(57);
  assert.equal(a, "2000000000572");
  assert.ok(barras.esGtinValido(a));
  assert.notEqual(barras.codigoInterno(58), a);
});

test("dibujo: EAN-13 de 95 módulos y Code 128 con su verificador", () => {
  const e = barras.codificar("7790895000997");
  assert.equal(e.tipo, "EAN13");
  assert.equal(e.bits.length, 95);
  assert.ok(e.bits.startsWith("101") && e.bits.endsWith("101"));
  const c = barras.codificar("AGUA-6");
  assert.equal(c.tipo, "CODE128");
  // inicio B + 6 caracteres + verificador = 8 símbolos de 11 módulos, más el final de 13
  assert.equal(c.bits.length, 8 * 11 + 13);
  // Numérico impar: pares en C y el último dígito en B (más corto que todo en B)
  assert.ok(barras.codificar("12345").bits.length < barras.codificar("A2345").bits.length);
  assert.throws(() => barras.codificar("ñandú"));
});

test("buscar por código: el de la caja devuelve el artículo y cuántas unidades suma", async () => {
  h.db.on(/FROM productos p\s+WHERE p\.distribuidora_id = \? AND p\.deleted_at IS NULL AND \(p\.codigo_barras IN/, []);
  h.db.on(/FROM producto_codigos pc JOIN productos p/, [{ id: 3, sku: "AGUA", nombre: "Agua", cantidad_codigo: 6, descripcion_codigo: "Pack x 6" }]);
  const res = await h.request("GET", "/internal/productos/por-codigo/17790895000994", { token: h.staffToken("PREVENTISTA") });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.producto.id, 3);
  assert.equal(res.body.data.cantidad, 6);
  assert.equal(res.body.data.descripcion, "Pack x 6");
  assert.equal(res.body.data.producto.cantidad_codigo, undefined);
});

test("buscar por código: si no existe, 404 con el código en el mensaje", async () => {
  h.db.on(/FROM productos p\s+WHERE p\.distribuidora_id = \? AND p\.deleted_at IS NULL/, []);
  h.db.on(/FROM producto_codigos pc JOIN productos p/, []);
  const res = await h.request("GET", "/internal/productos/por-codigo/999999", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 404);
  assert.match(res.body.message, /999999/);
});

test("alta de artículo con un código que ya es de otro: 409 y no se crea nada", async () => {
  h.db.on(/SELECT nombre, codigo_barras AS codigo FROM productos/, []);
  h.db.on(/SELECT p\.nombre, pc\.codigo FROM producto_codigos/, [{ nombre: "Agua", codigo: "17790895000994" }]);
  const res = await h.request("POST", "/internal/productos", {
    token: h.staffToken("ADMIN"),
    body: { sku: "X1", nombre: "Otro", precio_minorista: 1, precio_mayorista: 1, precio_especial: 1, codigo_barras: "17790895000994" },
  });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /Agua/);
  assert.equal(h.db.queries(/INSERT INTO productos/).length, 0);
});

test("códigos extra: un código repetido en la lista se rechaza antes de tocar la base", async () => {
  const res = await h.request("PATCH", "/internal/productos/3", {
    token: h.staffToken("ADMIN"),
    body: { codigos: [{ codigo: "11111", cantidad: 6 }, { codigo: "11111", cantidad: 12 }] },
  });
  assert.equal(res.status, 400);
  assert.equal(h.db.queries(/DELETE FROM producto_codigos/).length, 0);
});

test("códigos extra: se reemplazan en una transacción con su cantidad y descripción", async () => {
  h.db.on(/SELECT id, codigo_barras FROM productos WHERE id = \?/, [{ id: 3, codigo_barras: "7790895000997" }]);
  h.db.on(/SELECT nombre, codigo_barras AS codigo FROM productos/, []);
  h.db.on(/SELECT p\.nombre, pc\.codigo FROM producto_codigos/, []);
  const res = await h.request("PATCH", "/internal/productos/3", {
    token: h.staffToken("DEPOSITO"),
    body: { codigos: [{ codigo: "17790895000994", cantidad: 6, descripcion: "Pack x 6" }] },
  });
  assert.equal(res.status, 200);
  assert.equal(h.db.queries(/DELETE FROM producto_codigos/).length, 1);
  const [ins] = h.db.queries(/INSERT INTO producto_codigos/);
  assert.deepEqual(ins.params.slice(1), [3, "17790895000994", 6, "Pack x 6"]);
  assert.ok(h.db.queries(/^COMMIT$/).length >= 1);
});

test("códigos extra sin la migración 013: avisa qué migración falta", async () => {
  escenario({ migracion: false });
  const res = await h.request("PATCH", "/internal/productos/3", {
    token: h.staffToken("ADMIN"),
    body: { codigos: [{ codigo: "17790895000994", cantidad: 6 }] },
  });
  assert.equal(res.status, 503);
  assert.equal(res.body.codigo, "FALTA_MIGRACION");
  assert.match(res.body.message, /013/);
});

test("etiquetas: el preventista no puede imprimirlas", async () => {
  const res = await h.request("GET", "/internal/productos/etiquetas", { token: h.staffToken("PREVENTISTA") });
  assert.equal(res.status, 403);
});
