const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const pool = require("../config/db");
const { existenTablas } = require("../utils/esquema");
const cuentaCorriente = require("./cuentaCorriente.service");

/**
 * Cobros con el Mercado Pago de la propia distribuidora (migración 024). La distribuidora autoriza una
 * vez (OAuth) y la plata entra directo a su cuenta: nunca pasa por la de MB Software.
 * Variables: MP_CLIENT_ID y MP_CLIENT_SECRET de la aplicación, con <backend>/api/v1/public/mercadopago/conexion
 * cargada en sus "Redirect URLs".
 */
const API = "https://api.mercadopago.com";
const DIA = 24 * 3600 * 1000;
const DIAS_LINK = 7;
const TABLAS = ["distribuidora_mercadopago", "cobros_mp"];

const error = (statusCode, message, extra = {}) => Object.assign(new Error(message), { statusCode, ...extra });
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const disponible = () => Boolean(process.env.MP_CLIENT_ID && process.env.MP_CLIENT_SECRET);
const urlFront = () => String(process.env.FRONTEND_URL || "").split(",")[0].trim().replace(/\/+$/, "");
const volver = (base) => `${base}/api/v1/public/mercadopago/conexion`;
const fechaSql = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");

async function exigirTablas() {
  if (!(await existenTablas(TABLAS))) throw error(503, "Para cobrar con Mercado Pago hay que aplicar la migración 024", { codigo: "FALTA_MIGRACION" });
}

// Claves derivadas: un "state" nunca sirve como sesión y los accesos se guardan cifrados.
// Si cambia JWT_SECRET, las distribuidoras tienen que volver a conectar su cuenta.
const derivar = (uso) => crypto.createHash("sha256").update(`${uso}:${process.env.JWT_SECRET}`).digest();
function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", derivar("mp-accesos"), iv);
  const datos = Buffer.concat([c.update(String(texto), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), datos].map((b) => b.toString("base64")).join(".");
}
function descifrar(guardado) {
  const [iv, tag, datos] = String(guardado).split(".").map((x) => Buffer.from(x, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", derivar("mp-accesos"), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(datos), d.final()]).toString("utf8");
}

async function pedir(path, { method = "GET", body } = {}, token = null) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  }).catch(() => {
    throw error(502, "Mercado Pago no respondió. Probá de nuevo en un momento.");
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(`[mercadopago] ${method} ${path.split("?")[0]} respondió ${r.status}:`, datos?.message);
    throw error(502, "Mercado Pago rechazó el pedido. Probá de nuevo en un momento.");
  }
  return datos;
}

const pedirAcceso = (datos) =>
  pedir("/oauth/token", { method: "POST", body: { client_id: process.env.MP_CLIENT_ID, client_secret: process.env.MP_CLIENT_SECRET, ...datos } });

async function guardarAcceso(distribuidoraId, r) {
  if (!r?.access_token || !r?.refresh_token) throw error(502, "Mercado Pago no devolvió el acceso esperado.");
  await pool.query(
    `INSERT INTO distribuidora_mercadopago (distribuidora_id, mp_user_id, acceso, renovacion, vence) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE mp_user_id = VALUES(mp_user_id), acceso = VALUES(acceso), renovacion = VALUES(renovacion), vence = VALUES(vence)`,
    [distribuidoraId, String(r.user_id || ""), cifrar(r.access_token), cifrar(r.refresh_token), fechaSql(Date.now() + Number(r.expires_in || 0) * 1000)],
  );
  return r.access_token;
}

async function urlConexion(distribuidoraId, base) {
  if (!disponible()) throw error(503, "La conexión con Mercado Pago todavía no está habilitada.");
  await exigirTablas();
  const state = jwt.sign({ distribuidoraId }, derivar("mp-conexion"), { expiresIn: "15m" });
  const q = new URLSearchParams({ client_id: process.env.MP_CLIENT_ID, response_type: "code", platform_id: "mp", state, redirect_uri: volver(base) });
  return `https://auth.mercadopago.com.ar/authorization?${q}`;
}

async function completarConexion({ code, state, base }) {
  const { distribuidoraId } = jwt.verify(String(state || ""), derivar("mp-conexion"), { algorithms: ["HS256"] });
  await guardarAcceso(distribuidoraId, await pedirAcceso({ grant_type: "authorization_code", code: String(code || ""), redirect_uri: volver(base) }));
}

async function conexion(distribuidoraId) {
  if (!disponible()) return { disponible: false, conectado: false };
  await exigirTablas();
  const [[fila]] = await pool.query(`SELECT distribuidora_id FROM distribuidora_mercadopago WHERE distribuidora_id = ?`, [distribuidoraId]);
  return { disponible: true, conectado: Boolean(fila) };
}

async function desconectar(distribuidoraId) {
  await exigirTablas();
  await pool.query(`DELETE FROM distribuidora_mercadopago WHERE distribuidora_id = ?`, [distribuidoraId]);
}

// El acceso dura 180 días y su renovación se usa una sola vez: se renueva con un mes de margen y de a una.
// shortcut: el candado vive en memoria, sirve con un solo servidor; con varios, bloquear la fila en la base.
const renovando = new Map();
async function acceso(distribuidoraId) {
  const [[fila]] = await pool.query(
    `SELECT acceso, renovacion, DATE_FORMAT(vence, '%Y-%m-%dT%H:%i:%sZ') AS vence FROM distribuidora_mercadopago WHERE distribuidora_id = ?`,
    [distribuidoraId],
  );
  if (!fila) throw error(409, "Primero conectá tu cuenta de Mercado Pago en Configuración.");
  const resta = new Date(fila.vence).getTime() - Date.now();
  if (resta > 30 * DIA) return descifrar(fila.acceso);
  if (!renovando.has(distribuidoraId)) {
    renovando.set(
      distribuidoraId,
      pedirAcceso({ grant_type: "refresh_token", refresh_token: descifrar(fila.renovacion) })
        .then((r) => guardarAcceso(distribuidoraId, r))
        .finally(() => renovando.delete(distribuidoraId)),
    );
  }
  try {
    return await renovando.get(distribuidoraId);
  } catch {
    if (resta > 0) return descifrar(fila.acceso);
    throw error(409, "La conexión con Mercado Pago venció. Volvé a conectarla en Configuración.");
  }
}

async function comercio(distribuidoraId, id) {
  const [[c]] = await pool.query(
    `SELECT id, nombre_fantasia, current_balance FROM clientes_comercios WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
    [id, distribuidoraId],
  );
  if (!c) throw error(404, "Comercio cliente no encontrado");
  return { ...c, saldo: r2(c.current_balance) };
}

async function vigente(distribuidoraId, comercioId) {
  const [[c]] = await pool.query(
    `SELECT referencia, monto, preferencia, url FROM cobros_mp
     WHERE distribuidora_id = ? AND cliente_comercio_id = ? AND estado = 'PENDIENTE' AND vence > UTC_TIMESTAMP()
     ORDER BY created_at DESC LIMIT 1`,
    [distribuidoraId, comercioId],
  );
  return c || null;
}

/** Link de pago por todo el saldo o una parte. Queda uno solo vigente por comercio: el anterior se vence. */
async function crearLink(distribuidoraId, userId, comercioId, montoPedido, base) {
  if (!disponible()) throw error(503, "La conexión con Mercado Pago todavía no está habilitada.");
  await exigirTablas();
  const c = await comercio(distribuidoraId, comercioId);
  if (!(c.saldo > 0)) throw error(400, "Ese comercio no tiene saldo pendiente");
  const monto = montoPedido == null ? c.saldo : r2(montoPedido);
  if (!(monto > 0) || monto > c.saldo) throw error(400, "El monto tiene que ser mayor a cero y no superar lo que debe el comercio");
  const token = await acceso(distribuidoraId);
  const previo = await vigente(distribuidoraId, comercioId);
  if (previo && r2(previo.monto) === monto) return { url: previo.url, monto };
  if (previo) {
    await pedir(`/checkout/preferences/${encodeURIComponent(previo.preferencia)}`, { method: "PUT", body: { expires: true, expiration_date_to: new Date().toISOString() } }, token);
    await pool.query(`UPDATE cobros_mp SET estado = 'VENCIDO' WHERE referencia = ? AND estado = 'PENDIENTE'`, [previo.referencia]);
  }

  const [[d]] = await pool.query(`SELECT nombre_fantasia, slug, has_web_portal FROM distribuidoras WHERE id = ?`, [distribuidoraId]);
  // La referencia no se puede adivinar: es lo que identifica el aviso de Mercado Pago.
  const referencia = `cuenta-${distribuidoraId}-${comercioId}-${crypto.randomBytes(16).toString("hex")}`;
  const vence = Date.now() + DIAS_LINK * DIA;
  const volverUrl = d.has_web_portal ? `${urlFront()}/t/${encodeURIComponent(d.slug)}` : urlFront();
  const pref = await pedir(
    "/checkout/preferences",
    {
      method: "POST",
      body: {
        items: [{ title: `${d.nombre_fantasia} - Cuenta de ${c.nombre_fantasia}`, quantity: 1, unit_price: monto, currency_id: "ARS" }],
        external_reference: referencia,
        notification_url: `${base}/api/v1/public/mercadopago/aviso?cobro=${referencia}`,
        ...(volverUrl.startsWith("https://") ? { back_urls: { success: volverUrl, pending: volverUrl, failure: volverUrl }, auto_return: "approved" } : {}),
        statement_descriptor: d.nombre_fantasia.normalize("NFD").replace(/[^\w ]/g, "").trim().slice(0, 13) || "DISTRIBUIDORA",
        expires: true,
        expiration_date_to: new Date(vence).toISOString(),
      },
    },
    token,
  );
  await pool.query(
    `INSERT INTO cobros_mp (referencia, distribuidora_id, cliente_comercio_id, monto, preferencia, url, vence, creado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [referencia, distribuidoraId, comercioId, monto, pref.id, pref.init_point, fechaSql(vence), userId || null],
  );
  return { url: pref.init_point, monto };
}

/** Anota un pago en la cuenta del comercio. El dato sale siempre de Mercado Pago y no se repite. */
async function acreditar(referencia, pago) {
  if (pago?.status !== "approved" || pago.external_reference !== referencia || pago.currency_id !== "ARS") return false;
  const comprobante = `MP #${pago.id}`;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[c]] = await conn.query(`SELECT distribuidora_id, cliente_comercio_id FROM cobros_mp WHERE referencia = ? FOR UPDATE`, [referencia]);
    const [repetido] = c
      ? await conn.query(
          `SELECT id FROM cuenta_corriente_movimientos WHERE distribuidora_id = ? AND cliente_comercio_id = ? AND referencia_comprobante = ? LIMIT 1`,
          [c.distribuidora_id, c.cliente_comercio_id, comprobante],
        )
      : [[]];
    if (!c || repetido.length) {
      await conn.rollback();
      return false;
    }
    // Se anota lo que entró aunque supere el saldo: la plata ya está en la cuenta y queda a favor del comercio.
    // Va como OTRO: no está en el banco (conciliación) ni en la caja en efectivo.
    await cuentaCorriente.imputarPago(conn, c.distribuidora_id, null, {
      cliente_comercio_id: c.cliente_comercio_id,
      monto: r2(pago.transaction_amount),
      metodo_pago: "OTRO",
      referencia_comprobante: comprobante,
      observaciones: "Mercado Pago (automático)",
    });
    await conn.query(`UPDATE cobros_mp SET estado = 'ACREDITADO' WHERE referencia = ?`, [referencia]);
    await conn.commit();
    return true;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** Aviso de Mercado Pago: solo dice "mirá este pago"; el estado y el monto se le preguntan a Mercado Pago. */
async function recibirAviso(referencia, pagoId) {
  await exigirTablas();
  const [[c]] = await pool.query(`SELECT distribuidora_id FROM cobros_mp WHERE referencia = ?`, [referencia]);
  if (!c) return false;
  return acreditar(referencia, await pedir(`/v1/payments/${encodeURIComponent(pagoId)}`, {}, await acceso(c.distribuidora_id)));
}

/** Estado del cobro de un comercio. Si hay un link pendiente pregunta si se pagó, por si el aviso no llegó. */
async function estadoComercio(distribuidoraId, comercioId) {
  const con = await conexion(distribuidoraId);
  if (!con.conectado) return { ...con, link: null, acreditado: false };
  const link = await vigente(distribuidoraId, comercioId);
  let acreditado = false;
  if (link) {
    const r = await pedir(`/v1/payments/search?external_reference=${encodeURIComponent(link.referencia)}&status=approved`, {}, await acceso(distribuidoraId));
    for (const p of r.results || []) if (await acreditar(link.referencia, p)) acreditado = true;
  }
  const { saldo } = await comercio(distribuidoraId, comercioId);
  const sirve = link && !acreditado && r2(link.monto) <= saldo;
  return { ...con, link: sirve ? { url: link.url, monto: r2(link.monto) } : null, acreditado };
}

module.exports = { conexion, desconectar, urlConexion, completarConexion, crearLink, recibirAviso, estadoComercio, urlFront, descifrar };
