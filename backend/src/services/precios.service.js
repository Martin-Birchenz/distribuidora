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
  const centavos = Math.round(v * 100) / 100;
  if (!a) return centavos;
  // Se redondea primero a centavos: 100 × 1,1 da 110,00000000000001 y no debe subir a 120
  return Math.ceil(centavos / a - 1e-9) * a;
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


/**
 * Aumento (o rebaja) por porcentaje de un grupo de artículos: todos, una categoría, una marca
 * o lo que trae un proveedor. Sin `confirmar` devuelve la vista previa; con `confirmar` lo
 * aplica con historial (se puede deshacer).
 */
async function aumento(distribuidoraId, usuarioId, body = {}) {
  const alcance = ["TODOS", "CATEGORIA", "MARCA", "PROVEEDOR"].includes(body.alcance) ? body.alcance : null;
  if (!alcance) throw httpError(400, "Elegí a qué artículos aplicar el aumento");
  const porcentaje = Number(body.porcentaje);
  if (!Number.isFinite(porcentaje) || porcentaje === 0 || porcentaje < -90 || porcentaje > 300) {
    throw httpError(400, "El porcentaje tiene que estar entre -90% y 300% (y no ser 0)");
  }
  const campos = (Array.isArray(body.campos) ? body.campos : LISTAS).filter((c) => CAMPOS.includes(c));
  if (!campos.length) throw httpError(400, "Elegí qué precios cambiar");
  const aRedondear = [0, 1, 10, 50, 100].includes(Number(body.redondeo)) ? Number(body.redondeo) : 0;

  const where = ["p.distribuidora_id = ?", "p.deleted_at IS NULL"];
  const params = [distribuidoraId];
  let join = "";
  let descripcion = "todos los artículos";
  if (alcance === "CATEGORIA") {
    if (!body.categoria_id) throw httpError(400, "Elegí la categoría");
    where.push("p.categoria_id = ?");
    params.push(Number(body.categoria_id));
    const [[c]] = await pool.query(`SELECT nombre FROM categorias WHERE id = ? AND distribuidora_id = ?`, [Number(body.categoria_id), distribuidoraId]);
    if (!c) throw httpError(404, "Categoría no encontrada");
    descripcion = `categoría ${c.nombre}`;
  } else if (alcance === "MARCA") {
    const marca = String(body.marca || "").trim();
    if (!marca) throw httpError(400, "Indicá la marca");
    where.push("LOWER(TRIM(p.marca)) = LOWER(?)");
    params.push(marca);
    descripcion = `marca ${marca}`;
  } else if (alcance === "PROVEEDOR") {
    if (!body.proveedor_id) throw httpError(400, "Elegí el proveedor");
    join = "JOIN producto_proveedor pp ON pp.producto_id = p.id AND pp.distribuidora_id = p.distribuidora_id AND pp.proveedor_id = ?";
    params.unshift(Number(body.proveedor_id));
    const [[pr]] = await pool.query(
      `SELECT COALESCE(nombre_fantasia, razon_social) AS nombre FROM proveedores WHERE id = ? AND distribuidora_id = ?`,
      [Number(body.proveedor_id), distribuidoraId],
    );
    if (!pr) throw httpError(404, "Proveedor no encontrado");
    descripcion = `artículos de ${pr.nombre}`;
  }
  const [prods] = await pool.query(
    `SELECT DISTINCT p.id, p.sku, p.nombre, ${CAMPOS.map((c) => `p.${c}`).join(", ")}
     FROM productos p ${join}
     WHERE ${where.join(" AND ")}
     ORDER BY p.nombre`,
    params,
  );
  const factor = 1 + porcentaje / 100;
  const cambios = [];
  const filas = prods.map((p) => {
    const f = { id: p.id, sku: p.sku, nombre: p.nombre };
    for (const c of campos) {
      const anterior = Number(p[c] || 0);
      const nuevo = anterior > 0 ? redondear(anterior * factor, aRedondear) : 0;
      f[c] = { anterior, nuevo };
      if (nuevo !== anterior) cambios.push({ producto_id: p.id, campo: c, nuevo });
    }
    return f;
  });
  const motivo = `${porcentaje > 0 ? "Aumento" : "Rebaja"} ${Math.abs(porcentaje)}% a ${descripcion}`;
  if (!body.confirmar) {
    return { motivo, articulos: filas.length, cambios: cambios.length, muestra: filas.slice(0, 200), campos };
  }
  if (!cambios.length) throw httpError(400, "No hay precios para cambiar con ese criterio");
  const r = await aplicarCambios(distribuidoraId, usuarioId, motivo, cambios);
  return { ...r, motivo, articulos: filas.length };
}

module.exports = { aumento, aplicarCambios, deshacer, ultimosLotes, preciosConMismoMargen, redondear, LISTAS, CAMPOS };
