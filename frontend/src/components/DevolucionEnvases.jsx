import { useState } from "react";
import api from "../config/api";
import { useToast } from "./ToastProvider";
import { Dialogo } from "./ui";
import { btn } from "../utils/estilos";

/** Registrar los envases vacíos que devolvió un comercio (Depósito y Reparto del día). */
export default function DevolucionEnvases({ comercio, envases, onCerrar, onListo }) {
  const toast = useToast();
  const [cant, setCant] = useState({});
  const [guardando, setGuardando] = useState(false);
  const lista = envases.filter((e) => e.activo || comercio.envases.some((x) => x.envase_id === e.id));
  const guardar = async () => {
    setGuardando(true);
    try {
      let total = 0;
      for (const [envase_id, v] of Object.entries(cant)) {
        if (!(Number(v) > 0)) continue;
        await api.post("/internal/deposito/envases/movimientos", { cliente_comercio_id: comercio.cliente_comercio_id, envase_id: Number(envase_id), tipo: "DEVOLUCION", cantidad: Number(v) });
        total += Number(v);
      }
      toast.success(`${total} envase${total === 1 ? "" : "s"} devuelto${total === 1 ? "" : "s"} por ${comercio.nombre_fantasia}`);
      onListo();
      onCerrar();
    } catch (err) {
      toast.fromError(err);
    } finally {
      setGuardando(false);
    }
  };
  return (
    <Dialogo
      titulo={`Envases que devolvió ${comercio.nombre_fantasia}`}
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={guardando || !Object.values(cant).some((v) => Number(v) > 0)} onClick={guardar}>
            Registrar
          </button>
        </>
      }
    >
      <ul className="space-y-2 text-sm">
        {lista.map((e) => {
          const debe = comercio.envases.find((x) => x.envase_id === e.id)?.saldo || 0;
          return (
            <li key={e.id} className="flex items-center gap-3">
              <span className="flex-1">
                {e.nombre}
                <span className="text-xs text-slate-500"> · debe {debe}</span>
              </span>
              <input
                type="number"
                min="0"
                inputMode="numeric"
                aria-label={`Devolvió ${e.nombre}`}
                className="w-20 h-9 px-2 text-right cifra border border-slate-300 rounded"
                value={cant[e.id] ?? ""}
                placeholder="0"
                onChange={(ev) => setCant((c) => ({ ...c, [e.id]: ev.target.value }))}
              />
            </li>
          );
        })}
      </ul>
    </Dialogo>
  );
}
