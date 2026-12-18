/**
 * Códigos de barras: validación, variantes de lectura, código interno y dibujo
 * (EAN-13 y Code 128) para imprimir etiquetas. Sin dependencias externas.
 */

/** Dígito verificador EAN/GTIN (sirve para EAN-8, UPC-A, EAN-13 y DUN-14). */
function digitoVerificador(sinDigito) {
  const s = String(sinDigito);
  let suma = 0;
  for (let i = 0; i < s.length; i++) {
    const n = Number(s[s.length - 1 - i]);
    suma += i % 2 === 0 ? n * 3 : n;
  }
  return (10 - (suma % 10)) % 10;
}

function esGtinValido(codigo) {
  const s = String(codigo || "");
  if (!/^\d{8}$|^\d{12,14}$/.test(s)) return false;
  return digitoVerificador(s.slice(0, -1)) === Number(s.slice(-1));
}

function limpiar(codigo) {
  return String(codigo ?? "").trim().replace(/\s+/g, "");
}

/**
 * Formas en que el mismo código puede llegar del lector: un UPC-A de 12 dígitos se lee
 * a veces como EAN-13 con un 0 adelante, y al revés.
 */
function variantes(codigo) {
  const c = limpiar(codigo);
  if (!c) return [];
  const v = new Set([c]);
  if (/^\d{12}$/.test(c)) v.add(`0${c}`);
  if (/^0\d{12}$/.test(c)) v.add(c.slice(1));
  return [...v];
}

/**
 * Código interno para artículos que no traen código de fábrica. Usa el prefijo 20,
 * reservado para uso interno (nunca coincide con un producto del mercado).
 */
function codigoInterno(productoId) {
  const base = `20${String(productoId).padStart(10, "0")}`.slice(-12);
  return `${base}${digitoVerificador(base)}`;
}

// ---- EAN-13 ----
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((p) => p.replace(/./g, (b) => (b === "0" ? "1" : "0")));
const G = R.map((p) => p.split("").reverse().join(""));
const PARIDAD = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function ean13(codigo) {
  const d = String(codigo).split("").map(Number);
  const par = PARIDAD[d[0]];
  let bits = "101";
  for (let i = 1; i <= 6; i++) bits += (par[i - 1] === "L" ? L : G)[d[i]];
  bits += "01010";
  for (let i = 7; i <= 12; i++) bits += R[d[i]];
  bits += "101";
  return bits;
}

// ---- Code 128 ----
const C128 = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 " +
  "123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 " +
  "232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 " +
  "313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 " +
  "111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 " +
  "111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 " +
  "114311 411113 411311 113141 114131 311141 411131 211412 211214 211232"
).split(" ");
const STOP = "2331112";

function anchosABits(anchos) {
  let bits = "";
  anchos.split("").forEach((w, i) => {
    bits += (i % 2 === 0 ? "1" : "0").repeat(Number(w));
  });
  return bits;
}

function code128(texto) {
  const s = String(texto);
  const valores = [];
  if (/^\d+$/.test(s) && s.length >= 4) {
    // Start C: de a pares de dígitos (más corto). Si queda un dígito suelto, pasa a B para el último.
    valores.push(105);
    const pares = s.length - (s.length % 2);
    for (let i = 0; i < pares; i += 2) valores.push(Number(s.slice(i, i + 2)));
    if (pares < s.length) valores.push(100, s.charCodeAt(pares) - 32);
  } else {
    valores.push(104); // Start B: caracteres ASCII imprimibles
    for (const ch of s) {
      const c = ch.charCodeAt(0);
      if (c < 32 || c > 126) throw new Error("El código tiene caracteres que no se pueden imprimir");
      valores.push(c - 32);
    }
  }
  const check = valores.reduce((a, v, i) => a + v * (i === 0 ? 1 : i), 0) % 103;
  valores.push(check);
  return valores.map((v) => anchosABits(C128[v])).join("") + anchosABits(STOP);
}

/** Devuelve { tipo, bits } listo para dibujar: "1" es barra y "0" espacio, de igual ancho. */
function codificar(codigo) {
  const c = limpiar(codigo);
  if (/^\d{13}$/.test(c) && esGtinValido(c)) return { tipo: "EAN13", bits: ean13(c) };
  return { tipo: "CODE128", bits: code128(c) };
}

module.exports = { digitoVerificador, esGtinValido, variantes, codigoInterno, codificar, limpiar, _C128: C128 };
