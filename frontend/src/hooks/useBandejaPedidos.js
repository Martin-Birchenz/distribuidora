import { useCallback, useEffect, useRef, useState } from "react";
import {
  EVENTO_BANDEJA,
  pendientesDe,
  sincronizarPendientes,
} from "../utils/sincronizacion";

/**
 * Estado de la bandeja de salida (pedidos tomados sin conexión) y envío automático:
 * al abrir, al volver la señal y cada minuto mientras haya pendientes.
 */
export function useBandejaPedidos(user, { onEnviados } = {}) {
  const [items, setItems] = useState([]);
  // Varios disparadores (señal, intervalo, botón) comparten la misma ronda de envío:
  // se avisa una sola vez por ronda
  const ultimaRonda = useRef(null);

  const refrescar = useCallback(async () => {
    try {
      setItems(await pendientesDe(user));
    } catch {
      setItems([]);
    }
  }, [user]);

  const sincronizar = useCallback(async () => {
    if (!user) return;
    try {
      const r = await sincronizarPendientes(user);
      if (r === ultimaRonda.current) return;
      ultimaRonda.current = r;
      if (r.enviados.length > 0 && onEnviados) onEnviados(r.enviados);
    } catch {
      // Se reintenta en el próximo ciclo
    }
  }, [user, onEnviados]);

  useEffect(() => {
    if (!user) return undefined;
    const alCambiar = () => refrescar();
    window.addEventListener(EVENTO_BANDEJA, alCambiar);
    window.addEventListener("online", sincronizar);
    const intervalo = setInterval(() => {
      if (navigator.onLine) sincronizar();
    }, 60_000);
    pendientesDe(user)
      .then(setItems)
      .catch(() => setItems([]))
      .then(sincronizar);
    return () => {
      window.removeEventListener(EVENTO_BANDEJA, alCambiar);
      window.removeEventListener("online", sincronizar);
      clearInterval(intervalo);
    };
  }, [user, refrescar, sincronizar]);

  const pendientes = items.filter((p) => p.estado_envio !== "ERROR");
  const conError = items.filter((p) => p.estado_envio === "ERROR");
  return { items, pendientes, conError, sincronizar };
}
