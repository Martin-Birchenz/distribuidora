const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const { sumarMeses, diasHabiles } = require("../src/services/gastosFijos.service");
const finanzas = require("../src/services/finanzas.service");

before(() => h.start());
after(() => h.stop());
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : params[0].filter((t) => !t.startsWith("gast") || t === "gastos").length }]);
}
beforeEach(() => escenario());

test("vencimientos: mismo día del mes; si el mes es más corto, el último día", () => {
  assert.equal(sumarMeses("2026-01-31", 1, 31), "2026-02-28");
  assert.equal(sumarMeses("2026-02-28", 1, 31), "2026-03-31");
  assert.equal(sumarMeses("2026-12-10", 1, 10), "2027-01-10");
  assert.equal(sumarMeses("2026-11-30", 12, 30), "2027-11-30");
  assert.equal(diasHabiles(2026, 12), 27);
});

test("pagar: carga el gasto, registra el pago y pasa al próximo vencimiento", async () => {
  h.db.on(/SELECT \* FROM gastos_fijos WHERE id = \?/, [
    { id: 4, nombre: "Alquiler", categoria: "Alquiler", monto: "500000", frecuencia_meses: 1, dia_vencimiento: 31, proximo_vencimiento: "2026-01-31", medio_pago: "TRANSFERENCIA" },
  ]);
  h.db.on(/^INSERT INTO gastos /, { insertId: 99 });
  const res = await h.request("POST", "/internal/gastos-fijos/4/pagar", { token: h.staffToken("ADMIN"), body: { monto: 520000, fecha: "2026-01-30" } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [g] = h.db.queries(/^INSERT INTO gastos /);
  assert.deepEqual(g.params.slice(1, 6), ["2026-01-30", "Alquiler", "Alquiler (vence 31/01/2026)", 520000, "TRANSFERENCIA"]);
  const [p] = h.db.queries(/INSERT INTO gasto_fijo_pagos/);
  assert.deepEqual(p.params.slice(1, 5), [4, "2026-01-31", 99, 520000]);
  const [u] = h.db.queries(/UPDATE gastos_fijos SET proximo_vencimiento/);
  assert.equal(u.params[0], "2026-02-28");
  assert.equal(res.body.data.siguiente, "2026-02-28");
});

test("pagar dos veces el mismo vencimiento: 409 y no queda nada", async () => {
  h.db.on(/SELECT \* FROM gastos_fijos WHERE id = \?/, [
    { id: 4, nombre: "Luz", categoria: "Servicios (luz, agua, internet)", monto: "80000", frecuencia_meses: 2, dia_vencimiento: 10, proximo_vencimiento: "2026-12-10", medio_pago: "EFECTIVO" },
  ]);
  h.db.on(/^INSERT INTO gastos /, { insertId: 5 });
  h.db.on(/INSERT INTO gasto_fijo_pagos/, () => {
    const e = new Error("dup");
    e.code = "ER_DUP_ENTRY";
    throw e;
  });
  const res = await h.request("POST", "/internal/gastos-fijos/4/pagar", { token: h.staffToken("ADMIN"), body: {} });
  assert.equal(res.status, 409);
  assert.ok(h.db.queries(/^ROLLBACK$/).length >= 1);
});

test("no corresponde: avanza sin cargar gasto", async () => {
  h.db.on(/SELECT \* FROM gastos_fijos WHERE id = \?/, [
    { id: 4, nombre: "Seguro", categoria: "Seguros", monto: "30000", frecuencia_meses: 1, dia_vencimiento: 5, proximo_vencimiento: "2026-12-05", medio_pago: "DEBITO_AUTOMATICO" },
  ]);
  const res = await h.request("POST", "/internal/gastos-fijos/4/saltear", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(h.db.queries(/^INSERT INTO gastos /).length, 0);
  assert.equal(h.db.queries(/INSERT INTO gasto_fijo_pagos/)[0].params[4], 0);
  assert.equal(res.body.data.siguiente, "2027-01-05");
});

test("punto de equilibrio: gastos fijos del mes ÷ margen = ventas necesarias, repartidas en días de lunes a sábado", async () => {
  h.db.on(/SUM\(monto \/ frecuencia_meses\)/, [{ mensual: "1200000", n: 3 }]);
  const original = finanzas.rentabilidad;
  finanzas.rentabilidad = async (d, { desde }) =>
    desde.endsWith("-01")
      ? { ventas: 2000000, margen_bruto: 500000, margen_pct: 25, gastos: 300000, mermas: 0, resultado: 200000, sin_iva: false }
      : { ventas: 4000000, margen_bruto: 1000000, margen_pct: 25, gastos: 900000, mermas: 0, resultado: 100000, sin_iva: false };
  try {
    const res = await h.request("GET", "/internal/equilibrio", { token: h.staffToken("ADMIN") });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const e = res.body.data;
    assert.equal(e.gastos_fijos_mes, 1200000);
    assert.equal(e.ventas_necesarias_mes, 4800000);
    assert.equal(e.ventas_necesarias_dia, Math.round((4800000 / e.dias_habiles_mes) * 100) / 100);
    assert.equal(e.vendido_mes, 2000000);
    assert.equal(e.resultado_mes, 200000);
    assert.equal(e.origen_gastos, "fijos");
  } finally {
    finanzas.rentabilidad = original;
  }
});

test("solo administración y sin la migración 018 avisa", async () => {
  let res = await h.request("GET", "/internal/gastos-fijos", { token: h.staffToken("DEPOSITO") });
  assert.equal(res.status, 403);
  escenario({ migracion: false });
  res = await h.request("GET", "/internal/gastos-fijos", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 503);
  assert.match(res.body.message, /018/);
});
