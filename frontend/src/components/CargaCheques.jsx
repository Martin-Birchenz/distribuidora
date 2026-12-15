import { Plus, X } from "lucide-react";
import { importe } from "../utils/formato";
import { BANCOS, chequeVacio, chequesCompletos, totalCheques } from "../utils/cheques";

const campo = "h-9 px-2 border border-slate-300 rounded bg-white text-sm min-w-0";

/**
 * Renglones para cargar los cheques de un cobro: banco, número, fecha de pago, importe y si es eCheq.
 * El total se usa como importe del cobro.
 */
export default function CargaCheques({ value, onChange }) {
  const cambiar = (i, k, v) => onChange(value.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const total = totalCheques(value);
  return (
    <div className="@container border border-slate-300 bg-slate-50 p-2.5 space-y-2">
      <datalist id="bancos-ar">
        {BANCOS.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      {value.map((c, i) => (
        <div key={i} className="grid grid-cols-2 @xl:grid-cols-[1.4fr_1fr_8.5rem_7rem_auto] gap-1.5 items-center pb-2 border-b border-slate-200 last-of-type:border-0 @xl:pb-0 @xl:border-0">
          <input
            className={campo}
            list="bancos-ar"
            placeholder="Banco"
            aria-label={`Banco del cheque ${i + 1}`}
            value={c.banco}
            onChange={(e) => cambiar(i, "banco", e.target.value)}
          />
          <input
            className={`${campo} cifra`}
            placeholder="N° de cheque"
            aria-label={`Número del cheque ${i + 1}`}
            inputMode="numeric"
            value={c.numero}
            onChange={(e) => cambiar(i, "numero", e.target.value)}
          />
          <input
            className={`${campo} cifra`}
            type="date"
            aria-label={`Fecha de pago del cheque ${i + 1}`}
            title="Fecha de pago (desde cuándo se puede depositar)"
            value={c.fecha_pago}
            onChange={(e) => cambiar(i, "fecha_pago", e.target.value)}
          />
          <input
            className={`${campo} cifra text-right`}
            type="number"
            min="0"
            step="0.01"
            placeholder="Importe"
            aria-label={`Importe del cheque ${i + 1}`}
            value={c.monto}
            onChange={(e) => cambiar(i, "monto", e.target.value)}
          />
          <div className="flex items-center gap-2 col-span-2 @xl:col-span-1">
            <label className="inline-flex items-center gap-1 text-xs text-slate-700 whitespace-nowrap">
              <input type="checkbox" checked={c.es_echeq} onChange={(e) => cambiar(i, "es_echeq", e.target.checked)} />
              eCheq
            </label>
            {value.length > 1 && (
              <button
                type="button"
                className="ml-auto @xl:ml-0 p-1 text-slate-500 hover:text-rose-700 cursor-pointer"
                aria-label={`Quitar el cheque ${i + 1}`}
                onClick={() => onChange(value.filter((_, j) => j !== i))}
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>
      ))}
      <div className="flex items-center justify-between text-xs">
        <button
          type="button"
          className="inline-flex items-center gap-1 text-indigo-700 font-semibold hover:underline cursor-pointer"
          onClick={() => onChange([...value, { ...chequeVacio(), banco: value[value.length - 1]?.banco || "" }])}
        >
          <Plus size={14} /> Otro cheque
        </button>
        <span className="text-slate-600">
          {chequesCompletos(value).length} cheque{chequesCompletos(value).length === 1 ? "" : "s"} · <strong className="cifra">$ {importe(total)}</strong>
        </span>
      </div>
    </div>
  );
}
