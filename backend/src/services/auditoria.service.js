const pool = require("../config/db");
const { deAR } = require("../utils/fechas");

const POR_PAGINA = 50;
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Historial de cambios, de lo más nuevo a lo más viejo. `distribuidoraId: null` trae todas y es solo
 * para la consola del SuperAdmin; cualquier otro valor inválido no devuelve nada.
 */
async function listar({ distribuidoraId, desde, hasta, buscar, antes_de: antesDe } = {}) {
  const where = [];
  const params = [];
  const filtrar = (sql, ...v) => {
    where.push(sql);
    params.push(...v);
  };
  if (distribuidoraId !== null) filtrar("a.distribuidora_id = ?", Number(distribuidoraId) || 0);
  if (DIA.test(desde)) filtrar(`a.created_at >= ${deAR("?")}`, `${desde} 00:00:00`);
  if (DIA.test(hasta)) filtrar(`a.created_at < ${deAR("DATE_ADD(?, INTERVAL 1 DAY)")}`, hasta);
  if (Number(antesDe) > 0) filtrar("a.id < ?", Number(antesDe));
  const texto = String(buscar || "").trim().slice(0, 80);
  if (texto) {
    const like = `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    filtrar("(a.detalle LIKE ? OR u.full_name LIKE ?)", like, like);
  }
  const [rows] = await pool.query(
    `SELECT a.id, a.accion, a.entidad, a.detalle, a.created_at, u.full_name AS usuario, u.role AS rol,
            a.distribuidora_id, d.nombre_fantasia AS distribuidora
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.usuario_id
     LEFT JOIN distribuidoras d ON d.id = a.distribuidora_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY a.id DESC LIMIT ?`,
    [...params, POR_PAGINA + 1],
  );
  return { items: rows.slice(0, POR_PAGINA), hay_mas: rows.length > POR_PAGINA };
}

module.exports = { listar };
