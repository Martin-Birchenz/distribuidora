/**
 * Bandeja de salida de la preventa sin conexión.
 *
 * Los pedidos tomados sin señal quedan en el celular (IndexedDB) y se envían
 * solos cuando vuelve la conexión. Cada uno lleva su referencia única
 * (client_ref), así un reintento después de un corte nunca duplica el pedido.
 */
import api from "../config/api";
import {
  listarPedidosOffline,
  eliminarPedidoOffline,
  actualizarPedidoOffline,
} from "./offlineStore";

export const EVENTO_BANDEJA = "bandeja-pedidos-cambio";

const avisar = (detalle) =>
  window.dispatchEvent(new CustomEvent(EVENTO_BANDEJA, { detail: detalle }));

/** Un error sin respuesta del servidor es un problema de conexión, no del pedido. */
export const esErrorDeConexion = (err) =>
  !err?.response && (err?.code === "ERR_NETWORK" || err?.code === "ECONNABORTED" || !navigator.onLine || err?.message === "Network Error");

/** Pedidos de la bandeja que pertenecen a este usuario y distribuidora. */
export async function pendientesDe(user) {
  if (!user) return [];
  const todos = await listarPedidosOffline();
  return todos
    .filter((p) => p.user_id === user.id && p.distribuidora_id === user.distribuidoraId)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

let enCurso = null;

/**
 * Envía los pedidos pendientes, de a uno y en orden.
 * Devuelve { enviados, conError, pendientes }.
 */
export function sincronizarPendientes(user) {
  if (enCurso) return enCurso;
  enCurso = (async () => {
    const resultado = { enviados: [], conError: 0, pendientes: 0 };
    try {
      if (!navigator.onLine) {
        resultado.pendientes = (await pendientesDe(user)).filter((p) => p.estado_envio !== "ERROR").length;
        return resultado;
      }
      for (const pedido of await pendientesDe(user)) {
        if (pedido.estado_envio === "ERROR") {
          resultado.conError += 1;
          continue;
        }
        try {
          const { data } = await api.post("/internal/pedidos", pedido.payload, { timeout: 20000 });
          await eliminarPedidoOffline(pedido.local_id);
          resultado.enviados.push({ ...data.data, comercio: pedido.comercio_nombre });
        } catch (err) {
          if (esErrorDeConexion(err)) {
            // Se cortó otra vez: se reintenta más tarde, sin marcar error
            await actualizarPedidoOffline(pedido.local_id, { intentos: (pedido.intentos || 0) + 1 });
            resultado.pendientes += 1;
            break;
          }
          if (err.response?.status === 401) break; // sesión vencida: se reintenta tras volver a ingresar
          // El servidor rechazó el pedido (sin stock, comercio inactivo...): queda para revisar
          await actualizarPedidoOffline(pedido.local_id, {
            estado_envio: "ERROR",
            error: err.response?.data?.message || "El servidor rechazó el pedido",
            intentos: (pedido.intentos || 0) + 1,
          });
          resultado.conError += 1;
        }
      }
      const restantes = await pendientesDe(user);
      resultado.pendientes = restantes.filter((p) => p.estado_envio !== "ERROR").length;
      resultado.conError = restantes.filter((p) => p.estado_envio === "ERROR").length;
      return resultado;
    } finally {
      enCurso = null;
      avisar(resultado);
    }
  })();
  return enCurso;
}

export async function reintentarPedido(localId, user) {
  await actualizarPedidoOffline(localId, { estado_envio: "PENDIENTE", error: null });
  return sincronizarPendientes(user);
}

export async function descartarPedido(localId) {
  await eliminarPedidoOffline(localId);
  avisar({ descartado: localId });
}
