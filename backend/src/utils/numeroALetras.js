/**
 * Importe en letras, como se escribe en un recibo:
 *   120000.5 → "PESOS CIENTO VEINTE MIL CON 50/100"
 */
const UNIDADES = [
  "", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve",
  "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve",
  "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
];
const DECENAS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const CENTENAS = [
  "", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos",
  "seiscientos", "setecientos", "ochocientos", "novecientos",
];

/** 0..999. `apocopar`: "uno" → "un" (delante de mil / millones). */
function hasta999(n, apocopar = false) {
  if (n === 0) return "";
  if (n === 100) return "cien";
  const c = Math.floor(n / 100);
  const r = n % 100;
  let resto;
  if (r < 30) {
    resto = UNIDADES[r];
    if (apocopar) {
      if (r === 1) resto = "un";
      else if (r === 21) resto = "veintiún";
    }
  } else {
    const d = Math.floor(r / 10);
    const u = r % 10;
    let unidad = UNIDADES[u];
    if (apocopar && u === 1) unidad = "un";
    resto = u ? `${DECENAS[d]} y ${unidad}` : DECENAS[d];
  }
  return [CENTENAS[c], resto].filter(Boolean).join(" ");
}

function enteroALetras(n) {
  if (n === 0) return "cero";
  const partes = [];
  const millones = Math.floor(n / 1_000_000);
  const miles = Math.floor((n % 1_000_000) / 1000);
  const resto = n % 1000;
  if (millones) {
    partes.push(millones === 1 ? "un millón" : `${enteroALetras(millones).replace(/veintiuno$/, "veintiún").replace(/uno$/, "un")} millones`);
  }
  if (miles) partes.push(miles === 1 ? "mil" : `${hasta999(miles, true)} mil`);
  if (resto) partes.push(hasta999(resto));
  return partes.join(" ");
}

function importeEnLetras(valor) {
  const centavosTotales = Math.round(Math.abs(Number(valor) || 0) * 100);
  const entero = Math.floor(centavosTotales / 100);
  const centavos = centavosTotales % 100;
  return `PESOS ${enteroALetras(entero).toUpperCase()} CON ${String(centavos).padStart(2, "0")}/100`;
}

module.exports = { importeEnLetras, enteroALetras };
