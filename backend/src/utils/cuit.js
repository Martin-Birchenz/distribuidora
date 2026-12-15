/** Utilidades de CUIT/CUIL. */
const soloDigitos = (v) => String(v || "").replace(/\D/g, "");

/** CUIT válido (11 dígitos y dígito verificador). */
function cuitValido(cuit) {
  const d = soloDigitos(cuit);
  if (d.length !== 11) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((a, p, i) => a + p * Number(d[i]), 0);
  let dv = 11 - (suma % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) dv = 9;
  return dv === Number(d[10]);
}

/** CUITs válidos que aparecen en un texto (con o sin guiones). */
function cuitsEnTexto(texto) {
  const encontrados = new Set();
  for (const m of String(texto || "").matchAll(/(?<!\d)(\d{2})[-\s.]?(\d{8})[-\s.]?(\d)(?!\d)/g)) {
    const c = m[1] + m[2] + m[3];
    if (cuitValido(c)) encontrados.add(c);
  }
  return [...encontrados];
}

module.exports = { soloDigitos, cuitValido, cuitsEnTexto };
