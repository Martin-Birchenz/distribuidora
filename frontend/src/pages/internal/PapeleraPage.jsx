import { useCallback, useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import api from "../../config/api";
import { AvisoMigracion, Encabezado } from "../../components/ui";
import { useToast } from "../../components/ToastProvider";
import { esFaltaMigracion, btn } from "../../utils/estilos";
import { fechaHora } from "../../utils/formato";

const FILTROS = [
  ["", "Todo"],
  ["PRODUCTO", "Artículos"],
  ["COMERCIO", "Comercios"],
  ["PROVEEDOR", "Proveedores"],
  ["GASTO", "Gastos"],
  ["PROMOCION", "Promociones"],
];

/** Lo eliminado, para restaurarlo (migración 020). */
export default function PapeleraPage() {
  const toast = useToast();
  const [items, setItems] = useState(null);
  const [falta, setFalta] = useState(null);
  const [filtro, setFiltro] = useState("");
  const [trabajando, setTrabajando] = useState(null);
  const cargar = useCallback(
    () =>
      api
        .get("/internal/papelera")
        .then(({ data }) => setItems(data.data))
        .catch((err) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err))),
    [toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const restaurar = (it) => {
    setTrabajando(it.id);
    api
      .post(`/internal/papelera/${it.id}/restaurar`)
      .then(({ data }) => {
        toast.success(it.tipo === "PROMOCION" ? `${data.message}: quedó pausada para que la revises antes de activarla` : `${data.message}: ${it.nombre}`);
        cargar();
      })
      .catch((err) => toast.fromError(err, "No se pudo restaurar"))
      .finally(() => setTrabajando(null));
  };

  const lista = (items || []).filter((i) => !filtro || i.tipo === filtro);
  return (
    <div className="space-y-4">
      <Encabezado titulo="Papelera" bajada="Lo que se eliminó (artículos, comercios, proveedores, gastos y promociones). Se puede restaurar." />
      {falta ? (
        <AvisoMigracion mensaje={falta} />
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar">
            {FILTROS.map(([k, l]) => (
              <button
                key={k || "todo"}
                type="button"
                aria-pressed={filtro === k}
                onClick={() => setFiltro(k)}
                className={`h-8 px-3 text-xs border cursor-pointer ${filtro === k ? "bg-[#16191D] text-white border-[#16191D]" : "bg-white border-slate-300 text-slate-700"}`}
              >
                {l}
              </button>
            ))}
          </div>
          {!items ? (
            <p className="text-sm text-slate-500">Cargando…</p>
          ) : lista.length === 0 ? (
            <div className="bg-white border border-slate-300 p-5 text-sm text-slate-600">La papelera está vacía.</div>
          ) : (
            <ul className="bg-white border border-slate-300 divide-y divide-slate-200">
              {lista.map((it) => (
                <li key={it.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 w-24 shrink-0">{it.tipo_texto}</span>
                  <div className="flex-1 min-w-[12rem]">
                    <div className="font-medium text-slate-900">{it.nombre}</div>
                    <div className="text-xs text-slate-500">
                      Eliminado el {fechaHora(it.borrado_at)}
                      {it.borrado_por_nombre ? ` por ${it.borrado_por_nombre}` : ""}
                    </div>
                  </div>
                  <button type="button" className={btn.chico} disabled={trabajando === it.id} onClick={() => restaurar(it)}>
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> {trabajando === it.id ? "Restaurando…" : "Restaurar"}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-slate-500">
            Un artículo con stock, un comercio o proveedor con saldo, o algo con pedidos o compras pendientes no se elimina: se desactiva. Un gasto en efectivo de una caja ya
            cerrada no se restaura (cambiaría un arqueo hecho).
          </p>
        </>
      )}
    </div>
  );
}
