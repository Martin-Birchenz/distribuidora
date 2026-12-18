const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const susc = require("../src/services/suscripciones.service");
const { estadoDe, sumarMeses } = susc;

before(() => h.start());
after(() => h.stop());
const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const dias = (n) => {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function escenario({ migracion = true, vence = null, enPrueba = 0 } = {}) {
  h.db.reset();
  _limpiarCache();
  susc._olvidar(1);
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : 0 }]);
  h.db.on(/SELECT vence_el, en_prueba FROM suscripciones WHERE distribuidora_id = \?/, vence ? [{ vence_el: vence, en_prueba: enPrueba }] : []);
}
beforeEach(() => escenario());

test("estados: aviso 5 días antes, 5 días de gracia y después solo lectura", () => {
  assert.equal(estadoDe(null).estado, "SIN_CONTROL");
  assert.equal(estadoDe({ vence_el: dias(10) }, hoy).estado, "AL_DIA");
  assert.equal(estadoDe({ vence_el: dias(5) }, hoy).estado, "POR_VENCER");
  assert.equal(estadoDe({ vence_el: dias(0) }, hoy).estado, "POR_VENCER");
  assert.equal(estadoDe({ vence_el: dias(-1) }, hoy).estado, "VENCIDO");
  assert.equal(estadoDe({ vence_el: dias(-5) }, hoy).estado, "VENCIDO");
  assert.equal(estadoDe({ vence_el: dias(-6) }, hoy).estado, "SOLO_LECTURA");
  assert.equal(estadoDe({ vence_el: dias(3), en_prueba: 1 }, hoy).estado, "EN_PRUEBA");
  assert.equal(sumarMeses("2026-01-31", 1), "2026-02-28");
});

test("abono: plan + módulos, o precio especial, menos el descuento", () => {
  const cfg = { precio_FULL: "50000", precio_portal: "10000", precio_ia: "15000" };
  const dist = { plan_type: "FULL", has_web_portal: 1, has_ai_addon: 0 };
  assert.equal(susc.desglose(dist, { descuento_pct: 10 }, cfg).total, 54000);
  assert.equal(susc.desglose(dist, { precio_especial: "30000", descuento_pct: 0 }, cfg).total, 30000);
});

test("solo lectura: no se cargan pedidos ni compras; consultar sí; el SuperAdmin no queda bloqueado", async () => {
  escenario({ vence: dias(-6) });
  let res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("PREVENTISTA"),
    body: { cliente_comercio_id: 1, lista_aplicada: "MAYORISTA", items: [{ producto_id: 1, cantidad: 1 }] },
  });
  assert.equal(res.status, 402);
  assert.equal(res.body.codigo, "SUSCRIPCION_VENCIDA");
  assert.match(res.body.message, /Administración/);
  res = await h.request("POST", "/internal/compras", { token: h.staffToken("ADMIN"), body: {} });
  assert.equal(res.status, 402);
  assert.match(res.body.message, /Mi suscripción/);
  res = await h.request("GET", "/internal/pedidos", { token: h.staffToken("ADMIN") });
  assert.notEqual(res.status, 402);
});

test("vencida dentro de la gracia: se sigue cargando", async () => {
  escenario({ vence: dias(-3) });
  const res = await h.request("POST", "/internal/compras", { token: h.staffToken("ADMIN"), body: {} });
  assert.notEqual(res.status, 402);
});

test("el estado con montos solo lo ve Administración", async () => {
  escenario({ vence: dias(2) });
  let res = await h.request("GET", "/internal/suscripcion/estado", { token: h.staffToken("PREVENTISTA") });
  assert.deepEqual(res.body.data, { estado: "OK" });
  res = await h.request("GET", "/internal/suscripcion/estado", { token: h.staffToken("ADMIN") });
  assert.equal(res.body.data.estado, "POR_VENCER");
  assert.equal(res.body.data.vence_el, dias(2));
  res = await h.request("GET", "/internal/suscripcion", { token: h.staffToken("PREVENTISTA") });
  assert.equal(res.status, 403);
});

test("registrar pago: corre el vencimiento desde el vencimiento actual y acredita el aviso", async () => {
  h.db.on(/SELECT id FROM distribuidoras WHERE id = \?/, [{ id: 1 }]);
  h.db.on(/SELECT vence_el FROM suscripciones WHERE distribuidora_id = \? FOR UPDATE/, [{ vence_el: "2026-11-30" }]);
  const res = await h.request("POST", "/superadmin/suscripciones/1/pagos", { token: h.staffToken("SUPERADMIN", { distribuidoraId: null }), body: { monto: 50000, meses: 2, aviso_id: 3 } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.vence_el, "2027-01-30");
  const [p] = h.db.queries(/INSERT INTO suscripcion_pagos/);
  assert.deepEqual(p.params.slice(1, 6), [50000, "TRANSFERENCIA", 2, "2026-11-30", "2027-01-30"]);
  assert.equal(h.db.queries(/UPDATE suscripcion_avisos SET estado = 'ACREDITADO'/).length, 1);
});

test("informar pago: queda pendiente; más de 3 sin revisar no", async () => {
  h.db.on(/estado = 'PENDIENTE'`?/, [{ n: 0 }]);
  let res = await h.request("POST", "/internal/suscripcion/informar-pago", { token: h.staffToken("ADMIN"), body: { monto: 50000, fecha: hoy, referencia: "Op 123" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(h.db.queries(/INSERT INTO suscripcion_avisos/).length, 1);
  escenario();
  h.db.on(/SELECT COUNT\(\*\) AS n FROM suscripcion_avisos/, [{ n: 3 }]);
  res = await h.request("POST", "/internal/suscripcion/informar-pago", { token: h.staffToken("ADMIN"), body: { monto: 50000, fecha: hoy } });
  assert.equal(res.status, 409);
});
