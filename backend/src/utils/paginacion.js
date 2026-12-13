/**
 * Paginación opcional de listados.
 *
 * Si la consulta trae `pagina`, el listado responde de a una página:
 *   { items, total, pagina, por_pagina, paginas }
 * Sin `pagina` responde como siempre (un array), para no romper a quien ya lo usa
 * (por ejemplo la preventa, que guarda el catálogo completo para trabajar sin señal).
 */
const POR_PAGINA_DEFECTO = 50;
const POR_PAGINA_MAX = 200;

function enteroPositivo(valor, defecto) {
  const n = Number.parseInt(valor, 10);
  return Number.isFinite(n) && n > 0 ? n : defecto;
}

function leerPaginacion(query = {}) {
  if (query.pagina === undefined || query.pagina === null || query.pagina === "") return null;
  const pagina = enteroPositivo(query.pagina, 1);
  const porPagina = Math.min(enteroPositivo(query.por_pagina, POR_PAGINA_DEFECTO), POR_PAGINA_MAX);
  return { pagina, porPagina, offset: (pagina - 1) * porPagina };
}

function respuestaPaginada(items, total, pag, extra = {}) {
  const t = Number(total) || 0;
  return {
    items,
    total: t,
    pagina: pag.pagina,
    por_pagina: pag.porPagina,
    paginas: Math.max(1, Math.ceil(t / pag.porPagina)),
    ...extra,
  };
}

/** Escapa los comodines de LIKE para que "50%" busque literalmente "50%". */
function patronLike(texto) {
  return `%${String(texto).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Fecha YYYY-MM-DD válida o null. */
function fechaValida(valor) {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const d = new Date(`${valor}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== valor ? null : valor;
}

module.exports = { leerPaginacion, respuestaPaginada, patronLike, fechaValida, POR_PAGINA_MAX };
