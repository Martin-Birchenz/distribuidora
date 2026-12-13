const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const h = require("./helpers");
const catalogoService = require("../src/services/catalogo.service");
const { leerPlanilla, parsearCsv, escribirXlsx } = require("../src/utils/planilla");

const fixture = (nombre) => fs.readFileSync(path.join(__dirname, "fixtures", nombre));

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  h.db.on(/FROM categorias WHERE distribuidora_id/, [{ id: 1, nombre_lower: "almacén" }]);
});

test("Excel guardado por LibreOffice: salta la portada, lee fórmulas y numera bien las filas", async () => {
  const hojas = await leerPlanilla(fixture("catalogo_excel.xlsx"), "catalogo.xlsx");
  assert.deepEqual(hojas[0].filas, [], "la portada solo tiene un título");
  const [yerba, azucar] = hojas[1].filas;
  assert.equal(yerba.Categoría, "Almacén");
  assert.equal(yerba["Precio Minorista"], 40200, "valor calculado de la fórmula");
  assert.equal(azucar["Precio Mayorista"], 12800.5);
  assert.equal(yerba.__rowNum__ + 1, 3, "fila 1 vacía, títulos en la 2, datos desde la 3");
});

test("importar ese Excel crea y actualiza productos e ignora la fila TOTAL", async () => {
  h.db.on(/SELECT id, sku FROM productos/, [{ id: 5, sku: "ALM-201" }]);
  const r = await catalogoService.importarDesdeExcel(1, fixture("catalogo_excel.xlsx"), "catalogo.xlsx");
  assert.equal(r.actualizados, 1);
  assert.equal(r.creados, 2);
  const inserts = h.db.queries(/^INSERT INTO productos/);
  assert.deepEqual(
    inserts.map((q) => [q.params[2], q.params[6], q.params[7], q.params[10]]),
    [
      ["ALM-310", 15360.6, 12800.5, 40],
      ["LIM-010", 6720, 5600, 50],
    ],
  );
});

test("CSV de Excel en Windows: separador ;, acentos Windows-1252 y precios con puntos de miles", async () => {
  h.db.on(/SELECT id, sku FROM productos/, []);
  const r = await catalogoService.importarDesdeExcel(1, fixture("lista_windows.csv"), "lista.csv");
  assert.equal(r.creados, 2);
  const [gaseosa, aceite] = h.db.queries(/^INSERT INTO productos/);
  assert.equal(gaseosa.params[3], "Gaseosa Cola 2,25L; pack x6", "el ; entre comillas no corta la celda");
  assert.equal(gaseosa.params[7], 8400.5);
  assert.equal(gaseosa.params[6], 10080);
  assert.equal(aceite.params[7], 2950);
});

test("CSV: comillas escapadas, saltos de línea dentro de comillas y separador coma", () => {
  const filas = parsearCsv('a,b\r\n"dice ""hola""","línea 1\nlínea 2"\n');
  assert.deepEqual(filas, [
    ["a", "b"],
    ['dice "hola"', "línea 1\nlínea 2"],
  ]);
});

test("un .xls viejo se rechaza explicando cómo convertirlo", async () => {
  h.tenantActivo();
  const form = new FormData();
  form.append("file", new Blob([fixture("catalogo_viejo.xls")]), "lista.xls");
  const res = await fetch(`${await h.start()}/internal/productos/import-excel`, {
    method: "POST",
    headers: { Authorization: `Bearer ${h.staffToken("ADMIN")}` },
    body: form,
  });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.match(body.message, /guardalo como \.xlsx/);
});

test("un archivo que no es planilla se rechaza con 400", async () => {
  await assert.rejects(
    () => leerPlanilla(Buffer.from("PK\u0003\u0004basura"), "x.xlsx"),
    (err) => err.statusCode === 400,
  );
  await assert.rejects(
    () => leerPlanilla(Buffer.from("hola"), "x.pdf"),
    (err) => err.statusCode === 400,
  );
});

test("la plantilla descargable se puede volver a importar", async () => {
  h.tenantActivo();
  const res = await fetch(`${await h.start()}/internal/productos/plantilla-excel`, {
    headers: { Authorization: `Bearer ${h.staffToken("ADMIN")}` },
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /spreadsheetml/);
  const [hoja] = await leerPlanilla(Buffer.from(await res.arrayBuffer()), "plantilla.xlsx");
  assert.ok(hoja.filas.length >= 3);
  assert.ok("SKU" in hoja.filas[0] && "Precio_Mayorista" in hoja.filas[0]);
});

test("el escritor escapa caracteres especiales de XML", async () => {
  const buf = escribirXlsx([{ Nombre: 'A & B <"x">', Precio: 10 }]);
  const [hoja] = await leerPlanilla(buf, "x.xlsx");
  assert.deepEqual(hoja.filas[0], { Nombre: 'A & B <"x">', Precio: 10 });
});
