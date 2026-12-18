const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");

/**
 * Varios depósitos o sucursales (migración 011).
 *
 * El stock total de cada artículo sigue siendo productos.stock_actual, así todo lo que ya
 * existía (pedidos, compras, ajustes, devoluciones) funciona igual. Los depósitos que no
 * son el principal guardan su propia cantidad en stock_deposito; el principal tiene el
 * resto (total − lo que está en los otros). Si no hay otros depósitos, nada cambia.
 */

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}

const TABLAS = ["depositos", "stock_deposito", "traspasos"];

class DepositosService {
  habilitado() {
    return existenTablas(TABLAS);
  }

  /** El depósito principal (lo crea la primera vez). */
  async principal(distribuidoraId, db = pool) {
    const [[p]] = await db.query(`SELECT id, nombre FROM depositos WHERE distribuidora_id = ? AND es_principal = 1 LIMIT 1`, [distribuidoraId]);
    if (p) return p;
    const [res] = await db.query(`INSERT INTO depositos (distribuidora_id, nombre, es_principal) VALUES (?, 'Depósito principal', 1)`, [distribuidoraId]);
    return { id: res.insertId, nombre: "Depósito principal" };
  }

  /**
   * Devuelve el depósito a usar (null = principal) y verifica que sea de la distribuidora.
   * Si la migración no está o el id es del principal, devuelve null.
   */
  async resolver(db, distribuidoraId, depositoId) {
    if (!depositoId) return null;
    if (!(await this.habilitado())) return null;
    const [[d]] = await db.query(`SELECT id, nombre, es_principal, activo FROM depositos WHERE id = ? AND distribuidora_id = ?`, [depositoId, distribuidoraId]);
    if (!d) throw httpError(404, "Depósito no encontrado");
    if (d.es_principal) return null;
    return { id: d.id, nombre: d.nombre };
  }

  /** Cuánto hay de un artículo en un depósito (null = principal). Dentro de la transacción. */
  async disponible(db, distribuidoraId, productoId, deposito, stockTotal) {
    if (!(await this.habilitado())) return Number(stockTotal);
    if (deposito) {
      const [[s]] = await db.query(`SELECT cantidad FROM stock_deposito WHERE deposito_id = ? AND producto_id = ? FOR UPDATE`, [deposito.id, productoId]);
      return Number(s?.cantidad || 0);
    }
    const [[o]] = await db.query(
      `SELECT COALESCE(SUM(sd.cantidad), 0) AS otros FROM stock_deposito sd
       JOIN depositos d ON d.id = sd.deposito_id AND d.es_principal = 0
       WHERE sd.distribuidora_id = ? AND sd.producto_id = ?`,
      [distribuidoraId, productoId],
    );
    return Number(stockTotal) - Number(o?.otros || 0);
  }

  /** Suma o resta en un depósito que no es el principal (el principal se ajusta solo con el total). */
  async mover(db, distribuidoraId, productoId, deposito, delta) {
    if (!deposito || !delta) return;
    await db.query(
      `INSERT INTO stock_deposito (distribuidora_id, deposito_id, producto_id, cantidad) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE cantidad = cantidad + VALUES(cantidad)`,
      [distribuidoraId, deposito.id, productoId, delta],
    );
  }

  /** Valida que alcance en el depósito; lanza el mismo tipo de error que el stock total. */
  async exigir(db, distribuidoraId, prod, deposito, cantidad) {
    const hay = await this.disponible(db, distribuidoraId, prod.id, deposito, prod.stock_actual);
    if (hay < cantidad) {
      throw httpError(409, `Stock insuficiente para "${prod.nombre}" en ${deposito ? deposito.nombre : "el depósito principal"}. Disponible: ${Math.max(0, hay)}, solicitado: ${cantidad}`);
    }
  }

  // ───────────── ABM y consultas ─────────────

  async listar(distribuidoraId) {
    await this.principal(distribuidoraId);
    const [rows] = await pool.query(
      `SELECT d.id, d.nombre, d.direccion, d.es_principal, d.activo,
              COALESCE((SELECT SUM(sd.cantidad) FROM stock_deposito sd WHERE sd.deposito_id = d.id), 0) AS unidades
       FROM depositos d WHERE d.distribuidora_id = ? ORDER BY d.es_principal DESC, d.nombre`,
      [distribuidoraId],
    );
    const [[t]] = await pool.query(`SELECT COALESCE(SUM(stock_actual), 0) AS total FROM productos WHERE distribuidora_id = ? AND deleted_at IS NULL`, [distribuidoraId]);
    const otros = rows.filter((r) => !r.es_principal).reduce((a, r) => a + Number(r.unidades), 0);
    return rows.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      direccion: r.direccion,
      es_principal: Boolean(r.es_principal),
      activo: Boolean(r.activo),
      unidades: r.es_principal ? Number(t.total) - otros : Number(r.unidades),
    }));
  }

  async guardar(distribuidoraId, id, body) {
    const d = z
      .object({
        nombre: z.string().trim().min(2, "Poné un nombre").max(80),
        direccion: z.string().trim().max(160).optional().nullable(),
        activo: z.boolean().default(true),
      })
      .parse(body);
    try {
      if (id) {
        const [[actual]] = await pool.query(`SELECT es_principal FROM depositos WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
        if (!actual) throw httpError(404, "Depósito no encontrado");
        if (actual.es_principal && !d.activo) throw httpError(400, "El depósito principal no se puede desactivar");
        if (!d.activo) {
          const [[s]] = await pool.query(`SELECT COALESCE(SUM(cantidad), 0) AS u FROM stock_deposito WHERE deposito_id = ?`, [id]);
          if (Number(s.u) > 0) throw httpError(409, "Ese depósito todavía tiene mercadería: traspasala antes de desactivarlo");
        }
        await pool.query(`UPDATE depositos SET nombre = ?, direccion = ?, activo = ? WHERE id = ? AND distribuidora_id = ?`, [
          d.nombre,
          d.direccion || null,
          d.activo ? 1 : 0,
          id,
          distribuidoraId,
        ]);
        return { id };
      }
      await this.principal(distribuidoraId);
      const [res] = await pool.query(`INSERT INTO depositos (distribuidora_id, nombre, direccion) VALUES (?, ?, ?)`, [distribuidoraId, d.nombre, d.direccion || null]);
      return { id: res.insertId };
    } catch (err) {
      if (err?.code === "ER_DUP_ENTRY") throw httpError(409, `Ya hay un depósito llamado «${d.nombre}»`);
      throw err;
    }
  }

  /** Stock de cada artículo en cada depósito. */
  async stock(distribuidoraId, { q, deposito } = {}) {
    const depositos = await this.listar(distribuidoraId);
    const where = ["p.distribuidora_id = ?", "p.deleted_at IS NULL"];
    const params = [distribuidoraId];
    if (q) {
      const like = `%${String(q).trim().slice(0, 60).replace(/[%_\\]/g, "\\$&")}%`;
      where.push("(p.nombre LIKE ? OR p.sku LIKE ?)");
      params.push(like, like);
    }
    const [prods] = await pool.query(
      `SELECT p.id, p.sku, p.nombre, p.unidad_venta, p.stock_actual FROM productos p WHERE ${where.join(" AND ")} ORDER BY p.nombre LIMIT 500`,
      params,
    );
    const [sd] = await pool.query(`SELECT deposito_id, producto_id, cantidad FROM stock_deposito WHERE distribuidora_id = ? AND cantidad <> 0`, [distribuidoraId]);
    const por = new Map();
    for (const s of sd) {
      if (!por.has(s.producto_id)) por.set(s.producto_id, {});
      por.get(s.producto_id)[s.deposito_id] = Number(s.cantidad);
    }
    const principal = depositos.find((d) => d.es_principal);
    const filas = prods.map((p) => {
      const otros = por.get(p.id) || {};
      const enOtros = Object.values(otros).reduce((a, n) => a + n, 0);
      return { id: p.id, sku: p.sku, nombre: p.nombre, unidad_venta: p.unidad_venta, total: Number(p.stock_actual), por_deposito: { ...otros, [principal.id]: Number(p.stock_actual) - enOtros } };
    });
    const dep = deposito ? Number(deposito) : null;
    return { depositos, articulos: dep ? filas.filter((f) => (f.por_deposito[dep] || 0) !== 0) : filas };
  }

  /** Pasa mercadería de un depósito a otro (el total no cambia). */
  async traspasar(distribuidoraId, userId, body) {
    const d = z
      .object({
        origen_id: z.coerce.number().int().positive(),
        destino_id: z.coerce.number().int().positive(),
        nota: z.string().trim().max(150).optional().nullable(),
        items: z.array(z.object({ producto_id: z.coerce.number().int().positive(), cantidad: z.coerce.number().int().positive() })).min(1).max(300),
      })
      .parse(body);
    if (d.origen_id === d.destino_id) throw httpError(400, "El origen y el destino son el mismo depósito");
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [deps] = await conn.query(`SELECT id, nombre, es_principal, activo FROM depositos WHERE distribuidora_id = ? AND id IN (?, ?)`, [
        distribuidoraId,
        d.origen_id,
        d.destino_id,
      ]);
      const origen = deps.find((x) => x.id === d.origen_id);
      const destino = deps.find((x) => x.id === d.destino_id);
      if (!origen || !destino) throw httpError(404, "Depósito no encontrado");
      if (!destino.activo) throw httpError(400, `${destino.nombre} está desactivado`);
      const o = origen.es_principal ? null : { id: origen.id, nombre: origen.nombre };
      const de = destino.es_principal ? null : { id: destino.id, nombre: destino.nombre };
      let unidades = 0;
      for (const it of d.items) {
        const [[p]] = await conn.query(`SELECT id, nombre, stock_actual FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`, [
          it.producto_id,
          distribuidoraId,
        ]);
        if (!p) throw httpError(404, "Artículo no encontrado");
        const hay = await this.disponible(conn, distribuidoraId, p.id, o, p.stock_actual);
        if (hay < it.cantidad) throw httpError(400, `De "${p.nombre}" hay ${Math.max(0, hay)} en ${origen.nombre}: no se pueden pasar ${it.cantidad}`);
        await this.mover(conn, distribuidoraId, p.id, o, -it.cantidad);
        await this.mover(conn, distribuidoraId, p.id, de, it.cantidad);
        unidades += it.cantidad;
      }
      const [res] = await conn.query(`INSERT INTO traspasos (distribuidora_id, origen_id, destino_id, nota, usuario_id) VALUES (?, ?, ?, ?, ?)`, [
        distribuidoraId,
        origen.id,
        destino.id,
        d.nota || null,
        userId,
      ]);
      for (const it of d.items) {
        await conn.query(`INSERT INTO traspaso_items (traspaso_id, producto_id, cantidad) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE cantidad = cantidad + VALUES(cantidad)`, [
          res.insertId,
          it.producto_id,
          it.cantidad,
        ]);
      }
      await conn.commit();
      return { id: res.insertId, origen: origen.nombre, destino: destino.nombre, articulos: d.items.length, unidades };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async traspasos(distribuidoraId) {
    const [rows] = await pool.query(
      `SELECT t.id, t.created_at, t.nota, o.nombre AS origen, d.nombre AS destino, u.full_name AS usuario,
              (SELECT COUNT(*) FROM traspaso_items ti WHERE ti.traspaso_id = t.id) AS articulos,
              (SELECT COALESCE(SUM(ti.cantidad), 0) FROM traspaso_items ti WHERE ti.traspaso_id = t.id) AS unidades
       FROM traspasos t
       JOIN depositos o ON o.id = t.origen_id
       JOIN depositos d ON d.id = t.destino_id
       LEFT JOIN users u ON u.id = t.usuario_id
       WHERE t.distribuidora_id = ? ORDER BY t.created_at DESC LIMIT 50`,
      [distribuidoraId],
    );
    return rows.map((r) => ({ ...r, articulos: Number(r.articulos), unidades: Number(r.unidades) }));
  }
}

module.exports = new DepositosService();
