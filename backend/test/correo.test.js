const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const h = require("./helpers");
const { olvideLimiter, restablecerLimiter } = require("../src/middlewares/rateLimit.middleware");
const alertas = require("../src/services/alertas.service");

const fetchReal = global.fetch;
let correos;
let usuario;
before(() => h.start());
after(() => {
  global.fetch = fetchReal;
  return h.stop();
});
beforeEach(() => {
  h.db.reset();
  olvideLimiter.reset();
  restablecerLimiter.reset();
  alertas._reiniciar();
  correos = [];
  Object.assign(process.env, { RESEND_API_KEY: "clave", CORREO_DESDE: "GM <a@b.com>", FRONTEND_URL: "https://gm.test/,https://otro.test", ALERTAS_EMAIL: "yo@b.com" });
  global.fetch = async (url, op) => {
    if (!String(url).startsWith("https://api.resend.com")) return fetchReal(url, op);
    correos.push(JSON.parse(op.body));
    return new Response("{}");
  };
  usuario = { id: 7, distribuidora_id: 1, full_name: "Ana", email: "ana@d.com", password_hash: bcrypt.hashSync("vieja-clave", 4) };
  h.db.on(/^SELECT id, full_name, email, password_hash FROM users WHERE email = \?/, (p) => (p[0] === usuario.email ? [usuario] : []));
  h.db.on(/^SELECT id, distribuidora_id, password_hash FROM users WHERE id = \?/, (p) => (p[0] === usuario.id ? [usuario] : []));
  h.db.on(/^UPDATE users SET password_hash/, ([hash, , anterior]) => {
    if (anterior !== usuario.password_hash) return { affectedRows: 0 };
    usuario.password_hash = hash;
    return { affectedRows: 1 };
  });
});
const esperar = () => new Promise((r) => setTimeout(r, 30));
const olvide = (email) => h.request("POST", "/auth/olvide", { body: { email } });
const restablecer = (token, password = "nueva-clave") => h.request("POST", "/auth/restablecer", { body: { token, password } });
const pedirToken = async () => {
  await olvide("Ana@d.com");
  await esperar();
  return /https:\/\/gm\.test\/restablecer#(\S+)/.exec(correos.at(-1).text)[1];
};

test("olvidé mi contraseña: misma respuesta exista o no el correo, y solo escribe al que existe", async () => {
  const no = await olvide("nadie@d.com");
  const si = await olvide("ana@d.com");
  await esperar();
  assert.equal(no.status, 200);
  assert.equal(no.body.message, si.body.message);
  assert.deepEqual(correos.map((c) => c.to), [["ana@d.com"]]);
});

test("el enlace cambia la contraseña una sola vez y no sirve como sesión", async () => {
  const token = await pedirToken();
  assert.equal((await h.request("GET", "/internal/avisos", { token })).status, 401);
  assert.equal((await restablecer(token, "corta")).status, 400);
  assert.equal((await restablecer(token)).status, 200);
  assert.ok(bcrypt.compareSync("nueva-clave", usuario.password_hash));
  const otra = await restablecer(token, "tercera-clave");
  assert.equal(otra.status, 400);
  assert.match(otra.body.message, /venció o ya se usó/);
});

test("rechaza enlaces inventados, de otro usuario o una sesión normal", async () => {
  const token = await pedirToken();
  const [cab, , firma] = token.split(".");
  const otro = Buffer.from(JSON.stringify({ userId: 7, type: "RESTABLECER", exp: 9999999999 })).toString("base64url");
  for (const t of ["basura", `${cab}.${otro}.${firma}`, h.staffToken("ADMIN")]) assert.equal((await restablecer(t)).status, 400);
});

test("sin correo configurado lo dice, y hay límite de pedidos", async () => {
  delete process.env.RESEND_API_KEY;
  assert.equal((await olvide("ana@d.com")).status, 503);
  process.env.RESEND_API_KEY = "clave";
  await olvide("ana@d.com");
  await olvide("ana@d.com");
  assert.equal((await olvide("ana@d.com")).status, 429);
});

test("avisa los errores del servidor una vez por hora, sin la dirección completa", async () => {
  h.tenantActivo();
  h.db.on(/FROM facturas_arca|information_schema/, () => {
    throw new Error("se cayó la base");
  });
  const pedir = () => h.request("GET", "/internal/facturacion/500/acreditable?dato=privado", { token: h.staffToken("ADMIN") });
  assert.equal((await pedir()).status, 500);
  await pedir();
  await esperar();
  assert.equal(correos.length, 1);
  assert.deepEqual(correos[0].to, ["yo@b.com"]);
  assert.doesNotMatch(JSON.stringify(correos[0]), /privado/);
  // un error esperado (4xx) no avisa
  await h.request("GET", "/internal/avisos");
  assert.equal(correos.length, 1);
});
