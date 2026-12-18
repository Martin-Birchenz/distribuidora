const pool = require("../config/db");
const { existenTablas, existeColumna } = require("../utils/esquema");

/**
 * Avisos del día: junta lo pendiente de todo el sistema en una sola lista, cada uno con
 * a dónde ir para resolverlo. Cada rol ve lo suyo. Si un módulo no tiene su migración,
 * su aviso simplemente no aparece.
 *
 * nivel: "urgente" (rojo), "atencion" (ámbar) o "info".
 */

const ahoraAR = () => new Date(Date.now() - 3 * 3600 * 1000);
const hoyAR = () => ahoraAR().toISOString().slice(0, 10);
const masDias = (fecha, n) => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const diaSemanaAR = () => ahoraAR().getUTCDay() || 7; // 1 lunes … 7 domingo
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const pesos = (n) => `$${Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
const DIAS = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

const ADMIN = ["SUPERADMIN", "ADMIN"];
const STOCK = ["SUPERADMIN", "ADMIN", "DEPOSITO"];

/** Cada control devuelve un aviso o null. Se corren todos y uno que falle no tapa a los demás. */
const CONTROLES = [
  {
    roles: ADMIN,
    async correr(d) {
      const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS monto FROM pedidos
         WHERE distribuidora_id = ? AND estado = 'PENDIENTE_APROBACION' AND deleted_at IS NULL`,
        [d],
      );
      const n = Number(r.n);
      if (!n) return null;
      return {
        id: "pedidos-aprobacion",
        nivel: "urgente",
        titulo: `${plural(n, "pedido espera", "pedidos esperan")} tu aprobación`,
        detalle: `Superaban el tope de crédito del comercio. Suman ${pesos(r.monto)}.`,
        ir: "/app/pedidos",
      };
    },
  },
  {
    roles: STOCK,
    async correr(d) {
      const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n FROM pedidos WHERE distribuidora_id = ? AND estado = 'CONFIRMADO' AND deleted_at IS NULL`,
        [d],
      );
      const n = Number(r.n);
      if (!n) return null;
      return { id: "pedidos-preparar", nivel: "info", titulo: `${plural(n, "pedido", "pedidos")} para preparar`, detalle: "Confirmados y todavía sin armar.", ir: "/app/pedidos" };
    },
  },
  {
    roles: ["REPARTIDOR"],
    async correr(d) {
      const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n FROM pedidos WHERE distribuidora_id = ? AND estado = 'DESPACHADO' AND deleted_at IS NULL`,
        [d],
      );
      const n = Number(r.n);
      if (!n) return null;
      return { id: "reparto", nivel: "info", titulo: `${plural(n, "entrega", "entregas")} en la calle`, detalle: "Despachados y sin marcar como entregados.", ir: "/app/hoja-ruta" };
    },
  },
  {
    roles: STOCK,
    async correr(d) {
      const [[r]] = await pool.query(
        `SELECT SUM(stock_actual <= 0) AS sin, SUM(stock_actual > 0 AND stock_actual <= stock_minimo) AS bajo
         FROM productos WHERE distribuidora_id = ? AND is_active = 1 AND deleted_at IS NULL`,
        [d],
      );
      const sin = Number(r.sin || 0);
      const bajo = Number(r.bajo || 0);
      if (!sin && !bajo) return null;
      return {
        id: "stock",
        nivel: sin ? "atencion" : "info",
        titulo: sin ? `${plural(sin, "artículo sin stock", "artículos sin stock")}` : `${plural(bajo, "artículo", "artículos")} bajo el mínimo`,
        detalle: sin && bajo ? `Y ${plural(bajo, "más", "más")} bajo el mínimo. Mirá qué pedirle a cada proveedor.` : "Mirá qué pedirle a cada proveedor.",
        ir: sin ? "/app/catalogo?stock=sin" : "/app/catalogo?stock=bajo",
      };
    },
  },
  {
    roles: STOCK,
    requiere: ["lotes"],
    async correr(d) {
      const hoy = hoyAR();
      const [[r]] = await pool.query(
        `SELECT SUM(l.vencimiento < ?) AS vencidos, SUM(l.vencimiento >= ? AND l.vencimiento <= ?) AS proximos
         FROM lotes l JOIN productos p ON p.id = l.producto_id AND p.stock_actual > 0 AND p.deleted_at IS NULL
         WHERE l.distribuidora_id = ?`,
        [hoy, hoy, masDias(hoy, 30), d],
      );
      const vencidos = Number(r.vencidos || 0);
      const proximos = Number(r.proximos || 0);
      if (!vencidos && !proximos) return null;
      return {
        id: "vencimientos",
        nivel: vencidos ? "urgente" : "atencion",
        titulo: vencidos ? `${plural(vencidos, "lote vencido", "lotes vencidos")} con stock` : `${plural(proximos, "lote vence", "lotes vencen")} en los próximos 30 días`,
        detalle: vencidos && proximos ? `Y ${plural(proximos, "lote vence", "lotes vencen")} en los próximos 30 días.` : "Conviene ofrecerlos antes o darlos de baja.",
        ir: "/app/deposito",
      };
    },
  },
  {
    roles: ADMIN,
    requiere: ["cheques"],
    async correr(d) {
      const hoy = hoyAR();
      // Un cheque se puede depositar hasta 30 días después de su fecha de pago
      const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n, COALESCE(SUM(monto), 0) AS monto, SUM(fecha_pago <= ?) AS por_vencer
         FROM cheques WHERE distribuidora_id = ? AND estado = 'EN_CARTERA' AND fecha_pago <= ?`,
        [masDias(hoy, -25), d, hoy],
      );
      const n = Number(r.n);
      if (!n) return null;
      const porVencer = Number(r.por_vencer || 0);
      return {
        id: "cheques",
        nivel: porVencer ? "urgente" : "atencion",
        titulo: `${plural(n, "cheque", "cheques")} para depositar (${pesos(r.monto)})`,
        detalle: porVencer
          ? `${plural(porVencer, "tiene", "tienen")} más de 25 días desde la fecha de pago: a los 30 ya no se pueden cobrar.`
          : "Ya llegó su fecha de pago.",
        ir: "/app/cheques",
      };
    },
  },
  {
    roles: ADMIN,
    requiere: ["compras", "proveedores"],
    async correr(d) {
      // Misma cuenta que "Pagos a proveedores" del tablero: solo lo que todavía se debe
      const v = await require("./proveedores.service").vencimientos(d, { dias: 7 });
      const vencidas = v.vencidas.length;
      const n = vencidas + v.proximas.length;
      if (!n) return null;
      return {
        id: "compras-vencen",
        nivel: vencidas ? "urgente" : "atencion",
        titulo: vencidas
          ? `${plural(vencidas, "factura de proveedor vencida", "facturas de proveedor vencidas")} (${pesos(v.total_vencido)})`
          : `${plural(n, "factura de proveedor vence", "facturas de proveedor vencen")} esta semana (${pesos(v.total_proximo)})`,
        detalle: vencidas && v.proximas.length ? `Y ${pesos(v.total_proximo)} vence esta semana.` : "Pagalas desde la cuenta de cada proveedor.",
        ir: "/app/proveedores",
      };
    },
  },
  {
    roles: STOCK,
    requiere: ["proveedores"],
    columna: ["proveedores", "dias_visita"],
    async correr(d) {
      const dia = diaSemanaAR();
      const [rows] = await pool.query(
        `SELECT COALESCE(nombre_fantasia, razon_social) AS nombre FROM proveedores
         WHERE distribuidora_id = ? AND is_active = 1 AND deleted_at IS NULL AND FIND_IN_SET(?, dias_visita) > 0
         ORDER BY nombre LIMIT 10`,
        [d, String(dia)],
      );
      if (!rows.length) return null;
      return {
        id: "proveedores-hoy",
        nivel: "info",
        titulo: `Hoy ${DIAS[dia]} ${rows.length === 1 ? "pasa" : "pasan"} ${rows.map((x) => x.nombre).join(", ")}`,
        detalle: "Prepará el pedido con lo que falta.",
        ir: "/app/proveedores",
      };
    },
  },
  {
    roles: ["SUPERADMIN", "ADMIN", "PREVENTISTA"],
    async correr(d) {
      const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n, COALESCE(SUM(current_balance - credit_limit), 0) AS exceso FROM clientes_comercios
         WHERE distribuidora_id = ? AND is_active = 1 AND deleted_at IS NULL AND credit_limit > 0 AND current_balance > credit_limit`,
        [d],
      );
      const n = Number(r.n);
      if (!n) return null;
      return {
        id: "comercios-tope",
        nivel: "atencion",
        titulo: `${plural(n, "comercio pasó", "comercios pasaron")} su tope de crédito`,
        detalle: `${n === 1 ? "Se pasa" : "Entre todos se pasan"} ${pesos(r.exceso)}. ${n === 1 ? "Sus próximos pedidos van" : "Los próximos pedidos de esos comercios van"} a necesitar aprobación.`,
        ir: "/app/cuentas-corrientes",
      };
    },
  },
  {
    roles: ["SUPERADMIN", "ADMIN", "PREVENTISTA"],
    async correr(d) {
      const { comercios } = await require("./cobranza.service").antiguedad(d);
      const hoy = hoyAR();
      const viejos = comercios.filter(
        (c) => c.d61_90 + c.d90 > 0 && (!c.ultimo_recordatorio || new Date(c.ultimo_recordatorio) < new Date(`${masDias(hoy, -7)}T00:00:00-03:00`)),
      );
      if (!viejos.length) return null;
      const monto = viejos.reduce((a, c) => a + c.d61_90 + c.d90, 0);
      return {
        id: "deuda-vieja",
        nivel: "atencion",
        titulo: `${plural(viejos.length, "comercio debe", "comercios deben")} hace más de 60 días (${pesos(monto)})`,
        detalle: "No les mandaste recordatorio esta semana. Mandalo por WhatsApp desde la deuda por antigüedad.",
        ir: "/app/cuentas-corrientes?p=antiguedad",
      };
    },
  },
  {
    roles: ["SUPERADMIN", "ADMIN", "PREVENTISTA"],
    requiere: ["presupuestos"],
    async correr(d) {
      const hoy = hoyAR();
      const [[r]] = await pool.query(
        `SELECT SUM(vence_el >= ?) AS por_vencer, SUM(vence_el < ?) AS vencidos, COALESCE(SUM(total), 0) AS monto
         FROM presupuestos WHERE distribuidora_id = ? AND estado = 'ABIERTO' AND pedido_id IS NULL AND vence_el >= ? AND vence_el <= ?`,
        [hoy, hoy, d, masDias(hoy, -7), masDias(hoy, 2)],
      );
      const porVencer = Number(r.por_vencer || 0);
      const vencidos = Number(r.vencidos || 0);
      if (!porVencer && !vencidos) return null;
      return {
        id: "presupuestos",
        nivel: "atencion",
        titulo: porVencer
          ? `${plural(porVencer, "presupuesto vence", "presupuestos vencen")} en 2 días`
          : `${plural(vencidos, "presupuesto venció", "presupuestos vencieron")} sin respuesta`,
        detalle: `${pesos(r.monto)} en juego. Llamá para cerrarlos o marcá la respuesta.`,
        ir: porVencer ? "/app/presupuestos?estado=POR_VENCER" : "/app/presupuestos?estado=VENCIDO",
      };
    },
  },
  {
    roles: ADMIN,
    requiere: ["gastos_fijos"],
    async correr(d) {
      const hoy = hoyAR();
      const [rows] = await pool.query(
        `SELECT nombre, monto, proximo_vencimiento FROM gastos_fijos
         WHERE distribuidora_id = ? AND activo = 1 AND proximo_vencimiento <= DATE_ADD(?, INTERVAL aviso_dias DAY)
         ORDER BY proximo_vencimiento`,
        [d, hoy],
      );
      if (!rows.length) return null;
      const fecha = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
      const vencidos = rows.filter((r) => fecha(r.proximo_vencimiento) < hoy);
      const monto = rows.reduce((a, r) => a + Number(r.monto), 0);
      const nombres = rows.slice(0, 3).map((r) => r.nombre).join(", ") + (rows.length > 3 ? "…" : "");
      return {
        id: "gastos-fijos",
        nivel: vencidos.length ? "urgente" : "atencion",
        titulo: vencidos.length
          ? `${plural(vencidos.length, "gasto fijo vencido", "gastos fijos vencidos")}`
          : `${plural(rows.length, "gasto fijo vence", "gastos fijos vencen")} en estos días`,
        detalle: `${nombres}: ${pesos(monto)} en total.`,
        ir: "/app/caja?p=fijos",
      };
    },
  },
  {
    roles: ["ADMIN"],
    requiere: ["suscripciones"],
    async correr(d) {
      const e = await require("./suscripciones.service").estado(d);
      if (!["POR_VENCER", "VENCIDO", "SOLO_LECTURA"].includes(e.estado)) return null;
      const fecha = e.vence_el.split("-").reverse().join("/");
      return {
        id: "suscripcion",
        nivel: e.estado === "POR_VENCER" ? "atencion" : "urgente",
        titulo:
          e.estado === "POR_VENCER"
            ? `El abono del sistema vence ${e.dias === 0 ? "hoy" : e.dias === 1 ? "mañana" : `en ${e.dias} días`}`
            : e.estado === "VENCIDO"
              ? `El abono del sistema venció el ${fecha}`
              : "Sistema en modo solo lectura por el abono vencido",
        detalle: e.estado === "SOLO_LECTURA" ? "No se pueden cargar pedidos, presupuestos ni compras hasta regularizar." : "Pagalo desde Mi suscripción.",
        ir: "/app/suscripcion",
      };
    },
  },
  {
    roles: ADMIN,
    requiere: ["dolar_automatico"],
    async correr(d) {
      const [[a]] = await pool.query(
        `SELECT ultimo_resultado, ultimo_lote FROM dolar_automatico WHERE distribuidora_id = ? AND activo = 1 AND ultima_ejecucion = ?`,
        [d, hoyAR()],
      );
      if (!a?.ultimo_resultado || !/^Automático|^No se pudo/.test(a.ultimo_resultado)) return null;
      const fallo = a.ultimo_resultado.startsWith("No se pudo");
      return {
        id: "dolar-automatico",
        nivel: fallo ? "atencion" : "info",
        titulo: fallo ? "No se pudo actualizar el dólar hoy" : "Se actualizaron los precios por el dólar",
        detalle: `${a.ultimo_resultado.replace(/^Automático: /, "")} Revisalo o deshacelo en Precios y promos → Dólar.`,
        ir: "/app/precios?p=dolar",
      };
    },
  },
  {
    roles: ADMIN,
    requiere: ["caja_sesiones"],
    async correr(d) {
      const [[r]] = await pool.query(
        `SELECT abierta_at FROM caja_sesiones WHERE distribuidora_id = ? AND estado = 'ABIERTA' ORDER BY abierta_at LIMIT 1`,
        [d],
      );
      if (!r) return null;
      const abierta = new Date(new Date(r.abierta_at).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
      if (abierta >= hoyAR()) return null;
      const [a, m, dd] = abierta.split("-");
      return {
        id: "caja-abierta",
        nivel: "urgente",
        titulo: `Quedó abierta la caja del ${dd}/${m}/${a}`,
        detalle: "Cerrala con el arqueo para empezar la de hoy con el efectivo correcto.",
        ir: "/app/caja",
      };
    },
  },
  {
    roles: ADMIN,
    requiere: ["banco_movimientos"],
    async correr(d) {
      const [[r]] = await pool.query(
        `SELECT COUNT(*) AS n, COALESCE(SUM(importe), 0) AS monto FROM banco_movimientos WHERE distribuidora_id = ? AND estado = 'PENDIENTE'`,
        [d],
      );
      const n = Number(r.n);
      if (!n) return null;
      return {
        id: "banco",
        nivel: "atencion",
        titulo: `${plural(n, "ingreso del banco", "ingresos del banco")} sin asignar (${pesos(r.monto)})`,
        detalle: "Asignalos al comercio que pagó para que baje su deuda.",
        ir: "/app/banco",
      };
    },
  },
];

const ORDEN = { urgente: 0, atencion: 1, info: 2 };

class AvisosService {
  async delDia(distribuidoraId, rol) {
    const mios = CONTROLES.filter((c) => c.roles.includes(rol));
    const resultados = await Promise.all(
      mios.map(async (c) => {
        try {
          if (c.requiere && !(await existenTablas(c.requiere))) return null;
          if (c.columna && !(await existeColumna(...c.columna))) return null;
          return await c.correr(distribuidoraId);
        } catch (e) {
          console.error("[avisos]", e.message);
          return null;
        }
      }),
    );
    const avisos = resultados.filter(Boolean).sort((a, b) => ORDEN[a.nivel] - ORDEN[b.nivel]);
    return { avisos, pendientes: avisos.filter((a) => a.nivel !== "info").length, generado: new Date().toISOString() };
  }
}

module.exports = new AvisosService();
module.exports._controles = CONTROLES;
