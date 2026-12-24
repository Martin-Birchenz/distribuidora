const pool = require("../config/db");
const { soloDigitos, cuitValido } = require("../utils/cuit");

/**
 * Situación crediticia de un comercio en la Central de Deudores del BCRA (API pública, sin clave).
 * Se consulta en el momento y no se guarda. BCRA_API_URL=off la apaga.
 * Manual: https://www.bcra.gob.ar/apis-banco-central/ (Central de Deudores v1.0)
 */
const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** null = el BCRA no tiene datos de ese CUIT. Cualquier otra falla es un error: nunca se informa como "sin deudas". */
async function pedir(ruta) {
  const base = process.env.BCRA_API_URL || "https://api.bcra.gob.ar/centraldedeudores/v1.0";
  if (base === "off") throw error(503, "La consulta al BCRA está apagada en este servidor");
  const noAnda = error(502, "El BCRA no respondió. Probá de nuevo en unos minutos.");
  const res = await fetch(`${base}${ruta}`, { signal: AbortSignal.timeout(12000), headers: { Accept: "application/json" } }).catch(() => {
    throw noAnda;
  });
  const datos = await res.json().catch(() => null);
  if (res.status === 404 && Array.isArray(datos?.errorMessages)) return null;
  if (!res.ok || !datos?.results) throw noAnda;
  return datos.results;
}

/** `cuitNuevo`: para comercios sin CUIT o con uno mal cargado. Si es válido, queda guardado en el comercio. */
async function consultar(distribuidoraId, comercioId, cuitNuevo) {
  const [[c]] = await pool.query(
    `SELECT nombre_fantasia, cuit FROM clientes_comercios WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
    [comercioId, distribuidoraId],
  );
  if (!c) throw error(404, "Comercio cliente no encontrado");
  const cuit = soloDigitos(cuitNuevo || c.cuit);
  if (!cuitValido(cuit)) throw error(400, "Revisá el CUIT: tiene que tener 11 números y ser válido");
  if (cuit !== soloDigitos(c.cuit)) {
    await pool.query(`UPDATE clientes_comercios SET cuit = ? WHERE id = ? AND distribuidora_id = ?`, [cuit, comercioId, distribuidoraId]);
  }
  const [deudas, rechazados] = await Promise.all([pedir(`/Deudas/${cuit}`), pedir(`/Deudas/ChequesRechazados/${cuit}`)]);

  const periodo = deudas?.periodos?.[0];
  const entidades = (periodo?.entidades || [])
    .filter((e) => Number(e.monto) > 0)
    .map((e) => ({
      entidad: e.entidad,
      situacion: Number(e.situacion),
      monto: Number(e.monto) * 1000, // el BCRA informa las deudas en miles de pesos
      dias_atraso: Number(e.diasAtrasoPago) || 0,
      discutida: Boolean(e.enRevision || e.procesoJud),
    }))
    .sort((a, b) => b.situacion - a.situacion || b.monto - a.monto);
  const cheques = (rechazados?.causales || [])
    .flatMap((x) => (x.entidades || []).flatMap((e) => (e.detalle || []).map((d) => ({
      causal: x.causal,
      numero: d.nroCheque,
      fecha: d.fechaRechazo,
      monto: Number(d.monto), // los cheques, en pesos
      pagado: d.fechaPago || null,
      discutido: Boolean(d.enRevision || d.procesoJud),
    }))))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  const impagos = cheques.filter((x) => !x.pagado);
  return {
    comercio: c.nombre_fantasia,
    cuit,
    denominacion: deudas?.denominacion || rechazados?.denominacion || null,
    periodo: periodo?.periodo || null,
    peor_situacion: entidades[0]?.situacion || null,
    deuda_total: entidades.reduce((a, e) => a + e.monto, 0),
    entidades,
    cheques: { cantidad: cheques.length, impagos: impagos.length, total_impago: impagos.reduce((a, x) => a + x.monto, 0), ultimos: cheques.slice(0, 10) },
  };
}

module.exports = { consultar };
