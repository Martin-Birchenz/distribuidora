const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const forge = require("node-forge");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const ws = require("../src/services/arca/arca.ws");
const facturacion = require("../src/services/arca/facturacion.service");
const facturaPdf = require("../src/services/arca/facturaPdf.service");

// Certificado de prueba generado al vuelo (no es de ARCA; el ARCA de los tests es simulado)
before(() => {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 86400000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86400000);
  const attrs = [{ name: "commonName", value: "prueba" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  process.env.ARCA_HOMO_CERT_B64 = Buffer.from(forge.pki.certificateToPem(cert)).toString("base64");
  process.env.ARCA_HOMO_KEY_B64 = Buffer.from(forge.pki.privateKeyToPem(keys.privateKey)).toString("base64");
  return h.start();
});
after(() => {
  ws.usarTransporte(null);
  return h.stop();
});

// ARCA simulado
let llamadas;
let respuestaCAE;
let intento; // fila de arca_intentos
let enArca; // comprobante 42 según ARCA, null si no existe
function arcaSimulado() {
  llamadas = [];
  respuestaCAE = { resultado: "A", cae: "75123456789012", vto: "20261225", errores: "" };
  ws.limpiarTickets();
  ws.usarTransporte(async (url, { body }) => {
    llamadas.push({ url, body });
    if (url.includes("wsaa")) {
      const ta = `<loginTicketResponse><header><expirationTime>${new Date(Date.now() + 12 * 3600000).toISOString()}</expirationTime></header><credentials><token>TOK</token><sign>SIG</sign></credentials></loginTicketResponse>`;
      const esc = ta.replace(/</g, "&lt;").replace(/>/g, "&gt;");
      return { status: 200, texto: `<soapenv:Envelope xmlns:soapenv="x"><soapenv:Body><loginCmsResponse><loginCmsReturn>${esc}</loginCmsReturn></loginCmsResponse></soapenv:Body></soapenv:Envelope>` };
    }
    if (body.includes("FECompUltimoAutorizado")) {
      return { status: 200, texto: `<soap:Envelope><soap:Body><FECompUltimoAutorizadoResponse><FECompUltimoAutorizadoResult><CbteNro>41</CbteNro></FECompUltimoAutorizadoResult></FECompUltimoAutorizadoResponse></soap:Body></soap:Envelope>` };
    }
    if (body.includes("FECompConsultar")) {
      const c = enArca;
      const res = c
        ? `<ResultGet><DocNro>${c.doc}</DocNro><CbteFch>${c.fecha}</CbteFch><ImpTotal>${c.total}</ImpTotal><CodAutorizacion>75999999999999</CodAutorizacion><FchVto>20261225</FchVto></ResultGet>`
        : "<Errors><Err><Code>602</Code><Msg>No existen datos</Msg></Err></Errors>";
      return { status: 200, texto: `<soap:Envelope><soap:Body><FECompConsultarResponse><FECompConsultarResult>${res}</FECompConsultarResult></FECompConsultarResponse></soap:Body></soap:Envelope>` };
    }
    if (body.includes("FECAESolicitar")) {
      const r = respuestaCAE;
      if (r.corte) throw new Error("socket hang up");
      return {
        status: 200,
        texto: `<soap:Envelope><soap:Body><FECAESolicitarResponse><FECAESolicitarResult>${r.errores}<FeDetResp><FECAEDetResponse><Resultado>${r.resultado}</Resultado><CAE>${r.resultado === "A" ? r.cae : ""}</CAE><CAEFchVto>${r.vto}</CAEFchVto></FECAEDetResponse></FeDetResp></FECAESolicitarResult></FECAESolicitarResponse></soap:Body></soap:Envelope>`,
      };
    }
    return { status: 500, texto: "" };
  });
}

const CONFIG = {
  distribuidora_id: 1, cuit: "30714567892", razon_social: "Distribuidora Entre Ríos Mayorista S.R.L.", domicilio_fiscal: "Bv. Racedo 1200, Paraná",
  condicion_iva: "RESPONSABLE_INSCRIPTO", ingresos_brutos: "30-71456789-2", inicio_actividades: "2015-03-01", punto_venta: 3,
  delegacion_confirmada: 1, ambiente: "HOMO", habilitada: 1,
};
let comercio;
let facturas;
function escenario({ config = CONFIG } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  arcaSimulado();
  facturas = [];
  comercio = { cuit: "20-28765432-5", razon_social: "Pérez Hnos. S.H.", nombre_fantasia: "Autoservicio La Esquina", direccion: "Av. San Martín 845", condicion_iva: "RESPONSABLE_INSCRIPTO" };
  intento = null;
  enArca = null;
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: params[0].length }]);
  h.db.on(/^SELECT emision FROM arca_intentos/, () => (intento ? [{ emision: intento }] : []));
  h.db.on(/^REPLACE INTO arca_intentos/, (params) => { intento = params[1]; return {}; });
  h.db.on(/^DELETE FROM arca_intentos/, () => { intento = null; return {}; });
  h.db.on(/FROM arca_config WHERE distribuidora_id = \?/, () => (config ? [config] : []));
  h.db.on(/FROM pedidos p LEFT JOIN clientes_comercios c ON c\.id = p\.cliente_comercio_id WHERE p\.id = \?/, () => [
    { id: 12, numero_pedido: "P-000012", estado: "ENTREGADO", total: "33270.00", cliente_comercio_id: 1, ...comercio },
  ]);
  h.db.on(/FROM pedido_items pi LEFT JOIN productos pr/, [
    { sku: "ALM-201", descripcion: "Yerba Mate 1kg", unidad: "Bulto", cantidad: 1, precio_unitario: "24200.00", subtotal: "24200.00", alicuota: "21.00" },
    { sku: "LAC-022", descripcion: "Leche Larga Vida 1L", unidad: "Caja", cantidad: 1, precio_unitario: "9070.00", subtotal: "9070.00", alicuota: "10.50" },
  ]);
  h.db.on(/FROM facturas_arca f WHERE f\.distribuidora_id = \? AND f\.pedido_id = \?/, () => facturas.filter((f) => f.cbte_tipo !== 3).slice(0, 1));
  h.db.on(/^INSERT INTO facturas_arca/, (params) => {
    const f = { id: 500 + facturas.length, distribuidora_id: params[0], ambiente: params[1], pedido_id: params[2], asociada_id: params[3], cbte_tipo: params[4], punto_venta: params[5], numero: params[6], fecha: params[7], cliente_comercio_id: params[8], receptor_nombre: params[9], receptor_domicilio: params[10], receptor_doc_tipo: params[11], receptor_doc_nro: params[12], receptor_cond_iva: params[13], neto: params[14], iva: params[15], total: params[16], iva_detalle: params[17], items: params[18], cae: params[19], cae_vencimiento: params[20] };
    facturas.push(f);
    return { insertId: f.id };
  });
  h.db.on(/^SELECT \* FROM facturas_arca WHERE id = \? AND distribuidora_id = \?/, (params) => facturas.filter((f) => f.id === params[0]));
  h.db.on(/SELECT items, total FROM facturas_arca WHERE asociada_id = \?/, (params) => facturas.filter((f) => f.asociada_id === params[0]));
  h.db.on(/SELECT numero_pedido, condicion_pago FROM pedidos/, [{ numero_pedido: "P-000012", condicion_pago: "CUENTA_CORRIENTE" }]);
}
beforeEach(() => escenario());

const xmlCAE = () => llamadas.find((l) => l.body.includes("FECAESolicitar")).body;

test("CUIT con dígito verificador", () => {
  assert.equal(facturacion.cuitValido("20-28765432-5"), true);
  assert.equal(facturacion.cuitValido("20-28765432-4"), false);
  assert.equal(facturacion.cuitValido("123"), false);
});

test("IVA desde precios finales: por alícuota, y neto + IVA da exacto el total", () => {
  const d = facturacion.desglosar([
    { subtotal: 24200, alicuota: 21 },
    { subtotal: 9070, alicuota: 10.5 },
    { subtotal: 0.01, alicuota: 21 },
  ]);
  assert.deepEqual(d.ivas.map((g) => [g.alicuota, g.base, g.importe]), [
    [10.5, 8208.14, 861.86],
    [21, 20000.01, 4200],
  ]);
  assert.equal(d.total, 33270.01);
  assert.equal(Math.round((d.neto + d.iva) * 100) / 100, d.total);
});

test("tipo de comprobante: A a un Responsable Inscripto, B a Monotributo, C si el emisor es Monotributo", async () => {
  assert.equal((await facturacion.vistaPrevia(1, 12)).tipo.letra, "A");
  comercio.condicion_iva = "MONOTRIBUTO";
  const b = await facturacion.vistaPrevia(1, 12);
  assert.equal(b.tipo.letra, "B");
  assert.equal(b.receptor.doc_tipo, 80);
  escenario({ config: { ...CONFIG, condicion_iva: "MONOTRIBUTO" } });
  const c = await facturacion.vistaPrevia(1, 12);
  assert.equal(c.tipo.letra, "C");
  assert.equal(c.iva, 0);
  assert.equal(c.neto, 33270);
});

test("si el comercio tiene CUIT pero no condición de IVA, lo pide antes de emitir", async () => {
  comercio.condicion_iva = null;
  const v = await facturacion.vistaPrevia(1, 12);
  assert.equal(v.puede_emitir, false);
  assert.ok(v.problemas.includes("Falta la condición frente al IVA del comercio"));
  // con la condición elegida en el momento, se puede
  assert.equal((await facturacion.vistaPrevia(1, 12, { receptor_cond_iva: "RESPONSABLE_INSCRIPTO" })).puede_emitir, true);
});

test("emite la factura A: concepto productos, dos alícuotas, número siguiente y CAE guardado", async () => {
  const res = await h.request("POST", "/internal/facturacion/pedidos/12", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const x = xmlCAE();
  assert.match(x, /<CbteTipo>1<\/CbteTipo>/);
  assert.match(x, /<Concepto>1<\/Concepto>/);
  assert.doesNotMatch(x, /FchServDesde/, "sin fechas de servicio para productos");
  assert.match(x, /<DocTipo>80<\/DocTipo><DocNro>20287654325<\/DocNro><CbteDesde>42<\/CbteDesde>/);
  assert.match(x, /<ImpTotal>33270.00<\/ImpTotal>/);
  assert.match(x, /<AlicIva><Id>4<\/Id><BaseImp>8208.14<\/BaseImp><Importe>861.86<\/Importe><\/AlicIva><AlicIva><Id>5<\/Id><BaseImp>20000.00<\/BaseImp><Importe>4200.00<\/Importe><\/AlicIva>/);
  assert.match(x, /<CondicionIVAReceptorId>1<\/CondicionIVAReceptorId>/);
  assert.match(x, /<Auth><Token>TOK<\/Token><Sign>SIG<\/Sign><Cuit>30714567892<\/Cuit><\/Auth>/);
  const f = res.body.data;
  assert.equal(f.numero_completo, "00003-00000042");
  assert.equal(f.cae, "75123456789012");
  assert.equal(f.cae_vencimiento, "2026-12-25");
  assert.ok(h.db.queries(/FROM arca_config WHERE distribuidora_id = \? FOR UPDATE/).length === 1, "numeración bloqueada");
  assert.match(h.db.queries(/INSERT INTO audit_logs/)[0].params[5], /Factura A 00003-00000042 por \$33270 \(CAE 75123456789012\)/);
});

test("si ARCA rechaza, no se guarda nada y se explica el motivo", async () => {
  respuestaCAE = { resultado: "R", vto: "", errores: "<Errors><Err><Code>10016</Code><Msg>El numero o fecha del comprobante no se corresponde con el proximo a autorizar</Msg></Err></Errors>" };
  const res = await h.request("POST", "/internal/facturacion/pedidos/12", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 422);
  assert.match(res.body.message, /ARCA rechazó el comprobante: 10016/);
  assert.equal(facturas.length, 0);
  assert.equal(intento, null, "un rechazo claro no deja nada pendiente");
});

test("sin habilitar por MB Software no se puede emitir", async () => {
  escenario({ config: { ...CONFIG, habilitada: 0 } });
  const res = await h.request("POST", "/internal/facturacion/pedidos/12", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 409);
  assert.equal(llamadas.length, 0, "ni siquiera se llama a ARCA");
});

test("no se factura dos veces el mismo pedido; la nota de crédito anula la factura y queda asociada", async () => {
  await facturacion.facturarPedido(1, 4, 12);
  await assert.rejects(() => facturacion.facturarPedido(1, 4, 12), /Ya está facturado: Factura A 00003-00000042/);

  arcaSimulado();
  const nc = await facturacion.notaCredito(1, 4, 500);
  assert.equal(nc.tipo.nombre, "Nota de crédito");
  assert.equal(nc.cbte_tipo, 3);
  assert.match(xmlCAE(), /<CbtesAsoc><CbteAsoc><Tipo>1<\/Tipo><PtoVta>3<\/PtoVta><Nro>42<\/Nro><Cuit>30714567892<\/Cuit>/);
  await assert.rejects(() => facturacion.notaCredito(1, 4, 500), /ya tiene una nota de crédito/);
});

test("si se corta la respuesta de ARCA, el reintento recupera la factura y no emite otra", async () => {
  const emitidas = () => llamadas.filter((l) => l.body.includes("FECAESolicitar")).length;
  const hoy = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10).replace(/-/g, "");
  respuestaCAE = { corte: true };
  await assert.rejects(() => facturacion.facturarPedido(1, 4, 12), /así no sale dos veces/);
  assert.ok(intento);
  assert.equal(facturas.length, 0);

  // ARCA sí la había autorizado
  enArca = { doc: "20287654325", fecha: hoy, total: "33270.00" };
  const f = await facturacion.facturarPedido(1, 4, 12);
  assert.equal(f.numero_completo, "00003-00000042");
  assert.equal(f.cae, "75999999999999");
  assert.equal(f.cae_vencimiento, "2026-12-25");
  assert.equal(emitidas(), 1, "no se pidió otro CAE");
  assert.equal(intento, null);

  // Lo mismo si lo siguiente que se factura es otra cosa: la anterior se guarda igual y se sigue
  escenario();
  respuestaCAE = { corte: true };
  await assert.rejects(() => facturacion.facturarPedido(1, 4, 12));
  const pendiente = JSON.parse(intento);
  pendiente.datos.pedidoId = 99;
  intento = JSON.stringify(pendiente);
  arcaSimulado();
  enArca = { doc: "20287654325", fecha: hoy, total: "33270.00" };
  h.db.handlers.unshift({ match: /FROM facturas_arca f WHERE f\.distribuidora_id = \? AND f\.pedido_id = \?/, result: (p) => facturas.filter((x) => x.pedido_id === p[1]) });
  await facturacion.facturarPedido(1, 4, 12);
  assert.deepEqual(facturas.map((x) => x.pedido_id), [99, 12]);
});

test("si ARCA no llegó a autorizarla, o ese número es de otro comprobante, se emite normalmente", async () => {
  for (const arca of [null, { doc: "0", fecha: "20260101", total: "50.00" }]) {
    escenario();
    respuestaCAE = { corte: true };
    await assert.rejects(() => facturacion.facturarPedido(1, 4, 12));
    arcaSimulado();
    enArca = arca;
    assert.equal((await facturacion.facturarPedido(1, 4, 12)).cae, "75123456789012");
    assert.equal(facturas.length, 1);
    assert.equal(intento, null);
  }
});

test("un intento de prueba que quedó cortado no frena las facturas reales", async () => {
  respuestaCAE = { corte: true };
  await assert.rejects(() => facturacion.facturarPedido(1, 4, 12));
  assert.equal(await facturacion._recuperar(1, "PROD"), null);
  assert.equal(intento, null);
  assert.equal(llamadas.filter((l) => l.body.includes("FECompConsultar")).length, 0);
});

test("nota de crédito parcial: acredita lo elegido, no se pasa de lo facturado y la última cierra exacto", async () => {
  await facturacion.facturarPedido(1, 4, 12);
  // Un renglón de 3 que no divide justo: 100 / 3
  Object.assign(facturas[0], { total: 9170, items: JSON.stringify([
    { sku: "A", descripcion: "Fideos", cantidad: 3, precio_unitario: 33.33, subtotal: 100, alicuota: 21 },
    { sku: "B", descripcion: "Leche", cantidad: 1, precio_unitario: 9070, subtotal: 9070, alicuota: 10.5 },
  ]) });
  const token = h.staffToken("ADMIN");
  const nc = (items) => h.request("POST", "/internal/facturacion/500/nota-credito", { token, body: items && { items } });

  arcaSimulado();
  const uno = await nc([{ renglon: 0, cantidad: 2 }]);
  assert.equal(uno.status, 200, JSON.stringify(uno.body));
  assert.equal(uno.body.data.total, 66.67);
  assert.match(xmlCAE(), /<ImpTotal>66.67<\/ImpTotal>.*<ImpNeto>55.10<\/ImpNeto>.*<ImpIVA>11.57<\/ImpIVA>/);
  assert.match(xmlCAE(), /<CbtesAsoc>.*<Nro>42<\/Nro>/);

  for (const [items, msj] of [
    [[{ renglon: 0, cantidad: 2 }], /De "Fideos" quedan 1 para acreditar/],
    [[{ renglon: 9, cantidad: 1 }], /no está en la factura/],
    [[{ renglon: 1, cantidad: 1 }, { renglon: 1, cantidad: 1 }], /repetido/],
    [[{ renglon: 1, cantidad: -1 }], /inválidos/],
    [[], /Elegí qué se devuelve/],
  ]) {
    const r = await nc(items);
    assert.equal(r.status, 400, JSON.stringify(items));
    assert.match(r.body.message, msj);
  }
  const queda = (await h.request("GET", "/internal/facturacion/500/acreditable", { token })).body.data;
  assert.deepEqual(queda.renglones.map((r) => [r.cantidad, r.subtotal]), [[1, 33.33], [1, 9070]]);

  const resto = await nc();
  assert.equal(resto.body.data.total, 9103.33);
  assert.equal(Math.round((66.67 + 9103.33) * 100) / 100, facturas[0].total);
  assert.equal((await nc()).status, 409);
  assert.equal((await h.request("POST", "/internal/facturacion/500/nota-credito", { token: h.staffToken("PREVENTISTA") })).status, 403);
});

test("libro IVA del mes: notas de crédito en negativo y columnas por alícuota", async () => {
  await facturacion.facturarPedido(1, 4, 12);
  arcaSimulado();
  await facturacion.notaCredito(1, 4, 500);
  h.db.on(/^SELECT \* FROM facturas_arca WHERE distribuidora_id = \? AND ambiente = \?/, () => facturas);
  const csv = await facturacion.libroIva(1, "2026-12");
  const [enc, fa, nc] = csv.replace("﻿", "").trim().split("\r\n");
  assert.match(enc, /^Fecha;Tipo;Punto de venta;Número;Receptor/);
  assert.match(fa, /;Factura A;3;42;"Pérez Hnos\. S\.H\.";CUIT;20287654325;IVA Responsable Inscripto;20000,00;4200,00;8208,14;861,86;0,00;0,00;28208,14;5061,86;33270,00;75123456789012$/);
  assert.match(nc, /;Nota de crédito A;3;42;.*;-20000,00;-4200,00;.*;-33270,00;/);
});

test("PDF de la factura con QR, y permisos: preventa ve el PDF pero no factura", async () => {
  await facturacion.facturarPedido(1, 4, 12);
  const { buffer, nombre } = await facturaPdf.generar(1, 500);
  assert.equal(buffer.subarray(0, 5).toString(), "%PDF-");
  assert.equal(nombre, "factura-A-00003-00000042.pdf");
  const qr = new URL(facturaPdf.urlQr({ ...facturas[0], fecha: "2026-12-15" }, "30-71456789-2"));
  const datos = JSON.parse(Buffer.from(qr.searchParams.get("p"), "base64").toString());
  assert.deepEqual([datos.cuit, datos.ptoVta, datos.tipoCmp, datos.nroCmp, datos.codAut], [30714567892, 3, 1, 42, 75123456789012]);

  const pdf = await h.request("GET", "/internal/facturacion/500/pdf", { token: h.staffToken("PREVENTISTA") });
  assert.equal(pdf.status, 200);
  const no = await h.request("POST", "/internal/facturacion/pedidos/12", { token: h.staffToken("PREVENTISTA") });
  assert.equal(no.status, 403);
});

test("el ambiente de producción solo lo cambia el SuperAdmin", async () => {
  const admin = await h.request("PATCH", "/superadmin/distribuidoras/1/arca", { token: h.staffToken("ADMIN"), body: { ambiente: "PROD", habilitada: true } });
  assert.equal(admin.status, 403);
  const sa = await h.request("PATCH", "/superadmin/distribuidoras/1/arca", { token: h.staffToken("SUPERADMIN"), body: { ambiente: "PROD", habilitada: true } });
  assert.equal(sa.status, 200, JSON.stringify(sa.body));
  const q = h.db.queries(/^INSERT INTO arca_config \(distribuidora_id, ambiente, habilitada\)/)[0];
  assert.deepEqual(q.params, [1, "PROD", 1]);
});
