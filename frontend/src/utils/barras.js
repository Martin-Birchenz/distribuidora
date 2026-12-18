/**
 * Lectura de códigos de barras en pantalla: busca el artículo en una lista ya cargada
 * (también sin conexión) mirando el código principal, los de caja o bulto y el SKU.
 */

/** El mismo código puede llegar con o sin el 0 inicial (UPC-A de 12 dígitos / EAN-13). */
export function variantes(codigo) {
  const c = String(codigo ?? "").trim().replace(/\s+/g, "");
  if (!c) return [];
  const v = new Set([c]);
  if (/^\d{12}$/.test(c)) v.add(`0${c}`);
  if (/^0\d{12}$/.test(c)) v.add(c.slice(1));
  return [...v];
}

/**
 * "3*779..." suma 3 lecturas de una vez. Devuelve { veces, codigo }.
 * Sin asterisco, veces es 1.
 */
export function leerMultiplicador(texto) {
  const t = String(texto ?? "").trim();
  const m = t.match(/^(\d{1,4})\s*\*\s*(\S+)$/);
  if (m && Number(m[1]) > 0) return { veces: Number(m[1]), codigo: m[2] };
  return { veces: 1, codigo: t };
}

/**
 * Busca el artículo de un código en la lista. Devuelve { producto, cantidad, descripcion } o null.
 * `cantidad` son las unidades de venta que suma una lectura (la caja de 12 suma 12).
 */
export function buscarPorCodigo(productos, codigo) {
  const v = variantes(codigo);
  if (!v.length) return null;
  const sku = v[0].toLowerCase();
  for (const p of productos) {
    if (p.codigo_barras && v.includes(String(p.codigo_barras).trim())) return { producto: p, cantidad: 1, descripcion: null };
  }
  for (const p of productos) {
    const extra = (p.codigos || []).find((c) => v.includes(c.codigo));
    if (extra) return { producto: p, cantidad: Number(extra.cantidad) || 1, descripcion: extra.descripcion || null };
  }
  const porSku = productos.find((p) => String(p.sku || "").toLowerCase() === sku);
  return porSku ? { producto: porSku, cantidad: 1, descripcion: null } : null;
}

/** ¿Este texto coincide con algún código del artículo? (para filtrar listas) */
export function tieneCodigo(p, texto) {
  const v = variantes(texto);
  if (!v.length) return false;
  return (p.codigo_barras && v.includes(String(p.codigo_barras).trim())) || (p.codigos || []).some((c) => v.includes(c.codigo));
}

/** El navegador puede leer códigos con la cámara (Chrome y Edge en Android, Chrome en computadoras con cámara). */
export const puedeEscanearConCamara = () => typeof window !== "undefined" && "BarcodeDetector" in window && Boolean(navigator.mediaDevices?.getUserMedia);

function digitoVerificador(sinDigito) {
  const s = String(sinDigito);
  let suma = 0;
  for (let i = 0; i < s.length; i++) suma += Number(s[s.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (suma % 10)) % 10;
}

/** Código interno (EAN-13 con prefijo 20, de uso interno): el mismo que arma el servidor. */
export function codigoInterno(productoId) {
  const base = `20${String(productoId).padStart(10, "0")}`.slice(-12);
  return `${base}${digitoVerificador(base)}`;
}
