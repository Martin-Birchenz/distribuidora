// Conexión real con ARCA: WSAA (acceso) y WSFEv1 (facturación electrónica).
// Traído de GestorCar (mismo esquema) y adaptado a una distribuidora: concepto "productos",
// varias alícuotas de IVA y notas de crédito asociadas a la factura.
//
// MB Software usa UN certificado propio. Cada distribuidora le delega el servicio
// "Facturación Electrónica" en ARCA y la factura sale con el CUIT de la distribuidora
// (Auth.Cuit). Homologación (pruebas) y producción son mundos separados, cada uno con su certificado.
//
// Variables de entorno (en Render), con el contenido de los archivos en base64:
//   ARCA_HOMO_CERT_B64, ARCA_HOMO_KEY_B64   (pruebas)
//   ARCA_PROD_CERT_B64, ARCA_PROD_KEY_B64   (producción)
// Nunca se guardan en el repositorio ni se muestran en las respuestas ni en los logs.
const forge = require("node-forge");
const { XMLParser } = require("fast-xml-parser");

const URLS = {
  HOMO: {
    wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx",
  },
  PROD: {
    wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms",
    wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx",
  },
};
const NS_FE = "http://ar.gov.afip.dif.FEV1/";
const parser = new XMLParser({ ignoreAttributes: true, removeNSPrefix: true, parseTagValue: false });

function httpError(message, statusCode) {
  const e = new Error(message);
  e.statusCode = statusCode;
  return e;
}

// Para poder probar sin salir a internet.
let transporte = async (url, { headers, body }) => {
  const r = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(30000) });
  return { status: r.status, texto: await r.text() };
};
const usarTransporte = (fn) => { transporte = fn || transporte; };

const ambienteNorm = (a) => (String(a || "HOMO").toUpperCase() === "PROD" ? "PROD" : "HOMO");

function decodificar(b64) {
  if (!b64) return null;
  const t = String(b64).trim();
  return t.includes("BEGIN") ? t : Buffer.from(t, "base64").toString("utf8");
}

// Credenciales de MB Software para el ambiente, o null si faltan.
function credenciales(ambiente) {
  const a = ambienteNorm(ambiente);
  const cert = decodificar(process.env[`ARCA_${a}_CERT_B64`]);
  const key = decodificar(process.env[`ARCA_${a}_KEY_B64`]);
  return cert && key ? { cert, key } : null;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function firmarTRA(tra, certPem, keyPem) {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(tra, "utf8");
  const cert = forge.pki.certificateFromPem(certPem);
  p7.addCertificate(cert);
  p7.addSigner({
    key: forge.pki.privateKeyFromPem(keyPem),
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign();
  return forge.util.encode64(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

function armarTRA(ahora = new Date()) {
  const desde = new Date(ahora.getTime() - 10 * 60 * 1000).toISOString();
  const hasta = new Date(ahora.getTime() + 10 * 60 * 1000).toISOString();
  return `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(ahora.getTime() / 1000)}</uniqueId><generationTime>${desde}</generationTime><expirationTime>${hasta}</expirationTime></header><service>wsfe</service></loginTicketRequest>`;
}

// Un ticket vale ~12 horas. ARCA rechaza pedir otro mientras el anterior sigue vigente,
// por eso se guarda en memoria y se comparte entre pedidos simultáneos.
const tickets = {};
const enCurso = {};
const limpiarTickets = () => { for (const k of Object.keys(tickets)) delete tickets[k]; };

async function obtenerTicket(ambiente, cred) {
  const a = ambienteNorm(ambiente);
  const t = tickets[a];
  if (t && t.vence - Date.now() > 5 * 60 * 1000) return t;
  if (enCurso[a]) return enCurso[a];
  enCurso[a] = (async () => {
    try {
      const cms = firmarTRA(armarTRA(), cred.cert, cred.key);
      const sobre = `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><soapenv:Header/><soapenv:Body><wsaa:loginCms><wsaa:in0>${cms}</wsaa:in0></wsaa:loginCms></soapenv:Body></soapenv:Envelope>`;
      const r = await transporte(URLS[a].wsaa, { headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: "" }, body: sobre });
      const doc = parser.parse(r.texto);
      const cuerpo = doc?.Envelope?.Body;
      if (cuerpo?.Fault) {
        const msg = String(cuerpo.Fault.faultstring || "");
        if (/ya posee un TA v/i.test(msg)) throw httpError("ARCA dice que ya hay un acceso vigente para este certificado y este servidor no lo tiene guardado. Esperá unos minutos y reintentá.", 503);
        if (/certificado|cert\./i.test(msg) && /(no|inv|vencid|expir)/i.test(msg)) throw httpError(`ARCA rechazó el certificado: ${msg}`, 502);
        throw httpError(`ARCA rechazó el pedido de acceso: ${msg}`, 502);
      }
      const ta = parser.parse(String(cuerpo?.loginCmsResponse?.loginCmsReturn || ""));
      const cred2 = ta?.loginTicketResponse?.credentials;
      if (!cred2?.token || !cred2?.sign) throw httpError("ARCA no devolvió el acceso esperado.", 502);
      const vence = new Date(ta.loginTicketResponse.header.expirationTime).getTime();
      tickets[a] = { token: cred2.token, sign: cred2.sign, vence: Number.isFinite(vence) ? vence : Date.now() + 3600 * 1000 };
      return tickets[a];
    } finally {
      delete enCurso[a];
    }
  })();
  return enCurso[a];
}

async function llamarFE(ambiente, metodo, cuerpoXml) {
  const a = ambienteNorm(ambiente);
  const sobre = `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${metodo} xmlns="${NS_FE}">${cuerpoXml}</${metodo}></soap:Body></soap:Envelope>`;
  let r;
  try {
    r = await transporte(URLS[a].wsfe, { headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `${NS_FE}${metodo}` }, body: sobre });
  } catch (e) {
    throw httpError(`No se pudo conectar con ARCA: ${e.message}`, 504);
  }
  const doc = parser.parse(r.texto);
  const cuerpo = doc?.Envelope?.Body;
  if (!cuerpo) throw httpError(`ARCA respondió algo inesperado (HTTP ${r.status}).`, 502);
  if (cuerpo.Fault) throw httpError(`ARCA devolvió un error: ${cuerpo.Fault.faultstring || "desconocido"}`, 502);
  return cuerpo[`${metodo}Response`]?.[`${metodo}Result`] ?? {};
}

const lista = (x) => (x === undefined || x === null ? [] : Array.isArray(x) ? x : [x]);
const errores = (r) => lista(r?.Errors?.Err).map((e) => `${e.Code}: ${e.Msg}`);

const authXml = (t, cuit) => `<Auth><Token>${esc(t.token)}</Token><Sign>${esc(t.sign)}</Sign><Cuit>${esc(cuit)}</Cuit></Auth>`;

async function sesion(ambiente, cuit, credPropia) {
  const cred = credPropia || credenciales(ambiente);
  if (!cred) {
    throw httpError(`Falta cargar el certificado de ARCA de ${ambienteNorm(ambiente) === "PROD" ? "producción" : "pruebas"} en el servidor (variables ARCA_${ambienteNorm(ambiente)}_CERT_B64 y ARCA_${ambienteNorm(ambiente)}_KEY_B64).`, 409);
  }
  const ticket = await obtenerTicket(ambiente, cred);
  return authXml(ticket, String(cuit).replace(/\D/g, ""));
}

async function ultimoAutorizado({ ambiente, cuit, ptoVta, cbteTipo, credPropia }) {
  const auth = await sesion(ambiente, cuit, credPropia);
  const r = await llamarFE(ambiente, "FECompUltimoAutorizado", `${auth}<PtoVta>${Number(ptoVta)}</PtoVta><CbteTipo>${Number(cbteTipo)}</CbteTipo>`);
  const e = errores(r);
  if (e.length) throw httpError(`ARCA: ${e.join(" | ")}`, 422);
  return Number(r.CbteNro || 0);
}

const f2 = (n) => Number(n).toFixed(2);

// Códigos de alícuota de ARCA
const ALICUOTA_ID = { 0: 3, 2.5: 9, 5: 8, 10.5: 4, 21: 5, 27: 6 };

// Pide el CAE. Devuelve { aprobado, cae, caeVto, observaciones[], errores[] }.
// ivas: [{ alicuota, base, importe }]; asociado: { tipo, ptoVta, nro, cuit, fecha } para notas de crédito.
async function solicitarCAE({ ambiente, cuit, ptoVta, cbteTipo, docTipo, docNro, cbteNro, fecha, total, neto, iva, ivas = [], condIvaReceptor, asociado = null, concepto = 1, credPropia }) {
  const auth = await sesion(ambiente, cuit, credPropia);
  const fch = fecha.replace(/-/g, "");
  const alic = ivas.length
    ? `<Iva>${ivas
        .map((a) => {
          const id = ALICUOTA_ID[Number(a.alicuota)];
          if (!id) throw httpError(`Alícuota de IVA no admitida por ARCA: ${a.alicuota}%`, 400);
          return `<AlicIva><Id>${id}</Id><BaseImp>${f2(a.base)}</BaseImp><Importe>${f2(a.importe)}</Importe></AlicIva>`;
        })
        .join("")}</Iva>`
    : "";
  const asoc = asociado
    ? `<CbtesAsoc><CbteAsoc><Tipo>${Number(asociado.tipo)}</Tipo><PtoVta>${Number(asociado.ptoVta)}</PtoVta><Nro>${Number(asociado.nro)}</Nro><Cuit>${esc(String(asociado.cuit).replace(/\D/g, ""))}</Cuit><CbteFch>${String(asociado.fecha).replace(/-/g, "")}</CbteFch></CbteAsoc></CbtesAsoc>`
    : "";
  // Fechas de servicio solo para servicios (concepto 2 y 3)
  const servicio = Number(concepto) === 1 ? "" : `<FchServDesde>${fch}</FchServDesde><FchServHasta>${fch}</FchServHasta><FchVtoPago>${fch}</FchVtoPago>`;
  const det = `<FECAEDetRequest><Concepto>${Number(concepto)}</Concepto><DocTipo>${Number(docTipo)}</DocTipo><DocNro>${esc(docNro)}</DocNro><CbteDesde>${cbteNro}</CbteDesde><CbteHasta>${cbteNro}</CbteHasta><CbteFch>${fch}</CbteFch><ImpTotal>${f2(total)}</ImpTotal><ImpTotConc>0.00</ImpTotConc><ImpNeto>${f2(neto)}</ImpNeto><ImpOpEx>0.00</ImpOpEx><ImpTrib>0.00</ImpTrib><ImpIVA>${f2(iva)}</ImpIVA>${servicio}<MonId>PES</MonId><MonCotiz>1</MonCotiz><CondicionIVAReceptorId>${Number(condIvaReceptor)}</CondicionIVAReceptorId>${asoc}${alic}</FECAEDetRequest>`;
  const r = await llamarFE(ambiente, "FECAESolicitar", `${auth}<FeCAEReq><FeCabReq><CantReg>1</CantReg><PtoVta>${Number(ptoVta)}</PtoVta><CbteTipo>${Number(cbteTipo)}</CbteTipo></FeCabReq><FeDetReq>${det}</FeDetReq></FeCAEReq>`);
  const d = lista(r?.FeDetResp?.FECAEDetResponse)[0] || {};
  const obs = lista(d?.Observaciones?.Obs).map((o) => `${o.Code}: ${o.Msg}`);
  const errs = errores(r);
  const aprobado = d.Resultado === "A" && /^\d{14}$/.test(String(d.CAE || ""));
  return { aprobado, cae: aprobado ? String(d.CAE) : null, caeVto: d.CAEFchVto || null, observaciones: obs, errores: errs };
}

// Trae un comprobante ya autorizado, tal como lo tiene ARCA. null si ese número no existe.
async function consultarComprobante({ ambiente, cuit, ptoVta, cbteTipo, cbteNro, credPropia }) {
  const auth = await sesion(ambiente, cuit, credPropia);
  const r = await llamarFE(ambiente, "FECompConsultar", `${auth}<FeCompConsReq><CbteTipo>${Number(cbteTipo)}</CbteTipo><CbteNro>${Number(cbteNro)}</CbteNro><PtoVta>${Number(ptoVta)}</PtoVta></FeCompConsReq>`);
  if (lista(r?.Errors?.Err).some((e) => Number(e.Code) === 602)) return null; // 602: no existen datos
  const e = errores(r);
  if (e.length) throw httpError(`ARCA: ${e.join(" | ")}`, 422);
  const c = r?.ResultGet;
  // Sin una respuesta clara no se puede suponer que no existe
  if (!c?.CodAutorizacion) throw httpError("ARCA no devolvió el comprobante consultado.", 502);
  return { cae: String(c.CodAutorizacion), caeVto: String(c.FchVto || ""), fecha: String(c.CbteFch || ""), docNro: String(c.DocNro || "0"), total: Number(c.ImpTotal) };
}

// Diagnóstico paso a paso, sin emitir nada.
async function diagnosticar({ ambiente, cuit, ptoVta, cbteTipo, credPropia }) {
  const pasos = [];
  const paso = async (nombre, fn) => {
    try { const detalle = await fn(); pasos.push({ nombre, ok: true, detalle: detalle ?? null }); return true; }
    catch (e) { pasos.push({ nombre, ok: false, detalle: e.message }); return false; }
  };
  const cred = credPropia || credenciales(ambiente);
  if (!(await paso("Certificado cargado en el servidor", async () => { if (!cred) throw new Error(`Faltan ARCA_${ambienteNorm(ambiente)}_CERT_B64 y ARCA_${ambienteNorm(ambiente)}_KEY_B64.`); const c = forge.pki.certificateFromPem(cred.cert); forge.pki.privateKeyFromPem(cred.key); if (c.validity.notAfter < new Date()) throw new Error("El certificado está vencido."); return `Vence el ${c.validity.notAfter.toISOString().slice(0, 10)}`; }))) return pasos;
  if (!(await paso("Acceso a ARCA (WSAA)", () => obtenerTicket(ambiente, cred).then(() => "Acceso concedido")))) return pasos;
  if (!(await paso("Servidores de facturación (FEDummy)", async () => { const r = await llamarFE(ambiente, "FEDummy", ""); return `App ${r.AppServer || "?"}, Base ${r.DbServer || "?"}, Auth ${r.AuthServer || "?"}`; }))) return pasos;
  if (!cuit || !ptoVta) { pasos.push({ nombre: "Último comprobante", ok: false, detalle: "La distribuidora todavía no tiene CUIT o punto de venta cargados." }); return pasos; }
  await paso("Delegación de la distribuidora y último comprobante", async () => `Último comprobante autorizado: ${await ultimoAutorizado({ ambiente, cuit, ptoVta, cbteTipo, credPropia: cred })}`);
  return pasos;
}

module.exports = { URLS, ALICUOTA_ID, credenciales, firmarTRA, armarTRA, obtenerTicket, ultimoAutorizado, solicitarCAE, consultarComprobante, diagnosticar, usarTransporte, limpiarTickets, ambienteNorm };
