const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");

/**
 * Papelera (migración 020): eliminar artículos, comercios y proveedores sin perder nada, y
 * poder restaurar también gastos y promociones borrados. Solo Administración.
 */

const ACTIVOS = "('PENDIENTE_APROBACION','CONFIRMADO','EN_PREPARACION','DESPACHADO')";
const ETIQUETA = { PRODUCTO: "Artículo", COMERCIO: "Comercio", PROVEEDOR: "Proveedor", GASTO: "Gasto", PROMOCION: "Promoción" };

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const pesos = (n) => `$${Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

class PapeleraService {
  habilitada() {
    return existenTablas(["papelera"]);
  }

  async _exigir() {
    if (!(await this.habilitada())) throw error(503, "Para eliminar y poder restaurar hay que aplicar la migración 020", { codigo: "FALTA_MIGRACION" });
  }

  /**
   * Eliminar un artículo, comercio o proveedor: queda en la papelera. No se elimina lo que
   * todavía está en uso (stock, saldo, pedidos o compras abiertas): primero hay que cerrarlo.
   */
  async eliminar(distribuidoraId, userId, tipo, id) {
    await this._exigir();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      let nombre;
      if (tipo === "PRODUCTO") {
        const [[p]] = await conn.query(`SELECT id, nombre, sku, stock_actual FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`, [
          id,
          distribuidoraId,
        ]);
        if (!p) throw error(404, "Artículo no encontrado");
        if (Number(p.stock_actual) !== 0) throw error(409, `«${p.nombre}» tiene ${p.stock_actual} en stock. Ajustá el stock a 0 o desactivalo en lugar de eliminarlo.`);
        const [[o]] = await conn.query(
          `SELECT COUNT(DISTINCT pe.id) AS n FROM pedido_items pi JOIN pedidos pe ON pe.id = pi.pedido_id
           WHERE pi.producto_id = ? AND pe.distribuidora_id = ? AND pe.deleted_at IS NULL AND pe.estado IN ${ACTIVOS}`,
          [id, distribuidoraId],
        );
        if (Number(o.n)) throw error(409, `«${p.nombre}» está en ${plural(Number(o.n), "pedido sin entregar", "pedidos sin entregar")}. Eliminalo cuando se entreguen.`);
        nombre = `${p.nombre} (${p.sku})`;
        await conn.query(`UPDATE productos SET deleted_at = NOW() WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
      } else if (tipo === "COMERCIO") {
        const [[c]] = await conn.query(
          `SELECT id, nombre_fantasia, current_balance FROM clientes_comercios WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`,
          [id, distribuidoraId],
        );
        if (!c) throw error(404, "Comercio no encontrado");
        if (Math.abs(Number(c.current_balance)) >= 0.01) {
          throw error(409, `«${c.nombre_fantasia}» tiene saldo de ${pesos(c.current_balance)} en su cuenta. Saldala antes de eliminarlo, o desactivalo.`);
        }
        const [[o]] = await conn.query(`SELECT COUNT(*) AS n FROM pedidos WHERE cliente_comercio_id = ? AND distribuidora_id = ? AND deleted_at IS NULL AND estado IN ${ACTIVOS}`, [
          id,
          distribuidoraId,
        ]);
        if (Number(o.n)) throw error(409, `«${c.nombre_fantasia}» tiene ${plural(Number(o.n), "pedido sin entregar", "pedidos sin entregar")}.`);
        nombre = c.nombre_fantasia;
        await conn.query(`UPDATE clientes_comercios SET deleted_at = NOW() WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
      } else if (tipo === "PROVEEDOR") {
        if (!(await existenTablas(["proveedores", "compras"]))) throw error(503, "Falta la migración 004 (proveedores)", { codigo: "FALTA_MIGRACION" });
        const [[p]] = await conn.query(
          `SELECT id, COALESCE(nombre_fantasia, razon_social) AS nombre, saldo FROM proveedores WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`,
          [id, distribuidoraId],
        );
        if (!p) throw error(404, "Proveedor no encontrado");
        if (Math.abs(Number(p.saldo)) >= 0.01) throw error(409, `A «${p.nombre}» le debés ${pesos(p.saldo)}. Saldá la cuenta antes de eliminarlo, o desactivalo.`);
        const [[o]] = await conn.query(`SELECT COUNT(*) AS n FROM compras WHERE proveedor_id = ? AND distribuidora_id = ? AND estado = 'PEDIDA'`, [id, distribuidoraId]);
        if (Number(o.n)) throw error(409, `«${p.nombre}» tiene ${plural(Number(o.n), "orden de compra sin recibir", "órdenes de compra sin recibir")}.`);
        nombre = p.nombre;
        await conn.query(`UPDATE proveedores SET deleted_at = NOW() WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
      } else {
        throw error(400, "Eso no se puede eliminar desde acá");
      }
      const [ins] = await conn.query(`INSERT INTO papelera (distribuidora_id, tipo, ref_id, nombre, borrado_por) VALUES (?, ?, ?, ?, ?)`, [
        distribuidoraId,
        tipo,
        id,
        String(nombre).slice(0, 160),
        userId || null,
      ]);
      await conn.commit();
      return { tipo, id, nombre, papelera_id: ins.insertId };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  /** Copia de un gasto o promoción que se borra de su tabla (solo si la migración está). */
  async guardarCopia(db, distribuidoraId, userId, tipo, nombre, datos) {
    if (!(await this.habilitada())) return;
    await db.query(`INSERT INTO papelera (distribuidora_id, tipo, ref_id, nombre, datos, borrado_por) VALUES (?, ?, ?, ?, ?, ?)`, [
      distribuidoraId,
      tipo,
      datos.id || null,
      String(nombre).slice(0, 160),
      JSON.stringify(datos),
      userId || null,
    ]);
  }

  async listar(distribuidoraId) {
    await this._exigir();
    const [rows] = await pool.query(
      `SELECT p.id, p.tipo, p.ref_id, p.nombre, p.borrado_at, u.full_name AS borrado_por_nombre
       FROM papelera p LEFT JOIN users u ON u.id = p.borrado_por
       WHERE p.distribuidora_id = ? AND p.restaurado_at IS NULL
       ORDER BY p.borrado_at DESC, p.id DESC LIMIT 300`,
      [distribuidoraId],
    );
    return rows.map((r) => ({ ...r, tipo_texto: ETIQUETA[r.tipo] }));
  }

  async restaurar(distribuidoraId, userId, papeleraId) {
    await this._exigir();
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[p]] = await conn.query(`SELECT * FROM papelera WHERE id = ? AND distribuidora_id = ? AND restaurado_at IS NULL FOR UPDATE`, [papeleraId, distribuidoraId]);
      if (!p) throw error(404, "Eso ya no está en la papelera");
      const datos = typeof p.datos === "string" ? JSON.parse(p.datos) : p.datos;
      let nuevoId = p.ref_id;
      if (p.tipo === "PRODUCTO") {
        const [[yo]] = await conn.query(`SELECT sku FROM productos WHERE id = ? AND distribuidora_id = ?`, [p.ref_id, distribuidoraId]);
        if (!yo) throw error(404, "El artículo ya no existe");
        const [[otro]] = await conn.query(`SELECT nombre FROM productos WHERE distribuidora_id = ? AND sku = ? AND id <> ? AND deleted_at IS NULL`, [
          distribuidoraId,
          yo.sku,
          p.ref_id,
        ]);
        if (otro) throw error(409, `Ya hay otro artículo con el SKU ${yo.sku} («${otro.nombre}»). Cambiale el SKU a ese antes de restaurar.`);
        await conn.query(`UPDATE productos SET deleted_at = NULL WHERE id = ? AND distribuidora_id = ?`, [p.ref_id, distribuidoraId]);
      } else if (p.tipo === "COMERCIO") {
        await conn.query(`UPDATE clientes_comercios SET deleted_at = NULL WHERE id = ? AND distribuidora_id = ?`, [p.ref_id, distribuidoraId]);
      } else if (p.tipo === "PROVEEDOR") {
        await conn.query(`UPDATE proveedores SET deleted_at = NULL WHERE id = ? AND distribuidora_id = ?`, [p.ref_id, distribuidoraId]);
      } else if (p.tipo === "GASTO") {
        // Un gasto en efectivo vuelve a la caja donde estaba: si esa caja ya se cerró, no
        if (datos.medio_pago === "EFECTIVO") {
          const [[caja]] = await conn.query(
            `SELECT abierta_at FROM caja_sesiones WHERE distribuidora_id = ? AND estado = 'ABIERTA' ORDER BY abierta_at DESC LIMIT 1`,
            [distribuidoraId],
          );
          if (!caja || new Date(datos.created_at) < new Date(caja.abierta_at)) {
            throw error(409, "Ese gasto en efectivo era de una caja que ya se cerró: cargalo de nuevo como gasto de hoy si corresponde.");
          }
        }
        const [res] = await conn.query(
          `INSERT INTO gastos (distribuidora_id, fecha, categoria, descripcion, monto, medio_pago, camion, comprobante, usuario_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            distribuidoraId,
            String(datos.fecha).slice(0, 10),
            datos.categoria,
            datos.descripcion || null,
            datos.monto,
            datos.medio_pago,
            datos.camion || null,
            datos.comprobante || null,
            datos.usuario_id || null,
            new Date(datos.created_at),
          ],
        );
        nuevoId = res.insertId;
      } else if (p.tipo === "PROMOCION") {
        const campos = ["nombre", "tipo", "alcance", "producto_id", "categoria_id", "marca", "listas", "porcentaje", "cantidad_minima", "lleva", "paga", "desde", "hasta", "creada_por"];
        const valores = campos.map((c) => (["desde", "hasta"].includes(c) && datos[c] ? String(datos[c]).slice(0, 10) : datos[c] ?? null));
        // Vuelve pausada, para revisarla antes de que se aplique en los pedidos
        const [res] = await conn.query(
          `INSERT INTO promociones (distribuidora_id, ${campos.join(", ")}, activa) VALUES (?, ${campos.map(() => "?").join(", ")}, 0)`,
          [distribuidoraId, ...valores],
        );
        nuevoId = res.insertId;
      }
      await conn.query(`UPDATE papelera SET restaurado_at = NOW(), restaurado_por = ? WHERE id = ?`, [userId || null, papeleraId]);
      await conn.commit();
      return { tipo: p.tipo, tipo_texto: ETIQUETA[p.tipo], nombre: p.nombre, id: nuevoId };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }
}

module.exports = new PapeleraService();
