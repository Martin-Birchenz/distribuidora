/**
 * Número para wa.me a partir de un teléfono argentino como se carga normalmente
 * ("0343 15-412-3456", "+54 9 343 412 3456", "3434123456"). Null si no se puede.
 * (Misma regla que el backend: utils/enlaceDocumento.js)
 */
export function telefonoWa(telefono) {
  let d = String(telefono || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("549") && d.length === 13) return d;
  if (d.startsWith("54") && d.length === 12) return `549${d.slice(2)}`;
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) return `549${d}`;
  if (d.length === 12) {
    for (const area of [2, 3, 4]) {
      if (d.slice(area, area + 2) === "15") {
        const sin15 = d.slice(0, area) + d.slice(area + 2);
        if (sin15.length === 10) return `549${sin15}`;
      }
    }
  }
  return null;
}
