import { useState } from "react";
import api from "../config/api";
import { btn } from "../utils/estilos";
import { importe } from "../utils/formato";

const SITUACION = { 1: "Normal", 2: "Riesgo bajo", 3: "Riesgo medio", 4: "Riesgo alto", 5: "Irrecuperable" };
const dia = (f) => String(f).slice(0, 10).split("-").reverse().join("/");

/** Cómo figura el comercio en el Banco Central, para decidir si fiarle. */
export default function ConsultaBcra({ comercio }) {
  const [cuit, setCuit] = useState(comercio.cuit || "");
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);
  const [cargando, setCargando] = useState(false);

  const consultar = async (ev) => {
    ev.preventDefault();
    setCargando(true);
    setError(null);
    try {
      const { data } = await api.post(`/internal/clientes/${comercio.id}/bcra`, { cuit });
      setR(data.data);
    } catch (e) {
      setError(e.response?.data?.message || "No se pudo consultar. Revisá la conexión.");
    } finally {
      setCargando(false);
    }
  };

  if (!r) {
    return (
      <form onSubmit={consultar} className="space-y-2 border-t border-slate-200 pt-3">
        <h4 className="text-xs font-semibold text-slate-900">¿Le fío? Ver deudas y cheques rechazados</h4>
        <div className="flex items-end gap-2">
          <label className="flex-1 min-w-0 text-xs text-slate-600">
            CUIT del comercio
            <input
              required
              inputMode="numeric"
              maxLength={13}
              value={cuit}
              onChange={(e) => setCuit(e.target.value)}
              placeholder="30-71234567-8"
              className="block mt-1 w-full h-9 px-2 border border-slate-300 rounded text-sm cifra"
            />
          </label>
          <button type="submit" disabled={cargando} className={btn.suave}>
            {cargando ? "Consultando…" : "Consultar"}
          </button>
        </div>
        {error && <p role="alert" className="text-xs font-medium text-red-700">{error}</p>}
      </form>
    );
  }
  const alerta = r.peor_situacion >= 3 || r.cheques.impagos > 0;
  const cuidado = alerta || r.peor_situacion === 2 || r.cheques.cantidad > 0;
  return (
    <section
      aria-label="Situación en el BCRA"
      className={`border border-slate-300 border-l-4 p-3 space-y-2 text-xs text-slate-700 ${alerta ? "border-l-red-600" : cuidado ? "border-l-amber-600" : "border-l-green-600"}`}
    >
      <p className="text-sm font-semibold text-slate-900">
        {alerta ? "Atención: tiene antecedentes de mora" : cuidado ? "Tiene algún antecedente: revisá el detalle" : "Sin antecedentes negativos informados"}
      </p>
      <p>
        {r.denominacion ? `${r.denominacion} · ` : ""}CUIT {r.cuit}
      </p>
      <div>
        <p className="font-semibold">
          Deudas{r.periodo ? ` (${r.periodo.slice(4)}/${r.periodo.slice(0, 4)})` : ""}: {r.entidades.length ? `$ ${importe(r.deuda_total)}` : "no figura ninguna"}
        </p>
        <ul className="max-h-32 overflow-y-auto">
          {r.entidades.map((e, i) => (
            <li key={i}>
              {e.entidad}: $ {importe(e.monto)} · {SITUACION[e.situacion] || `Situación ${e.situacion}`}
              {e.dias_atraso > 0 && ` · ${e.dias_atraso} días de atraso`}
              {e.discutida && " · en revisión o en juicio"}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-semibold">
          Cheques rechazados:{" "}
          {r.cheques.cantidad ? `${r.cheques.cantidad} (${r.cheques.impagos} sin pagar, $ ${importe(r.cheques.total_impago)})` : "no figura ninguno"}
        </p>
        <ul className="max-h-32 overflow-y-auto">
          {r.cheques.ultimos.map((c, i) => (
            <li key={i}>
              {dia(c.fecha)}: $ {importe(c.monto)} · {String(c.causal).toLowerCase()} · {c.pagado ? "pagado" : "sin pagar"}
              {c.discutido && " · en revisión o en juicio"}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-slate-500">
        Fuente: Banco Central de la República Argentina, Central de Deudores. Se actualiza por mes y puede tener demora. Es informativo: la decisión de dar crédito es tuya.
      </p>
    </section>
  );
}
