const { z } = require("zod");
const { deAR } = require("../utils/fechas");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");

/**
 * Depósito: vencimientos por lote, ajustes de stock con motivo (mermas y conteos de
 * inventario) y envases retornables. Necesita la migración 008.
 *
 * Vencimientos: se registra lo que entró de cada lote. Lo que queda de cada uno se calcula
 * con el stock actual, suponiendo que sale primero lo que vence primero (FEFO): el stock
 * que hay está en los lotes más nuevos. Así no hace falta elegir lote en cada venta.
 */

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const fechaISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const diasHasta = (fecha, hoy = hoyAR()) => Math.round((new Date(`${fecha}T12:00:00Z`) - new Date(`${hoy}T12:00:00Z`)) / 86400000);

async function enTransaccion(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const r = await fn(conn);
    await conn.commit();
    return r;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Reparte el stock actual entre los lotes, del que vence último al que vence primero.
 * @param {number} stock
 * @param {Array<{id, vencimiento, cantidad}>} lotes
 * @returns {Array<{...lote, quedan}>} en el orden de vencimiento (el más próximo primero)
 */
function distribuirFefo(stock, lotes) {
  let resto = Math.max(0, Number(stock) || 0);
  const nuevosPrimero = [...lotes].sort((a, b) => (iso(b.vencimiento) === iso(a.vencimiento) ? b.id - a.id : iso(b.vencimiento) < iso(a.vencimiento) ? -1 : 1));
  const quedan = new Map();
  for (const l of nuevosPrimero) {
    const q = Math.min(resto, Number(l.cantidad));
    quedan.set(l.id, q);
    resto -= q;
  }
  return [...nuevosPrimero].reverse().map((l) => ({ ...l, vencimiento: iso(l.vencimiento), quedan: quedan.get(l.id) }));
}

const MOTIVOS = ["VENCIDO", "ROTO", "FALTANTE", "CONSUMO_INTERNO", "DEVOLUCION_PROVEEDOR", "CONTEO", "INGRESO", "OTRO"];
const ajusteSchema = z.object({
  producto_id: z.coerce.number().int().positive(),
  cantidad: z.coerce.number().int().refine((v) => v !== 0, "La cantidad no puede ser 0"),
  motivo: z.enum(MOTIVOS),
  detalle: z.string().trim().max(150).optional().nullable(),
  deposito_id: z.coerce.number().int().positive().optional().nullable(),
});
const loteSchema = z.object({
  producto_id: z.coerce.number().int().positive(),
  vencimiento: fechaISO,
  cantidad: z.coerce.number().int().positive("La cantidad tiene que ser mayor a 0").max(10000000),
  codigo: z.string().trim().max(40).optional().nullable(),
});

/** Ajuste de stock dentro de una transacción. Escribe el motivo y, si está la migración 004, el movimiento. */
async function ajustarEn(conn, distribuidoraId, userId, { producto_id, cantidad, motivo, detalle = null, conteo = null, deposito_id = null }) {
  const depositos = require("./depositos.service");
  const dep = await depositos.resolver(conn, distribuidoraId, deposito_id);
  const [[p]] = await conn.query(
    `SELECT id, nombre, stock_actual, costo_reposicion FROM productos
     WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`,
    [producto_id, distribuidoraId],
  );
  if (!p) throw httpError(404, "Artículo no encontrado");
  const anterior = Number(p.stock_actual);
  const posterior = anterior + cantidad;
  if (posterior < 0) throw httpError(400, `${p.nombre}: no se pueden bajar ${-cantidad}, hay ${anterior} en stock`);
  if (cantidad < 0 && (await depositos.habilitado())) {
    const hay = await depositos.disponible(conn, distribuidoraId, p.id, dep, anterior);
    if (hay + cantidad < 0) throw httpError(400, `${p.nombre}: no se pueden bajar ${-cantidad}, hay ${Math.max(0, hay)} en ${dep ? dep.nombre : "el depósito principal"}`);
  }
  await depositos.mover(conn, distribuidoraId, p.id, dep, cantidad);
  await conn.query(`UPDATE productos SET stock_actual = ? WHERE id = ? AND distribuidora_id = ?`, [posterior, producto_id, distribuidoraId]);
  await conn.query(
    `INSERT INTO stock_ajustes
       (distribuidora_id, producto_id, cantidad, motivo, detalle, costo_unitario, stock_anterior, stock_posterior, conteo, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [distribuidoraId, producto_id, cantidad, motivo, detalle, r2(p.costo_reposicion), anterior, posterior, conteo, userId],
  );
  if (await existenTablas(["stock_movimientos"])) {
    await conn.query(
      `INSERT INTO stock_movimientos
         (distribuidora_id, producto_id, tipo, cantidad, stock_anterior, stock_posterior, referencia_tipo, usuario_id)
       VALUES (?, ?, ?, ?, ?, ?, 'AJUSTE', ?)`,
      [distribuidoraId, producto_id, motivo === "CONTEO" ? "CONTEO" : "AJUSTE", cantidad, anterior, posterior, userId],
    );
  }
  return { id: p.id, nombre: p.nombre, stock_anterior: anterior, stock_actual: posterior, valor: r2(cantidad * Number(p.costo_reposicion)) };
}

class DepositoService {
  habilitado() {
    return existenTablas(["lotes", "stock_ajustes", "envases", "producto_envases", "envase_movimientos"]);
  }

  // ───────────── Vencimientos ─────────────

  /** Lotes con stock que vencen dentro de `dias` (y los vencidos), con su valor al costo. */
  async vencimientos(distribuidoraId, { dias = 60 } = {}) {
    const hoy = hoyAR();
    const plazo = Math.min(365, Math.max(1, Number(dias) || 60));
    const [rows] = await pool.query(
      `SELECT l.id, l.producto_id, l.codigo, l.vencimiento, l.cantidad, p.nombre, p.sku, p.unidad_venta,
              p.stock_actual, p.costo_reposicion
       FROM lotes l JOIN productos p ON p.id = l.producto_id
       WHERE l.distribuidora_id = ? AND p.deleted_at IS NULL AND p.stock_actual > 0
       ORDER BY l.producto_id, l.vencimiento`,
      [distribuidoraId],
    );
    const porProducto = new Map();
    for (const r of rows) {
      if (!porProducto.has(r.producto_id)) porProducto.set(r.producto_id, []);
      porProducto.get(r.producto_id).push(r);
    }
    const lista = [];
    for (const lotes of porProducto.values()) {
      const p = lotes[0];
      for (const l of distribuirFefo(p.stock_actual, lotes)) {
        if (l.quedan <= 0) continue;
        const dias_restantes = diasHasta(l.vencimiento, hoy);
        if (dias_restantes > plazo) continue;
        lista.push({
          lote_id: l.id,
          producto_id: p.producto_id,
          nombre: p.nombre,
          sku: p.sku,
          unidad_venta: p.unidad_venta,
          codigo: l.codigo,
          vencimiento: l.vencimiento,
          dias_restantes,
          quedan: l.quedan,
          valor: r2(l.quedan * Number(p.costo_reposicion)),
        });
      }
    }
    lista.sort((a, b) => (a.vencimiento < b.vencimiento ? -1 : a.vencimiento > b.vencimiento ? 1 : 0));
    const sumar = (f) => lista.filter(f).reduce((a, l) => ({ cantidad: a.cantidad + 1, unidades: a.unidades + l.quedan, valor: r2(a.valor + l.valor) }), { cantidad: 0, unidades: 0, valor: 0 });
    return {
      hoy,
      dias: plazo,
      resumen: {
        vencidos: sumar((l) => l.dias_restantes < 0),
        semana: sumar((l) => l.dias_restantes >= 0 && l.dias_restantes <= 7),
        mes: sumar((l) => l.dias_restantes > 7 && l.dias_restantes <= 30),
        despues: sumar((l) => l.dias_restantes > 30),
      },
      lotes: lista,
    };
  }

  async lotesDeProducto(distribuidoraId, productoId) {
    const [[p]] = await pool.query(`SELECT id, stock_actual FROM productos WHERE id = ? AND distribuidora_id = ?`, [productoId, distribuidoraId]);
    if (!p) throw httpError(404, "Artículo no encontrado");
    const [lotes] = await pool.query(
      `SELECT id, codigo, vencimiento, cantidad, origen, created_at FROM lotes WHERE distribuidora_id = ? AND producto_id = ? ORDER BY vencimiento`,
      [distribuidoraId, productoId],
    );
    const repartidos = distribuirFefo(p.stock_actual, lotes);
    const conVencimiento = repartidos.reduce((a, l) => a + l.quedan, 0);
    return { stock: Number(p.stock_actual), sin_vencimiento: Math.max(0, Number(p.stock_actual) - conVencimiento), lotes: repartidos.filter((l) => l.quedan > 0) };
  }

  /** Carga el vencimiento de mercadería que ya está en el depósito (no mueve el stock). */
  async cargarLote(distribuidoraId, userId, body) {
    const d = loteSchema.parse(body);
    const [[p]] = await pool.query(`SELECT id FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [d.producto_id, distribuidoraId]);
    if (!p) throw httpError(404, "Artículo no encontrado");
    const [res] = await pool.query(
      `INSERT INTO lotes (distribuidora_id, producto_id, codigo, vencimiento, cantidad, origen, usuario_id) VALUES (?, ?, ?, ?, ?, 'MANUAL', ?)`,
      [distribuidoraId, d.producto_id, d.codigo || null, d.vencimiento, d.cantidad, userId],
    );
    return { id: res.insertId };
  }

  async eliminarLote(distribuidoraId, id) {
    const [res] = await pool.query(`DELETE FROM lotes WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    if (!res.affectedRows) throw httpError(404, "Lote no encontrado");
    return { id };
  }

  /** Lotes de una compra recibida (dentro de su transacción). */
  async guardarLotesCompra(conn, { distribuidoraId, compraId, userId, items }) {
    for (const it of items) {
      if (!it.vencimiento || !(it.cantidad > 0)) continue;
      await conn.query(
        `INSERT INTO lotes (distribuidora_id, producto_id, codigo, vencimiento, cantidad, origen, compra_id, usuario_id)
         VALUES (?, ?, ?, ?, ?, 'COMPRA', ?, ?)`,
        [distribuidoraId, it.producto_id, it.lote || null, it.vencimiento, it.cantidad, compraId, userId],
      );
    }
  }

  // ───────────── Ajustes y conteos ─────────────

  /** El ajuste rápido del catálogo (+/− con texto libre) también queda registrado con su valor. */
  async ajusteRapido(distribuidoraId, userId, productoId, cantidad, texto) {
    return enTransaccion((conn) =>
      ajustarEn(conn, distribuidoraId, userId, {
        producto_id: productoId,
        cantidad,
        motivo: cantidad > 0 ? "INGRESO" : "OTRO",
        detalle: texto ? String(texto).slice(0, 150) : null,
      }),
    );
  }

  async ajustar(distribuidoraId, userId, body) {
    const d = ajusteSchema.parse(body);
    if (d.motivo === "INGRESO" && d.cantidad < 0) throw httpError(400, "Un ingreso suma stock: la cantidad va en positivo");
    if (["VENCIDO", "ROTO", "FALTANTE", "CONSUMO_INTERNO", "DEVOLUCION_PROVEEDOR"].includes(d.motivo) && d.cantidad > 0) {
      throw httpError(400, "Una baja resta stock: la cantidad va en negativo");
    }
    return enTransaccion((conn) => ajustarEn(conn, distribuidoraId, userId, d));
  }

  /** Ajustes del período con totales por motivo (al costo). */
  async ajustes(distribuidoraId, { desde, hasta } = {}) {
    const hoy = hoyAR();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(desde || "") ? desde : `${hoy.slice(0, 7)}-01`;
    const h = /^\d{4}-\d{2}-\d{2}$/.test(hasta || "") ? hasta : hoy;
    const [rows] = await pool.query(
      `SELECT a.id, a.producto_id, a.cantidad, a.motivo, a.detalle, a.costo_unitario, a.stock_anterior, a.stock_posterior,
              a.conteo, a.created_at, p.nombre, p.sku, u.full_name AS usuario
       FROM stock_ajustes a
       JOIN productos p ON p.id = a.producto_id
       LEFT JOIN users u ON u.id = a.usuario_id
       WHERE a.distribuidora_id = ? AND a.created_at >= ${deAR("?")} AND a.created_at < ${deAR("DATE_ADD(?, INTERVAL 1 DAY)")}
       ORDER BY a.created_at DESC, a.id DESC LIMIT 1000`,
      [distribuidoraId, d, h],
    );
    const porMotivo = {};
    let perdidas = 0;
    for (const a of rows) {
      const valor = r2(a.cantidad * Number(a.costo_unitario));
      a.valor = valor;
      a.costo_unitario = Number(a.costo_unitario);
      porMotivo[a.motivo] = porMotivo[a.motivo] || { unidades: 0, valor: 0 };
      porMotivo[a.motivo].unidades += a.cantidad;
      porMotivo[a.motivo].valor = r2(porMotivo[a.motivo].valor + valor);
      if (valor < 0) perdidas = r2(perdidas - valor);
    }
    return { desde: d, hasta: h, perdidas, por_motivo: porMotivo, ajustes: rows };
  }

  /** Artículos para contar (todos o de una categoría), con el stock del sistema. */
  async paraContar(distribuidoraId, { categoria_id, deposito_id } = {}) {
    const where = ["distribuidora_id = ?", "deleted_at IS NULL", "is_active = 1"];
    const params = [distribuidoraId];
    if (categoria_id) {
      where.push("categoria_id = ?");
      params.push(Number(categoria_id));
    }
    const conBarras = await existenTablas(["gastos"]);
    const [rows] = await pool.query(
      `SELECT id, sku, nombre, unidad_venta, stock_actual, costo_reposicion${conBarras ? ", codigo_barras" : ""}
       FROM productos WHERE ${where.join(" AND ")} ORDER BY nombre LIMIT 2000`,
      params,
    );
    const lista = rows.map((r) => ({ ...r, stock_actual: Number(r.stock_actual), costo_reposicion: Number(r.costo_reposicion) }));
    // Códigos de caja o bulto (migración 013): al escanearlos suman varias unidades
    await require("./codigos.service").adjuntar(distribuidoraId, lista);
    // Contando un depósito: el "sistema" es lo que hay en ese depósito (migración 011)
    const depositos = require("./depositos.service");
    if (await depositos.habilitado()) {
      const dep = await depositos.resolver(pool, distribuidoraId, deposito_id);
      for (const p of lista) p.stock_actual = await depositos.disponible(pool, distribuidoraId, p.id, dep, p.stock_actual);
    }
    return lista;
  }

  /**
   * Aplica un conteo físico: cada diferencia queda como ajuste CONTEO.
   * Solo los artículos contados (los que no se tocaron no cambian).
   */
  async aplicarConteo(distribuidoraId, userId, body) {
    const { items, nombre, deposito_id } = z
      .object({
        nombre: z.string().trim().max(40).optional().nullable(),
        items: z.array(z.object({ producto_id: z.coerce.number().int().positive(), contado: z.coerce.number().int().min(0) })).min(1).max(2000),
        deposito_id: z.coerce.number().int().positive().optional().nullable(),
      })
      .parse(body);
    const etiqueta = (nombre || `Conteo ${hoyAR()}`).slice(0, 40);
    return enTransaccion(async (conn) => {
      let faltante = 0;
      let sobrante = 0;
      let ajustados = 0;
      for (const it of items) {
        const [[p]] = await conn.query(
          `SELECT stock_actual FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`,
          [it.producto_id, distribuidoraId],
        );
        if (!p) continue;
        const depositos = require("./depositos.service");
        const dep = await depositos.resolver(conn, distribuidoraId, deposito_id);
        const sistema = await depositos.disponible(conn, distribuidoraId, it.producto_id, dep, p.stock_actual);
        const dif = it.contado - sistema;
        if (dif === 0) continue;
        const r = await ajustarEn(conn, distribuidoraId, userId, {
          producto_id: it.producto_id,
          cantidad: dif,
          motivo: "CONTEO",
          detalle: `${dep ? `${dep.nombre}: s` : "S"}istema ${sistema}, contado ${it.contado}`.slice(0, 150),
          conteo: etiqueta,
          deposito_id,
        });
        ajustados++;
        if (r.valor < 0) faltante = r2(faltante - r.valor);
        else sobrante = r2(sobrante + r.valor);
      }
      return { conteo: etiqueta, contados: items.length, ajustados, faltante, sobrante, diferencia: r2(sobrante - faltante) };
    });
  }

  // ───────────── Envases ─────────────

  async envases(distribuidoraId) {
    const [envs] = await pool.query(`SELECT id, nombre, valor, activo FROM envases WHERE distribuidora_id = ? ORDER BY activo DESC, nombre`, [distribuidoraId]);
    const [vinc] = await pool.query(
      `SELECT pe.envase_id, pe.cantidad, p.id AS producto_id, p.nombre, p.sku
       FROM producto_envases pe JOIN productos p ON p.id = pe.producto_id
       WHERE pe.distribuidora_id = ? AND p.deleted_at IS NULL ORDER BY p.nombre`,
      [distribuidoraId],
    );
    const [calle] = await pool.query(
      `SELECT envase_id, SUM(cantidad) AS en_la_calle FROM envase_movimientos WHERE distribuidora_id = ? GROUP BY envase_id`,
      [distribuidoraId],
    );
    const enCalle = new Map(calle.map((c) => [c.envase_id, Number(c.en_la_calle)]));
    return envs.map((e) => ({
      ...e,
      valor: Number(e.valor),
      activo: Boolean(e.activo),
      en_la_calle: enCalle.get(e.id) || 0,
      productos: vinc.filter((v) => v.envase_id === e.id).map((v) => ({ producto_id: v.producto_id, nombre: v.nombre, sku: v.sku, cantidad: Number(v.cantidad) })),
    }));
  }

  async guardarEnvase(distribuidoraId, id, body) {
    const d = z
      .object({
        nombre: z.string().trim().min(2, "Poné un nombre (ej.: Cajón cerveza 1 l)").max(80),
        valor: z.coerce.number().min(0).max(99999999).default(0),
        activo: z.boolean().default(true),
      })
      .parse(body);
    try {
      if (id) {
        const [res] = await pool.query(`UPDATE envases SET nombre = ?, valor = ?, activo = ? WHERE id = ? AND distribuidora_id = ?`, [
          d.nombre,
          d.valor,
          d.activo ? 1 : 0,
          id,
          distribuidoraId,
        ]);
        if (!res.affectedRows) throw httpError(404, "Envase no encontrado");
        return { id };
      }
      const [res] = await pool.query(`INSERT INTO envases (distribuidora_id, nombre, valor, activo) VALUES (?, ?, ?, ?)`, [
        distribuidoraId,
        d.nombre,
        d.valor,
        d.activo ? 1 : 0,
      ]);
      return { id: res.insertId };
    } catch (err) {
      if (err?.code === "ER_DUP_ENTRY") throw httpError(409, `Ya hay un envase llamado «${d.nombre}»`);
      throw err;
    }
  }

  async vincular(distribuidoraId, envaseId, body) {
    const { producto_id, cantidad } = z
      .object({ producto_id: z.coerce.number().int().positive(), cantidad: z.coerce.number().int().min(1).max(1000).default(1) })
      .parse(body);
    const [[e]] = await pool.query(`SELECT id FROM envases WHERE id = ? AND distribuidora_id = ?`, [envaseId, distribuidoraId]);
    if (!e) throw httpError(404, "Envase no encontrado");
    const [[p]] = await pool.query(`SELECT id FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [producto_id, distribuidoraId]);
    if (!p) throw httpError(404, "Artículo no encontrado");
    await pool.query(
      `INSERT INTO producto_envases (distribuidora_id, producto_id, envase_id, cantidad) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE cantidad = VALUES(cantidad)`,
      [distribuidoraId, producto_id, envaseId, cantidad],
    );
    return { envase_id: envaseId, producto_id, cantidad };
  }

  async desvincular(distribuidoraId, envaseId, productoId) {
    await pool.query(`DELETE FROM producto_envases WHERE distribuidora_id = ? AND envase_id = ? AND producto_id = ?`, [distribuidoraId, envaseId, productoId]);
    return { envase_id: envaseId, producto_id: productoId };
  }

  /** Comercios que tienen envases (saldo distinto de cero). */
  async saldos(distribuidoraId, { cliente } = {}) {
    const where = ["m.distribuidora_id = ?"];
    const params = [distribuidoraId];
    if (cliente) {
      where.push("m.cliente_comercio_id = ?");
      params.push(Number(cliente));
    }
    const [rows] = await pool.query(
      `SELECT m.cliente_comercio_id, c.nombre_fantasia, c.zona_reparto, m.envase_id, e.nombre AS envase, e.valor,
              SUM(m.cantidad) AS saldo, MAX(m.created_at) AS ultimo
       FROM envase_movimientos m
       JOIN clientes_comercios c ON c.id = m.cliente_comercio_id
       JOIN envases e ON e.id = m.envase_id
       WHERE ${where.join(" AND ")}
       GROUP BY m.cliente_comercio_id, c.nombre_fantasia, c.zona_reparto, m.envase_id, e.nombre, e.valor
       HAVING SUM(m.cantidad) <> 0
       ORDER BY c.nombre_fantasia, e.nombre`,
      params,
    );
    const porComercio = new Map();
    for (const r of rows) {
      if (!porComercio.has(r.cliente_comercio_id)) {
        porComercio.set(r.cliente_comercio_id, { cliente_comercio_id: r.cliente_comercio_id, nombre_fantasia: r.nombre_fantasia, zona_reparto: r.zona_reparto, envases: [], valor: 0 });
      }
      const c = porComercio.get(r.cliente_comercio_id);
      const saldo = Number(r.saldo);
      c.envases.push({ envase_id: r.envase_id, envase: r.envase, saldo, ultimo: r.ultimo });
      c.valor = r2(c.valor + saldo * Number(r.valor));
    }
    return [...porComercio.values()].sort((a, b) => b.valor - a.valor);
  }

  /** Devolución (o ajuste) de envases de un comercio. */
  async movimiento(distribuidoraId, userId, body, { soloDevolucion = false } = {}) {
    const d = z
      .object({
        cliente_comercio_id: z.coerce.number().int().positive(),
        envase_id: z.coerce.number().int().positive(),
        tipo: z.enum(["DEVOLUCION", "ENTREGA", "AJUSTE"]),
        cantidad: z.coerce.number().int().refine((v) => v !== 0, "La cantidad no puede ser 0").refine((v) => Math.abs(v) <= 100000),
        detalle: z.string().trim().max(150).optional().nullable(),
      })
      .parse(body);
    if (soloDevolucion && d.tipo !== "DEVOLUCION") throw httpError(403, "Solo podés registrar envases devueltos");
    const [[c]] = await pool.query(`SELECT id FROM clientes_comercios WHERE id = ? AND distribuidora_id = ?`, [d.cliente_comercio_id, distribuidoraId]);
    if (!c) throw httpError(404, "Comercio no encontrado");
    const [[e]] = await pool.query(`SELECT id FROM envases WHERE id = ? AND distribuidora_id = ?`, [d.envase_id, distribuidoraId]);
    if (!e) throw httpError(404, "Envase no encontrado");
    // Devolución resta del saldo y entrega suma, sin importar el signo que venga
    const cantidad = d.tipo === "DEVOLUCION" ? -Math.abs(d.cantidad) : d.tipo === "ENTREGA" ? Math.abs(d.cantidad) : d.cantidad;
    await pool.query(
      `INSERT INTO envase_movimientos (distribuidora_id, cliente_comercio_id, envase_id, tipo, cantidad, detalle, usuario_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [distribuidoraId, d.cliente_comercio_id, d.envase_id, d.tipo, cantidad, d.detalle || null, userId],
    );
    return { cliente_comercio_id: d.cliente_comercio_id, envase_id: d.envase_id, cantidad };
  }

  /**
   * Al entregar un pedido, el comercio queda debiendo los envases de lo que se llevó.
   * Dentro de la transacción del cambio de estado. Si ya se registró para el pedido, no repite.
   */
  async registrarEntregaPedido(conn, { distribuidoraId, pedidoId, clienteId, userId }) {
    if (!clienteId) return [];
    const [[ya]] = await conn.query(`SELECT id FROM envase_movimientos WHERE distribuidora_id = ? AND pedido_id = ? AND tipo = 'ENTREGA' LIMIT 1`, [
      distribuidoraId,
      pedidoId,
    ]);
    if (ya) return [];
    const [rows] = await conn.query(
      `SELECT pe.envase_id, SUM(pi.cantidad * pe.cantidad) AS cantidad
       FROM pedido_items pi
       JOIN producto_envases pe ON pe.producto_id = pi.producto_id AND pe.distribuidora_id = ?
       JOIN envases e ON e.id = pe.envase_id AND e.activo = 1
       WHERE pi.pedido_id = ?
       GROUP BY pe.envase_id`,
      [distribuidoraId, pedidoId],
    );
    for (const r of rows) {
      if (!(Number(r.cantidad) > 0)) continue;
      await conn.query(
        `INSERT INTO envase_movimientos (distribuidora_id, cliente_comercio_id, envase_id, tipo, cantidad, pedido_id, usuario_id)
         VALUES (?, ?, ?, 'ENTREGA', ?, ?, ?)`,
        [distribuidoraId, clienteId, r.envase_id, Number(r.cantidad), pedidoId, userId],
      );
    }
    return rows;
  }
}

module.exports = new DepositoService();
module.exports.distribuirFefo = distribuirFefo;
module.exports.ajustarEn = ajustarEn;
module.exports.MOTIVOS = MOTIVOS;
