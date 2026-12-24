import { useNavigate } from "react-router-dom";
import { GUIAS } from "../utils/guias";
import { btn } from "../utils/estilos";
import { Dialogo } from "./ui";

/** Qué hacer en la pantalla actual, en orden. Solo ofrece seguir por secciones que el usuario puede ver. */
export default function GuiaPasos({ seccion, secciones, onCerrar }) {
  const navigate = useNavigate();
  const guia = GUIAS[seccion.id];
  const siguientes = secciones.filter((s) => guia.siguiente?.includes(s.id));
  return (
    <Dialogo titulo={`Paso a paso: ${seccion.label}`} onCerrar={onCerrar}>
      <div className="space-y-4 text-sm text-slate-800">
        <p className="text-slate-600">{guia.para}</p>
        <ol className="space-y-2.5">
          {guia.pasos.map((p, i) => (
            <li key={p} className="flex gap-3">
              <span className="cifra shrink-0 w-6 h-6 border border-slate-400 text-xs font-bold flex items-center justify-center" aria-hidden="true">{i + 1}</span>
              <span>{p}</span>
            </li>
          ))}
        </ol>
        {guia.tips?.map((t) => <p key={t} className="border-l-4 border-amber-600 bg-slate-50 px-3 py-2 text-xs">{t}</p>)}
        {siguientes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
            <span className="text-xs text-slate-500">Después, seguí con:</span>
            {siguientes.map((s) => (
              <button key={s.id} type="button" className={btn.chico} onClick={() => { onCerrar(); navigate(s.to); }}>{s.label}</button>
            ))}
          </div>
        )}
      </div>
    </Dialogo>
  );
}
