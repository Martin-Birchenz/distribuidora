/**
 * Motor de promociones y bonificaciones (funciones puras).
 *
 * IMPORTANTE: frontend/src/utils/promos.js es una copia exacta de esta lógica (para que la
 * preventa calcule igual sin conexión). Si cambiás algo acá, cambialo allá también:
 * el test "motor de promos igual en backend y frontend" lo controla.
 *
 * Reglas:
 * - DESCUENTO: porcentaje sobre el renglón cuando se llevan al menos `cantidad_minima`.
 *   Varias promos del mismo artículo con distintos mínimos funcionan como escalas.
 * - LLEVA_PAGA: por cada `lleva` unidades se cobran `paga` (ej. 12x11).
 * - Bonificación del comercio: porcentaje general de ese cliente.
 * - No se acumulan: a cada renglón se le aplica la que más le conviene al cliente.
 */

const r2 = (n) => Math.round(Number(n) * 100) / 100;

/** ¿La promo alcanza a este artículo y a esta lista de precios? (la vigencia se filtra antes) */
function alcanza(promo, producto, lista) {
  if (promo.listas && promo.listas.length && lista && !promo.listas.includes(lista)) return false;
  if (promo.alcance === "PRODUCTO") return Number(promo.producto_id) === Number(producto.id);
  if (promo.alcance === "CATEGORIA") return promo.categoria_id != null && Number(promo.categoria_id) === Number(producto.categoria_id);
  if (promo.alcance === "MARCA") {
    const a = String(promo.marca || "").trim().toLowerCase();
    return a !== "" && a === String(producto.marca || "").trim().toLowerCase();
  }
  return promo.alcance === "TODOS";
}

function textoPromo(p) {
  if (p.nombre) return String(p.nombre);
  if (p.tipo === "LLEVA_PAGA") return `Lleva ${p.lleva} paga ${p.paga}`;
  const pct = `${Number(p.porcentaje).toLocaleString("es-AR")}%`;
  return Number(p.cantidad_minima) > 1 ? `${pct} desde ${p.cantidad_minima} u.` : `${pct} off`;
}

/** Subtotal con una promo; null si con esa cantidad no aplica. */
function subtotalCon(promo, precio, cantidad) {
  if (promo.tipo === "LLEVA_PAGA") {
    const lleva = Number(promo.lleva);
    const paga = Number(promo.paga);
    if (!(lleva > paga && paga >= 1) || cantidad < lleva) return null;
    const regaladas = Math.floor(cantidad / lleva) * (lleva - paga);
    return r2(precio * (cantidad - regaladas));
  }
  const pct = Number(promo.porcentaje);
  if (!(pct > 0 && pct < 100) || cantidad < Math.max(1, Number(promo.cantidad_minima) || 1)) return null;
  return r2(precio * cantidad * (1 - pct / 100));
}

/**
 * Precio de un renglón.
 * @returns {{ precio_lista, precio_unitario, subtotal, ahorro, promo: null | { id, texto, tipo } }}
 */
function precioRenglon({ producto, cantidad, precio, lista = null, promos = [], bonificacion = 0 }) {
  const cant = Number(cantidad);
  const lista_ = r2(precio * cant);
  let mejor = { subtotal: lista_, promo: null };
  for (const p of promos) {
    if (!alcanza(p, producto, lista)) continue;
    const s = subtotalCon(p, Number(precio), cant);
    if (s !== null && s < mejor.subtotal) mejor = { subtotal: s, promo: { id: p.id, texto: textoPromo(p), tipo: p.tipo } };
  }
  const b = Number(bonificacion) || 0;
  if (b > 0 && b < 100) {
    const s = r2(lista_ * (1 - b / 100));
    if (s < mejor.subtotal) mejor = { subtotal: s, promo: { id: null, texto: `Bonificación ${b.toLocaleString("es-AR")}%`, tipo: "BONIFICACION" } };
  }
  return {
    precio_lista: r2(precio),
    precio_unitario: cant > 0 ? r2(mejor.subtotal / cant) : r2(precio),
    subtotal: mejor.subtotal,
    ahorro: r2(lista_ - mejor.subtotal),
    promo: mejor.promo,
  };
}

/**
 * La próxima escala que le conviene al cliente (para avisar "llevando 2 más tenés 10%").
 * @returns {null | { faltan, texto, ahorro_extra }}
 */
function proximaEscala({ producto, cantidad, precio, lista = null, promos = [], bonificacion = 0 }) {
  const actual = precioRenglon({ producto, cantidad, precio, lista, promos, bonificacion });
  let mejor = null;
  for (const p of promos) {
    if (!alcanza(p, producto, lista)) continue;
    const meta = p.tipo === "LLEVA_PAGA" ? Number(p.lleva) * (Math.floor(cantidad / Number(p.lleva)) + 1) : Number(p.cantidad_minima) || 1;
    if (!(meta > cantidad) || meta - cantidad > 1000) continue;
    const conMeta = precioRenglon({ producto, cantidad: meta, precio, lista, promos, bonificacion });
    const unitarioActual = cantidad > 0 ? actual.subtotal / cantidad : precio;
    // Conviene si baja el precio por unidad
    if (conMeta.subtotal / meta < unitarioActual - 0.004) {
      const faltan = meta - cantidad;
      if (!mejor || faltan < mejor.faltan) mejor = { faltan, texto: textoPromo(p), ahorro_extra: r2(conMeta.ahorro - actual.ahorro) };
    }
  }
  return mejor;
}

/** Promos que alcanzan a un artículo (para mostrar la etiqueta en el catálogo o el bot). */
function promosDe(producto, promos, lista = null) {
  return promos.filter((p) => alcanza(p, producto, lista)).map((p) => ({ id: p.id, tipo: p.tipo, texto: textoPromo(p) }));
}

module.exports = { precioRenglon, proximaEscala, promosDe, textoPromo, alcanza };
