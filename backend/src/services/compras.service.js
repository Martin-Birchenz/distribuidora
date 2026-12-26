const { z } = require("zod");
const { hoyAR } = require("../utils/fechas");
const pool = require("../config/db");
const deposito = require("./deposito.service");
const depositos = require("./depositos.service");
const { moverCuenta } = require("./proveedores.service");
const { fechaValida } = require("../utils/paginacion");
const precios = require("./precios.service");

/**
 * Compras a proveedores.
 * - PEDIDA: orden de compra (todavía no llegó; no toca stock ni deuda).
 * - RECIBIDA: la mercadería entró. Suma stock (con su movimiento), puede actualizar el
 *   costo de reposición y, si es a cuenta corriente, suma la deuda con el proveedor.
 * - ANULADA: revierte stock y deuda si estaba recibida.
 */

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

const itemSchema = z.object({
  producto_id: z.coerce.number().int().positive(),
  cantidad: z.coerce.number().int().positive("La cantidad tiene que ser mayor a 0").max(1000000),
  costo_unitario: z.coerce.number().min(0).max(999999999),
  // Vencimiento y lote de lo que entra (migración 008; opcionales)
  vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de vencimiento inválida").optional().nullable(),
  lote: z.string().trim().max(40).optional().nullable(),
});

const compraSchema = z.object({
  proveedor_id: z.coerce.number().int().positive("Elegí el proveedor"),
  estado: z.enum(["PEDIDA", "RECIBIDA"]).default("RECIBIDA"),
  tipo_comprobante: z.enum(["FACTURA_A", "FACTURA_B", "FACTURA_C", "REMITO", "OTRO"]).optional().nullable(),
  numero_comprobante: z.string().trim().max(40).optional().nullable(),
  fecha: z.string().optional().nullable(),
  fecha_vencimiento: z.string().optional().nullable(),
  condicion: z.enum(["CONTADO", "CUENTA_CORRIENTE"]).default("CUENTA_CORRIENTE"),
  iva: z.coerce.number().min(0).max(999999999).default(0),
  otros_impuestos: z.coerce.number().min(0).max(999999999).default(0),
  notas: z.string().trim().max(500).optional().nullable(),
  actualizar_costos: z.boolean().default(true),
  items: z.array(itemSchema).min(1, "La compra no tiene artículos").max(500),
  // A qué depósito entra (migración 011; vacío = principal)
  deposito_id: z.coerce.number().int().positive().optional().nullable(),
});

const recepcionSchema = z.object({
  items: z
    .array(
      z.object({
        producto_id: z.coerce.number().int().positive(),
        cantidad_recibida: z.coerce.number().int().min(0),
        vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de vencimiento inválida").optional().nullable(),
        lote: z.string().trim().max(40).optional().nullable(),
      }),
    )
    .optional(),
  tipo_comprobante: compraSchema.shape.tipo_comprobante,
  numero_comprobante: compraSchema.shape.numero_comprobante,
  fecha_vencimiento: compraSchema.shape.fecha_vencimiento,
  iva: z.coerce.number().min(0).optional(),
  otros_impuestos: z.coerce.number().min(0).optional(),
  actualizar_costos: z.boolean().default(true),
});

async function siguienteNumero(conn, distribuidoraId) {
  await conn.query(`SELECT id FROM distribuidoras WHERE id = ? FOR UPDATE`, [distribuidoraId]);
  const [[r]] = await conn.query(
    `SELECT COALESCE(MAX(CAST(SUBSTRING(numero, 3) AS UNSIGNED)), 0) AS ultimo FROM compras WHERE distribuidora_id = ?`,
    [distribuidoraId],
  );
  return `C-${String(Number(r?.ultimo || 0) + 1).padStart(6, "0")}`;
}

async function moverStock(conn, { distribuidoraId, productoId, cantidad, tipo, compraId, userId }) {
  const [[p]] = await conn.query(`SELECT stock_actual FROM productos WHERE id = ? AND distribuidora_id = ? FOR UPDATE`, [productoId, distribuidoraId]);
  if (!p) throw httpError(404, "Artículo no encontrado");
  const anterior = Number(p.stock_actual);
  const posterior = anterior + cantidad;
  await conn.query(`UPDATE productos SET stock_actual = ? WHERE id = ? AND distribuidora_id = ?`, [posterior, productoId, distribuidoraId]);
  await conn.query(
    `INSERT INTO stock_movimientos (distribuidora_id, producto_id, tipo, cantidad, stock_anterior, stock_posterior, referencia_tipo, referencia_id, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, 'compra', ?, ?)`,
    [distribuidoraId, productoId, tipo, cantidad, anterior, posterior, compraId, userId || null],
  );
}

class ComprasService {
  async listar(distribuidoraId, { estado = "", proveedor_id = "", q = "" } = {}) {
    let where = "WHERE c.distribuidora_id = ?";
    const params = [distribuidoraId];
    if (["PEDIDA", "RECIBIDA", "ANULADA"].includes(estado)) {
      where += " AND c.estado = ?";
      params.push(estado);
    }
    if (proveedor_id) {
      where += " AND c.proveedor_id = ?";
      params.push(Number(proveedor_id));
    }
    if (q) {
      where += " AND (c.numero LIKE ? OR c.numero_comprobante LIKE ? OR p.razon_social LIKE ? OR p.nombre_fantasia LIKE ?)";
      const like = `%${String(q).trim().slice(0, 60)}%`;
      params.push(like, like, like, like);
    }
    const [rows] = await pool.query(
      `SELECT c.*, COALESCE(p.nombre_fantasia, p.razon_social) AS proveedor,
              (SELECT COUNT(*) FROM compra_items i WHERE i.compra_id = c.id) AS renglones
       FROM compras c JOIN proveedores p ON p.id = c.proveedor_id
       ${where} ORDER BY c.created_at DESC, c.id DESC LIMIT 300`,
      params,
    );
    return rows.map((r) => ({ ...r, subtotal: Number(r.subtotal), iva: Number(r.iva), total: Number(r.total), renglones: Number(r.renglones) }));
  }

  async obtener(distribuidoraId, id) {
    const [[c]] = await pool.query(
      `SELECT c.*, COALESCE(p.nombre_fantasia, p.razon_social) AS proveedor, p.telefono AS proveedor_telefono, p.cuit AS proveedor_cuit
       FROM compras c JOIN proveedores p ON p.id = c.proveedor_id
       WHERE c.id = ? AND c.distribuidora_id = ?`,
      [id, distribuidoraId],
    );
    if (!c) throw httpError(404, "Compra no encontrada");
    const [items] = await pool.query(
      `SELECT i.*, pr.sku, pr.unidad_venta, pr.stock_actual FROM compra_items i JOIN productos pr ON pr.id = i.producto_id
       WHERE i.compra_id = ? ORDER BY i.id`,
      [id],
    );
    return {
      ...c,
      subtotal: Number(c.subtotal),
      iva: Number(c.iva),
      otros_impuestos: Number(c.otros_impuestos),
      total: Number(c.total),
      items: items.map((i) => ({ ...i, costo_unitario: Number(i.costo_unitario), subtotal: Number(i.subtotal) })),
    };
  }

  /**
   * Costo sugerido de cada artículo para este proveedor: el de su lista (neto, por la
   * unidad propia) si está vinculado; si no, el costo de reposición actual.
   */
  async costosSugeridos(distribuidoraId, proveedorId, productoIds) {
    if (!productoIds.length) return {};
    const [rows] = await pool.query(
      `SELECT pr.id, pr.costo_reposicion, l.costo AS costo_lista, l.iva_incluido_pct, pp.factor
       FROM productos pr
       LEFT JOIN producto_proveedor pp ON pp.producto_id = pr.id AND pp.proveedor_id = ?
       LEFT JOIN proveedor_lista_precios l ON l.id = pp.lista_item_id
       WHERE pr.distribuidora_id = ? AND pr.id IN (?)`,
      [proveedorId, distribuidoraId, productoIds],
    );
    return Object.fromEntries(
      rows.map((r) => [
        r.id,
        r.costo_lista !== null
          ? r2((Number(r.costo_lista) * Number(r.factor || 1)) / (1 + Number(r.iva_incluido_pct || 0) / 100))
          : Number(r.costo_reposicion || 0),
      ]),
    );
  }

  async crear(distribuidoraId, userId, body) {
    const data = compraSchema.parse(body);
    const items = Object.values(
      data.items.reduce((acc, it) => {
        const prev = acc[it.producto_id];
        acc[it.producto_id] = prev ? { ...prev, cantidad: prev.cantidad + it.cantidad } : { ...it };
        return acc;
      }, {}),
    );
    const conn = await pool.getConnection();
    let compraId;
    try {
      await conn.beginTransaction();
      const [[prov]] = await conn.query(`SELECT id, plazo_pago_dias FROM proveedores WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [
        data.proveedor_id,
        distribuidoraId,
      ]);
      if (!prov) throw httpError(404, "Proveedor no encontrado");
      const [prods] = await conn.query(`SELECT id, nombre FROM productos WHERE distribuidora_id = ? AND id IN (?) AND deleted_at IS NULL`, [
        distribuidoraId,
        items.map((i) => i.producto_id),
      ]);
      const nombres = new Map(prods.map((p) => [p.id, p.nombre]));
      const faltan = items.filter((i) => !nombres.has(i.producto_id));
      if (faltan.length) throw httpError(400, "Hay artículos que no existen o fueron dados de baja");

      const subtotal = r2(items.reduce((a, i) => a + i.cantidad * i.costo_unitario, 0));
      const total = r2(subtotal + data.iva + data.otros_impuestos);
      const fecha = fechaValida(data.fecha) || hoyAR();
      let vencimiento = fechaValida(data.fecha_vencimiento);
      if (!vencimiento && data.condicion === "CUENTA_CORRIENTE" && Number(prov.plazo_pago_dias) > 0) {
        vencimiento = new Date(Date.parse(`${fecha}T12:00:00Z`) + Number(prov.plazo_pago_dias) * 86400000).toISOString().slice(0, 10);
      }
      const numero = await siguienteNumero(conn, distribuidoraId);
      const [res] = await conn.query(
        `INSERT INTO compras (distribuidora_id, proveedor_id, numero, estado, tipo_comprobante, numero_comprobante, fecha,
                              fecha_vencimiento, condicion, subtotal, iva, otros_impuestos, total, notas, registrado_por)
         VALUES (?, ?, ?, 'PEDIDA', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          distribuidoraId,
          data.proveedor_id,
          numero,
          data.tipo_comprobante || null,
          data.numero_comprobante || null,
          fecha,
          vencimiento,
          data.condicion,
          subtotal,
          r2(data.iva),
          r2(data.otros_impuestos),
          total,
          data.notas || null,
          userId || null,
        ],
      );
      compraId = res.insertId;
      if (data.deposito_id && (await depositos.habilitado())) {
        const dep = await depositos.resolver(conn, distribuidoraId, data.deposito_id);
        if (dep) await conn.query(`UPDATE compras SET deposito_id = ? WHERE id = ?`, [dep.id, compraId]);
      }
      for (const it of items) {
        await conn.query(
          `INSERT INTO compra_items (compra_id, producto_id, descripcion, cantidad, costo_unitario, subtotal)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [compraId, it.producto_id, nombres.get(it.producto_id).slice(0, 255), it.cantidad, r2(it.costo_unitario), r2(it.cantidad * it.costo_unitario)],
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    // Si llegó con la mercadería, se recibe completa en el mismo paso
    if (data.estado === "RECIBIDA") {
      return this.recibir(distribuidoraId, userId, compraId, {
        actualizar_costos: data.actualizar_costos,
        items: data.items.map((i) => ({ producto_id: i.producto_id, cantidad_recibida: i.cantidad, vencimiento: i.vencimiento, lote: i.lote })),
      });
    }
    return this.obtener(distribuidoraId, compraId);
  }

  /** Recepción: suma stock de lo recibido, actualiza costos y genera la deuda. */
  async recibir(distribuidoraId, userId, id, body = {}) {
    const data = recepcionSchema.parse(body);
    const compra = await this.obtener(distribuidoraId, id);
    if (compra.estado !== "PEDIDA") throw httpError(400, `La compra ${compra.numero} ya está ${compra.estado.toLowerCase()}`);
    const recibidas = new Map((data.items || []).map((i) => [i.producto_id, i.cantidad_recibida]));
    const vencimientos = (data.items || []).filter((i) => i.vencimiento);
    if (vencimientos.length && !(await deposito.habilitado())) {
      throw httpError(503, "Para guardar vencimientos hay que aplicar la migración 008. Podés recibir sin cargar vencimientos.");
    }

    const conn = await pool.getConnection();
    let cambiosCosto = [];
    try {
      await conn.beginTransaction();
      const depositoCompra = await depositos.resolver(conn, distribuidoraId, compra.deposito_id);
      let subtotal = 0;
      for (const it of compra.items) {
        const cant = recibidas.has(it.producto_id) ? recibidas.get(it.producto_id) : it.cantidad;
        await conn.query(`UPDATE compra_items SET cantidad_recibida = ?, subtotal = ? WHERE id = ?`, [cant, r2(cant * it.costo_unitario), it.id]);
        subtotal += cant * it.costo_unitario;
        if (cant > 0) {
          await moverStock(conn, { distribuidoraId, productoId: it.producto_id, cantidad: cant, tipo: "COMPRA", compraId: id, userId });
          await depositos.mover(conn, distribuidoraId, it.producto_id, depositoCompra, cant);
          if (data.actualizar_costos && it.costo_unitario > 0) {
            cambiosCosto.push({ producto_id: it.producto_id, campo: "costo_reposicion", nuevo: it.costo_unitario });
          }
        }
      }
      if (vencimientos.length) {
        await deposito.guardarLotesCompra(conn, {
          distribuidoraId,
          compraId: id,
          userId,
          items: vencimientos.map((v) => ({ ...v, cantidad: v.cantidad_recibida })),
        });
      }
      subtotal = r2(subtotal);
      const iva = data.iva !== undefined ? r2(data.iva) : compra.iva;
      const otros = data.otros_impuestos !== undefined ? r2(data.otros_impuestos) : compra.otros_impuestos;
      const total = r2(subtotal + iva + otros);
      if (total <= 0) throw httpError(400, "No se recibió nada: si no llegó la mercadería, anulá la orden");
      await conn.query(
        `UPDATE compras SET estado = 'RECIBIDA', recibida_en = NOW(), subtotal = ?, iva = ?, otros_impuestos = ?, total = ?,
                tipo_comprobante = COALESCE(?, tipo_comprobante), numero_comprobante = COALESCE(?, numero_comprobante),
                fecha_vencimiento = COALESCE(?, fecha_vencimiento)
         WHERE id = ? AND distribuidora_id = ?`,
        [subtotal, iva, otros, total, data.tipo_comprobante || null, data.numero_comprobante || null, fechaValida(data.fecha_vencimiento), id, distribuidoraId],
      );
      // Deuda con el proveedor (de contado: compra y pago, para que quede el registro)
      await moverCuenta(conn, { distribuidoraId, proveedorId: compra.proveedor_id, tipo: "COMPRA", monto: total, compraId: id, userId, observaciones: `Compra ${compra.numero}` });
      if (compra.condicion === "CONTADO") {
        await moverCuenta(conn, {
          distribuidoraId,
          proveedorId: compra.proveedor_id,
          tipo: "PAGO",
          monto: total,
          compraId: id,
          userId,
          metodo: "EFECTIVO",
          observaciones: `Pago de contado de ${compra.numero}`,
        });
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    let lote = null;
    if (cambiosCosto.length) {
      try {
        lote = (await precios.aplicarCambios(distribuidoraId, userId, `Costos de la compra ${compra.numero}`, cambiosCosto)).lote;
      } catch (err) {
        if (err.statusCode !== 400) throw err;
      }
    }
    return { ...(await this.obtener(distribuidoraId, id)), lote_costos: lote };
  }

  async anular(distribuidoraId, userId, id) {
    const compra = await this.obtener(distribuidoraId, id);
    if (compra.estado === "ANULADA") throw httpError(400, "La compra ya está anulada");
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const depositoCompra = await depositos.resolver(conn, distribuidoraId, compra.deposito_id);
      if (compra.estado === "RECIBIDA") {
        for (const it of compra.items) {
          if (it.cantidad_recibida <= 0) continue;
          const [[p]] = await conn.query(`SELECT stock_actual, nombre FROM productos WHERE id = ? FOR UPDATE`, [it.producto_id]);
          if (Number(p.stock_actual) < it.cantidad_recibida) {
            throw httpError(
              400,
              `No se puede anular: de "${p.nombre}" quedan ${p.stock_actual} y la compra sumó ${it.cantidad_recibida}. Hacé un ajuste de stock o una nota de crédito.`,
            );
          }
          if (depositoCompra) {
            await depositos.exigir(conn, distribuidoraId, { id: it.producto_id, nombre: p.nombre, stock_actual: p.stock_actual }, depositoCompra, it.cantidad_recibida);
          }
          await moverStock(conn, { distribuidoraId, productoId: it.producto_id, cantidad: -it.cantidad_recibida, tipo: "ANULACION_COMPRA", compraId: id, userId });
          await depositos.mover(conn, distribuidoraId, it.producto_id, depositoCompra, -it.cantidad_recibida);
        }
        const neto = compra.condicion === "CONTADO" ? 0 : compra.total;
        if (neto > 0) {
          await moverCuenta(conn, {
            distribuidoraId,
            proveedorId: compra.proveedor_id,
            tipo: "NOTA_CREDITO",
            monto: neto,
            compraId: id,
            userId,
            observaciones: `Anulación de ${compra.numero}`,
          });
        }
      }
      await conn.query(`UPDATE compras SET estado = 'ANULADA' WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return this.obtener(distribuidoraId, id);
  }
}

module.exports = new ComprasService();
