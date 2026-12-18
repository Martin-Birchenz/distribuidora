const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");
const { variantes, limpiar } = require("../utils/barras");
const { codigosExtraSchema } = require("../schemas/catalogo.schema");

/**
 * Códigos de barras de los artículos. El principal está en productos.codigo_barras
 * (migración 009); los extra (caja, bulto, display) en producto_codigos (migración 013),
 * cada uno con las unidades de venta que suma al escanearlo.
 */

const listaSchema = codigosExtraSchema;

function error(mensaje, status = 400, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

const faltaMigracion = () =>
  error("Para guardar varios códigos por artículo hay que aplicar la migración 013", 503, { codigo: "FALTA_MIGRACION" });

class CodigosService {
  habilitado() {
    return existenTablas(["producto_codigos"]);
  }

  /** Agrega `codigos` (los extra) a cada artículo de la lista. */
  async adjuntar(distribuidoraId, productos, db = pool) {
    if (!productos.length) return productos;
    if (!(await this.habilitado())) {
      for (const p of productos) p.codigos = [];
      return productos;
    }
    const ids = productos.map((p) => p.id);
    const [rows] = await db.query(
      `SELECT producto_id, codigo, cantidad, descripcion FROM producto_codigos
       WHERE distribuidora_id = ? AND producto_id IN (?) ORDER BY cantidad, id`,
      [distribuidoraId, ids],
    );
    const por = new Map();
    for (const r of rows) {
      if (!por.has(r.producto_id)) por.set(r.producto_id, []);
      por.get(r.producto_id).push({ codigo: r.codigo, cantidad: Number(r.cantidad), descripcion: r.descripcion || null });
    }
    for (const p of productos) p.codigos = por.get(p.id) || [];
    return productos;
  }

  /** Nombre del otro artículo que ya usa alguno de estos códigos (principal o extra), o null. */
  async enUso(db, distribuidoraId, codigos, productoId) {
    const todos = [...new Set(codigos.flatMap(variantes))];
    if (!todos.length) return null;
    const [[principal]] = await db.query(
      `SELECT nombre, codigo_barras AS codigo FROM productos
       WHERE distribuidora_id = ? AND codigo_barras IN (?) AND id <> ? AND deleted_at IS NULL LIMIT 1`,
      [distribuidoraId, todos, productoId || 0],
    );
    if (principal) return principal;
    if (!(await this.habilitado())) return null;
    const [[extra]] = await db.query(
      `SELECT p.nombre, pc.codigo FROM producto_codigos pc
       JOIN productos p ON p.id = pc.producto_id AND p.deleted_at IS NULL
       WHERE pc.distribuidora_id = ? AND pc.codigo IN (?) AND pc.producto_id <> ? LIMIT 1`,
      [distribuidoraId, todos, productoId || 0],
    );
    return extra || null;
  }

  /** Reemplaza los códigos extra del artículo por la lista que llega. */
  async guardar(distribuidoraId, productoId, lista, principal) {
    if (!(await this.habilitado())) throw faltaMigracion();
    const items = listaSchema.parse(lista || []).map((i) => ({ ...i, codigo: limpiar(i.codigo) }));
    const vistos = new Set();
    for (const i of items) {
      if (vistos.has(i.codigo)) throw error(`El código ${i.codigo} está repetido`);
      vistos.add(i.codigo);
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[prod]] = await conn.query(
        `SELECT id, codigo_barras FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`,
        [productoId, distribuidoraId],
      );
      if (!prod) throw error("Producto no encontrado", 404);
      const propio = principal !== undefined ? limpiar(principal) : limpiar(prod.codigo_barras);
      const choca = items.find((i) => propio && variantes(i.codigo).includes(propio));
      if (choca) throw error(`El código ${choca.codigo} ya es el código principal de este artículo`);
      const otro = await this.enUso(conn, distribuidoraId, items.map((i) => i.codigo), productoId);
      if (otro) throw error(`El código ${otro.codigo} ya es de «${otro.nombre}»`, 409);
      await conn.query(`DELETE FROM producto_codigos WHERE distribuidora_id = ? AND producto_id = ?`, [distribuidoraId, productoId]);
      for (const i of items) {
        await conn.query(
          `INSERT INTO producto_codigos (distribuidora_id, producto_id, codigo, cantidad, descripcion) VALUES (?, ?, ?, ?, ?)`,
          [distribuidoraId, productoId, i.codigo, i.cantidad, i.descripcion || null],
        );
      }
      await conn.commit();
      return items;
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  /** Busca el artículo de un código leído. Devuelve { producto, cantidad, descripcion } o null. */
  async buscar(distribuidoraId, codigo) {
    const v = variantes(codigo);
    if (!v.length) return null;
    const campos = `p.id, p.sku, p.nombre, p.marca, p.unidad_venta, p.stock_actual, p.costo_reposicion,
                    p.precio_minorista, p.precio_mayorista, p.precio_especial, p.codigo_barras, p.is_active`;
    if (!(await existenTablas(["gastos"]))) return null;
    const [[prod]] = await pool.query(
      `SELECT ${campos} FROM productos p
       WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL AND (p.codigo_barras IN (?) OR p.sku = ?) LIMIT 1`,
      [distribuidoraId, v, limpiar(codigo)],
    );
    if (prod) return { producto: prod, cantidad: 1, descripcion: null };
    if (!(await this.habilitado())) return null;
    const [[extra]] = await pool.query(
      `SELECT ${campos}, pc.cantidad AS cantidad_codigo, pc.descripcion AS descripcion_codigo
       FROM producto_codigos pc JOIN productos p ON p.id = pc.producto_id AND p.deleted_at IS NULL
       WHERE pc.distribuidora_id = ? AND pc.codigo IN (?) LIMIT 1`,
      [distribuidoraId, v],
    );
    if (!extra) return null;
    const { cantidad_codigo, descripcion_codigo, ...producto } = extra;
    return { producto, cantidad: Number(cantidad_codigo), descripcion: descripcion_codigo || null };
  }
}

module.exports = new CodigosService();
module.exports.listaSchema = listaSchema;
