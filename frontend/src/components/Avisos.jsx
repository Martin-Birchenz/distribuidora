import { useEffect } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, ChevronRight } from "lucide-react";

const COLOR = {
  urgente: "border-l-red-600",
  atencion: "border-l-amber-500",
  info: "border-l-slate-400",
};
const PUNTO = {
  urgente: "bg-red-600",
  atencion: "bg-amber-500",
  info: "bg-slate-400",
};
const ETIQUETA = { urgente: "Urgente", atencion: "Para hoy", info: "Para saber" };

/** Lista de avisos: cada uno lleva a la pantalla donde se resuelve. */
export function ListaAvisos({ avisos, onIr, compacta = false }) {
  if (!avisos.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-emerald-800 py-2">
        <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Todo al día: no hay nada pendiente.
      </p>
    );
  }
  return (
    <ul className="space-y-2">
      {avisos.map((a) => (
        <li key={a.id}>
          <Link
            to={a.ir}
            onClick={onIr}
            className={`group flex items-start gap-3 bg-white border border-slate-300 border-l-4 ${COLOR[a.nivel]} px-3 py-2.5 hover:bg-slate-50`}
          >
            <span className="flex-1 min-w-0">
              <span className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full shrink-0 ${PUNTO[a.nivel]}`} aria-hidden="true" />
                <span className="sr-only">{ETIQUETA[a.nivel]}:</span>
                <span className="font-semibold text-[13.5px] text-slate-900">{a.titulo}</span>
              </span>
              {!compacta && <span className="block text-xs text-slate-600 mt-0.5 pl-4">{a.detalle}</span>}
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-900 shrink-0 mt-0.5" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Panel lateral con los avisos del día (se abre desde la barra). */
export function PanelAvisos({ avisos, onCerrar, onRecargar }) {
  useEffect(() => {
    onRecargar?.();
    const onKey = (e) => e.key === "Escape" && onCerrar();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="fixed inset-0 z-50 print:hidden" role="dialog" aria-modal="true" aria-label="Avisos del día">
      <div className="absolute inset-0 bg-[#16191D]/45" onClick={onCerrar} aria-hidden="true" />
      <aside className="absolute inset-y-0 right-0 w-[400px] max-w-[92vw] bg-[#F3F3F1] shadow-2xl flex flex-col">
        <div className="flex items-center justify-between h-12 px-4 border-b border-slate-300 bg-white shrink-0">
          <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900">Avisos del día</h2>
          <button type="button" onClick={onCerrar} className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer" aria-label="Cerrar">
            ✕
          </button>
        </div>
        <div className="p-3 overflow-y-auto flex-1">
          <ListaAvisos avisos={avisos} onIr={onCerrar} />
        </div>
      </aside>
    </div>
  );
}
