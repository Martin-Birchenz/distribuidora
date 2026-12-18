/**
 * Enlaces firmados para compartir un PDF por WhatsApp sin que el comercio tenga usuario.
 *
 * El token lleva el tipo de documento, la distribuidora, el id, parámetros mínimos y
 * el vencimiento, firmado con HMAC-SHA256. Sin la firma no se puede adivinar ni
 * modificar (cambiar el id invalida el enlace). Vencen a los 30 días.
 */
const crypto = require("node:crypto");

const TIPOS = new Set(["remito", "recibo", "estado", "presupuesto"]);
const DIAS_VALIDEZ = 30;

function secreto() {
  const base = process.env.DOCUMENTOS_SECRET || process.env.JWT_SECRET;
  if (!base) throw new Error("Falta JWT_SECRET para firmar enlaces de documentos");
  // Clave derivada: un token de documento nunca sirve como JWT ni al revés
  return crypto.createHmac("sha256", base).update("gm-documentos-v1").digest();
}

const b64 = (buf) => Buffer.from(buf).toString("base64url");

function firmarEnlace({ tipo, distribuidoraId, id, extra = {} }, ahora = Date.now()) {
  if (!TIPOS.has(tipo)) throw new Error(`Tipo de documento inválido: ${tipo}`);
  const datos = { t: tipo, d: distribuidoraId, i: id, x: Math.floor(ahora / 1000) + DIAS_VALIDEZ * 86400, ...extra };
  const cuerpo = b64(JSON.stringify(datos));
  const firma = b64(crypto.createHmac("sha256", secreto()).update(cuerpo).digest()).slice(0, 32);
  return `${cuerpo}.${firma}`;
}

/** Devuelve los datos si la firma es válida y no venció; si no, null. */
function verificarEnlace(token, ahora = Date.now()) {
  if (typeof token !== "string" || token.length > 600) return null;
  const [cuerpo, firma] = token.split(".");
  if (!cuerpo || !firma) return null;
  const esperada = b64(crypto.createHmac("sha256", secreto()).update(cuerpo).digest()).slice(0, 32);
  const a = Buffer.from(firma);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let datos;
  try {
    datos = JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!TIPOS.has(datos.t) || !Number.isInteger(datos.d) || !Number.isInteger(datos.i)) return null;
  if (typeof datos.x !== "number" || datos.x * 1000 < ahora) return null;
  return datos;
}

/**
 * Número de WhatsApp (formato wa.me) a partir de un teléfono argentino como se carga
 * normalmente: "0343 15-412-3456", "+54 9 343 412 3456", "3434123456".
 * Devuelve null si no se puede interpretar con seguridad.
 */
function telefonoWhatsApp(telefono) {
  let d = String(telefono || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("549") && d.length === 13) return d;
  if (d.startsWith("54") && d.length === 12) return `549${d.slice(2)}`;
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) return `549${d}`;
  // Con el "15" del celular: área de 2 a 4 dígitos + 15 + número
  if (d.length === 12) {
    for (const largoArea of [2, 3, 4]) {
      if (d.slice(largoArea, largoArea + 2) === "15") {
        const sin15 = d.slice(0, largoArea) + d.slice(largoArea + 2);
        if (sin15.length === 10) return `549${sin15}`;
      }
    }
  }
  return null;
}

module.exports = { firmarEnlace, verificarEnlace, telefonoWhatsApp, DIAS_VALIDEZ };
