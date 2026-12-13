const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { calcularPasos } = require("../src/services/onboarding.service");
const superAdminService = require("../src/services/superadmin.service");

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  h.tenantActivo();
});

const hace = (dias) => new Date(Date.now() - dias * 86_400_000).toISOString();

test("primeros pasos: se calculan con los datos y el portal solo cuenta si está en el plan", () => {
  const base = { productos: 120, comercios: 0, comercios_web: 0, equipo: 2, pedidos_total: 0, whatsapp_pedidos: "343 4123456", bank_alias: "", bank_cbu: null };
  const sinPortal = calcularPasos({ ...base, has_web_portal: 0 });
  assert.deepEqual(sinPortal.pasos.map((p) => [p.id, p.hecho]), [
    ["datos", false],
    ["articulos", true],
    ["comercios", false],
    ["equipo", true],
    ["pedido", false],
  ]);
  assert.equal(sinPortal.porcentaje, 40);
  const conPortal = calcularPasos({ ...base, has_web_portal: 1, bank_alias: "MI.ALIAS" });
  assert.equal(conPortal.total, 6);
  assert.equal(conPortal.pasos.find((p) => p.id === "datos").hecho, true);
});

test("onboarding y plan: solo Administración", async () => {
  h.db.on(/FROM distribuidoras d LEFT JOIN distribuidora_settings s ON s\.distribuidora_id = d\.id WHERE d\.id = \?/, [
    { has_web_portal: 1, productos: 3, comercios: 1, comercios_web: 0, equipo: 0, pedidos_total: 0 },
  ]);
  h.db.on(/AS preventistas_activos FROM distribuidoras d WHERE d\.id = \?/, [
    { plan_type: "CORE", has_web_portal: 0, has_ai_addon: 1, max_preventistas: 2, preventistas_activos: 2 },
  ]);
  const ok = await h.request("GET", "/internal/onboarding", { token: h.staffToken("ADMIN") });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.hechos, 2);
  const plan = await h.request("GET", "/internal/plan", { token: h.staffToken("ADMIN") });
  assert.deepEqual(plan.body.data, {
    plan_type: "CORE",
    portal_web: false,
    inteligencia_artificial: true,
    max_preventistas: 2,
    preventistas_activos: 2,
  });
  const no = await h.request("GET", "/internal/onboarding", { token: h.staffToken("PREVENTISTA") });
  assert.equal(no.status, 403);
});

test("métricas del SuperAdmin: salud, cupo excedido, orígenes y totales", async () => {
  const fila = (extra) => ({
    plan_type: "FULL", has_web_portal: 1, has_ai_addon: 0, max_preventistas: 3, is_active: 1, created_at: hace(200),
    productos: 50, comercios: 20, comercios_web: 2, equipo: 3, pedidos_total: 300, whatsapp_pedidos: "x", bank_alias: "y",
    usuarios: 4, preventistas_activos: 2, pedidos_30d: 40, pedidos_30d_ant: 35, ventas_30d: "1000000.00", uso_ia_30d: 3,
    ...extra,
  });
  h.db.on(/FROM distribuidoras d LEFT JOIN distribuidora_settings s ON s\.distribuidora_id = d\.id WHERE d\.deleted_at IS NULL/, [
    fila({ id: 1, nombre_fantasia: "Activa", ultimo_pedido: hace(1) }),
    fila({ id: 2, nombre_fantasia: "En riesgo", ultimo_pedido: hace(12), ventas_30d: "500000" }),
    fila({ id: 3, nombre_fantasia: "Inactiva", ultimo_pedido: hace(40), pedidos_30d: 0, ventas_30d: "0" }),
    fila({ id: 4, nombre_fantasia: "Nueva", created_at: hace(3), ultimo_pedido: null, pedidos_total: 0, pedidos_30d: 0, ventas_30d: "0", productos: 0, comercios: 0 }),
    fila({ id: 5, nombre_fantasia: "Excedida", ultimo_pedido: hace(2), preventistas_activos: 5 }),
    fila({ id: 6, nombre_fantasia: "Suspendida", is_active: 0, ultimo_pedido: hace(2) }),
  ]);
  h.db.on(/GROUP BY p\.distribuidora_id, p\.origen/, [
    { distribuidora_id: 1, origen: "CALLE_APP", cantidad: 30 },
    { distribuidora_id: 1, origen: "WEB_B2B", cantidad: 10 },
  ]);

  const { resumen, distribuidoras } = await superAdminService.metricas();
  const salud = Object.fromEntries(distribuidoras.map((d) => [d.nombre_fantasia, d.salud]));
  assert.deepEqual(salud, {
    Activa: "activa",
    "En riesgo": "en_riesgo",
    Inactiva: "inactiva",
    Nueva: "nueva",
    Excedida: "activa",
    Suspendida: "suspendida",
  });
  assert.equal(distribuidoras.find((d) => d.id === 5).excede_cupo, true);
  assert.deepEqual(distribuidoras[0].origenes_30d, { CALLE_APP: 30, WEB_B2B: 10 });
  assert.ok(distribuidoras.find((d) => d.id === 4).onboarding.pendientes.includes("Cargá tus artículos"));
  assert.equal(resumen.distribuidoras_activas, 5);
  assert.equal(resumen.suspendidas, 1);
  assert.equal(resumen.en_riesgo, 2);
  assert.equal(resumen.nuevas_30d, 1);
});

test("las métricas son solo para el SuperAdmin", async () => {
  const res = await h.request("GET", "/superadmin/metricas", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 403);
});
