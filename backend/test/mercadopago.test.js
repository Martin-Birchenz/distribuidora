const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const mp = require("../src/services/mercadopago.service");

let cuentas, cobros, movimientos, saldo, pagos, renueva, llamadas;
const fetchReal = globalThis.fetch;
before(() => h.start());
after(() => { globalThis.fetch = fetchReal; return h.stop(); });
beforeEach(() => {
  Object.assign(process.env, { MP_CLIENT_ID: "123", MP_CLIENT_SECRET: "sec", FRONTEND_URL: "https://front.test", PUBLIC_API_URL: "https://api.test" });
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  cuentas = {}; cobros = []; movimientos = []; saldo = 15000; pagos = []; renueva = true; llamadas = [];
  h.db.on(/information_schema\.TABLES/, [{ n: 2 }]);
  h.db.on(/^INSERT INTO distribuidora_mercadopago/, (p) => { cuentas[p[0]] = { distribuidora_id: p[0], acceso: p[2], renovacion: p[3], vence: `${p[4].replace(" ", "T")}Z` }; return {}; });
  h.db.on(/^DELETE FROM distribuidora_mercadopago/, (p) => { delete cuentas[p[0]]; return {}; });
  h.db.on(/FROM distribuidora_mercadopago/, (p) => [cuentas[p[0]]].filter(Boolean));
  h.db.on(/FROM clientes_comercios WHERE id = \?/, (p) => (p[0] === 50 && p[1] === 1 ? [{ id: 50, nombre_fantasia: "Kiosco", current_balance: saldo }] : []));
  h.db.on(/^UPDATE clientes_comercios SET current_balance/, (p) => { saldo = p[0]; return {}; });
  h.db.on(/SELECT nombre_fantasia, slug, has_web_portal FROM distribuidoras/, [{ nombre_fantasia: "Distribuidora Ñandú", slug: "nandu", has_web_portal: 1 }]);
  h.db.on(/^INSERT INTO cobros_mp/, (p) => { cobros.push({ referencia: p[0], distribuidora_id: p[1], cliente_comercio_id: p[2], monto: p[3], preferencia: p[4], url: p[5], estado: "PENDIENTE" }); return {}; });
  h.db.on(/^UPDATE cobros_mp SET estado/, (p, sql) => { cobros.find((c) => c.referencia === p[0]).estado = sql.match(/estado = '(\w+)'/)[1]; return {}; });
  h.db.on(/FROM cobros_mp WHERE referencia/, (p) => cobros.filter((c) => c.referencia === p[0]));
  h.db.on(/FROM cobros_mp WHERE distribuidora_id/, (p) => cobros.filter((c) => c.distribuidora_id === p[0] && c.cliente_comercio_id === p[1] && c.estado === "PENDIENTE").slice(-1));
  h.db.on(/SELECT id FROM cuenta_corriente_movimientos/, (p) => movimientos.filter((m) => m.ref === p[2]));
  h.db.on(/^INSERT INTO cuenta_corriente_movimientos/, (p) => { movimientos.push({ dist: p[0], comercio: p[1], metodo: p[4], monto: p[5], ref: p[8] }); return { insertId: 1 }; });
  globalThis.fetch = async (url, o = {}) => {
    const u = String(url);
    if (u.startsWith("http://127.0.0.1")) return fetchReal(url, o);
    const body = o.body ? JSON.parse(o.body) : null;
    llamadas.push({ u, metodo: o.method, body, auth: o.headers.Authorization });
    const ok = (j) => ({ ok: true, json: async () => j });
    if (u.endsWith("/oauth/token")) return renueva ? ok({ access_token: `AT-${body.grant_type}`, refresh_token: "RT", user_id: 7, expires_in: 15552000 }) : { ok: false, status: 400, json: async () => ({}) };
    if (u.endsWith("/checkout/preferences")) return ok({ id: `pref${llamadas.length}`, init_point: `https://mp.test/${body.external_reference}` });
    if (u.includes("/checkout/preferences/")) return ok({});
    if (u.includes("/payments/search")) return ok({ results: pagos.filter((x) => u.includes(x.external_reference)) });
    return ok(pagos.find((x) => u.endsWith(`/v1/payments/${x.id}`)) || {});
  };
});

const pedir = (method, url, { rol = "ADMIN", body, token } = {}) => h.request(method, `/internal${url}`, { token: token || h.staffToken(rol), body });
const link = (monto, rol, id = 50) => pedir("POST", `/cuentas-corrientes/${id}/mercadopago`, { rol, body: { monto } });
const vuelta = async (q) => (await fetchReal(`${await h.start()}/public/mercadopago/conexion?${q}`, { redirect: "manual" })).headers.get("location");
const conectar = async () => {
  const url = new URL((await pedir("POST", "/mercadopago/conectar")).body.data.url);
  return { url, destino: await vuelta(`code=C1&state=${encodeURIComponent(url.searchParams.get("state"))}`) };
};
const aviso = async (cobro, id) => {
  assert.equal((await h.request("POST", `/public/mercadopago/aviso?cobro=${cobro}&type=payment&data.id=${id}`)).status, 200);
  await new Promise((r) => setTimeout(r, 30));
};

test("conectar guarda el acceso cifrado y solo vale una autorización firmada", async () => {
  assert.equal((await pedir("POST", "/mercadopago/conectar", { rol: "PREVENTISTA" })).status, 403);
  const { url, destino } = await conectar();
  assert.equal(url.searchParams.get("redirect_uri"), "https://api.test/api/v1/public/mercadopago/conexion");
  assert.equal(destino, "https://front.test/app/configuracion?mp=ok#mercadopago");
  assert.doesNotMatch(JSON.stringify(cuentas), /AT-/);
  assert.equal(mp.descifrar(cuentas[1].acceso), "AT-authorization_code");
  assert.equal((await pedir("GET", "/mercadopago", { token: url.searchParams.get("state") })).status, 401);
  cuentas = {};
  assert.match(await vuelta(`code=C&state=${jwt.sign({ distribuidoraId: 1 }, process.env.JWT_SECRET)}`), /mp=error/);
  assert.match(await vuelta("error=access_denied"), /mp=error/);
  assert.deepEqual(cuentas, {});
  delete process.env.MP_CLIENT_ID;
  assert.deepEqual((await pedir("GET", "/mercadopago")).body.data, { disponible: false, conectado: false });
});

test("link por el saldo o una parte, con la cuenta de la distribuidora y uno solo vigente", async () => {
  assert.equal((await link()).status, 409, "sin conectar");
  await conectar();
  const r = await link(undefined, "REPARTIDOR");
  assert.equal(r.body.data.monto, 15000, JSON.stringify(r.body));
  const pref = llamadas.find((l) => l.u.endsWith("/checkout/preferences"));
  assert.equal(pref.auth, "Bearer AT-authorization_code");
  assert.deepEqual([pref.body.items[0].unit_price, pref.body.statement_descriptor], [15000, "Distribuidora"]);
  assert.equal((await link(15000)).body.data.url, r.body.data.url);
  assert.equal((await link(4000)).body.data.monto, 4000);
  assert.deepEqual(cobros.map((c) => c.estado), ["VENCIDO", "PENDIENTE"]);
  assert.ok(llamadas.some((l) => l.metodo === "PUT" && l.body.expires));
  for (const m of [0, -5, 15001, "x"]) assert.equal((await link(m)).status, 400, String(m));
  assert.equal((await link(100, "ADMIN", 51)).status, 404, "comercio de otra distribuidora");
  assert.equal((await link(100, "DEPOSITO")).status, 403);
});

test("el pago se anota una sola vez, llegue por aviso o al abrir la cuenta", async () => {
  await conectar(); await link(4000);
  const ref = cobros[0].referencia;
  const pago = { id: 900, status: "approved", currency_id: "ARS", transaction_amount: 4000, external_reference: ref };
  pagos = [{ ...pago, id: 901, status: "rejected" }, { ...pago, id: 902, external_reference: "otra" }];
  await aviso(ref, 901); await aviso(ref, 902); await aviso("inventada", 902);
  assert.equal(movimientos.length, 0);
  assert.ok((await pedir("GET", "/cuentas-corrientes/50/mercadopago")).body.data.link, "sin pagar sigue el link");
  pagos = [pago];
  const r = await pedir("GET", "/cuentas-corrientes/50/mercadopago");
  assert.deepEqual([r.body.data.acreditado, r.body.data.link], [true, null]);
  await aviso(ref, 900); await aviso(ref, 900);
  assert.deepEqual(movimientos, [{ dist: 1, comercio: 50, metodo: "OTRO", monto: 4000, ref: "MP #900" }]);
  assert.equal(saldo, 11000);
});

test("renueva el acceso antes de que venza; si falla usa el actual hasta que venza", async () => {
  await conectar();
  const en = (dias) => { cuentas[1].vence = new Date(Date.now() + dias * 864e5).toISOString(); };
  en(5); await link(100);
  assert.equal(mp.descifrar(cuentas[1].acceso), "AT-refresh_token");
  renueva = false; en(5);
  assert.equal((await link(200)).status, 200);
  en(-1);
  assert.equal((await link(300)).status, 409);
});
