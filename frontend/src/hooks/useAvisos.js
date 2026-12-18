import { useCallback, useEffect, useRef, useState } from "react";
import api from "../config/api";

const CADA = 3 * 60 * 1000; // se refresca cada 3 minutos y al volver a la pestaña

/** Avisos del día (lo pendiente según el rol). Sin conexión, queda lo último que se trajo. */
export function useAvisos(activo = true) {
  const [estado, setEstado] = useState({ avisos: [], pendientes: 0, cargado: false });
  const ultima = useRef(0);

  const recargar = useCallback(() => {
    if (!activo || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
    ultima.current = Date.now();
    api
      .get("/internal/avisos")
      .then(({ data }) => setEstado({ ...data.data, cargado: true }))
      .catch(() => setEstado((e) => ({ ...e, cargado: true })));
  }, [activo]);

  useEffect(() => {
    recargar();
    const t = setInterval(recargar, CADA);
    const alVolver = () => document.visibilityState === "visible" && Date.now() - ultima.current > 60_000 && recargar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [recargar]);

  return { ...estado, recargar };
}
