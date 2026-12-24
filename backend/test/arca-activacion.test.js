const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const ws = require("../src/services/arca/arca.ws");

const PROPIO = "20123456786";
const AJENO = "30500010912";
let cfg, otras, pasos, llamadas;
const original = ws.diagnosticar;
before(() => h.start());
after(() => { ws.diagnosticar = original; return h.stop(); });
beforeEach(() => {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  process.env.ARCA_CUIT_REPRESENTANTE = "27-45168948-2";
  cfg = { distribuidora_id: 1, cuit: PROPIO, razon_social: "Distri", domicilio_fiscal: "Calle 1", condicion_iva: "MONOTRIBUTO", punto_venta: 3, delegacion_confirmada: 1, ambiente: "HOMO", habilitada: 0 };
  otras = [AJENO];
  pasos = [1, 2, 3, 4].map(() => ({ ok: true }));
  llamadas = [];
  ws.diagnosticar = async (a) => { llamadas.push(a); return pasos; };
  h.db.on(/information_schema\.TABLES/, [{ n: 2 }]);
  h.db.on(/FROM arca_config WHERE distribuidora_id = \?/, () => [{ ...cfg }]);
  h.db.on(/SELECT d\.id FROM distribuidoras d LEFT JOIN arca_config/, ([, c]) => (otras.includes(c) ? [{ id: 9 }] : []));
  h.db.on(/^UPDATE arca_config SET ambiente = 'PROD'/, ([, cuit, pv]) => { const ok = cfg.cuit === cuit && cfg.punto_venta === pv; if (ok) Object.assign(cfg, { ambiente: "PROD", habilitada: 1 }); return { affectedRows: ok ? 1 : 0 }; });
  h.db.on(/^UPDATE arca_config SET ambiente = 'HOMO'/, () => { Object.assign(cfg, { ambiente: "HOMO", habilitada: 0 }); return { affectedRows: 1 }; });
  h.db.on(/^INSERT INTO arca_config \(distribuidora_id, cuit/, (p) => { cfg.cuit = p[1]; return { affectedRows: 1 }; });
});
const activar = (body = { confirmo: true }, rol = "ADMIN") => h.request("POST", "/internal/facturacion/activar", { token: h.staffToken(rol), body });
const guardar = (cuit) => h.request("PUT", "/internal/facturacion/config", { token: h.staffToken(), body: { cuit } });

test("la distribuidora activa sola: prueba en producción y queda en auditoría", async () => {
  const r = await activar();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.data.activada, true);
  assert.deepEqual([llamadas[0].ambiente, llamadas[0].cuit, llamadas[0].cbteTipo], ["PROD", PROPIO, 11]);
  assert.deepEqual([cfg.ambiente, cfg.habilitada], ["PROD", 1]);
  assert.equal(h.db.queries(/INSERT INTO audit_logs/).at(-1).params[2], "ARCA_ACTIVADA");
});

test("si falla no activa y dice qué paso revisar, sin detalles del servidor", async () => {
  const falla = async (i, detalle) => { pasos = [1, 2, 3, 4].map((_, n) => ({ ok: n < i, detalle: n === i ? detalle : null })); return (await activar()).body.data; };
  assert.match((await falla(3, "ARCA: 600: ValidacionDeToken")).mensaje, /paso 3/);
  assert.match((await falla(3, "ARCA: 11002: El punto de venta no se encuentra")).mensaje, /paso 2/);
  const r = await falla(0, "Faltan ARCA_PROD_CERT_B64");
  assert.equal(r.activada, false); assert.doesNotMatch(r.mensaje, /CERT/);
  assert.equal(cfg.ambiente, "HOMO");
});

test("no activa sin confirmar, sin datos ni con otro rol", async () => {
  assert.equal((await activar({})).status, 400);
  assert.equal((await activar({ confirmo: true }, "PREVENTISTA")).status, 403);
  cfg.punto_venta = null;
  assert.equal((await activar()).status, 400);
  assert.equal(llamadas.length, 0);
});

test("no se puede facturar con el CUIT de otra distribuidora ni con el de MB Software", async () => {
  Object.assign(cfg, { ambiente: "PROD", habilitada: 1 });
  for (const c of [AJENO, "27451689482"]) assert.equal((await guardar(c)).status, 409, c);
  assert.deepEqual([cfg.cuit, cfg.ambiente], [PROPIO, "PROD"]);
  cfg.cuit = AJENO;
  assert.equal((await activar()).status, 409);
});

test("cambiar el CUIT desactiva; guardar el mismo no", async () => {
  Object.assign(cfg, { ambiente: "PROD", habilitada: 1 });
  assert.equal((await guardar("20-12345678-6")).status, 200);
  assert.equal(cfg.ambiente, "PROD");
  assert.equal((await guardar("20-28765432-5")).status, 200);
  assert.deepEqual([cfg.ambiente, cfg.habilitada], ["HOMO", 0]);
});

test("auditoría: cada una ve lo suyo; la consola ve todas", async () => {
  h.db.on(/FROM audit_logs a LEFT JOIN users u/, (p) => Array.from({ length: p.at(-1) }, (_, i) => ({ id: 100 - i })));
  const ultima = () => h.db.queries(/FROM audit_logs a LEFT JOIN users u/).at(-1);
  let r = await h.request("GET", "/internal/auditoria?distribuidoraId=9&distribuidora_id=9&buscar=50%25&desde=2026-12-01&hasta=x", { token: h.staffToken() });
  assert.equal(r.status, 200); assert.equal(r.body.data.items.length, 50); assert.equal(r.body.data.hay_mas, true);
  assert.deepEqual(ultima().params, [1, "2026-12-01 00:00:00", "%50\\%%", "%50\\%%", 51]);
  assert.equal((await h.request("GET", "/internal/auditoria", { token: h.staffToken("DEPOSITO") })).status, 403);
  assert.equal((await h.request("GET", "/superadmin/auditoria", { token: h.staffToken() })).status, 403);
  await h.request("GET", "/superadmin/auditoria", { token: h.staffToken("SUPERADMIN") });
  assert.doesNotMatch(ultima().sql, /a\.distribuidora_id = \?/);
  await h.request("GET", "/superadmin/auditoria?distribuidora_id=9", { token: h.staffToken("SUPERADMIN") });
  assert.equal(ultima().params[0], 9);
  await h.request("GET", "/superadmin/auditoria?distribuidora_id=abc", { token: h.staffToken("SUPERADMIN") });
  assert.equal(ultima().params[0], 0, "un valor inválido no abre todo");
});
