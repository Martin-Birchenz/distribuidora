const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");
const { patronLike } = require("../utils/paginacion");
const { precioRenglon } = require("../utils/promos");

/**
 * Presupuestos (migración 016): cotización con validez, que se manda en PDF o por WhatsApp
 * y se pasa a pedido en un toque respetando los precios cotizados mientras esté vigente.
 */

const COL = { MINORISTA: "precio_minorista", MAYORISTA: "precio_mayorista", ESPECIAL: "precio_especial" };
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const masDias = (fecha, n) => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const fechaISO = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const numero = (n) => `PR-${String(n).padStart(6, "0")}`;
const esAdmin = (rol) => rol === "ADMIN" || rol === "SUPERADMIN";

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

const itemsSchema = z
  .array(
    z.object({
      producto_id: z.coerce.number().int().positive(),
      cantidad: z.coerce.number().int().positive("La cantidad tiene que ser al menos 1").max(100000),
      descuento_pct: z.coerce.number().min(0).max(50, "El descuento no puede pasar del 50%").default(0),
    }),
  )
  .min(1, "Agregá al menos un artículo")
  .max(300);

const presupuestoSchema = z
  .object({
    cliente_comercio_id: z.coerce.number().int().positive().nullable().optional(),
    cliente_nombre: z.string().trim().max(150).nullable().optional(),
    cliente_telefono: z.string().trim().max(40).nullable().optional(),
    referencia: z.string().trim().max(120).nullable().optional(),
    lista_precio: z.enum(["MINORISTA", "MAYORISTA", "ESPECIAL"]).default("MAYORISTA"),
    validez_dias: z.coerce.number().int().min(1).max(90).default(7),
    observaciones: z.string().trim().max(500).nullable().optional(),
    items: itemsSchema,
  })
  .refine((d) => d.cliente_comercio_id || (d.cliente_nombre && d.cliente_nombre.length >= 2), {
    message: "Elegí un comercio o escribí el nombre del cliente",
    path: ["cliente_nombre"],
  });

/** Estado para mostrar: un presupuesto abierto puede estar por vencer o vencido. */
function estadoVista(p, hoy = hoyAR()) {
  if (p.estado !== "ABIERTO") return p.estado;
  const vence = fechaISO(p.vence_el);
  if (vence < hoy) return "VENCIDO";
  if (vence <= masDias(hoy, 2)) return "POR_VENCER";
  return "ABIERTO";
}

class PresupuestosService {
  habilitado() {
    return existenTablas(["presupuestos", "presupuesto_items"]);
  }

  async _exigir() {
    if (!(await this.habilitado())) throw error(503, "Para usar presupuestos hay que aplicar la migración 016", { codigo: "FALTA_MIGRACION" });
  }

  /**
   * Precio de cada renglón con la lista, las promociones del día y la bonificación del comercio,
   * más el descuento manual. El preventista cotiza siempre con la lista del comercio.
   */
  async calcular(distribuidoraId, permisos, body, db = pool) {
    // permisos: { rol, elegir_lista, descuento_max } (o solo el rol, con los de fábrica)
    const perm = typeof permisos === "string" ? { rol: permisos } : permisos || {};
    const puedeElegirLista = esAdmin(perm.rol) || Boolean(perm.elegir_lista);
    const descuentoMax = esAdmin(perm.rol) ? 50 : Number(perm.descuento_max ?? 0);
    const data = z
      .object({
        cliente_comercio_id: z.coerce.number().int().positive().nullable().optional(),
        lista_precio: z.enum(["MINORISTA", "MAYORISTA", "ESPECIAL"]).default("MAYORISTA"),
        items: itemsSchema,
      })
      .parse(body || {});
    let lista = data.lista_precio;
    let cliente = null;
    if (data.cliente_comercio_id) {
      const [[c]] = await db.query(
        `SELECT id, nombre_fantasia, telefono, lista_precio_default FROM clientes_comercios
         WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
        [data.cliente_comercio_id, distribuidoraId],
      );
      if (!c) throw error(404, "Comercio cliente no encontrado");
      cliente = c;
      if (!puedeElegirLista && c.lista_precio_default) lista = c.lista_precio_default;
    }
    const promosSrv = require("./promociones.service");
    const conPromos = await promosSrv.habilitadas();
    const promos = conPromos ? await promosSrv.vigentes(distribuidoraId, db) : [];
    const bonificacion = conPromos && cliente ? await promosSrv.bonificacion(distribuidoraId, cliente.id, db) : 0;

    const pasado = data.items.find((i) => Number(i.descuento_pct || 0) > descuentoMax);
    if (pasado) {
      throw error(403, descuentoMax > 0 ? `Tu descuento máximo es ${descuentoMax}%. Para más, pedíselo a Administración.` : "No tenés permiso para hacer descuentos. Pedíselo a Administración.");
    }
    const ids = [...new Set(data.items.map((i) => i.producto_id))];
    const [prods] = await db.query(
      `SELECT id, sku, nombre, marca, categoria_id, unidad_venta, stock_actual, is_active, ${COL[lista]} AS precio
       FROM productos WHERE distribuidora_id = ? AND id IN (?) AND deleted_at IS NULL`,
      [distribuidoraId, ids],
    );
    const porId = new Map(prods.map((p) => [p.id, p]));
    let total = 0;
    const items = data.items.map((i) => {
      const p = porId.get(i.producto_id);
      if (!p) throw error(400, `El artículo ${i.producto_id} no existe`);
      const calc = precioRenglon({ producto: p, cantidad: i.cantidad, precio: Number(p.precio), lista, promos, bonificacion });
      const desc = Number(i.descuento_pct || 0);
      const unitario = r2(calc.precio_unitario * (1 - desc / 100));
      const subtotal = r2(unitario * i.cantidad);
      total = r2(total + subtotal);
      return {
        producto_id: p.id,
        sku: p.sku,
        nombre: p.nombre,
        unidad: p.unidad_venta,
        cantidad: i.cantidad,
        stock: Number(p.stock_actual),
        activo: Boolean(p.is_active),
        precio_lista: r2(p.precio),
        descuento_pct: desc,
        precio_unitario: unitario,
        subtotal,
        promo_texto: calc.promo ? calc.promo.texto.slice(0, 120) : null,
      };
    });
    return { lista_precio: lista, cliente, items, total };
  }

  async listar(distribuidoraId, { estado = "", q = "" } = {}, soloDe = null) {
    await this._exigir();
    const hoy = hoyAR();
    const where = ["p.distribuidora_id = ?"];
    const params = [distribuidoraId];
    if (soloDe) {
      where.push("p.creado_por = ?");
      params.push(soloDe);
    }
    if (estado === "ABIERTO") where.push("p.estado = 'ABIERTO'");
    else if (estado === "POR_VENCER") {
      where.push("p.estado = 'ABIERTO' AND p.vence_el >= ? AND p.vence_el <= ?");
      params.push(hoy, masDias(hoy, 2));
    } else if (estado === "VENCIDO") {
      where.push("p.estado = 'ABIERTO' AND p.vence_el < ?");
      params.push(hoy);
    } else if (["ACEPTADO", "NO_ACEPTADO", "ANULADO"].includes(estado)) {
      where.push("p.estado = ?");
      params.push(estado);
    }
    const texto = String(q || "").trim().slice(0, 80);
    if (texto) {
      const like = patronLike(texto);
      const n = Number(texto.replace(/^PR-?0*/i, ""));
      where.push(`(COALESCE(c.nombre_fantasia, p.cliente_nombre) LIKE ? OR p.referencia LIKE ?${Number.isInteger(n) && n > 0 ? " OR p.numero = ?" : ""})`);
      params.push(like, like);
      if (Number.isInteger(n) && n > 0) params.push(n);
    }
    const [rows] = await pool.query(
      `SELECT p.id, p.numero, p.fecha, p.vence_el, p.estado, p.total, p.referencia, p.lista_precio, p.pedido_id,
              p.cliente_comercio_id, COALESCE(c.nombre_fantasia, p.cliente_nombre) AS cliente, u.full_name AS creado_por_nombre,
              (SELECT COUNT(*) FROM presupuesto_items i WHERE i.presupuesto_id = p.id) AS renglones,
              pe.numero_pedido
       FROM presupuestos p
       LEFT JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       LEFT JOIN users u ON u.id = p.creado_por
       LEFT JOIN pedidos pe ON pe.id = p.pedido_id
       WHERE ${where.join(" AND ")}
       ORDER BY p.numero DESC LIMIT 300`,
      params,
    );
    const [[cuenta]] = await pool.query(
      `SELECT SUM(estado = 'ABIERTO' AND vence_el >= ?) AS abiertos, SUM(estado = 'ABIERTO' AND vence_el >= ? AND vence_el <= ?) AS por_vencer,
              SUM(estado = 'ABIERTO' AND vence_el < ?) AS vencidos,
              COALESCE(SUM(CASE WHEN estado = 'ABIERTO' AND vence_el >= ? THEN total END), 0) AS monto_abierto
       FROM presupuestos WHERE distribuidora_id = ?${soloDe ? " AND creado_por = ?" : ""}`,
      [hoy, hoy, masDias(hoy, 2), hoy, hoy, distribuidoraId, ...(soloDe ? [soloDe] : [])],
    );
    return {
      presupuestos: rows.map((r) => ({
        ...r,
        numero_texto: numero(r.numero),
        fecha: fechaISO(r.fecha),
        vence_el: fechaISO(r.vence_el),
        total: Number(r.total),
        renglones: Number(r.renglones),
        estado_vista: estadoVista(r, hoy),
      })),
      resumen: {
        abiertos: Number(cuenta?.abiertos || 0),
        por_vencer: Number(cuenta?.por_vencer || 0),
        vencidos: Number(cuenta?.vencidos || 0),
        monto_abierto: Number(cuenta?.monto_abierto || 0),
      },
    };
  }

  async obtener(distribuidoraId, id, db = pool, soloDe = null) {
    await this._exigir();
    const [[p]] = await db.query(
      `SELECT p.*, COALESCE(c.nombre_fantasia, p.cliente_nombre) AS cliente, COALESCE(c.telefono, p.cliente_telefono) AS telefono,
              c.cuit AS cliente_cuit, c.direccion AS cliente_direccion, u.full_name AS creado_por_nombre, pe.numero_pedido
       FROM presupuestos p
       LEFT JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       LEFT JOIN users u ON u.id = p.creado_por
       LEFT JOIN pedidos pe ON pe.id = p.pedido_id AND p.pedido_id > 0
       WHERE p.id = ? AND p.distribuidora_id = ?${soloDe ? " AND p.creado_por = ?" : ""}`,
      [id, distribuidoraId, ...(soloDe ? [soloDe] : [])],
    );
    if (!p) throw error(404, "Presupuesto no encontrado");
    const [items] = await db.query(`SELECT * FROM presupuesto_items WHERE presupuesto_id = ? ORDER BY id`, [id]);
    return {
      ...p,
      numero_texto: numero(p.numero),
      fecha: fechaISO(p.fecha),
      vence_el: fechaISO(p.vence_el),
      total: Number(p.total),
      estado_vista: estadoVista(p),
      items: items.map((i) => ({
        ...i,
        cantidad: Number(i.cantidad),
        precio_lista: Number(i.precio_lista),
        descuento_pct: Number(i.descuento_pct),
        precio_unitario: Number(i.precio_unitario),
        subtotal: Number(i.subtotal),
      })),
    };
  }

  async _guardarItems(conn, presupuestoId, items) {
    await conn.query(`DELETE FROM presupuesto_items WHERE presupuesto_id = ?`, [presupuestoId]);
    for (const i of items) {
      await conn.query(
        `INSERT INTO presupuesto_items (presupuesto_id, producto_id, sku, nombre, unidad, cantidad, precio_lista, descuento_pct, precio_unitario, subtotal, promo_texto)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [presupuestoId, i.producto_id, i.sku, i.nombre, i.unidad, i.cantidad, i.precio_lista, i.descuento_pct, i.precio_unitario, i.subtotal, i.promo_texto],
      );
    }
  }

  async crear(distribuidoraId, userId, permisos, body) {
    await this._exigir();
    const data = presupuestoSchema.parse(body || {});
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const calc = await this.calcular(distribuidoraId, permisos, data, conn);
      const [[ult]] = await conn.query(`SELECT MAX(numero) AS n FROM presupuestos WHERE distribuidora_id = ? FOR UPDATE`, [distribuidoraId]);
      const n = Number(ult?.n || 0) + 1;
      const hoy = hoyAR();
      const [res] = await conn.query(
        `INSERT INTO presupuestos (distribuidora_id, numero, cliente_comercio_id, cliente_nombre, cliente_telefono, referencia, lista_precio,
                                   fecha, validez_dias, vence_el, total, observaciones, creado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          distribuidoraId,
          n,
          data.cliente_comercio_id || null,
          data.cliente_comercio_id ? null : data.cliente_nombre,
          data.cliente_comercio_id ? null : data.cliente_telefono || null,
          data.referencia || null,
          calc.lista_precio,
          hoy,
          data.validez_dias,
          masDias(hoy, data.validez_dias),
          calc.total,
          data.observaciones || null,
          userId || null,
        ],
      );
      await this._guardarItems(conn, res.insertId, calc.items);
      await conn.commit();
      return this.obtener(distribuidoraId, res.insertId);
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  /** Editar un presupuesto abierto: se recalcula con los precios de hoy y corre de nuevo la validez. */
  async actualizar(distribuidoraId, id, permisos, body, soloDe = null) {
    await this._exigir();
    const data = presupuestoSchema.parse(body || {});
    if (soloDe) await this.obtener(distribuidoraId, id, pool, soloDe);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[p]] = await conn.query(`SELECT estado, pedido_id FROM presupuestos WHERE id = ? AND distribuidora_id = ? FOR UPDATE`, [id, distribuidoraId]);
      if (!p) throw error(404, "Presupuesto no encontrado");
      if (p.estado !== "ABIERTO" || p.pedido_id !== null) throw error(409, "Solo se puede editar un presupuesto abierto");
      const calc = await this.calcular(distribuidoraId, permisos, data, conn);
      const hoy = hoyAR();
      await conn.query(
        `UPDATE presupuestos SET cliente_comercio_id = ?, cliente_nombre = ?, cliente_telefono = ?, referencia = ?, lista_precio = ?,
                fecha = ?, validez_dias = ?, vence_el = ?, total = ?, observaciones = ?
         WHERE id = ? AND distribuidora_id = ?`,
        [
          data.cliente_comercio_id || null,
          data.cliente_comercio_id ? null : data.cliente_nombre,
          data.cliente_comercio_id ? null : data.cliente_telefono || null,
          data.referencia || null,
          calc.lista_precio,
          hoy,
          data.validez_dias,
          masDias(hoy, data.validez_dias),
          calc.total,
          data.observaciones || null,
          id,
          distribuidoraId,
        ],
      );
      await this._guardarItems(conn, id, calc.items);
      await conn.commit();
      return this.obtener(distribuidoraId, id);
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  async cambiarEstado(distribuidoraId, id, body, soloDe = null) {
    await this._exigir();
    const { estado } = z.object({ estado: z.enum(["ABIERTO", "ACEPTADO", "NO_ACEPTADO", "ANULADO"]) }).parse(body || {});
    const p = await this.obtener(distribuidoraId, id, pool, soloDe);
    if (p.pedido_id !== null) throw error(409, `Este presupuesto ya pasó al pedido ${p.numero_pedido || ""}`.trim());
    if (p.estado === "ANULADO" && estado !== "ABIERTO") throw error(409, "El presupuesto está anulado");
    await pool.query(`UPDATE presupuestos SET estado = ? WHERE id = ? AND distribuidora_id = ?`, [estado, id, distribuidoraId]);
    return this.obtener(distribuidoraId, id);
  }

  /**
   * Pasa el presupuesto a pedido. Mientras esté vigente respeta los precios cotizados; vencido,
   * por defecto usa los de hoy (se puede elegir). El stock se valida como en cualquier pedido.
   */
  async pasarAPedido(distribuidoraId, id, userId, body, rol = "ADMIN", soloDe = null) {
    await this._exigir();
    const data = z
      .object({
        cliente_comercio_id: z.coerce.number().int().positive().nullable().optional(),
        condicion_pago: z.enum(["CUENTA_CORRIENTE", "CONTADO_ENTREGA", "TRANSFERENCIA"]).default("CUENTA_CORRIENTE"),
        respetar_precios: z.boolean().optional(),
        deposito_id: z.coerce.number().int().positive().nullable().optional(),
      })
      .parse(body || {});
    const p = await this.obtener(distribuidoraId, id, pool, soloDe);
    if (p.pedido_id !== null) throw error(409, `Este presupuesto ya pasó al pedido ${p.numero_pedido || ""}`.trim());
    if (["ANULADO", "NO_ACEPTADO"].includes(p.estado)) throw error(409, "Reabrí el presupuesto antes de pasarlo a pedido");
    const comercioId = p.cliente_comercio_id || data.cliente_comercio_id;
    if (!comercioId) throw error(400, "Elegí a qué comercio cargarle el pedido");
    const vigente = p.estado_vista !== "VENCIDO";
    const respetar = data.respetar_precios ?? vigente;

    // Se "reserva" el presupuesto (pedido_id = 0) para que no se convierta dos veces a la vez
    const [claim] = await pool.query(`UPDATE presupuestos SET pedido_id = 0 WHERE id = ? AND distribuidora_id = ? AND pedido_id IS NULL`, [
      id,
      distribuidoraId,
    ]);
    if (claim.affectedRows === 0) throw error(409, "Este presupuesto ya se está pasando a pedido");
    try {
      const preciosPactados = respetar
        ? new Map(p.items.map((i) => [i.producto_id, { precio: i.precio_unitario, texto: `Precio del presupuesto ${p.numero_texto}` }]))
        : null;
      const pedido = await require("./pedido.service").crearPedidoTransaccional({
        distribuidoraId,
        userId,
        payload: {
          cliente_comercio_id: comercioId,
          origen: rol === "PREVENTISTA" ? "CALLE_APP" : "ADMIN_MANUAL",
          lista_aplicada: p.lista_precio,
          condicion_pago: data.condicion_pago,
          notas: `Presupuesto ${p.numero_texto}${p.referencia ? ` · ${p.referencia}` : ""}${p.observaciones ? ` · ${p.observaciones}` : ""}`.slice(0, 1000),
          items: p.items.map((i) => ({ producto_id: i.producto_id, cantidad: i.cantidad })),
          deposito_id: data.deposito_id || null,
        },
        preciosPactados,
      });
      const pedidoId = pedido.pedidoId || pedido.id;
      await pool.query(
        `UPDATE presupuestos SET pedido_id = ?, estado = 'ACEPTADO', cliente_comercio_id = COALESCE(cliente_comercio_id, ?) WHERE id = ? AND distribuidora_id = ?`,
        [pedidoId, comercioId, id, distribuidoraId],
      );
      return { presupuesto: await this.obtener(distribuidoraId, id), pedido, precios: respetar ? "presupuesto" : "hoy" };
    } catch (e) {
      await pool.query(`UPDATE presupuestos SET pedido_id = NULL WHERE id = ? AND distribuidora_id = ? AND pedido_id = 0`, [id, distribuidoraId]);
      throw e;
    }
  }
}

module.exports = new PresupuestosService();
module.exports.estadoVista = estadoVista;
module.exports.numeroPresupuesto = numero;
