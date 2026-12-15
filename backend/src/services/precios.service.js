const crypto = require("node:crypto");
const pool = require("../config/db");

/**
 * Cambios masivos de costos y precios, siempre con historial para poder deshacerlos.
 * Lo usan la actualización de costos desde la lista del proveedor y los aumentos
 * por porcentaje.
 */
const CAMPOS = ["costo_reposicion", "precio_minorista", "precio_mayorista", "precio_especial"];
const LISTAS = ["precio_minorista", "precio_mayorista", "precio_especial"];

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}

/** Redondeo comercial: 0 = centavos; 10 / 50 / 100 = al múltiplo superior. */
function redondear(valor, a = 0) {
  const v = Number(valor);
  if (!a) return Math.round(v * 100) / 100;
  return Math.ceil(v / a) * a;
}

/**
 * Aplica una lista de cambios [{producto_id, campo, nuevo}] en una transacción,
 * guardando el valor anterior. Devuelve el lote (para deshacer).
 */
async function aplicarCambios(distribuidoraId, usuarioId, motivo, cambios) {
  const validos = cambios.filter((c) => CAMPOS.includes(c.campo) && Number.isFinite(Number(c.nuevo)) && Number(c.nuevo) >= 0);
  if (validos.length === 0) throw httpError(400, "No hay cambios para aplicar");
  const lote = crypto.randomUUID();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const ids = [...new Set(validos.map((c) => c.producto_id))];
    const [prods] = await conn.query(
      `SELECT id, ${CAMPOS.join(", ")} FROM productos
       WHERE distribuidora_id = ? AND id IN (?) AND deleted_at IS NULL FOR UPDATE`,
      [distribuidoraId, ids],
    );
    const porId = new Map(prods.map((p) => [p.id, p]));
    let aplicados = 0;
    for (const c of validos) {
      const p = porId.get(c.producto_id);
      if (!p) continue;
      const anterior = Number(p[c.campo] || 0);
      const nuevo = Math.round(Number(c.nuevo) * 100) / 100;
      if (anterior === nuevo) continue;
      await conn.query(`UPDATE productos SET ${c.campo} = ? WHERE id = ? AND distribuidora_id = ?`, [nuevo, p.id, distribuidoraId]);
      await conn.query(
        `INSERT INTO precios_historial (distribuidora_id, lote, motivo, producto_id, campo, anterior, nuevo, usuario_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [distribuidoraId, lote, String(motivo).slice(0, 160), p.id, c.campo, anterior, nuevo, usuarioId || null],
      );
      p[c.campo] = nuevo;
      aplicados++;
    }
    await conn.commit();
    return { lote, aplicados };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Deshace un lote: vuelve cada valor al anterior, salvo que alguien lo haya cambiado
 * después (en ese caso lo deja y lo informa).
 */
async function deshacer(distribuidoraId, lote) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [filas] = await conn.query(
      `SELECT id, producto_id, campo, anterior, nuevo FROM precios_historial
       WHERE distribuidora_id = ? AND lote = ? AND deshecho_en IS NULL FOR UPDATE`,
      [distribuidoraId, lote],
    );
    if (filas.length === 0) throw httpError(404, "Ese cambio no existe o ya se deshizo");
    const [prods] = await conn.query(
      `SELECT id, ${CAMPOS.join(", ")} FROM productos WHERE distribuidora_id = ? AND id IN (?) FOR UPDATE`,
      [distribuidoraId, [...new Set(filas.map((f) => f.producto_id))]],
    );
    const porId = new Map(prods.map((p) => [p.id, p]));
    let revertidos = 0;
    const omitidos = [];
    for (const f of filas) {
      const p = porId.get(f.producto_id);
      if (!p) continue;
      if (Number(p[f.campo]) !== Number(f.nuevo)) {
        omitidos.push(f.producto_id);
        continue;
      }
      await conn.query(`UPDATE productos SET ${f.campo} = ? WHERE id = ? AND distribuidora_id = ?`, [f.anterior, f.producto_id, distribuidoraId]);
      revertidos++;
    }
    await conn.query(`UPDATE precios_historial SET deshecho_en = NOW() WHERE distribuidora_id = ? AND lote = ?`, [distribuidoraId, lote]);
    await conn.commit();
    return { revertidos, omitidos: [...new Set(omitidos)].length };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/** Últimos cambios masivos (para mostrar y deshacer). */
async function ultimosLotes(distribuidoraId, limite = 10) {
  const [rows] = await pool.query(
    `SELECT lote, MIN(motivo) AS motivo, COUNT(*) AS cambios, COUNT(DISTINCT producto_id) AS productos,
            MIN(created_at) AS fecha, MAX(deshecho_en) AS deshecho_en
     FROM precios_historial WHERE distribuidora_id = ?
     GROUP BY lote ORDER BY fecha DESC LIMIT ?`,
    [distribuidoraId, limite],
  );
  return rows.map((r) => ({ ...r, cambios: Number(r.cambios), productos: Number(r.productos) }));
}

/**
 * Nuevos precios manteniendo el margen: cada lista se multiplica por (costo nuevo / costo actual).
 * Si el costo actual es 0 no se puede calcular el margen: solo se cambia el costo.
 */
function preciosConMismoMargen(producto, costoNuevo, redondeo = 0) {
  const actual = Number(producto.costo_reposicion || 0);
  if (actual <= 0) return null;
  const k = Number(costoNuevo) / actual;
  return Object.fromEntries(LISTAS.map((c) => [c, redondear(Number(producto[c]) * k, redondeo)]));
}

module.exports = { aplicarCambios, deshacer, ultimosLotes, preciosConMismoMargen, redondear, LISTAS, CAMPOS };
