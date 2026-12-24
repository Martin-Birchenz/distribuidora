const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

const CUIT = "30500010912";
const fetchReal = globalThis.fetch;
let comercio, respuestas;
before(() => h.start());
after(() => { globalThis.fetch = fetchReal; return h.stop(); });
beforeEach(() => {
  h.db.reset();
  h.tenantActivo();
  comercio = { nombre_fantasia: "Kiosco", cuit: "30-50001091-2" };
  h.db.on(/SELECT nombre_fantasia, cuit FROM clientes_comercios/, (p) => (p[0] === 50 && p[1] === 1 ? [comercio] : []));
  const nada = { status: 404, json: { status: 404, errorMessages: ["No se encontró datos para la identificación ingresada."] } };
  respuestas = { deudas: nada, cheques: nada };
  globalThis.fetch = async (url, o) => {
    if (String(url).startsWith("http://127.0.0.1")) return fetchReal(url, o);
    assert.ok(String(url).endsWith(`/${CUIT}`), String(url));
    const r = respuestas[String(url).includes("ChequesRechazados") ? "cheques" : "deudas"];
    if (r === "caido") throw new Error("timeout");
    return { status: r.status, ok: r.status === 200, json: async () => r.json };
  };
});
const consultar = (body, rol = "ADMIN", id = 50) => h.request("POST", `/internal/clientes/${id}/bcra`, { token: h.staffToken(rol), body: body || {} });
const guardados = () => h.db.queries(/^UPDATE clientes_comercios SET cuit/).map((q) => q.params);

test("deudas en pesos, la peor situación primero, y cheques impagos", async () => {
  const e = { situacion: 1, diasAtrasoPago: 0, enRevision: false, procesoJud: false };
  respuestas.deudas = { status: 200, json: { results: { denominacion: "KIOSCO SA", periodos: [{ periodo: "202610", entidades: [{ ...e, entidad: "A", monto: 59 }, { ...e, entidad: "B", monto: 10, situacion: 4, diasAtrasoPago: 200, enRevision: true }, { ...e, entidad: "C", monto: 0, situacion: 0 }] }] } } };
  const d = { enRevision: false, procesoJud: false };
  respuestas.cheques = { status: 200, json: { results: { causales: [{ causal: "SIN FONDOS", entidades: [{ entidad: 1, detalle: [{ ...d, nroCheque: 1, fechaRechazo: "2026-04-08", monto: 115000, fechaPago: null }, { ...d, nroCheque: 2, fechaRechazo: "2026-05-08", monto: 500, fechaPago: "2026-05-20" }] }] }] } } };
  const r = (await consultar()).body.data;
  assert.deepEqual([r.deuda_total, r.peor_situacion, r.periodo], [69000, 4, "202610"]);
  assert.deepEqual(r.entidades.map((x) => [x.entidad, x.monto, x.discutida]), [["B", 10000, true], ["A", 59000, false]]);
  assert.deepEqual([r.cheques.cantidad, r.cheques.impagos, r.cheques.total_impago, r.cheques.ultimos[0].numero], [2, 1, 115000, 2]);
  assert.equal(h.db.queries(/INSERT INTO audit_logs/).at(-1).params[2], "BCRA_CONSULTA");
  assert.deepEqual(guardados(), []);
});

test("sin datos es 'sin antecedentes'; si falla una de las dos consultas, es error", async () => {
  const r = await consultar();
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.data.entidades, r.body.data.cheques.cantidad, r.body.data.peor_situacion], [[], 0, null]);
  for (const mala of ["caido", { status: 500, json: {} }, { status: 404, json: null }, { status: 200, json: {} }]) {
    respuestas.cheques = mala;
    assert.equal((await consultar()).status, 502, JSON.stringify(mala));
  }
});

test("un CUIT válido queda guardado; uno inválido no; solo Administración y sus comercios", async () => {
  comercio.cuit = null;
  assert.equal((await consultar({ cuit: "30-50001091-3" })).status, 400);
  assert.equal((await consultar()).status, 400);
  assert.deepEqual(guardados(), []);
  assert.equal((await consultar({ cuit: "30-50001091-2" })).status, 200);
  assert.deepEqual(guardados(), [[CUIT, 50, 1]]);
  assert.equal((await consultar({}, "PREVENTISTA")).status, 403);
  assert.equal((await consultar({}, "ADMIN", 51)).status, 404);
});
