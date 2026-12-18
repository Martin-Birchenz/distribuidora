const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const { completar, PLANTILLA_RECORDATORIO } = require("../src/services/cobranza.service");

before(() => h.start());
after(() => h.stop());
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : 0 }]);
}
beforeEach(() => escenario());

const haceDias = (n) => new Date(Date.now() - n * 86400000);

test("mensaje: completa los datos y saca las líneas con datos vacíos", () => {
  const m = completar(PLANTILLA_RECORDATORIO, {
    comercio: "La Esquina",
    distribuidora: "Distri",
    saldo: "$1.000,00",
    vencido: "",
    enlace: "https://x/y",
    alias: "distri.mp",
    cbu: "",
  });
  assert.match(m, /Hola La Esquina, te escribimos de Distri\./);
  assert.match(m, /\$1\.000,00/);
  assert.doesNotMatch(m, /más de 30 días/);
  assert.match(m, /alias: distri\.mp/);
  assert.doesNotMatch(m, /CBU/);
  assert.doesNotMatch(m, /\{/);
});

test("antigüedad: el saldo se reparte en los cargos más nuevos (los pagos cancelan lo más viejo)", async () => {
  h.db.on(/FROM clientes_comercios\s+WHERE distribuidora_id = \? AND deleted_at IS NULL AND current_balance > 0/, [
    { id: 1, nombre_fantasia: "La Esquina", telefono: "3434123456", zona_reparto: "Centro", credit_limit: "0", current_balance: "1500.00" },
    { id: 2, nombre_fantasia: "El Sol", telefono: null, zona_reparto: null, credit_limit: "0", current_balance: "300.00" },
  ]);
  h.db.on(/saldo_posterior > saldo_anterior/, [
    { cliente_comercio_id: 1, created_at: haceDias(5), sube: "1000.00" },
    { cliente_comercio_id: 1, created_at: haceDias(45), sube: "800.00" },
    { cliente_comercio_id: 1, created_at: haceDias(120), sube: "900.00" },
    // El Sol: sin cargos que expliquen el saldo (saldo inicial)
  ]);
  h.db.on(/FROM cobranza_recordatorios/, [{ cliente_comercio_id: 1, ultimo: haceDias(2), veces: 3 }]);
  const res = await h.request("GET", "/internal/cobranza/antiguedad", { token: h.staffToken("PREVENTISTA") });
  assert.equal(res.status, 200);
  const { comercios, totales } = res.body.data;
  const esquina = comercios.find((c) => c.id === 1);
  assert.equal(esquina.d0_30, 1000);
  assert.equal(esquina.d31_60, 500); // de los 800 de hace 45 días, quedan 500 impagos
  assert.equal(esquina.d90, 0); // lo de hace 120 días ya se pagó
  assert.equal(esquina.vencido, 500);
  assert.equal(esquina.dias, 45);
  assert.equal(esquina.recordatorios, 3);
  assert.equal(esquina.tiene_whatsapp, true);
  const sol = comercios.find((c) => c.id === 2);
  assert.equal(sol.d90, 300);
  assert.equal(sol.dias, 91);
  assert.equal(comercios[0].id, 2, "primero el que debe hace más tiempo");
  assert.equal(totales.saldo, 1800);
  assert.equal(totales.d90, 300);
});

test("recordatorio: arma el WhatsApp con el enlace al estado de cuenta y lo registra", async () => {
  h.db.on(/FROM clientes_comercios\s+WHERE distribuidora_id = \? AND deleted_at IS NULL AND current_balance > 0/, [
    { id: 1, nombre_fantasia: "La Esquina", telefono: "0343 154123456", zona_reparto: "Centro", credit_limit: "0", current_balance: "1500.00" },
  ]);
  h.db.on(/saldo_posterior > saldo_anterior/, [{ cliente_comercio_id: 1, created_at: haceDias(40), sube: "1500.00" }]);
  h.db.on(/FROM cobranza_recordatorios/, []);
  h.db.on(/FROM mensaje_plantillas/, []);
  h.db.on(/FROM distribuidoras d\s+LEFT JOIN distribuidora_settings/, [{ nombre_fantasia: "Distri", bank_alias: "distri.mp", bank_cbu: null }]);
  const res = await h.request("POST", "/internal/cobranza/recordatorio/1", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const r = res.body.data;
  assert.match(r.mensaje, /La Esquina/);
  assert.match(r.mensaje, /De ese saldo, \$1\.500,00 tiene más de 30 días/);
  assert.match(r.mensaje, /\/api\/v1\/public\/documentos\//);
  assert.match(r.whatsapp_url, /^https:\/\/wa\.me\/\d+\?text=/);
  const [ins] = h.db.queries(/INSERT INTO cobranza_recordatorios/);
  assert.deepEqual(ins.params.slice(1), [1, 7, 1500]);
});

test("recordatorio: un comercio sin deuda da 400 y uno de otra distribuidora 404", async () => {
  h.db.on(/current_balance > 0/, []);
  h.db.on(/SELECT id FROM clientes_comercios WHERE id = \?/, (params) => (params[0] === 2 ? [{ id: 2 }] : []));
  let res = await h.request("POST", "/internal/cobranza/recordatorio/2", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 400);
  res = await h.request("POST", "/internal/cobranza/recordatorio/99", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 404);
});

test("mensaje propio: tiene que llevar {saldo}, solo lo edita el admin y sin migración avisa", async () => {
  let res = await h.request("PUT", "/internal/cobranza/plantilla", { token: h.staffToken("ADMIN"), body: { texto: "Hola {comercio}" } });
  assert.equal(res.status, 400);
  res = await h.request("PUT", "/internal/cobranza/plantilla", { token: h.staffToken("PREVENTISTA"), body: { texto: "Debés {saldo}" } });
  assert.equal(res.status, 403);
  h.db.on(/FROM mensaje_plantillas/, [{ texto: "Debés {saldo}" }]);
  res = await h.request("PUT", "/internal/cobranza/plantilla", { token: h.staffToken("ADMIN"), body: { texto: "Debés {saldo}" } });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.propia, true);
  assert.equal(h.db.queries(/INSERT INTO mensaje_plantillas/).length, 1);

  escenario({ migracion: false });
  res = await h.request("PUT", "/internal/cobranza/plantilla", { token: h.staffToken("ADMIN"), body: { texto: "Debés {saldo}" } });
  assert.equal(res.status, 503);
  assert.equal(res.body.codigo, "FALTA_MIGRACION");
});
