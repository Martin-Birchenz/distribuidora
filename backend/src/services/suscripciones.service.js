const { z } = require("zod");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");
const { telefonoWhatsApp } = require("../utils/enlaceDocumento");

/**
 * Suscripción de cada distribuidora al sistema (migración 021).
 *
 * Reglas de cobro:
 *  - 5 días antes del vencimiento: aviso (solo Administración lo ve).
 *  - Del día 1 al 5 vencido: sigue todo igual, con el aviso en rojo.
 *  - Desde el día 6 vencido: solo lectura. Se puede entrar, ver y cobrar, pero no cargar
 *    pedidos, presupuestos ni compras nuevos hasta regularizar.
 * Una distribuidora sin suscripción cargada no tiene control (como hasta ahora).
 * El pago se informa por transferencia y lo acredita el SuperAdmin; no hay cobro automático
 * (Mercado Pago queda para cuando haya credenciales).
 */

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const hoyAR = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);
const diasEntre = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 86400000);
function sumarMeses(fecha, meses) {
  const [a, m, d] = fecha.split("-").map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

const AVISO_DIAS = 5;
const GRACIA_DIAS = 5;
const CONFIG_CLAVES = {
  precio_CORE: { titulo: "Plan Core (mensual)", tipo: "monto" },
  precio_FULL: { titulo: "Plan Full (mensual)", tipo: "monto" },
  precio_portal: { titulo: "Portal web de pedidos (mensual)", tipo: "monto" },
  precio_ia: { titulo: "Inteligencia artificial (mensual)", tipo: "monto" },
  alias: { titulo: "Alias para transferir", tipo: "texto" },
  cbu: { titulo: "CBU / CVU", tipo: "texto" },
  titular: { titulo: "Titular de la cuenta", tipo: "texto" },
  whatsapp: { titulo: "WhatsApp para pagos y consultas", tipo: "texto" },
};

function error(status, mensaje, extra = {}) {
  const e = new Error(mensaje);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}

/** Estado según el vencimiento. */
function estadoDe(s, hoy = hoyAR()) {
  if (!s) return { estado: "SIN_CONTROL", dias: null };
  const vence = iso(s.vence_el);
  const faltan = diasEntre(hoy, vence);
  if (faltan >= 0) {
    if (s.en_prueba) return { estado: "EN_PRUEBA", dias: faltan };
    return { estado: faltan <= AVISO_DIAS ? "POR_VENCER" : "AL_DIA", dias: faltan };
  }
  const vencido = -faltan;
  return { estado: vencido <= GRACIA_DIAS ? "VENCIDO" : "SOLO_LECTURA", dias: -vencido };
}

// Estado en memoria por distribuidora (se consulta en cada pedido nuevo)
const cache = new Map();
const VIDA = 60_000;

class SuscripcionesService {
  habilitada() {
    return existenTablas(["plataforma_config", "suscripciones", "suscripcion_pagos", "suscripcion_avisos"]);
  }

  async _exigir() {
    if (!(await this.habilitada())) throw error(503, "Para la suscripción hay que aplicar la migración 021", { codigo: "FALTA_MIGRACION" });
  }

  async config() {
    if (!(await this.habilitada())) return {};
    const [rows] = await pool.query(`SELECT clave, valor FROM plataforma_config`);
    return Object.fromEntries(rows.map((r) => [r.clave, r.valor]));
  }

  /** Lo que paga por mes: el plan más los módulos, o el precio especial, menos el descuento. */
  desglose(dist, s, cfg) {
    const lineas = [{ concepto: `Plan ${dist.plan_type === "FULL" ? "Full" : "Core"}`, monto: Number(cfg[`precio_${dist.plan_type}`] || 0) }];
    if (dist.has_web_portal) lineas.push({ concepto: "Portal web de pedidos", monto: Number(cfg.precio_portal || 0) });
    if (dist.has_ai_addon) lineas.push({ concepto: "Inteligencia artificial", monto: Number(cfg.precio_ia || 0) });
    let subtotal = r2(lineas.reduce((a, l) => a + l.monto, 0));
    const especial = s?.precio_especial !== null && s?.precio_especial !== undefined ? Number(s.precio_especial) : null;
    if (especial !== null) subtotal = especial;
    const descuento = r2(subtotal * (Number(s?.descuento_pct || 0) / 100));
    return { lineas, precio_especial: especial, descuento_pct: Number(s?.descuento_pct || 0), descuento, total: r2(subtotal - descuento) };
  }

  async _datos(distribuidoraId, db = pool) {
    const [[d]] = await db.query(
      `SELECT d.id, d.nombre_fantasia, d.plan_type, d.has_web_portal, d.has_ai_addon, d.is_active, s.vence_el, s.en_prueba, s.precio_especial, s.descuento_pct, s.notas
       FROM distribuidoras d LEFT JOIN suscripciones s ON s.distribuidora_id = d.id WHERE d.id = ? AND d.deleted_at IS NULL`,
      [distribuidoraId],
    );
    if (!d) throw error(404, "Distribuidora no encontrada");
    return { dist: d, s: d.vence_el ? d : null };
  }

  /** Estado rápido (con caché) para los controles de solo lectura y el aviso. */
  async estado(distribuidoraId) {
    const c = cache.get(distribuidoraId);
    if (c && Date.now() - c.en < VIDA) return c.valor;
    let valor = { estado: "SIN_CONTROL", dias: null };
    if (await this.habilitada()) {
      const [[s]] = await pool.query(`SELECT vence_el, en_prueba FROM suscripciones WHERE distribuidora_id = ?`, [distribuidoraId]);
      valor = { ...estadoDe(s), vence_el: s ? iso(s.vence_el) : null };
    }
    cache.set(distribuidoraId, { valor, en: Date.now() });
    return valor;
  }

  _olvidar(distribuidoraId) {
    cache.delete(distribuidoraId);
  }

  /** Para la pantalla "Mi suscripción" de la distribuidora. */
  async miSuscripcion(distribuidoraId) {
    await this._exigir();
    const { dist, s } = await this._datos(distribuidoraId);
    const cfg = await this.config();
    const [pagos] = await pool.query(
      `SELECT monto, medio, meses, cubre_desde, cubre_hasta, comprobante, created_at FROM suscripcion_pagos WHERE distribuidora_id = ? ORDER BY created_at DESC LIMIT 24`,
      [distribuidoraId],
    );
    const [avisos] = await pool.query(
      `SELECT monto, fecha, referencia, estado, created_at FROM suscripcion_avisos WHERE distribuidora_id = ? ORDER BY created_at DESC LIMIT 5`,
      [distribuidoraId],
    );
    return {
      plan: dist.plan_type,
      modulos: { portal: Boolean(dist.has_web_portal), ia: Boolean(dist.has_ai_addon) },
      ...estadoDe(s),
      vence_el: s ? iso(s.vence_el) : null,
      aviso_dias: AVISO_DIAS,
      gracia_dias: GRACIA_DIAS,
      abono: this.desglose(dist, s, cfg),
      precios: {
        CORE: Number(cfg.precio_CORE || 0),
        FULL: Number(cfg.precio_FULL || 0),
        portal: Number(cfg.precio_portal || 0),
        ia: Number(cfg.precio_ia || 0),
      },
      transferencia: { alias: cfg.alias || null, cbu: cfg.cbu || null, titular: cfg.titular || null },
      whatsapp: telefonoWhatsApp(cfg.whatsapp) || null,
      pagos: pagos.map((p) => ({ ...p, monto: Number(p.monto), cubre_desde: iso(p.cubre_desde), cubre_hasta: iso(p.cubre_hasta) })),
      avisos: avisos.map((a) => ({ ...a, monto: Number(a.monto), fecha: iso(a.fecha) })),
    };
  }

  /** "Ya transferí": queda para que el SuperAdmin lo acredite. */
  async informarPago(distribuidoraId, userId, body) {
    await this._exigir();
    const d = z
      .object({
        monto: z.coerce.number().positive("Poné el importe que transferiste").max(99999999),
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
        referencia: z.string().trim().max(120).nullable().optional(),
      })
      .parse(body || {});
    const [[pend]] = await pool.query(`SELECT COUNT(*) AS n FROM suscripcion_avisos WHERE distribuidora_id = ? AND estado = 'PENDIENTE'`, [distribuidoraId]);
    if (Number(pend.n) >= 3) throw error(409, "Ya hay pagos informados esperando revisión. Te avisamos cuando se acrediten.");
    await pool.query(`INSERT INTO suscripcion_avisos (distribuidora_id, monto, fecha, referencia, usuario_id) VALUES (?, ?, ?, ?, ?)`, [
      distribuidoraId,
      r2(d.monto),
      d.fecha,
      d.referencia || null,
      userId || null,
    ]);
    return { informado: true };
  }

  // ───────────── SuperAdmin ─────────────

  async panel() {
    await this._exigir();
    const cfg = await this.config();
    const [rows] = await pool.query(
      `SELECT d.id, d.nombre_fantasia, d.slug, d.plan_type, d.has_web_portal, d.has_ai_addon, d.is_active,
              s.vence_el, s.en_prueba, s.precio_especial, s.descuento_pct, s.notas,
              (SELECT MAX(p.created_at) FROM suscripcion_pagos p WHERE p.distribuidora_id = d.id) AS ultimo_pago,
              (SELECT COUNT(*) FROM suscripcion_avisos a WHERE a.distribuidora_id = d.id AND a.estado = 'PENDIENTE') AS avisos_pendientes,
              (SELECT u.phone FROM users u WHERE u.distribuidora_id = d.id AND u.role = 'ADMIN' AND u.is_active = 1 AND u.deleted_at IS NULL AND u.phone IS NOT NULL ORDER BY u.id LIMIT 1) AS telefono_admin,
              ds.whatsapp_pedidos
       FROM distribuidoras d
       LEFT JOIN suscripciones s ON s.distribuidora_id = d.id
       LEFT JOIN distribuidora_settings ds ON ds.distribuidora_id = d.id
       WHERE d.deleted_at IS NULL ORDER BY d.nombre_fantasia`,
    );
    const hoy = hoyAR();
    const lista = rows.map((r) => {
      const s = r.vence_el ? r : null;
      const est = estadoDe(s, hoy);
      const abono = this.desglose(r, s, cfg);
      // Deuda: meses enteros o empezados desde el vencimiento
      const mesesDebe = s && est.dias < 0 ? Math.ceil(-est.dias / 30) : 0;
      return {
        id: r.id,
        nombre: r.nombre_fantasia,
        slug: r.slug,
        plan: r.plan_type,
        activa: Boolean(r.is_active),
        ...est,
        vence_el: s ? iso(r.vence_el) : null,
        en_prueba: Boolean(r.en_prueba),
        precio_especial: r.precio_especial === null ? null : Number(r.precio_especial),
        descuento_pct: Number(r.descuento_pct || 0),
        notas: r.notas,
        mensual: abono.total,
        deuda: r2(mesesDebe * abono.total),
        ultimo_pago: r.ultimo_pago,
        avisos_pendientes: Number(r.avisos_pendientes),
        whatsapp: telefonoWhatsApp(r.telefono_admin) || telefonoWhatsApp(r.whatsapp_pedidos) || null,
      };
    });
    const [avisos] = await pool.query(
      `SELECT a.id, a.distribuidora_id, d.nombre_fantasia, a.monto, a.fecha, a.referencia, a.created_at
       FROM suscripcion_avisos a JOIN distribuidoras d ON d.id = a.distribuidora_id
       WHERE a.estado = 'PENDIENTE' ORDER BY a.created_at`,
    );
    return {
      hoy,
      distribuidoras: lista,
      avisos: avisos.map((a) => ({ ...a, monto: Number(a.monto), fecha: iso(a.fecha) })),
      config: Object.fromEntries(Object.entries(CONFIG_CLAVES).map(([k, v]) => [k, { ...v, valor: cfg[k] ?? "" }])),
      totales: {
        mensual: r2(lista.filter((x) => x.estado !== "SIN_CONTROL" && x.activa).reduce((a, x) => a + x.mensual, 0)),
        deuda: r2(lista.reduce((a, x) => a + x.deuda, 0)),
      },
    };
  }

  async guardarConfig(body) {
    await this._exigir();
    const datos = z.record(z.string(), z.union([z.string(), z.number()])).parse(body || {});
    for (const [k, v] of Object.entries(datos)) {
      const def = CONFIG_CLAVES[k];
      if (!def) throw error(400, `Dato desconocido: ${k}`);
      const valor = def.tipo === "monto" ? String(Math.max(0, Number(v) || 0)) : String(v).trim().slice(0, 255);
      await pool.query(`INSERT INTO plataforma_config (clave, valor) VALUES (?, ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)`, [k, valor]);
    }
    return this.config();
  }

  /** Vencimiento, prueba, precio especial y descuento de una distribuidora. */
  async configurar(distribuidoraId, body) {
    await this._exigir();
    const d = z
      .object({
        vence_el: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida"),
        en_prueba: z.boolean().default(false),
        precio_especial: z.coerce.number().min(0).max(99999999).nullable().optional(),
        descuento_pct: z.coerce.number().min(0).max(100).default(0),
        notas: z.string().trim().max(255).nullable().optional(),
      })
      .parse(body || {});
    await this._datos(distribuidoraId);
    await pool.query(
      `INSERT INTO suscripciones (distribuidora_id, vence_el, en_prueba, precio_especial, descuento_pct, notas) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE vence_el = VALUES(vence_el), en_prueba = VALUES(en_prueba), precio_especial = VALUES(precio_especial),
                               descuento_pct = VALUES(descuento_pct), notas = VALUES(notas)`,
      [distribuidoraId, d.vence_el, d.en_prueba ? 1 : 0, d.precio_especial ?? null, d.descuento_pct, d.notas || null],
    );
    this._olvidar(distribuidoraId);
    return { distribuidora_id: distribuidoraId, ...d };
  }

  /** Sacar el control de vencimiento (vuelve a como antes). */
  async quitarControl(distribuidoraId) {
    await this._exigir();
    await pool.query(`DELETE FROM suscripciones WHERE distribuidora_id = ?`, [distribuidoraId]);
    this._olvidar(distribuidoraId);
    return { distribuidora_id: distribuidoraId };
  }

  /**
   * Registrar un pago: extiende el vencimiento los meses pagados, desde el vencimiento actual
   * (si se paga atrasado, no se pierden los días adeudados). Si viene de un aviso, lo acredita.
   */
  async registrarPago(distribuidoraId, userId, body) {
    await this._exigir();
    const d = z
      .object({
        monto: z.coerce.number().positive("El importe tiene que ser mayor a 0").max(99999999),
        medio: z.enum(["TRANSFERENCIA", "EFECTIVO", "MERCADO_PAGO", "OTRO"]).default("TRANSFERENCIA"),
        meses: z.coerce.number().int().min(1).max(24).default(1),
        comprobante: z.string().trim().max(80).nullable().optional(),
        aviso_id: z.coerce.number().int().positive().nullable().optional(),
      })
      .parse(body || {});
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [[dist]] = await conn.query(`SELECT id FROM distribuidoras WHERE id = ? AND deleted_at IS NULL`, [distribuidoraId]);
      if (!dist) throw error(404, "Distribuidora no encontrada");
      const [[s]] = await conn.query(`SELECT vence_el FROM suscripciones WHERE distribuidora_id = ? FOR UPDATE`, [distribuidoraId]);
      const desde = s ? iso(s.vence_el) : hoyAR();
      const hasta = sumarMeses(desde, d.meses);
      await conn.query(
        `INSERT INTO suscripciones (distribuidora_id, vence_el, en_prueba) VALUES (?, ?, 0)
         ON DUPLICATE KEY UPDATE vence_el = VALUES(vence_el), en_prueba = 0`,
        [distribuidoraId, hasta],
      );
      await conn.query(
        `INSERT INTO suscripcion_pagos (distribuidora_id, monto, medio, meses, cubre_desde, cubre_hasta, comprobante, registrado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [distribuidoraId, r2(d.monto), d.medio, d.meses, desde, hasta, d.comprobante || null, userId || null],
      );
      if (d.aviso_id) {
        await conn.query(`UPDATE suscripcion_avisos SET estado = 'ACREDITADO' WHERE id = ? AND distribuidora_id = ? AND estado = 'PENDIENTE'`, [d.aviso_id, distribuidoraId]);
      }
      await conn.commit();
      this._olvidar(distribuidoraId);
      return { distribuidora_id: distribuidoraId, monto: r2(d.monto), meses: d.meses, cubre_desde: desde, vence_el: hasta };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  async rechazarAviso(avisoId) {
    await this._exigir();
    const [r] = await pool.query(`UPDATE suscripcion_avisos SET estado = 'RECHAZADO' WHERE id = ? AND estado = 'PENDIENTE'`, [avisoId]);
    if (!r.affectedRows) throw error(404, "Aviso no encontrado");
    return { id: avisoId };
  }

  /** Mensaje de recordatorio para mandar por WhatsApp a la distribuidora. */
  async recordatorio(distribuidoraId) {
    const panel = await this.panel();
    const x = panel.distribuidoras.find((d) => d.id === distribuidoraId);
    if (!x) throw error(404, "Distribuidora no encontrada");
    if (!x.vence_el) throw error(400, "Esa distribuidora no tiene vencimiento cargado");
    const cfg = await this.config();
    const fecha = x.vence_el.split("-").reverse().join("/");
    const monto = `$${x.mensual.toLocaleString("es-AR")}`;
    const lineas = [
      `Hola ${x.nombre}, ¿cómo va?`,
      x.dias >= 0 ? `Te recordamos que el abono de GestorMayorista vence el ${fecha}: ${monto}.` : `El abono de GestorMayorista venció el ${fecha}. Lo pendiente es ${x.deuda ? `$${x.deuda.toLocaleString("es-AR")}` : monto}.`,
      x.estado === "SOLO_LECTURA" ? "El sistema está en modo solo lectura hasta que se acredite el pago." : null,
      cfg.alias ? `Podés transferir al alias ${cfg.alias}${cfg.titular ? ` (${cfg.titular})` : ""}.` : null,
      "Cuando transfieras, avisanos desde Mi suscripción en el sistema. ¡Gracias!",
    ].filter(Boolean);
    const mensaje = lineas.join("\n");
    return { mensaje, whatsapp_url: `https://wa.me/${x.whatsapp || ""}?text=${encodeURIComponent(mensaje)}`, whatsapp: x.whatsapp };
  }
}

module.exports = new SuscripcionesService();
module.exports.estadoDe = estadoDe;
module.exports.sumarMeses = sumarMeses;
module.exports.CONFIG_CLAVES = CONFIG_CLAVES;
