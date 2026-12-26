const { z } = require("zod");
const { deAR } = require("../utils/fechas");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");

/**
 * Caja diaria, gastos y rentabilidad. Necesita la migración 009.
 *
 * Caja: se abre con un saldo inicial y, mientras está abierta, suma sola el efectivo que
 * entra y sale por el sistema (rendiciones del reparto, cobranzas en efectivo hechas en la
 * oficina, pagos en efectivo a proveedores y gastos en efectivo) más lo que se carga a mano
 * (aportes, retiros, depósitos en el banco). Al cerrar se cuenta la plata y queda la diferencia.
 * Los cobros en la calle no se suman aparte: llegan a la caja con la rendición del camión.
 */

function httpError(status, message) {
  const e = new Error(message);
  e.statusCode = status;
  return e;
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const fechaOk = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null);
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

const CATEGORIAS_GASTO = [
  "Combustible",
  "Sueldos y cargas",
  "Alquiler",
  "Servicios (luz, agua, internet)",
  "Impuestos y tasas",
  "Mantenimiento de vehículos",
  "Seguros",
  "Fletes",
  "Comisiones bancarias",
  "Librería y oficina",
  "Otros",
];
const MOV_ENTRA = { APORTE: 1, OTRO_INGRESO: 1, RETIRO: -1, DEPOSITO_BANCO: -1, OTRO_EGRESO: -1 };
const MOV_TEXTO = { APORTE: "Aporte", OTRO_INGRESO: "Otro ingreso", RETIRO: "Retiro", DEPOSITO_BANCO: "Depósito en el banco", OTRO_EGRESO: "Otro egreso" };

const gastoSchema = z.object({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
  categoria: z.string().trim().min(2, "Elegí la categoría").max(40),
  descripcion: z.string().trim().max(150).optional().nullable(),
  monto: z.coerce.number().positive("El importe tiene que ser mayor a 0").max(9999999999),
  medio_pago: z.enum(["EFECTIVO", "TRANSFERENCIA", "TARJETA", "CHEQUE", "DEBITO_AUTOMATICO"]).default("EFECTIVO"),
  camion: z.string().trim().max(80).optional().nullable(),
  comprobante: z.string().trim().max(60).optional().nullable(),
});

class FinanzasService {
  habilitado() {
    return existenTablas(["caja_sesiones", "caja_movimientos", "gastos"]);
  }

  // ───────────── Caja ─────────────

  async _abierta(distribuidoraId, db = pool, bloquear = false) {
    const [[s]] = await db.query(
      `SELECT * FROM caja_sesiones WHERE distribuidora_id = ? AND estado = 'ABIERTA' ORDER BY id DESC LIMIT 1${bloquear ? " FOR UPDATE" : ""}`,
      [distribuidoraId],
    );
    return s || null;
  }

  /** Efectivo que entró y salió desde `desde` hasta `hasta` (o ahora), con el detalle. */
  async _movimientosEfectivo(distribuidoraId, sesion, hasta = null) {
    const desde = sesion.abierta_at;
    const fin = hasta || new Date(Date.now() + 60000);
    const lineas = [];

    const [rend] = await pool.query(
      `SELECT r.id, r.created_at, r.camion_asignado, r.efectivo_rendido, u.full_name AS usuario
       FROM reparto_rendiciones r LEFT JOIN users u ON u.id = r.usuario_id
       WHERE r.distribuidora_id = ? AND r.created_at >= ? AND r.created_at < ? AND r.efectivo_rendido > 0`,
      [distribuidoraId, desde, fin],
    );
    for (const r of rend) lineas.push({ origen: "RENDICION", fecha: r.created_at, concepto: `Rendición ${r.camion_asignado}`, usuario: r.usuario, importe: r2(r.efectivo_rendido) });

    const [cob] = await pool.query(
      `SELECT m.id, m.created_at, m.monto, c.nombre_fantasia, u.full_name AS usuario
       FROM cuenta_corriente_movimientos m
       JOIN clientes_comercios c ON c.id = m.cliente_comercio_id
       LEFT JOIN users u ON u.id = m.registrado_por_user_id
       WHERE m.distribuidora_id = ? AND m.tipo = 'CREDITO_PAGO' AND m.metodo_pago = 'EFECTIVO'
         AND (m.observaciones IS NULL OR m.observaciones NOT LIKE 'Cobro en calle%')
         AND m.created_at >= ? AND m.created_at < ?`,
      [distribuidoraId, desde, fin],
    );
    for (const m of cob) lineas.push({ origen: "COBRANZA", fecha: m.created_at, concepto: `Cobranza ${m.nombre_fantasia}`, usuario: m.usuario, importe: r2(m.monto) });

    if (await existenTablas(["proveedor_movimientos", "proveedores"])) {
      const [pag] = await pool.query(
        `SELECT m.created_at, m.monto, COALESCE(p.nombre_fantasia, p.razon_social) AS proveedor, u.full_name AS usuario
         FROM proveedor_movimientos m
         JOIN proveedores p ON p.id = m.proveedor_id
         LEFT JOIN users u ON u.id = m.registrado_por
         WHERE m.distribuidora_id = ? AND m.tipo = 'PAGO' AND m.metodo_pago = 'EFECTIVO' AND m.created_at >= ? AND m.created_at < ?`,
        [distribuidoraId, desde, fin],
      );
      for (const m of pag) lineas.push({ origen: "PAGO_PROVEEDOR", fecha: m.created_at, concepto: `Pago a ${m.proveedor}`, usuario: m.usuario, importe: -r2(m.monto) });
    }

    const [gas] = await pool.query(
      `SELECT g.id, g.created_at, g.monto, g.categoria, g.descripcion, u.full_name AS usuario
       FROM gastos g LEFT JOIN users u ON u.id = g.usuario_id
       WHERE g.distribuidora_id = ? AND g.medio_pago = 'EFECTIVO' AND g.created_at >= ? AND g.created_at < ?`,
      [distribuidoraId, desde, fin],
    );
    for (const g of gas) lineas.push({ origen: "GASTO", id: g.id, fecha: g.created_at, concepto: `${g.categoria}${g.descripcion ? `: ${g.descripcion}` : ""}`, usuario: g.usuario, importe: -r2(g.monto) });

    const [man] = await pool.query(
      `SELECT cm.id, cm.created_at, cm.tipo, cm.monto, cm.descripcion, u.full_name AS usuario
       FROM caja_movimientos cm LEFT JOIN users u ON u.id = cm.usuario_id
       WHERE cm.distribuidora_id = ? AND cm.sesion_id = ?`,
      [distribuidoraId, sesion.id],
    );
    for (const m of man)
      lineas.push({ origen: "MANUAL", id: m.id, tipo: m.tipo, fecha: m.created_at, concepto: `${MOV_TEXTO[m.tipo]}${m.descripcion ? `: ${m.descripcion}` : ""}`, usuario: m.usuario, importe: r2(MOV_ENTRA[m.tipo] * Number(m.monto)) });

    lineas.sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
    const ingresos = r2(lineas.filter((l) => l.importe > 0).reduce((a, l) => a + l.importe, 0));
    const egresos = r2(lineas.filter((l) => l.importe < 0).reduce((a, l) => a - l.importe, 0));
    return { lineas, ingresos, egresos, esperado: r2(Number(sesion.saldo_inicial) + ingresos - egresos) };
  }

  /** La caja abierta (con sus movimientos y el saldo esperado) o null, y las últimas cerradas. */
  async caja(distribuidoraId) {
    const s = await this._abierta(distribuidoraId);
    const [cerradas] = await pool.query(
      `SELECT s.id, s.abierta_at, s.cerrada_at, s.saldo_inicial, s.esperado, s.contado, s.diferencia, s.observaciones, u.full_name AS cerrada_por
       FROM caja_sesiones s LEFT JOIN users u ON u.id = s.cerrada_por
       WHERE s.distribuidora_id = ? AND s.estado = 'CERRADA' ORDER BY s.cerrada_at DESC LIMIT 15`,
      [distribuidoraId],
    );
    const historial = cerradas.map((c) => ({ ...c, saldo_inicial: Number(c.saldo_inicial), esperado: Number(c.esperado), contado: Number(c.contado), diferencia: Number(c.diferencia) }));
    if (!s) {
      return { abierta: null, sugerido_inicial: historial[0] ? historial[0].contado : 0, historial };
    }
    const mov = await this._movimientosEfectivo(distribuidoraId, s);
    return {
      abierta: { id: s.id, abierta_at: s.abierta_at, saldo_inicial: Number(s.saldo_inicial), ...mov },
      historial,
    };
  }

  async abrir(distribuidoraId, userId, body) {
    const { saldo_inicial } = z.object({ saldo_inicial: z.coerce.number().min(0).max(9999999999) }).parse(body);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(`SELECT id FROM distribuidoras WHERE id = ? FOR UPDATE`, [distribuidoraId]);
      if (await this._abierta(distribuidoraId, conn)) throw httpError(409, "Ya hay una caja abierta");
      const [res] = await conn.query(`INSERT INTO caja_sesiones (distribuidora_id, saldo_inicial, abierta_por) VALUES (?, ?, ?)`, [
        distribuidoraId,
        r2(saldo_inicial),
        userId,
      ]);
      await conn.commit();
      return { id: res.insertId, saldo_inicial: r2(saldo_inicial) };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async movimientoManual(distribuidoraId, userId, body) {
    const d = z
      .object({
        tipo: z.enum(["APORTE", "RETIRO", "DEPOSITO_BANCO", "OTRO_INGRESO", "OTRO_EGRESO"]),
        monto: z.coerce.number().positive("El importe tiene que ser mayor a 0").max(9999999999),
        descripcion: z.string().trim().max(150).optional().nullable(),
      })
      .parse(body);
    const s = await this._abierta(distribuidoraId);
    if (!s) throw httpError(409, "Primero abrí la caja");
    const [res] = await pool.query(
      `INSERT INTO caja_movimientos (distribuidora_id, sesion_id, tipo, monto, descripcion, usuario_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [distribuidoraId, s.id, d.tipo, r2(d.monto), d.descripcion || null, userId],
    );
    return { id: res.insertId };
  }

  async borrarMovimiento(distribuidoraId, id) {
    const s = await this._abierta(distribuidoraId);
    if (!s) throw httpError(409, "La caja está cerrada");
    const [res] = await pool.query(`DELETE FROM caja_movimientos WHERE id = ? AND distribuidora_id = ? AND sesion_id = ?`, [id, distribuidoraId, s.id]);
    if (!res.affectedRows) throw httpError(404, "Solo se pueden borrar movimientos de la caja abierta");
    return { id };
  }

  /** Cierre con arqueo: lo contado contra lo esperado. */
  async cerrar(distribuidoraId, userId, body) {
    const { contado, observaciones } = z
      .object({ contado: z.coerce.number().min(0).max(9999999999), observaciones: z.string().trim().max(255).optional().nullable() })
      .parse(body);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const s = await this._abierta(distribuidoraId, conn, true);
      if (!s) throw httpError(409, "No hay una caja abierta");
      const ahora = new Date();
      const { esperado, ingresos, egresos } = await this._movimientosEfectivo(distribuidoraId, s, ahora);
      const diferencia = r2(contado - esperado);
      await conn.query(
        `UPDATE caja_sesiones SET estado = 'CERRADA', esperado = ?, contado = ?, diferencia = ?, cerrada_por = ?, cerrada_at = ?, observaciones = ?
         WHERE id = ? AND distribuidora_id = ?`,
        [esperado, r2(contado), diferencia, userId, ahora, observaciones || null, s.id, distribuidoraId],
      );
      await conn.commit();
      return { id: s.id, saldo_inicial: Number(s.saldo_inicial), ingresos, egresos, esperado, contado: r2(contado), diferencia };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // ───────────── Gastos ─────────────

  categorias() {
    return CATEGORIAS_GASTO;
  }

  async gastos(distribuidoraId, { desde, hasta, categoria } = {}) {
    const hoy = hoyAR();
    const d = fechaOk(desde) || `${hoy.slice(0, 7)}-01`;
    const h = fechaOk(hasta) || hoy;
    const where = ["g.distribuidora_id = ?", "g.fecha BETWEEN ? AND ?"];
    const params = [distribuidoraId, d, h];
    if (categoria) {
      where.push("g.categoria = ?");
      params.push(String(categoria).slice(0, 40));
    }
    const [rows] = await pool.query(
      `SELECT g.*, u.full_name AS usuario FROM gastos g LEFT JOIN users u ON u.id = g.usuario_id
       WHERE ${where.join(" AND ")} ORDER BY g.fecha DESC, g.id DESC LIMIT 1000`,
      params,
    );
    const lista = rows.map((g) => ({ ...g, fecha: iso(g.fecha), monto: Number(g.monto) }));
    const porCategoria = {};
    for (const g of lista) porCategoria[g.categoria] = r2((porCategoria[g.categoria] || 0) + g.monto);
    return { desde: d, hasta: h, total: r2(lista.reduce((a, g) => a + g.monto, 0)), por_categoria: porCategoria, gastos: lista };
  }

  async crearGasto(distribuidoraId, userId, body) {
    const d = gastoSchema.parse(body);
    const [res] = await pool.query(
      `INSERT INTO gastos (distribuidora_id, fecha, categoria, descripcion, monto, medio_pago, camion, comprobante, usuario_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [distribuidoraId, d.fecha, d.categoria, d.descripcion || null, r2(d.monto), d.medio_pago, d.camion || null, d.comprobante || null, userId],
    );
    return { id: res.insertId };
  }

  /** Un gasto en efectivo de una caja ya cerrada no se borra: cambiaría un arqueo hecho. */
  async borrarGasto(distribuidoraId, id, userId = null) {
    const [[g]] = await pool.query(`SELECT * FROM gastos WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    if (!g) throw httpError(404, "Gasto no encontrado");
    if (g.medio_pago === "EFECTIVO") {
      const s = await this._abierta(distribuidoraId);
      if (!s || new Date(g.created_at) < new Date(s.abierta_at)) {
        throw httpError(409, "Ese gasto en efectivo ya está en una caja cerrada: cargá un movimiento que lo compense");
      }
    }
    // Queda una copia en la papelera (migración 020) para poder restaurarlo
    const fecha = iso(g.fecha);
    await require("./papelera.service").guardarCopia(
      pool,
      distribuidoraId,
      userId,
      "GASTO",
      `${g.categoria}${g.descripcion ? ` · ${g.descripcion}` : ""} · $${Number(g.monto).toLocaleString("es-AR")} (${fecha.split("-").reverse().join("/")})`,
      { ...g, fecha, monto: Number(g.monto) },
    );
    await pool.query(`DELETE FROM gastos WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    return { id };
  }

  // ───────────── Rentabilidad ─────────────

  /**
   * Ventas, costo de lo vendido, margen, gastos y mermas de un período.
   * Ventas = pedidos no cancelados ni pendientes creados en el período (con las devoluciones ya descontadas).
   * Con `sin_iva` se descuenta el IVA de las ventas (los costos de compra ya son netos).
   */
  async rentabilidad(distribuidoraId, { desde, hasta, sin_iva } = {}) {
    const hoy = hoyAR();
    const d = fechaOk(desde) || `${hoy.slice(0, 7)}-01`;
    const h = fechaOk(hasta) || hoy;
    const conCostoGuardado = await existenTablas(["gastos"]);
    const conAlicuota = await existenTablas(["arca_config"]);
    // Por defecto se descuenta el IVA si la distribuidora es Responsable Inscripta
    let descontarIva = sin_iva === undefined ? null : ["1", "true", true].includes(sin_iva);
    if (descontarIva === null) {
      descontarIva = false;
      if (conAlicuota) {
        const [[cfg]] = await pool.query(`SELECT condicion_iva FROM arca_config WHERE distribuidora_id = ?`, [distribuidoraId]);
        descontarIva = cfg?.condicion_iva === "RESPONSABLE_INSCRIPTO";
      }
    }
    const [items] = await pool.query(
      `SELECT pi.producto_id, pi.nombre_snapshot, pi.cantidad, pi.subtotal,
              ${conCostoGuardado ? "pi.costo_unitario" : "NULL"} AS costo_guardado,
              pr.costo_reposicion, ${conAlicuota ? "pr.alicuota_iva" : "21"} AS alicuota,
              cat.nombre AS categoria, p.cliente_comercio_id, c.nombre_fantasia AS comercio, c.zona_reparto,
              p.preventista_id, u.full_name AS vendedor, p.origen
       FROM pedido_items pi
       JOIN pedidos p ON p.id = pi.pedido_id
       LEFT JOIN productos pr ON pr.id = pi.producto_id
       LEFT JOIN categorias cat ON cat.id = pr.categoria_id
       LEFT JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       LEFT JOIN users u ON u.id = p.preventista_id
       WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL
         AND p.estado IN ('CONFIRMADO','EN_PREPARACION','DESPACHADO','ENTREGADO')
         AND p.created_at >= ${deAR("?")} AND p.created_at < ${deAR("DATE_ADD(?, INTERVAL 1 DAY)")}
         AND pi.cantidad > 0`,
      [distribuidoraId, d, h],
    );

    const grupos = { categoria: new Map(), producto: new Map(), comercio: new Map(), vendedor: new Map(), zona: new Map() };
    const sumar = (mapa, clave, nombre, venta, costo, unidades = 0) => {
      const x = mapa.get(clave) || { nombre, venta: 0, costo: 0, unidades: 0 };
      x.venta += venta;
      x.costo += costo;
      x.unidades += unidades;
      mapa.set(clave, x);
    };
    let venta = 0;
    let costo = 0;
    let estimado = 0;
    let sinCosto = 0;
    for (const it of items) {
      const bruto = Number(it.subtotal);
      const neto = descontarIva ? bruto / (1 + Number(it.alicuota ?? 21) / 100) : bruto;
      let unit = it.costo_guardado != null ? Number(it.costo_guardado) : null;
      if (unit === null) {
        unit = Number(it.costo_reposicion || 0);
        estimado += neto;
      }
      if (!(unit > 0)) sinCosto += neto;
      const c = unit * Number(it.cantidad);
      venta += neto;
      costo += c;
      sumar(grupos.categoria, it.categoria || "Sin categoría", it.categoria || "Sin categoría", neto, c);
      sumar(grupos.producto, it.producto_id || it.nombre_snapshot, it.nombre_snapshot, neto, c, Number(it.cantidad));
      sumar(grupos.comercio, it.cliente_comercio_id || "consumidor", it.comercio || "Consumidor final / web", neto, c);
      sumar(grupos.vendedor, it.preventista_id || it.origen, it.vendedor || { WEB_B2B: "Portal web", WEB_MINORISTA: "Tienda web", WHATSAPP_IA: "Bot de WhatsApp", ADMIN_MANUAL: "Oficina", CALLE_APP: "Sin vendedor" }[it.origen] || "Sin vendedor", neto, c);
      sumar(grupos.zona, it.zona_reparto || "Sin zona", it.zona_reparto || "Sin zona", neto, c);
    }
    const fila = (x) => {
      const margen = r2(x.venta - x.costo);
      return { nombre: x.nombre, venta: r2(x.venta), costo: r2(x.costo), margen, margen_pct: x.venta > 0 ? r2((margen / x.venta) * 100) : 0, ...(x.unidades ? { unidades: x.unidades } : {}) };
    };
    const ordenar = (mapa) => [...mapa.values()].map(fila).sort((a, b) => b.margen - a.margen);

    const [[g]] = await pool.query(`SELECT COALESCE(SUM(monto), 0) AS total FROM gastos WHERE distribuidora_id = ? AND fecha BETWEEN ? AND ?`, [distribuidoraId, d, h]);
    const [gCat] = await pool.query(
      `SELECT categoria, SUM(monto) AS total FROM gastos WHERE distribuidora_id = ? AND fecha BETWEEN ? AND ? GROUP BY categoria ORDER BY total DESC`,
      [distribuidoraId, d, h],
    );
    let mermas = 0;
    if (await existenTablas(["stock_ajustes"])) {
      const [[m]] = await pool.query(
        `SELECT COALESCE(SUM(CASE WHEN cantidad < 0 THEN -cantidad * costo_unitario ELSE 0 END), 0) AS perdidas
         FROM stock_ajustes WHERE distribuidora_id = ? AND created_at >= ${deAR("?")} AND created_at < ${deAR("DATE_ADD(?, INTERVAL 1 DAY)")}`,
        [distribuidoraId, d, h],
      );
      mermas = r2(m.perdidas);
    }
    const margen = r2(venta - costo);
    const gastos = r2(g.total);
    const productos = ordenar(grupos.producto);
    return {
      desde: d,
      hasta: h,
      sin_iva: descontarIva,
      ventas: r2(venta),
      costo: r2(costo),
      margen_bruto: margen,
      margen_pct: venta > 0 ? r2((margen / venta) * 100) : 0,
      gastos,
      gastos_por_categoria: gCat.map((x) => ({ categoria: x.categoria, total: r2(x.total) })),
      mermas,
      resultado: r2(margen - gastos - mermas),
      avisos: {
        ventas_con_costo_estimado: r2(estimado),
        ventas_sin_costo: r2(sinCosto),
      },
      por_categoria: ordenar(grupos.categoria),
      por_vendedor: ordenar(grupos.vendedor),
      por_zona: ordenar(grupos.zona),
      por_comercio: ordenar(grupos.comercio).slice(0, 20),
      productos_mas_rentables: productos.slice(0, 15),
      productos_menos_rentables: [...productos].filter((p) => p.venta > 0).sort((a, b) => a.margen_pct - b.margen_pct).slice(0, 10),
    };
  }
}

module.exports = new FinanzasService();
module.exports.CATEGORIAS_GASTO = CATEGORIAS_GASTO;
