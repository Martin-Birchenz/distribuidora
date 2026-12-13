const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { importeEnLetras } = require("../src/utils/numeroALetras");
const { firmarEnlace, verificarEnlace, telefonoWhatsApp } = require("../src/utils/enlaceDocumento");

before(() => h.start());
after(() => h.stop());

const DIST = { razon_social: "Distribuidora Entre Ríos Mayorista S.R.L.", nombre_fantasia: "Distribuidora Entre Ríos", cuit: "30-71234567-8" };
const MOV = {
  id: 418, monto: 120000.5, saldo_anterior: 171500, saldo_posterior: 51499.5, metodo_pago: "TRANSFERENCIA",
  created_at: "2026-12-12T18:05:00Z", nombre_fantasia: "Autoservicio La Esquina", telefono: "0343 15-412-3456",
};

beforeEach(() => {
  h.db.reset();
  h.tenantActivo();
  h.db.on(/FROM distribuidoras d LEFT JOIN distribuidora_settings/, [DIST]);
  h.db.on(/FROM cuenta_corriente_movimientos m JOIN clientes_comercios c/, [MOV]);
  h.db.on(/SELECT id FROM distribuidoras WHERE id = \? AND is_active = 1/, [{ id: 1 }]);
});

test("importe en letras", () => {
  assert.equal(importeEnLetras(120000.5), "PESOS CIENTO VEINTE MIL CON 50/100");
  assert.equal(importeEnLetras(1), "PESOS UNO CON 00/100");
  assert.equal(importeEnLetras(21000), "PESOS VEINTIÚN MIL CON 00/100");
  assert.equal(importeEnLetras(100), "PESOS CIEN CON 00/100");
  assert.equal(importeEnLetras(1001001), "PESOS UN MILLÓN MIL UNO CON 00/100");
  assert.equal(importeEnLetras(2531999.99), "PESOS DOS MILLONES QUINIENTOS TREINTA Y UN MIL NOVECIENTOS NOVENTA Y NUEVE CON 99/100");
  assert.equal(importeEnLetras(21000000), "PESOS VEINTIÚN MILLONES CON 00/100");
  assert.equal(importeEnLetras(0.07), "PESOS CERO CON 07/100");
});

test("teléfono a WhatsApp: formatos argentinos comunes", () => {
  assert.equal(telefonoWhatsApp("0343 15-412-3456"), "5493434123456");
  assert.equal(telefonoWhatsApp("+54 9 343 412 3456"), "5493434123456");
  assert.equal(telefonoWhatsApp("3434123456"), "5493434123456");
  assert.equal(telefonoWhatsApp("011 15 1234 5678"), "5491112345678");
  assert.equal(telefonoWhatsApp("4123456"), null, "sin código de área no se adivina");
  assert.equal(telefonoWhatsApp(""), null);
});

test("enlace firmado: válido, adulterado y vencido", () => {
  const token = firmarEnlace({ tipo: "recibo", distribuidoraId: 1, id: 418 });
  assert.equal(verificarEnlace(token).i, 418);

  const [cuerpo, firma] = token.split(".");
  const otro = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(cuerpo, "base64url")), i: 419 })).toString("base64url");
  assert.equal(verificarEnlace(`${otro}.${firma}`), null, "cambiar el id invalida la firma");

  const viejo = firmarEnlace({ tipo: "recibo", distribuidoraId: 1, id: 418 }, Date.now() - 31 * 86400000);
  assert.equal(verificarEnlace(viejo), null, "vence a los 30 días");
  assert.equal(verificarEnlace("basura"), null);
});

test("recibo en PDF para Administración; Depósito no tiene acceso", async () => {
  const base = await h.start();
  const ok = await fetch(`${base}/internal/cuentas-corrientes/recibos/418/pdf`, {
    headers: { Authorization: `Bearer ${h.staffToken("ADMIN")}` },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "application/pdf");
  const buf = Buffer.from(await ok.arrayBuffer());
  assert.equal(buf.subarray(0, 5).toString(), "%PDF-");
  assert.match(h.db.queries(/FROM cuenta_corriente_movimientos m JOIN/)[0].sql, /m\.distribuidora_id = \? AND m\.tipo = 'CREDITO_PAGO'/);

  const no = await fetch(`${base}/internal/cuentas-corrientes/recibos/418/pdf`, {
    headers: { Authorization: `Bearer ${h.staffToken("DEPOSITO")}` },
  });
  assert.equal(no.status, 403);
});

test("estado de cuenta en PDF con saldo inicial y período", async () => {
  h.db.on(/FROM clientes_comercios WHERE id = \?/, [
    { id: 1, nombre_fantasia: "Autoservicio La Esquina", direccion: "Av. San Martín 845", credit_limit: 350000, current_balance: 51499.5 },
  ]);
  h.db.on(/FROM cuenta_corriente_movimientos m LEFT JOIN pedidos p ON p.id = m.pedido_id/, [
    { id: 400, tipo: "DEBITO_PEDIDO", monto: 67000, saldo_anterior: 80000, saldo_posterior: 147000, created_at: "2026-11-10T15:00:00Z", numero_pedido: "P-000010" },
  ]);
  const base = await h.start();
  const res = await fetch(`${base}/internal/cuentas-corrientes/1/estado-pdf?desde=2026-11-01&hasta=2026-11-30`, {
    headers: { Authorization: `Bearer ${h.staffToken("PREVENTISTA")}` },
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-disposition"), /estado-de-cuenta-2026-11-30\.pdf/);
  const q = h.db.queries(/FROM cuenta_corriente_movimientos m LEFT JOIN pedidos/)[0];
  assert.deepEqual(q.params.slice(2), ["2026-11-01 00:00:00", "2026-11-30 00:00:00"]);
});

test("enlace para WhatsApp: mensaje, número del comercio y descarga pública", async () => {
  const res = await h.request("POST", "/internal/documentos/enlace", {
    token: h.staffToken("ADMIN"),
    body: { tipo: "recibo", id: 418 },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.telefono_whatsapp, "5493434123456");
  assert.match(d.mensaje, /Hola Autoservicio La Esquina, te enviamos el recibo R-000418 por tu pago de \$ 120\.000,50/);
  assert.match(d.whatsapp_url, /^https:\/\/wa\.me\/5493434123456\?text=/);

  // El comercio abre el enlace sin usuario
  const ruta = new URL(d.url).pathname.replace(/^\/api\/v1/, "");
  const pdf = await fetch(`${await h.start()}${ruta}`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.equal(pdf.headers.get("cache-control"), "private, no-store");
});

test("un enlace adulterado o vencido no descarga nada", async () => {
  const base = await h.start();
  const res = await fetch(`${base}/public/documentos/abc.def`);
  assert.equal(res.status, 410);
  assert.match(await res.text(), /venció o no es válido/);
});

test("depósito puede compartir remitos pero no recibos", async () => {
  const res = await h.request("POST", "/internal/documentos/enlace", {
    token: h.staffToken("DEPOSITO"),
    body: { tipo: "recibo", id: 418 },
  });
  assert.equal(res.status, 403);
});
