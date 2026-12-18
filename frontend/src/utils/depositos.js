import { useEffect, useState } from "react";
import api from "../config/api";

/**
 * Depósitos de la distribuidora (migración 011). Devuelve [] si hay uno solo o la
 * migración no está: en ese caso las pantallas no muestran nada de depósitos.
 */
let cache = null;
export function useDepositos() {
  const [lista, setLista] = useState(() => cache || []);
  useEffect(() => {
    if (cache) return undefined;
    let vivo = true;
    api
      .get("/internal/depositos")
      .then(({ data }) => {
        cache = (data.data || []).filter((d) => d.activo);
        if (vivo) setLista(cache);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  return lista.length > 1 ? lista : [];
}

/** Para refrescar después de crear o editar un depósito. */
export const olvidarDepositos = () => {
  cache = null;
};

const CLAVE = "gm:deposito-elegido";
export const depositoGuardado = () => {
  try {
    return Number(localStorage.getItem(CLAVE)) || null;
  } catch {
    return null;
  }
};
export const guardarDeposito = (id) => {
  try {
    localStorage.setItem(CLAVE, String(id || ""));
  } catch {
    /* sin almacenamiento: no se recuerda */
  }
};
