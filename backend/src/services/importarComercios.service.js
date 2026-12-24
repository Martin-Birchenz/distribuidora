const pool = require("../config/db");
const { leerPlanilla } = require("../utils/planilla");
const { soloDigitos, cuitValido } = require("../utils/cuit");
const { pickCol, parseNumeroFlexible } = require("../schemas/catalogo.schema");
const { createClienteSchema } = require("../schemas/cliente.schema");

/**
 * Alta de comercios desde una planilla. Solo agrega: los que ya están no se tocan, así se puede subir
 * dos veces el mismo archivo sin duplicar deudas. Si hay un error no se guarda nada.
 */
const MAX_FILAS = 3000;
const COLUMNAS = {
  codigo_interno: ["codigo", "cod", "codigo cliente", "nro cliente", "n cliente", "id"],
  nombre_fantasia: ["nombre", "comercio", "cliente", "nombre fantasia", "nombre de fantasia", "nombre comercial"],
  razon_social: ["razon social"],
  cuit: ["cuit", "cuit cuil", "cuil", "documento"],
  telefono: ["telefono", "tel", "celular", "whatsapp", "cel"],
  direccion: ["direccion", "domicilio", "calle"],
  zona_reparto: ["zona", "zona reparto", "localidad", "ciudad", "barrio", "recorrido"],
  lista: ["lista", "lista de precios", "lista precio", "tipo"],
  credit_limit: ["tope", "tope de credito", "limite", "limite de credito", "credito"],
  saldo_inicial: ["saldo", "deuda", "saldo inicial", "debe"],
};
const NOMBRES = { nombre_fantasia: "Nombre", direccion: "Dirección", credit_limit: "Tope", saldo_inicial: "Saldo", codigo_interno: "Código", razon_social: "Razón social", telefono: "Teléfono", zona_reparto: "Zona" };

const error = (message, extra = {}) => Object.assign(new Error(message), { statusCode: 400, ...extra });
const limpio = (v) => String(v ?? "").trim().replace(/\s+/g, " ");
const normal = (v) => limpio(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Por nombre y dirección: dos kioscos pueden llamarse igual y una firma puede tener varias sucursales con el mismo CUIT.
const claves = (c) => [`n:${normal(c.nombre_fantasia)}|${normal(c.direccion)}`, ...(c.codigo_interno ? [`c:${normal(c.codigo_interno)}`] : [])];

function leerLista(v) {
  const t = normal(v);
  if (!t) return "MAYORISTA";
  return ["MINORISTA", "MAYORISTA", "ESPECIAL"].find((l) => l.toLowerCase().startsWith(t.slice(0, 3)) && t.length >= 3) || null;
}

/** Fila de la planilla → { datos } o { problema }. */
function leerFila(fila) {
  const c = Object.fromEntries(Object.entries(COLUMNAS).map(([k, alias]) => [k, pickCol(fila, alias)]));
  const lista = leerLista(c.lista);
  if (!lista) return { problema: `Lista "${limpio(c.lista)}": tiene que ser Minorista, Mayorista o Especial` };
  const texto = (k) => limpio(c[k]) || null;
  const numero = (k) => parseNumeroFlexible(c[k] ?? "", c[k] === undefined ? 0 : NaN);
  const r = createClienteSchema.safeParse({
    codigo_interno: texto("codigo_interno"),
    nombre_fantasia: limpio(c.nombre_fantasia),
    razon_social: texto("razon_social"),
    telefono: texto("telefono"),
    direccion: limpio(c.direccion),
    zona_reparto: texto("zona_reparto"),
    lista_precio_default: lista,
    credit_limit: numero("credit_limit"),
    saldo_inicial: numero("saldo_inicial"),
  });
  if (!r.success) {
    const motivo = (i) => (i.code === "too_small" ? "falta o es muy corto" : i.code === "too_big" ? "es demasiado largo" : "no se entiende");
    return { problema: r.error.issues.map((i) => `${NOMBRES[i.path[0]] || i.path[0]}: ${motivo(i)}`).join(" | ") };
  }
  const cuit = soloDigitos(c.cuit);
  return { datos: { ...r.data, cuit: cuitValido(cuit) ? cuit : null }, cuitIgnorado: Boolean(cuit) && !cuitValido(cuit) };
}

async function importar(distribuidoraId, userId, buffer, nombreArchivo) {
  const hojas = await leerPlanilla(buffer, nombreArchivo);
  const filas = hojas.find((h) => h.filas.length)?.filas || [];
  if (!filas.length) throw error("La planilla no tiene filas. Bajá la plantilla y completala.");
  if (filas.length > MAX_FILAS) throw error(`La planilla tiene ${filas.length} filas. El máximo es ${MAX_FILAS}: dividila en partes.`);

  const problemas = [];
  const sinCuit = [];
  const leidos = [];
  filas.forEach((f, i) => {
    const fila = (f.__rowNum__ ?? i + 1) + 1;
    const r = leerFila(f);
    if (r.problema) return problemas.push({ fila, error: r.problema });
    if (r.cuitIgnorado) sinCuit.push(fila);
    return leidos.push(r.datos);
  });
  if (problemas.length) {
    throw error(`Hay ${problemas.length} fila${problemas.length === 1 ? "" : "s"} para corregir. No se guardó nada.`, { validationErrors: problemas.slice(0, 50) });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // De a una importación por distribuidora: un doble clic no carga todo dos veces.
    await conn.query(`SELECT id FROM distribuidoras WHERE id = ? FOR UPDATE`, [distribuidoraId]);
    const [actuales] = await conn.query(
      `SELECT codigo_interno, nombre_fantasia, direccion FROM clientes_comercios WHERE distribuidora_id = ? AND deleted_at IS NULL`,
      [distribuidoraId],
    );
    const vistos = new Set(actuales.flatMap(claves));
    const nuevos = leidos.filter((c) => {
      const k = claves(c);
      if (k.some((x) => vistos.has(x))) return false;
      k.forEach((x) => vistos.add(x));
      return true;
    });
    if (nuevos.length) {
      const [r] = await conn.query(
        `INSERT INTO clientes_comercios (distribuidora_id, codigo_interno, nombre_fantasia, razon_social, cuit, telefono, direccion,
           zona_reparto, lista_precio_default, credit_limit, current_balance) VALUES ?`,
        [nuevos.map((c) => [distribuidoraId, c.codigo_interno, c.nombre_fantasia, c.razon_social, c.cuit, c.telefono, c.direccion, c.zona_reparto, c.lista_precio_default, c.credit_limit, c.saldo_inicial])],
      );
      // El movimiento de saldo inicial, igual que en el alta de a uno
      await conn.query(
        `INSERT INTO cuenta_corriente_movimientos (distribuidora_id, cliente_comercio_id, registrado_por_user_id, tipo, monto, saldo_anterior, saldo_posterior, observaciones)
         SELECT c.distribuidora_id, c.id, ?, 'AJUSTE_MANUAL', ABS(c.current_balance), 0, c.current_balance, 'Saldo inicial de alta'
         FROM clientes_comercios c
         WHERE c.distribuidora_id = ? AND c.id >= ? AND c.current_balance <> 0
           AND NOT EXISTS (SELECT 1 FROM cuenta_corriente_movimientos m WHERE m.cliente_comercio_id = c.id)`,
        [userId, distribuidoraId, r.insertId],
      );
    }
    await conn.commit();
    return { creados: nuevos.length, ya_estaban: leidos.length - nuevos.length, sin_cuit: sinCuit.slice(0, 50) };
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

const PLANTILLA = [
  { Codigo: "101", Nombre: "Kiosco Ejemplo", Razon_Social: "", CUIT: "", Telefono: "3434123456", Direccion: "San Martín 123", Zona: "Centro", Lista: "Mayorista", Tope: 0, Saldo: 0 },
];

module.exports = { importar, PLANTILLA };
