const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { importar, PLANTILLA } = require("../src/services/importarComercios.service");
const { escribirXlsx } = require("../src/utils/planilla");

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  h.tenantActivo();
});

const csv = (t) => Buffer.from(t);

test("importar comercios: lee precios argentinos, saltea los que ya están y registra el saldo", async () => {
  h.db.on(/FROM clientes_comercios WHERE distribuidora_id/, [{ codigo_interno: "7", nombre_fantasia: "Kiosco Ána", direccion: "Mitre 1" }]);
  h.db.on(/^INSERT INTO clientes_comercios/, { insertId: 90 });
  const r = await importar(1, 5, csv([
    "Código;Comercio;Domicilio;CUIT;Lista;Límite;Deuda",
    ";kiosco ana;MITRE 1;;;;500", // ya estaba (mismo nombre y dirección)
    "7;Otro;Calle 9;;;;", // ya estaba (mismo código)
    "8;Almacén Sur;San Juan 20;30-50001091-2;minorista;100.000;1.234,50",
    ";Kiosco Ana;Urquiza 50;123;;;", // sucursal nueva, con CUIT mal escrito
    "8;Repetido;Calle 3;;;;",
  ].join("\n")), "c.csv");
  assert.deepEqual(r, { creados: 2, ya_estaban: 3, sin_cuit: [5] });
  const [filas] = h.db.queries(/^INSERT INTO clientes_comercios/)[0].params;
  assert.deepEqual(filas, [
    [1, "8", "Almacén Sur", null, "30500010912", null, "San Juan 20", null, "MINORISTA", 100000, 1234.5],
    [1, null, "Kiosco Ana", null, null, null, "Urquiza 50", null, "MAYORISTA", 0, 0],
  ]);
  assert.deepEqual(h.db.queries(/^INSERT INTO cuenta_corriente_movimientos/)[0].params, [5, 1, 90]);
});

test("importar comercios: con una fila mal no se guarda nada y dice cuál es", async () => {
  await assert.rejects(importar(1, 5, csv("Nombre;Direccion;Lista;Saldo\nUno;Calle 1;;\nDos;;;\nTres;Calle 3;VIP;\nCuatro;Calle 4;;mucho\n"), "c.csv"), (e) => {
    assert.equal(e.statusCode, 400);
    assert.deepEqual(e.validationErrors.map((x) => x.fila), [3, 4, 5]);
    assert.match(e.validationErrors[0].error, /Dirección/);
    return true;
  });
  assert.equal(h.db.queries(/INSERT/).length, 0);
});

test("la plantilla que se descarga se puede volver a subir, y solo Administración importa", async () => {
  h.db.on(/^INSERT INTO clientes_comercios/, { insertId: 1 });
  assert.equal((await importar(1, 5, escribirXlsx(PLANTILLA, "Comercios"), "p.xlsx")).creados, 1);
  assert.equal((await h.request("GET", "/internal/clientes/plantilla-excel", { token: h.staffToken("PREVENTISTA") })).status, 403);
  assert.equal((await h.request("POST", "/internal/clientes/importar", { token: h.staffToken("PREVENTISTA") })).status, 403);
});
