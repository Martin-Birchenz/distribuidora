const correo = require("./correo.service");

/**
 * Avisa por correo a ALERTAS_EMAIL cuando algo se rompe en el servidor.
 * El mismo error se manda una vez por hora, y como mucho 10 correos por hora en total.
 */
const HORA = 60 * 60 * 1000;
const MAX_POR_HORA = 10;
let enviados = new Map();

async function avisarError(donde, err) {
  if (!process.env.ALERTAS_EMAIL || !correo.disponible()) return;
  const ahora = Date.now();
  for (const [k, t] of enviados) if (ahora - t > HORA) enviados.delete(k);
  const clave = `${donde}|${err?.code || err?.name || "Error"}`;
  if (enviados.has(clave) || enviados.size >= MAX_POR_HORA) return;
  enviados.set(clave, ahora);
  try {
    await correo.enviar({
      para: process.env.ALERTAS_EMAIL,
      asunto: `[GestorMayorista] Error en ${donde}`,
      texto: `${new Date(ahora).toISOString()}\n${donde}\n\n${String(err?.stack || err).slice(0, 4000)}\n\nSi se repite, el próximo aviso de este error llega en una hora. El detalle completo está en los registros del servidor.`,
    });
  } catch (e) {
    console.error("[alertas]", e.message);
  }
}

const _reiniciar = () => (enviados = new Map());

module.exports = { avisarError, _reiniciar };
