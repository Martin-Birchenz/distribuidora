import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { Cargando, AvisoMigracion, Dialogo, Encabezado } from "../../components/ui";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { pesos, fechaDia, fechaHora } from "../../utils/formato";

const BASES = {
  VENTA: "Sobre lo que vende",
  COBRANZA: "Sobre lo que cobra",
  MARGEN: "Sobre la ganancia",
};
const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

function rango(clave) {
  const hoy = hoyAR();
  const [a, m] = hoy.split("-").map(Number);
  if (clave === "anterior") {
    const fin = new Date(Date.UTC(a, m - 1, 0)).toISOString().slice(0, 10);
    return [`${fin.slice(0, 7)}-01`, fin];
  }
  if (clave === "quincena1") return [`${hoy.slice(0, 7)}-01`, `${hoy.slice(0, 7)}-15`];
  if (clave === "quincena2") {
    const fin = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    return [`${hoy.slice(0, 7)}-16`, fin];
  }
  return [`${hoy.slice(0, 7)}-01`, hoy];
}

export default function ComisionesPage() {
  const toast = useToast();
  const [clave, setClave] = useState("mes");
  const [datos, setDatos] = useState(null);
  const [historial, setHistorial] = useState([]);
  const [falta, setFalta] = useState(null);
  const [editando, setEditando] = useState({});
  const [liquidando, setLiquidando] = useState(null);
  const [desde, hasta] = useMemo(() => rango(clave), [clave]);

  const cargar = useCallback(
    () =>
      Promise.all([api.get("/internal/comisiones", { params: { desde, hasta } }), api.get("/internal/comisiones/liquidaciones")])
        .then(([r, l]) => {
          setDatos(r.data.data);
          setHistorial(l.data.data);
        })
        .catch((err) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err))),
    [desde, hasta, toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const guardarConfig = (v) => {
    const e = editando[v.usuario_id];
    if (!e) return;
    api
      .put(`/internal/comisiones/config/${v.usuario_id}`, { base: e.base, porcentaje: Number(String(e.porcentaje).replace(",", ".") || 0), activo: true })
      .then(() => {
        toast.success(`Comisión de ${v.nombre} guardada`);
        setEditando((x) => {
          const n = { ...x };
          delete n[v.usuario_id];
          return n;
        });
        cargar();
      })
      .catch((err) => toast.fromError(err));
  };
  const anular = (l) =>
    api
      .delete(`/internal/comisiones/liquidaciones/${l.id}`)
      .then(() => {
        toast.success("Liquidación anulada");
        cargar();
      })
      .catch((err) => toast.fromError(err));

  if (falta)
    return (
      <div className="space-y-4">
        <Encabezado titulo="Comisiones" bajada="Lo que le corresponde a cada vendedor" />
        <AvisoMigracion mensaje={falta} />
      </div>
    );

  return (
    <div className="space-y-4">
      <Encabezado titulo="Comisiones" bajada="Lo que le corresponde a cada vendedor, y su liquidación" />
      <div className="flex flex-wrap items-center gap-2">
        {[
          ["mes", "Este mes"],
          ["quincena1", "1ª quincena"],
          ["quincena2", "2ª quincena"],
          ["anterior", "Mes pasado"],
        ].map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setClave(k)}
            className={`px-3 py-1.5 border text-sm cursor-pointer ${clave === k ? "border-indigo-600 bg-indigo-50 font-semibold text-indigo-800" : "border-slate-300 bg-white hover:bg-slate-50"}`}
          >
            {l}
          </button>
        ))}
        <span className="text-xs text-slate-500 cifra">
          {fechaDia(desde)} → {fechaDia(hasta)}
        </span>
        {datos && (
          <span className="ml-auto text-sm">
            A liquidar: <strong className="cifra">{pesos(datos.total_comisiones)}</strong>
          </span>
        )}
      </div>

      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[860px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3">Vendedor</th>
              <th className="py-2 px-3 text-right">Pedidos</th>
              <th className="py-2 px-3 text-right">Vendió</th>
              <th className="py-2 px-3 text-right">Cobró</th>
              <th className="py-2 px-3">Cómo cobra comisión</th>
              <th className="py-2 px-3 text-right">Comisión</th>
              <th className="py-2 px-3 w-40" />
            </tr>
          </thead>
          <tbody>
            {!datos ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  <Cargando />
                </td>
              </tr>
            ) : datos.vendedores.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-600">
                  No hay preventistas cargados. Se agregan en Equipo.
                </td>
              </tr>
            ) : (
              datos.vendedores.map((v) => {
                const e = editando[v.usuario_id];
                return (
                  <tr key={v.usuario_id} className="border-b border-slate-200">
                    <td className="py-2 px-3">
                      {v.nombre}
                      {!v.activo && <span className="text-xs text-slate-500"> (inactivo)</span>}
                    </td>
                    <td className="py-2 px-3 text-right cifra">{v.pedidos}</td>
                    <td className="py-2 px-3 text-right cifra">{pesos(v.venta)}</td>
                    <td className="py-2 px-3 text-right cifra">{pesos(v.cobranza)}</td>
                    <td className="py-2 px-3">
                      {e ? (
                        <div className="flex items-center gap-1.5">
                          <select className="h-8 px-1.5 border border-slate-300 rounded text-xs bg-white" value={e.base} onChange={(ev) => setEditando((x) => ({ ...x, [v.usuario_id]: { ...e, base: ev.target.value } }))}>
                            {Object.entries(BASES).map(([k, l]) => (
                              <option key={k} value={k}>
                                {l}
                              </option>
                            ))}
                          </select>
                          <input
                            className="w-16 h-8 px-2 border border-slate-300 rounded text-right cifra"
                            inputMode="decimal"
                            aria-label={`Porcentaje de ${v.nombre}`}
                            value={e.porcentaje}
                            onChange={(ev) => setEditando((x) => ({ ...x, [v.usuario_id]: { ...e, porcentaje: ev.target.value } }))}
                            onKeyDown={(ev) => ev.key === "Enter" && guardarConfig(v)}
                            autoFocus
                          />
                          %
                          <button type="button" className={btn.chico} onClick={() => guardarConfig(v)}>
                            Guardar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="text-left hover:underline cursor-pointer"
                          onClick={() => setEditando((x) => ({ ...x, [v.usuario_id]: { base: v.config?.base || "VENTA", porcentaje: v.config?.porcentaje ?? "" } }))}
                        >
                          {v.config?.activo ? (
                            <>
                              <strong className="cifra">{v.config.porcentaje}%</strong> {BASES[v.config.base].toLowerCase()}
                            </>
                          ) : (
                            <span className="text-indigo-700">Configurar comisión</span>
                          )}
                        </button>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right cifra font-semibold">
                      {pesos(v.comision)}
                      {v.config?.activo && v.base_monto > 0 && <div className="text-[11px] text-slate-500 font-normal">sobre {pesos(v.base_monto)}</div>}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {v.liquidado ? (
                        <span className="text-xs text-emerald-700 font-semibold">Liquidada {pesos(v.liquidado.total)}</span>
                      ) : (
                        v.comision > 0 && (
                          <button type="button" className={btn.primario} onClick={() => setLiquidando(v)}>
                            Liquidar
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Vendió: pedidos que tomó en el período (sin cancelados ni pendientes de aprobación). Cobró: cobranzas que registró él. Ganancia: lo que vendió
        menos el costo de la mercadería.
      </p>

      {historial.length > 0 && (
        <div className="bg-white border border-slate-300 overflow-x-auto">
          <div className="px-3 py-2.5 border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Liquidaciones hechas</div>
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-left text-xs">
                <th className="py-2 px-3">Vendedor</th>
                <th className="py-2 px-3">Período</th>
                <th className="py-2 px-3">Cálculo</th>
                <th className="py-2 px-3 text-right">Comisión</th>
                <th className="py-2 px-3" />
              </tr>
            </thead>
            <tbody>
              {historial.map((l) => (
                <tr key={l.id} className="border-b border-slate-200">
                  <td className="py-1.5 px-3">
                    {l.vendedor}
                    <div className="text-xs text-slate-500">
                      {fechaHora(l.created_at)} · {l.creado_por_nombre}
                    </div>
                  </td>
                  <td className="py-1.5 px-3 cifra whitespace-nowrap">
                    {fechaDia(l.desde)} → {fechaDia(l.hasta)}
                  </td>
                  <td className="py-1.5 px-3 text-slate-600">
                    {l.porcentaje}% {BASES[l.base].toLowerCase()} ({pesos(l.base_monto)})
                  </td>
                  <td className="py-1.5 px-3 text-right cifra font-semibold">{pesos(l.comision)}</td>
                  <td className="py-1.5 px-3 text-right">
                    <button type="button" className="text-xs text-rose-700 underline cursor-pointer" onClick={() => anular(l)}>
                      Anular
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {liquidando && (
        <Liquidar vendedor={liquidando} desde={desde} hasta={hasta} onCerrar={() => setLiquidando(null)} onListo={cargar} />
      )}
    </div>
  );
}

function Liquidar({ vendedor, desde, hasta, onCerrar, onListo }) {
  const toast = useToast();
  const [gasto, setGasto] = useState(true);
  const [medio, setMedio] = useState("TRANSFERENCIA");
  const [enviando, setEnviando] = useState(false);
  const confirmar = () => {
    setEnviando(true);
    api
      .post("/internal/comisiones/liquidar", { usuario_id: vendedor.usuario_id, desde, hasta, cargar_gasto: gasto, medio_pago: medio })
      .then(({ data }) => {
        toast.success(`Comisión de ${data.data.vendedor}: ${pesos(data.data.comision)} liquidada`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setEnviando(false));
  };
  return (
    <Dialogo
      titulo={`Liquidar a ${vendedor.nombre}`}
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={enviando} onClick={confirmar}>
            Liquidar {pesos(vendedor.comision)}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          Del <span className="cifra">{fechaDia(desde)}</span> al <span className="cifra">{fechaDia(hasta)}</span>: {vendedor.config.porcentaje}%{" "}
          {BASES[vendedor.config.base].toLowerCase()} de <strong className="cifra">{pesos(vendedor.base_monto)}</strong> ={" "}
          <strong className="cifra">{pesos(vendedor.comision)}</strong>.
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={gasto} onChange={(e) => setGasto(e.target.checked)} />
          Cargarla como gasto (Sueldos y cargas)
        </label>
        {gasto && (
          <div className="flex gap-4 pl-6">
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" checked={medio === "TRANSFERENCIA"} onChange={() => setMedio("TRANSFERENCIA")} /> Por transferencia
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" checked={medio === "EFECTIVO"} onChange={() => setMedio("EFECTIVO")} /> En efectivo (sale de la caja)
            </label>
          </div>
        )}
        <p className="text-xs text-slate-500">La liquidación queda fija: si después cambia un pedido, no se recalcula. Se puede anular.</p>
      </div>
    </Dialogo>
  );
}
