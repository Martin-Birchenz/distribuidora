/** Formato y etiquetas compartidas del panel (montos, fechas, estados). */

const fmtPesos = new Intl.NumberFormat("es-AR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const fmtEntero = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });

/** 209000 → "209.000,00" (formato contable, sin signo $) */
export const importe = (n) => fmtPesos.format(Number(n || 0));

/** Monto sin "$": 312310.9 → "312.310,90"; 209000 → "209.000" (sin decimales cuando es redondo). */
export const cifraPesos = (n) => {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return Number.isInteger(v) ? fmtEntero.format(v) : fmtPesos.format(v);
};

/** 209000 → "$ 209.000" (montos redondos para tarjetas y resúmenes) */
export const pesos = (n) => `$\u00a0${fmtEntero.format(Number(n || 0))}`;

/** ISO → "13/12/26" */
export const fechaCorta = (iso) =>
  iso
    ? new Date(iso).toLocaleDateString("es-AR", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
      })
    : "";

/** ISO → "13/12 10:42" */
export const fechaHora = (iso) =>
  iso
    ? new Date(iso).toLocaleString("es-AR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

export const ESTADOS_PEDIDO = {
  PENDIENTE_APROBACION: { label: "A aprobar", punto: "#EA580C", alerta: true },
  CONFIRMADO: { label: "Confirmado", punto: "#2563EB" },
  EN_PREPARACION: { label: "Preparando", punto: "#7C3AED" },
  DESPACHADO: { label: "Despachado", punto: "#16A34A" },
  ENTREGADO: { label: "Entregado", punto: "#0F766E" },
  CANCELADO: { label: "Anulado", punto: "#9CA3AF", apagado: true },
};

export const CONDICION_PAGO = {
  CUENTA_CORRIENTE: "Cta. cte.",
  CONTADO_ENTREGA: "Contado",
  TRANSFERENCIA: "Transferencia",
};

export const ORIGEN_PEDIDO = {
  CALLE_APP: "Preventa",
  ADMIN_MANUAL: "Oficina",
  WEB_B2B: "Portal",
  WEB_MINORISTA: "Web",
  WHATSAPP_IA: "WhatsApp",
};

export const LISTA_PRECIO = {
  MINORISTA: "Minorista",
  MAYORISTA: "Mayorista",
  ESPECIAL: "Especial",
};

/**
 * Fecha sin hora (columnas DATE: vencimientos, fecha de compra). Se toma el día tal
 * cual, sin pasar por la zona horaria: "2026-12-15" o "2026-12-15T00:00:00Z" → 15/12/26.
 */
export const fechaDia = (valor) => {
  if (!valor) return "";
  const m = String(valor).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : fechaCorta(valor);
};
