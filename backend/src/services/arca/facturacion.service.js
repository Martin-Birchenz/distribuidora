const { z } = require("zod");
const pool = require("../../config/db");
const ws = require("./arca.ws");
const { existenTablas } = require("../../utils/esquema");

/**
 * Facturación electrónica con ARCA (WSFEv1), por delegación: MB Software firma con su
 * certificado y cada distribuidora le delega "Facturación Electrónica" en ARCA.
 *
 * Reglas:
 * - Los precios de venta son finales (IVA incluido): lo facturado coincide con el pedido
 *   y con lo debitado en la cuenta corriente.
 * - Emisor Responsable Inscripto: A si el comercio es Responsable Inscripto con CUIT, si no B.
 *   Monotributo o Exento: C (sin IVA discriminado).
 * - El número lo da ARCA (último autorizado + 1). Las emisiones de una misma distribuidora
 *   se hacen de a una (bloqueo de su fila de configuración) para no saltear ni repetir números.
 * - Nunca se guarda un comprobante sin CAE aprobado.
 * - Antes de pedir el CAE se guarda el intento: si se corta la respuesta, la próxima emisión
 *   le pregunta a ARCA por ese número y lo recupera en vez de emitir otro.
 */

const COND = { RESPONSABLE_INSCRIPTO: 1, EXENTO: 4, CONSUMIDOR_FINAL: 5, MONOTRIBUTO: 6 };
const COND_TEXTO = { 1: "IVA Responsable Inscripto", 4: "IVA Sujeto Exento", 5: "Consumidor Final", 6: "Responsable Monotributo" };
const TIPOS = {
  1: { letra: "A", nombre: "Factura", cod: "01" },
  6: { letra: "B", nombre: "Factura", cod: "06" },
  11: { letra: "C", nombre: "Factura", cod: "11" },
  3: { letra: "A", nombre: "Nota de crédito", cod: "03" },
  8: { letra: "B", nombre: "Nota de crédito", cod: "08" },
  13: { letra: "C", nombre: "Nota de crédito", cod: "13" },
};
const NC_DE = { 1: 3, 6: 8, 11: 13 };
// Lo acreditado de la factura `f`. Con notas parciales sigue vigente hasta llegar al total.
const ACREDITADO = `(SELECT COALESCE(SUM(n.total), 0) FROM facturas_arca n WHERE n.asociada_id = f.id)`;

function httpError(status, message, extra) {
  const e = new Error(message);
  e.statusCode = status;
  if (extra) Object.assign(e, extra);
  return e;
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const { soloDigitos, cuitValido } = require("../../utils/cuit");

/** Fecha de hoy en Argentina (YYYY-MM-DD). */
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const numeroFmt = (pv, n) => `${String(pv).padStart(5, "0")}-${String(n).padStart(8, "0")}`;

/**
 * Desglose de IVA desde precios finales: por cada alícuota, base = total ÷ (1 + alícuota)
 * e IVA = total − base, así neto + IVA da exacto el total.
 */
function desglosar(items) {
  const grupos = new Map();
  for (const it of items) {
    const a = Number(it.alicuota ?? 21);
    grupos.set(a, r2((grupos.get(a) || 0) + Number(it.subtotal)));
  }
  const ivas = [...grupos.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([alicuota, total]) => {
      const base = r2(total / (1 + alicuota / 100));
      return { alicuota, base, importe: r2(total - base), total };
    });
  const total = r2(ivas.reduce((a, g) => a + g.total, 0));
  const neto = r2(ivas.reduce((a, g) => a + g.base, 0));
  return { ivas, neto, iva: r2(total - neto), total };
}

const PROBAR_Y_ACTIVAR = "Probar y activar";

/** Traduce el primer paso que falló a algo que la distribuidora pueda resolver. */
function explicar(pasos) {
  const i = pasos.findIndex((p) => !p.ok);
  const detalle = String(pasos[i].detalle || "");
  if (i < 3) return "No pudimos conectar con ARCA. No es un problema de tus datos: probá de nuevo en unos minutos y, si sigue, escribinos.";
  if (/\b600\b|relaciones|ValidacionDeToken|no autorizad/i.test(detalle)) {
    return "ARCA dice que todavía no delegaste el servicio. Revisá el paso 3 (Nueva relación → Facturación Electrónica). Si lo hiciste recién, puede tardar unos minutos.";
  }
  if (/\b11002\b|punto de venta|PtoVta/i.test(detalle)) {
    return "ARCA no reconoce ese punto de venta. Revisá el paso 2: el número tiene que ser el mismo y el sistema, de tipo Web Services.";
  }
  return `ARCA respondió: ${detalle}`;
}

const configSchema = z.object({
  cuit: z.string().trim().refine(cuitValido, "CUIT inválido (revisá los 11 números)").optional(),
  razon_social: z.string().trim().min(2).max(180).optional(),
  domicilio_fiscal: z.string().trim().max(255).optional().nullable(),
  condicion_iva: z.enum(["RESPONSABLE_INSCRIPTO", "MONOTRIBUTO", "EXENTO"]).optional(),
  ingresos_brutos: z.string().trim().max(40).optional().nullable(),
  inicio_actividades: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  punto_venta: z.coerce.number().int().min(1).max(99998).optional(),
  delegacion_confirmada: z.boolean().optional(),
});

class FacturacionService {
  async config(distribuidoraId) {
    const [[c]] = await pool.query(`SELECT * FROM arca_config WHERE distribuidora_id = ?`, [distribuidoraId]);
    const representante = process.env.ARCA_CUIT_REPRESENTANTE || null;
    if (c) return { ...c, habilitada: Boolean(c.habilitada), delegacion_confirmada: Boolean(c.delegacion_confirmada), representante };
    // Primera vez: se precargan los datos de la distribuidora
    const [[d]] = await pool.query(`SELECT razon_social, cuit FROM distribuidoras WHERE id = ?`, [distribuidoraId]);
    return {
      distribuidora_id: distribuidoraId,
      cuit: d?.cuit || null,
      razon_social: d?.razon_social || null,
      condicion_iva: "RESPONSABLE_INSCRIPTO",
      punto_venta: null,
      ambiente: "HOMO",
      habilitada: false,
      delegacion_confirmada: false,
      nueva: true,
      representante,
    };
  }

  /** Pedidos de los últimos 60 días listos para facturar y todavía sin factura vigente. */
  async pendientes(distribuidoraId) {
    const c = await this.config(distribuidoraId);
    const [rows] = await pool.query(
      `SELECT p.id, p.numero_pedido, p.estado, p.total, p.created_at,
              COALESCE(cc.razon_social, cc.nombre_fantasia, p.guest_nombre, 'Consumidor final') AS comercio,
              cc.cuit, cc.condicion_iva
       FROM pedidos p LEFT JOIN clientes_comercios cc ON cc.id = p.cliente_comercio_id
       WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL
         AND p.estado IN ('CONFIRMADO', 'EN_PREPARACION', 'DESPACHADO', 'ENTREGADO')
         AND p.created_at >= DATE_SUB(NOW(), INTERVAL 60 DAY)
         AND NOT EXISTS (
           SELECT 1 FROM facturas_arca f
           WHERE f.distribuidora_id = p.distribuidora_id AND f.pedido_id = p.id AND f.ambiente = ? AND f.cbte_tipo IN (1, 6, 11)
             AND f.total > ${ACREDITADO})
       ORDER BY p.created_at DESC LIMIT 300`,
      [distribuidoraId, c.ambiente],
    );
    return rows.map((r) => ({
      ...r,
      total: Number(r.total),
      falta_condicion: Boolean(r.cuit) && !r.condicion_iva,
    }));
  }

  /** Lo que todavía falta para poder facturar (para guiar al usuario). */
  faltantes(c) {
    const f = [];
    if (!cuitValido(c.cuit)) f.push("CUIT de la distribuidora");
    if (!c.razon_social) f.push("Razón social");
    if (!c.punto_venta) f.push("Punto de venta (tipo Web Services)");
    if (!c.domicilio_fiscal) f.push("Domicilio fiscal");
    if (!c.delegacion_confirmada) f.push("Delegar el servicio en ARCA a MB Software");
    if (!c.habilitada) f.push(PROBAR_Y_ACTIVAR);
    return f;
  }

  /**
   * Se factura con un único certificado: cualquier CUIT que haya delegado el servicio funcionaría.
   * Por eso nadie puede poner el de otra distribuidora ni el de MB Software.
   */
  async validarCuitPropio(distribuidoraId, cuit) {
    const c = soloDigitos(cuit);
    if (c === soloDigitos(process.env.ARCA_CUIT_REPRESENTANTE)) throw httpError(409, "Ese es el CUIT de MB Software. Poné el de tu distribuidora.");
    const [otras] = await pool.query(
      `SELECT d.id FROM distribuidoras d LEFT JOIN arca_config a ON a.distribuidora_id = d.id
       WHERE d.id <> ? AND ? IN (REPLACE(REPLACE(COALESCE(a.cuit, ''), '-', ''), ' ', ''), REPLACE(REPLACE(COALESCE(d.cuit, ''), '-', ''), ' ', '')) LIMIT 1`,
      [distribuidoraId, c],
    );
    if (otras.length) throw httpError(409, "Ese CUIT ya lo usa otra distribuidora en Gestor Mayorista. Si es tuyo, escribinos y lo resolvemos.");
  }

  /** Prueba la conexión real (solo consulta, no emite) y, si anda, pasa la distribuidora a producción. */
  async activar(distribuidoraId, rol) {
    const c = await this.config(distribuidoraId);
    const faltan = this.faltantes(c).filter((f) => f !== PROBAR_Y_ACTIVAR);
    if (faltan.length) throw httpError(400, `Primero completá y guardá: ${faltan.join(", ")}.`);
    if (rol !== "SUPERADMIN") await this.validarCuitPropio(distribuidoraId, c.cuit);
    const pasos = await ws.diagnosticar({
      ambiente: "PROD", cuit: soloDigitos(c.cuit), ptoVta: c.punto_venta, cbteTipo: c.condicion_iva === "RESPONSABLE_INSCRIPTO" ? 6 : 11,
    });
    if (!pasos.every((p) => p.ok)) {
      console.warn(`[arca] distribuidora ${distribuidoraId} no se pudo activar:`, pasos.find((p) => !p.ok)?.detalle);
      return { activada: false, mensaje: explicar(pasos) };
    }
    // Con el CUIT en el WHERE: si lo cambiaron mientras se probaba, no se activa uno sin probar.
    const [r] = await pool.query(
      `UPDATE arca_config SET ambiente = 'PROD', habilitada = 1 WHERE distribuidora_id = ? AND cuit = ? AND punto_venta = ?`,
      [distribuidoraId, c.cuit, c.punto_venta],
    );
    // affectedRows 0 también si ya estaba activa con los mismos datos
    const ahora = r.affectedRows ? null : await this.config(distribuidoraId);
    if (ahora && !(ahora.habilitada && ahora.ambiente === "PROD" && ahora.cuit === c.cuit)) {
      throw httpError(409, "Los datos cambiaron mientras probábamos. Guardalos y probá de nuevo.");
    }
    return { activada: true, mensaje: "¡Listo! Ya podés emitir facturas reales." };
  }

  async guardarConfig(distribuidoraId, body, rol) {
    const data = configSchema.parse(body);
    const actual = await this.config(distribuidoraId);
    const v = { ...actual, ...data };
    if (rol !== "SUPERADMIN" && soloDigitos(v.cuit) !== soloDigitos(actual.cuit)) {
      await this.validarCuitPropio(distribuidoraId, v.cuit);
      // Un CUIT nuevo no hereda la activación del anterior.
      await pool.query(`UPDATE arca_config SET ambiente = 'HOMO', habilitada = 0 WHERE distribuidora_id = ?`, [distribuidoraId]);
    }
    await pool.query(
      `INSERT INTO arca_config (distribuidora_id, cuit, razon_social, domicilio_fiscal, condicion_iva, ingresos_brutos, inicio_actividades, punto_venta, delegacion_confirmada)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE cuit = VALUES(cuit), razon_social = VALUES(razon_social), domicilio_fiscal = VALUES(domicilio_fiscal),
         condicion_iva = VALUES(condicion_iva), ingresos_brutos = VALUES(ingresos_brutos), inicio_actividades = VALUES(inicio_actividades),
         punto_venta = VALUES(punto_venta), delegacion_confirmada = VALUES(delegacion_confirmada)`,
      [
        distribuidoraId,
        soloDigitos(v.cuit) || null,
        v.razon_social || null,
        v.domicilio_fiscal || null,
        v.condicion_iva,
        v.ingresos_brutos || null,
        v.inicio_actividades || null,
        v.punto_venta || null,
        v.delegacion_confirmada ? 1 : 0,
      ],
    );
    return this.config(distribuidoraId);
  }

  /** Ajuste a mano del SuperAdmin. La distribuidora lo hace sola con activar(). */
  async definirAmbiente(distribuidoraId, { ambiente, habilitada }) {
    const amb = ambiente === "PROD" ? "PROD" : "HOMO";
    await pool.query(
      `INSERT INTO arca_config (distribuidora_id, ambiente, habilitada) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE ambiente = VALUES(ambiente), habilitada = VALUES(habilitada)`,
      [distribuidoraId, amb, habilitada ? 1 : 0],
    );
    return this.config(distribuidoraId);
  }

  async diagnostico(distribuidoraId) {
    const c = await this.config(distribuidoraId);
    const tipo = c.condicion_iva === "RESPONSABLE_INSCRIPTO" ? 6 : 11;
    const pasos = await ws.diagnosticar({ ambiente: c.ambiente, cuit: soloDigitos(c.cuit), ptoVta: c.punto_venta, cbteTipo: tipo });
    return { ambiente: c.ambiente, pasos, faltantes: this.faltantes(c) };
  }

  // ─────────────── Armado del comprobante ───────────────

  async datosPedido(distribuidoraId, pedidoId) {
    const [[p]] = await pool.query(
      `SELECT p.id, p.numero_pedido, p.estado, p.total, p.cliente_comercio_id, p.guest_nombre, p.guest_direccion,
              c.nombre_fantasia, c.razon_social, c.cuit, c.direccion, c.condicion_iva
       FROM pedidos p LEFT JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       WHERE p.id = ? AND p.distribuidora_id = ? AND p.deleted_at IS NULL`,
      [pedidoId, distribuidoraId],
    );
    if (!p) throw httpError(404, "Pedido no encontrado");
    const [items] = await pool.query(
      `SELECT pi.sku_snapshot AS sku, pi.nombre_snapshot AS descripcion, pi.unidad_snapshot AS unidad, pi.cantidad,
              pi.precio_unitario, pi.subtotal, COALESCE(pr.alicuota_iva, 21) AS alicuota
       FROM pedido_items pi LEFT JOIN productos pr ON pr.id = pi.producto_id
       WHERE pi.pedido_id = ? ORDER BY pi.id`,
      [pedidoId],
    );
    return { pedido: p, items: items.map((i) => ({ ...i, subtotal: Number(i.subtotal), precio_unitario: Number(i.precio_unitario), alicuota: Number(i.alicuota) })) };
  }

  /** Decide tipo, receptor y montos; devuelve también qué falta para poder emitir. */
  async vistaPrevia(distribuidoraId, pedidoId, { receptor_cond_iva } = {}) {
    const c = await this.config(distribuidoraId);
    const { pedido, items } = await this.datosPedido(distribuidoraId, pedidoId);
    const problemas = [];
    if (["CANCELADO", "PENDIENTE_APROBACION"].includes(pedido.estado)) {
      problemas.push(pedido.estado === "CANCELADO" ? "El pedido está anulado" : "El pedido todavía no está aprobado");
    }
    const [[ya]] = await pool.query(
      `SELECT f.id, f.cbte_tipo, f.punto_venta, f.numero FROM facturas_arca f
       WHERE f.distribuidora_id = ? AND f.pedido_id = ? AND f.ambiente = ? AND f.cbte_tipo IN (1, 6, 11)
         AND f.total > ${ACREDITADO}
       LIMIT 1`,
      [distribuidoraId, pedidoId, c.ambiente],
    );
    if (ya) problemas.push(`Ya está facturado: ${TIPOS[ya.cbte_tipo].nombre} ${TIPOS[ya.cbte_tipo].letra} ${numeroFmt(ya.punto_venta, ya.numero)}`);

    const cuitReceptor = soloDigitos(pedido.cuit);
    const tieneCuit = cuitValido(cuitReceptor);
    let condReceptor = receptor_cond_iva || pedido.condicion_iva || (tieneCuit ? null : "CONSUMIDOR_FINAL");
    if (!condReceptor) problemas.push("Falta la condición frente al IVA del comercio");
    if (pedido.cuit && !tieneCuit) problemas.push("El CUIT del comercio no es válido");

    const emisorRI = c.condicion_iva === "RESPONSABLE_INSCRIPTO";
    const tipo = !emisorRI ? 11 : condReceptor === "RESPONSABLE_INSCRIPTO" && tieneCuit ? 1 : 6;
    const montos = tipo === 11 ? { ivas: [], neto: r2(items.reduce((a, i) => a + i.subtotal, 0)), iva: 0, total: r2(items.reduce((a, i) => a + i.subtotal, 0)) } : desglosar(items);
    if (Math.abs(montos.total - Number(pedido.total)) > 0.05) problemas.push("Los renglones no suman el total del pedido");
    if (montos.total <= 0) problemas.push("El pedido no tiene importe");

    return {
      pedido: { id: pedido.id, numero: pedido.numero_pedido, estado: pedido.estado, total: Number(pedido.total) },
      emisor: { cuit: c.cuit, razon_social: c.razon_social, condicion_iva: c.condicion_iva, punto_venta: c.punto_venta, ambiente: c.ambiente },
      tipo: { codigo: tipo, ...TIPOS[tipo] },
      receptor: {
        comercio_id: pedido.cliente_comercio_id,
        nombre: pedido.razon_social || pedido.nombre_fantasia || pedido.guest_nombre || "Consumidor final",
        domicilio: pedido.direccion || pedido.guest_direccion || null,
        doc_tipo: tieneCuit ? 80 : 99,
        doc_nro: tieneCuit ? cuitReceptor : "0",
        condicion_iva: condReceptor,
      },
      items,
      ...montos,
      problemas,
      faltantes: this.faltantes(c),
      puede_emitir: problemas.length === 0 && this.faltantes(c).length === 0,
    };
  }

  /** Guarda un comprobante autorizado y cierra su intento. `e`: lo que se le pidió a ARCA. */
  async _guardar(db, distribuidoraId, e, { cae, caeVto, observaciones = [] }) {
    const { datos } = e;
    const vto = String(caeVto || "");
    const [res] = await db.query(
      `INSERT INTO facturas_arca (distribuidora_id, ambiente, pedido_id, asociada_id, cbte_tipo, punto_venta, numero, fecha,
                                  cliente_comercio_id, receptor_nombre, receptor_domicilio, receptor_doc_tipo, receptor_doc_nro,
                                  receptor_cond_iva, neto, iva, total, iva_detalle, items, cae, cae_vencimiento, observaciones, emitida_por)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        distribuidoraId,
        e.ambiente,
        datos.pedidoId || null,
        datos.asociadaId || null,
        datos.cbteTipo,
        e.ptoVta,
        e.numero,
        e.fecha,
        datos.receptor.comercio_id || null,
        String(datos.receptor.nombre || "").slice(0, 180),
        datos.receptor.domicilio ? String(datos.receptor.domicilio).slice(0, 255) : null,
        datos.receptor.doc_tipo,
        datos.receptor.doc_nro,
        COND[datos.receptor.condicion_iva] || 5,
        datos.neto,
        datos.iva,
        datos.total,
        JSON.stringify(datos.ivas),
        JSON.stringify(datos.items),
        cae,
        vto.length === 8 ? `${vto.slice(0, 4)}-${vto.slice(4, 6)}-${vto.slice(6, 8)}` : vto,
        observaciones.length ? observaciones.join(" | ").slice(0, 500) : null,
        e.userId || null,
      ],
    );
    await this._cerrarIntento(db, distribuidoraId);
    return res.insertId;
  }

  _cerrarIntento(db, distribuidoraId) {
    return db.query(`DELETE FROM arca_intentos WHERE distribuidora_id = ?`, [distribuidoraId]);
  }

  /** Si la emisión anterior quedó sin respuesta, le pregunta a ARCA qué pasó. Devuelve el comprobante recuperado o null. */
  async _recuperar(distribuidoraId, ambiente) {
    const [[fila]] = await pool.query(`SELECT emision FROM arca_intentos WHERE distribuidora_id = ?`, [distribuidoraId]);
    if (!fila) return null;
    const e = typeof fila.emision === "string" ? JSON.parse(fila.emision) : fila.emision;
    // Uno de prueba no tiene que frenar las facturas reales
    if (e.ambiente === "HOMO" && ambiente === "PROD") {
      await this._cerrarIntento(pool, distribuidoraId);
      return null;
    }
    const c = await ws.consultarComprobante({ ambiente: e.ambiente, cuit: e.cuit, ptoVta: e.ptoVta, cbteTipo: e.datos.cbteTipo, cbteNro: e.numero });
    // El número pudo haberlo usado otro sistema del cliente: solo vale si es el mismo comprobante
    const esElMismo =
      c && c.fecha === e.fecha.replace(/-/g, "") && Math.abs(c.total - e.datos.total) < 0.005 && Number(c.docNro) === Number(e.datos.receptor.doc_nro);
    if (!esElMismo) {
      await this._cerrarIntento(pool, distribuidoraId);
      return null;
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const id = await this._guardar(conn, distribuidoraId, e, c);
      await conn.commit();
      return await this.obtener(distribuidoraId, id);
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  /**
   * Emite y guarda un comprobante, con la numeración bloqueada para esta distribuidora.
   * `origen`: { pedidoId } o { asociadaId }, lo que se está facturando o acreditando.
   * `armar(c)` devuelve los datos del comprobante a partir de la configuración.
   */
  async _emitir(distribuidoraId, userId, origen, armar) {
    if (!(await existenTablas(["arca_intentos"]))) {
      throw httpError(409, "Para facturar falta aplicar la migración 025 en la base de datos (ver backend/db/migrations).");
    }
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[cfg]] = await conn.query(`SELECT * FROM arca_config WHERE distribuidora_id = ? FOR UPDATE`, [distribuidoraId]);
      if (!cfg || !cfg.habilitada) throw httpError(409, "La facturación electrónica todavía no está habilitada para esta distribuidora");
      const previa = await this._recuperar(distribuidoraId, cfg.ambiente);
      if (previa && (origen.asociadaId ? previa.asociada_id === origen.asociadaId : !previa.asociada_id && previa.pedido_id === origen.pedidoId)) {
        await conn.commit();
        return previa;
      }
      const datos = await armar(cfg);
      const cuit = soloDigitos(cfg.cuit);
      const ultimo = await ws.ultimoAutorizado({ ambiente: cfg.ambiente, cuit, ptoVta: cfg.punto_venta, cbteTipo: datos.cbteTipo });
      const e = { ambiente: cfg.ambiente, cuit, ptoVta: cfg.punto_venta, numero: ultimo + 1, fecha: hoyAR(), userId, datos };
      // Por fuera de la transacción: tiene que quedar aunque después se deshaga todo
      await pool.query(`REPLACE INTO arca_intentos (distribuidora_id, emision) VALUES (?, ?)`, [distribuidoraId, JSON.stringify(e)]);
      let r;
      try {
        r = await ws.solicitarCAE({
          ambiente: e.ambiente,
          cuit,
          ptoVta: e.ptoVta,
          cbteTipo: datos.cbteTipo,
          docTipo: datos.receptor.doc_tipo,
          docNro: datos.receptor.doc_nro,
          cbteNro: e.numero,
          fecha: e.fecha,
          total: datos.total,
          neto: datos.neto,
          iva: datos.iva,
          ivas: datos.ivas.map((g) => ({ alicuota: g.alicuota, base: g.base, importe: g.importe })),
          condIvaReceptor: COND[datos.receptor.condicion_iva] || 5,
          asociado: datos.asociado || null,
          concepto: 1,
        });
      } catch (err) {
        if (err.statusCode >= 500) err.message += " No sabemos si llegó a autorizarlo. Volvé a intentar en unos minutos: antes de emitir lo revisamos, así no sale dos veces.";
        throw err;
      }
      if (!r.aprobado) {
        // Sin motivo de rechazo no se sabe qué pasó: el intento queda para revisarlo
        const motivos = [...r.errores, ...r.observaciones];
        if (motivos.length) await this._cerrarIntento(pool, distribuidoraId);
        throw httpError(422, `ARCA rechazó el comprobante: ${motivos.join(" | ") || "sin detalle"}`);
      }
      const id = await this._guardar(conn, distribuidoraId, e, r);
      await conn.commit();
      return this.obtener(distribuidoraId, id);
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async facturarPedido(distribuidoraId, userId, pedidoId, { receptor_cond_iva } = {}) {
    // Si se indicó la condición del comercio, queda guardada para la próxima
    if (receptor_cond_iva) {
      if (!Object.keys(COND).includes(receptor_cond_iva)) throw httpError(400, "Condición frente al IVA inválida");
      await pool.query(
        `UPDATE clientes_comercios c JOIN pedidos p ON p.cliente_comercio_id = c.id
         SET c.condicion_iva = ? WHERE p.id = ? AND p.distribuidora_id = ?`,
        [receptor_cond_iva, pedidoId, distribuidoraId],
      );
    }
    return this._emitir(distribuidoraId, userId, { pedidoId: Number(pedidoId) }, async () => {
      const v = await this.vistaPrevia(distribuidoraId, pedidoId, { receptor_cond_iva });
      if (v.problemas.length) throw httpError(400, v.problemas.join(". "));
      return { pedidoId, cbteTipo: v.tipo.codigo, receptor: v.receptor, ivas: v.ivas, neto: v.neto, iva: v.iva, total: v.total, items: v.items };
    });
  }

  /** Renglones de una factura con lo que todavía se puede acreditar (descuenta las notas de crédito anteriores). */
  async acreditable(distribuidoraId, facturaId) {
    const factura = await this.obtener(distribuidoraId, facturaId);
    if (!NC_DE[factura.cbte_tipo]) throw httpError(400, "Solo se puede hacer nota de crédito de una factura");
    const [notas] = await pool.query(`SELECT items, total FROM facturas_arca WHERE asociada_id = ? AND distribuidora_id = ?`, [facturaId, distribuidoraId]);
    const acreditado = r2(notas.reduce((a, n) => a + Number(n.total), 0));
    const renglones = (factura.items || []).map((it, renglon) => ({ ...it, renglon, cantidad: Number(it.cantidad), subtotal: Number(it.subtotal) }));
    if (acreditado >= factura.total) return { factura, acreditado, renglones: renglones.map((r) => ({ ...r, cantidad: 0, subtotal: 0 })) };
    for (const n of notas) {
      for (const it of (typeof n.items === "string" ? JSON.parse(n.items) : n.items) || []) {
        const r = renglones[it.renglon];
        if (!r) continue;
        r.cantidad -= Number(it.cantidad);
        r.subtotal = r2(r.subtotal - Number(it.subtotal));
      }
    }
    return { factura, acreditado, renglones };
  }

  /**
   * Nota de crédito. Sin `pedidos` acredita todo lo que queda de la factura (la anula);
   * con [{ renglon, cantidad }] acredita solo eso. No toca stock ni cuenta corriente: eso lo hace la devolución del pedido.
   */
  async notaCredito(distribuidoraId, userId, facturaId, pedidos) {
    // Se calcula con la numeración bloqueada: dos notas a la vez no pueden acreditar lo mismo
    return this._emitir(distribuidoraId, userId, { asociadaId: Number(facturaId) }, async (cfg) => {
      const { factura: f, acreditado, renglones } = await this.acreditable(distribuidoraId, facturaId);
      if (acreditado >= f.total) throw httpError(409, "Esa factura ya tiene una nota de crédito por el total");
      if (cfg.ambiente !== f.ambiente) throw httpError(409, "La factura es de otro ambiente (pruebas / producción)");
      const items = (pedidos || renglones.filter((r) => r.cantidad > 0)).map(({ renglon, cantidad }) => {
        const r = renglones[renglon];
        if (!r) throw httpError(400, "Ese renglón no está en la factura");
        if (cantidad > r.cantidad) throw httpError(400, `De "${r.descripcion}" quedan ${r.cantidad} para acreditar`);
        // Si se acredita todo lo que queda va el resto exacto, sin diferencias por redondeo
        return { ...r, cantidad, subtotal: cantidad === r.cantidad ? r.subtotal : r2((r.subtotal / r.cantidad) * cantidad) };
      });
      const suma = r2(items.reduce((a, i) => a + i.subtotal, 0));
      if (suma <= 0) throw httpError(400, "Lo elegido no tiene importe para acreditar");
      const montos = f.cbte_tipo === 11 ? { ivas: [], neto: suma, iva: 0, total: suma } : desglosar(items.filter((i) => i.subtotal > 0));
      return {
        pedidoId: f.pedido_id,
        asociadaId: f.id,
        cbteTipo: NC_DE[f.cbte_tipo],
        receptor: {
          comercio_id: f.cliente_comercio_id,
          nombre: f.receptor_nombre,
          domicilio: f.receptor_domicilio,
          doc_tipo: f.receptor_doc_tipo,
          doc_nro: f.receptor_doc_nro,
          condicion_iva: Object.keys(COND).find((k) => COND[k] === f.receptor_cond_iva) || "CONSUMIDOR_FINAL",
        },
        ...montos,
        items,
        asociado: { tipo: f.cbte_tipo, ptoVta: f.punto_venta, nro: f.numero, cuit: cfg.cuit, fecha: f.fecha },
      };
    });
  }

  async obtener(distribuidoraId, id) {
    const [[f]] = await pool.query(`SELECT * FROM facturas_arca WHERE id = ? AND distribuidora_id = ?`, [id, distribuidoraId]);
    if (!f) throw httpError(404, "Comprobante no encontrado");
    const json = (v) => (v === null || v === undefined ? null : typeof v === "string" ? JSON.parse(v) : v);
    return {
      ...f,
      neto: Number(f.neto),
      iva: Number(f.iva),
      total: Number(f.total),
      iva_detalle: json(f.iva_detalle),
      items: json(f.items),
      tipo: TIPOS[f.cbte_tipo],
      numero_completo: numeroFmt(f.punto_venta, f.numero),
      fecha: String(f.fecha instanceof Date ? f.fecha.toISOString() : f.fecha).slice(0, 10),
    };
  }

  async listar(distribuidoraId, { mes, q } = {}) {
    const params = [distribuidoraId];
    let where = "WHERE f.distribuidora_id = ?";
    if (/^\d{4}-\d{2}$/.test(mes || "")) {
      where += " AND f.fecha >= ? AND f.fecha < DATE_ADD(?, INTERVAL 1 MONTH)";
      params.push(`${mes}-01`, `${mes}-01`);
    }
    if (q) {
      where += " AND (f.receptor_nombre LIKE ? OR f.receptor_doc_nro LIKE ? OR p.numero_pedido LIKE ?)";
      const like = `%${String(q).trim().slice(0, 60)}%`;
      params.push(like, like, like);
    }
    const [rows] = await pool.query(
      `SELECT f.id, f.ambiente, f.cbte_tipo, f.punto_venta, f.numero, f.fecha, f.receptor_nombre, f.receptor_doc_nro,
              f.neto, f.iva, f.total, f.cae, f.cae_vencimiento, f.pedido_id, f.asociada_id, p.numero_pedido,
              ${ACREDITADO} AS acreditado
       FROM facturas_arca f LEFT JOIN pedidos p ON p.id = f.pedido_id
       ${where} ORDER BY f.fecha DESC, f.id DESC LIMIT 500`,
      params,
    );
    return rows.map((r) => ({
      ...r,
      neto: Number(r.neto),
      iva: Number(r.iva),
      total: Number(r.total),
      acreditado: Number(r.acreditado || 0),
      anulada: Number(r.acreditado || 0) >= Number(r.total),
      tipo: TIPOS[r.cbte_tipo],
      numero_completo: numeroFmt(r.punto_venta, r.numero),
    }));
  }

  /** Libro IVA ventas del mes en CSV (separador ;) para el contador. */
  async libroIva(distribuidoraId, mes) {
    if (!/^\d{4}-\d{2}$/.test(mes || "")) throw httpError(400, "Indicá el mes (AAAA-MM)");
    const c = await this.config(distribuidoraId);
    const [rows] = await pool.query(
      `SELECT * FROM facturas_arca WHERE distribuidora_id = ? AND ambiente = ? AND fecha >= ? AND fecha < DATE_ADD(?, INTERVAL 1 MONTH)
       ORDER BY fecha, cbte_tipo, punto_venta, numero`,
      [distribuidoraId, c.ambiente, `${mes}-01`, `${mes}-01`],
    );
    const num = (n) => Number(n || 0).toFixed(2).replace(".", ",");
    const enc = ["Fecha", "Tipo", "Punto de venta", "Número", "Receptor", "Doc. tipo", "Doc. número", "Condición IVA", "Neto 21%", "IVA 21%", "Neto 10,5%", "IVA 10,5%", "Neto 27%", "IVA 27%", "Neto total", "IVA total", "Total", "CAE"];
    const lineas = rows.map((f) => {
      const signo = [3, 8, 13].includes(f.cbte_tipo) ? -1 : 1;
      const det = typeof f.iva_detalle === "string" ? JSON.parse(f.iva_detalle) : f.iva_detalle || [];
      const por = (a, k) => num(signo * (det.find((g) => Number(g.alicuota) === a)?.[k] || 0));
      const fecha = String(f.fecha instanceof Date ? f.fecha.toISOString() : f.fecha).slice(0, 10);
      return [
        `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}/${fecha.slice(0, 4)}`,
        `${TIPOS[f.cbte_tipo].nombre} ${TIPOS[f.cbte_tipo].letra}`,
        f.punto_venta,
        f.numero,
        `"${String(f.receptor_nombre || "").replace(/"/g, '""')}"`,
        f.receptor_doc_tipo === 80 ? "CUIT" : "Sin identificar",
        f.receptor_doc_nro,
        COND_TEXTO[f.receptor_cond_iva] || "",
        por(21, "base"),
        por(21, "importe"),
        por(10.5, "base"),
        por(10.5, "importe"),
        por(27, "base"),
        por(27, "importe"),
        num(signo * f.neto),
        num(signo * f.iva),
        num(signo * f.total),
        f.cae,
      ].join(";");
    });
    return `﻿${[enc.join(";"), ...lineas].join("\r\n")}\r\n`;
  }
}

module.exports = new FacturacionService();
module.exports.cuitValido = cuitValido;
module.exports.desglosar = desglosar;
module.exports.TIPOS = TIPOS;
module.exports.COND_TEXTO = COND_TEXTO;
module.exports.numeroFmt = numeroFmt;
