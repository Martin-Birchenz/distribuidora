import { useEffect, useState } from "react";
import api from "../config/api";
import { useAuth } from "../context/AuthContext";

/**
 * Permisos finos del usuario (ver costos, elegir lista, tope de descuento, aprobar y anular
 * pedidos…). Mientras cargan, se usan los de fábrica del rol; el servidor igual los controla.
 */
const FABRICA = {
  ADMIN: { ver_costos: true, elegir_lista: true, descuento_max: 50, ver_presupuestos_de_otros: true, aprobar_pedidos: true, anular_pedidos: true },
  DEPOSITO: { ver_costos: true, elegir_lista: false, descuento_max: 0, ver_presupuestos_de_otros: false, aprobar_pedidos: false, anular_pedidos: true },
  PREVENTISTA: { ver_costos: false, elegir_lista: false, descuento_max: 10, ver_presupuestos_de_otros: false, aprobar_pedidos: false, anular_pedidos: false },
  REPARTIDOR: { ver_costos: false, elegir_lista: false, descuento_max: 0, ver_presupuestos_de_otros: false, aprobar_pedidos: false, anular_pedidos: false },
};
FABRICA.SUPERADMIN = FABRICA.ADMIN;

let guardado = { clave: null, valor: null, promesa: null };

export function usePermisos() {
  const { user } = useAuth();
  const clave = user ? `${user.id}:${user.distribuidoraId}:${user.role}` : null;
  const [traidos, setTraidos] = useState(null); // { clave, valor }

  useEffect(() => {
    if (!clave) return;
    if (guardado.clave !== clave) guardado = { clave, valor: null, promesa: null };
    if (!guardado.promesa) {
      guardado.promesa = api
        .get("/internal/mis-permisos")
        .then(({ data }) => {
          guardado.valor = data.data;
          return data.data;
        })
        .catch(() => null);
    }
    let vivo = true;
    guardado.promesa.then((v) => vivo && v && setTraidos({ clave, valor: v }));
    return () => {
      vivo = false;
    };
  }, [clave]);

  if (traidos?.clave === clave) return traidos.valor;
  if (guardado.clave === clave && guardado.valor) return guardado.valor;
  return FABRICA[user?.role] || FABRICA.REPARTIDOR;
}
