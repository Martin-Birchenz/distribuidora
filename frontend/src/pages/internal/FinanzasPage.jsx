import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { AvisoMigracion, Dialogo, Encabezado } from "../../components/ui";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { pesos, fechaDia, fechaHora } from "../../utils/formato";

const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";
const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const MEDIOS = [
  ["EFECTIVO", "Efectivo (sale de la caja)"],
  ["TRANSFERENCIA", "Transferencia"],
  ["TARJETA", "Tarjeta"],
  ["DEBITO_AUTOMATICO", "Débito automático"],
  ["CHEQUE", "Cheque"],
];
const ORIGEN = {
  RENDICION: "Rendición del reparto",
  COBRANZA: "Cobranza",
  PAGO_PROVEEDOR: "Pago a proveedor",
  GASTO: "Gasto",
  MANUAL: "Movimiento",
};
const BILLETES = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10];

function Kpi({ titulo, valor, nota, tono, grande }) {
  const borde = { rojo: "border-l-4 border-l-rose-600", verde: "border-l-4 border-l-emerald-600", naranja: "border-l-4 border-l-orange-500", indigo: "border-l-4 border-l-indigo-600" }[tono] || "";
  return (
    <div className={`bg-white border border-slate-300 px-4 py-3 ${borde}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{titulo}</div>
      <div className={`cifra font-semibold text-slate-900 mt-0.5 ${grande ? "text-3xl" : "text-xl"}`}>{valor}</div>
      {nota && <div className="text-xs text-slate-500">{nota}</div>}
    </div>
  );
}

function Pestanas({ vistas, vista, setVista }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-slate-300">
      {vistas.map(([k, l]) => (
        <button
          key={k}
          type="button"
          onClick={() => setVista(k)}
          className={`px-3 py-2 text-sm -mb-px border-b-2 cursor-pointer ${vista === k ? "border-indigo-600 text-slate-900 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────── Caja y gastos ─────────────────────────

export default function CajaPage() {
  const [params, setParams] = useSearchParams();
  const vista = params.get("p") === "gastos" ? "gastos" : "caja";
  const [falta, setFalta] = useState(null);
  const onError = useCallback((err, toast) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err)), []);
  return (
    <div className="space-y-4">
      <Encabezado titulo="Caja y gastos" bajada="Efectivo del día con arqueo al cierre, y los gastos del negocio" />
      {falta ? (
        <AvisoMigracion mensaje={falta} />
      ) : (
        <>
          <Pestanas
            vistas={[
              ["caja", "Caja del día"],
              ["gastos", "Gastos"],
            ]}
            vista={vista}
            setVista={(k) => setParams(k === "caja" ? {} : { p: k }, { replace: true })}
          />
          {vista === "caja" ? <Caja onError={onError} /> : <Gastos onError={onError} />}
        </>
      )}
    </div>
  );
}

function Caja({ onError }) {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [inicial, setInicial] = useState("");
  const [dialogo, setDialogo] = useState(null);
  const cargar = useCallback(
    () =>
      api
        .get("/internal/caja")
        .then(({ data }) => {
          setDatos(data.data);
          if (!data.data.abierta) setInicial(String(data.data.sugerido_inicial ?? 0));
        })
        .catch((err) => onError(err, toast)),
    [onError, toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const abrir = () =>
    api
      .post("/internal/caja/abrir", { saldo_inicial: Number(inicial || 0) })
      .then(() => {
        toast.success("Caja abierta");
        cargar();
      })
      .catch((err) => toast.fromError(err));
  const borrarMov = (id) =>
    api
      .delete(`/internal/caja/movimientos/${id}`)
      .then(() => cargar())
      .catch((err) => toast.fromError(err));

  if (!datos) return <p className="text-sm text-slate-500 py-6">Cargando…</p>;
  const c = datos.abierta;

  return (
    <div className="space-y-4">
      {!c ? (
        <div className="bg-white border border-slate-300 border-l-4 border-l-indigo-600 p-4 max-w-lg space-y-3 text-sm">
          <p className="font-semibold text-slate-900">La caja está cerrada</p>
          <p className="text-slate-600">
            Abrila con la plata que hay ahora. Mientras esté abierta, suma sola las rendiciones del reparto, las cobranzas en efectivo, los pagos en
            efectivo a proveedores y los gastos en efectivo.
          </p>
          <div className="flex items-end gap-2">
            <label className="flex-1">
              <span className={etiqueta}>Saldo inicial</span>
              <input className={`${campo} cifra`} type="number" min="0" step="0.01" value={inicial} onChange={(e) => setInicial(e.target.value)} />
            </label>
            <button type="button" className={btn.primario} onClick={abrir}>
              Abrir caja
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Kpi titulo="Tiene que haber en caja" valor={pesos(c.esperado)} nota={`Abierta ${fechaHora(c.abierta_at)}`} tono="indigo" grande />
            <Kpi titulo="Saldo inicial" valor={pesos(c.saldo_inicial)} />
            <Kpi titulo="Entró" valor={pesos(c.ingresos)} tono="verde" />
            <Kpi titulo="Salió" valor={pesos(c.egresos)} tono="naranja" />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn.suave} onClick={() => setDialogo("gasto")}>
              <Plus size={15} /> Gasto en efectivo
            </button>
            <button type="button" className={btn.suave} onClick={() => setDialogo("movimiento")}>
              <Plus size={15} /> Aporte, retiro o depósito
            </button>
            <button type="button" className={`${btn.primario} ml-auto`} onClick={() => setDialogo("cerrar")}>
              Cerrar caja (arqueo)
            </button>
          </div>
          <div className="bg-white border border-slate-300 overflow-x-auto">
            <table className="w-full text-sm min-w-[620px]">
              <thead>
                <tr className="text-left text-xs">
                  <th className="py-2 px-3 w-40">Hora</th>
                  <th className="py-2 px-3">Concepto</th>
                  <th className="py-2 px-3">Quién</th>
                  <th className="py-2 px-3 text-right w-32">Importe</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {c.lineas.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-600">
                      Todavía no hubo movimientos de efectivo.
                    </td>
                  </tr>
                ) : (
                  c.lineas.map((l, i) => (
                    <tr key={i} className="border-b border-slate-200">
                      <td className="py-1.5 px-3 cifra text-slate-600 whitespace-nowrap">{fechaHora(l.fecha)}</td>
                      <td className="py-1.5 px-3">
                        {l.concepto}
                        <div className="text-xs text-slate-500">{ORIGEN[l.origen]}</div>
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">{l.usuario || "—"}</td>
                      <td className={`py-1.5 px-3 text-right cifra font-medium ${l.importe < 0 ? "text-rose-700" : "text-emerald-700"}`}>
                        {l.importe < 0 ? "−" : "+"} {pesos(Math.abs(l.importe))}
                      </td>
                      <td className="text-center">
                        {l.origen === "MANUAL" && (
                          <button type="button" className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer" aria-label="Borrar movimiento" onClick={() => borrarMov(l.id)}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {datos.historial.length > 0 && (
        <div className="bg-white border border-slate-300 overflow-x-auto">
          <div className="px-3 py-2.5 border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Cierres anteriores</div>
          <table className="w-full text-sm min-w-[620px]">
            <thead>
              <tr className="text-left text-xs">
                <th className="py-2 px-3">Cerró</th>
                <th className="py-2 px-3 text-right">Esperado</th>
                <th className="py-2 px-3 text-right">Contado</th>
                <th className="py-2 px-3 text-right">Diferencia</th>
                <th className="py-2 px-3">Nota</th>
              </tr>
            </thead>
            <tbody>
              {datos.historial.map((h) => (
                <tr key={h.id} className="border-b border-slate-200">
                  <td className="py-1.5 px-3">
                    <span className="cifra whitespace-nowrap">{fechaHora(h.cerrada_at)}</span> <span className="text-xs text-slate-500">{h.cerrada_por}</span>
                  </td>
                  <td className="py-1.5 px-3 text-right cifra">{pesos(h.esperado)}</td>
                  <td className="py-1.5 px-3 text-right cifra">{pesos(h.contado)}</td>
                  <td className={`py-1.5 px-3 text-right cifra font-semibold ${h.diferencia < 0 ? "text-rose-700" : h.diferencia > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                    {h.diferencia === 0 ? "Justo" : pesos(h.diferencia)}
                  </td>
                  <td className="py-1.5 px-3 text-slate-600">{h.observaciones || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialogo === "gasto" && <NuevoGasto medioInicial="EFECTIVO" onCerrar={() => setDialogo(null)} onListo={cargar} />}
      {dialogo === "movimiento" && <MovimientoCaja onCerrar={() => setDialogo(null)} onListo={cargar} />}
      {dialogo === "cerrar" && c && <CerrarCaja esperado={c.esperado} onCerrar={() => setDialogo(null)} onListo={cargar} />}
    </div>
  );
}

function MovimientoCaja({ onCerrar, onListo }) {
  const toast = useToast();
  const [f, setF] = useState({ tipo: "DEPOSITO_BANCO", monto: "", descripcion: "" });
  const guardar = () =>
    api
      .post("/internal/caja/movimientos", { ...f, monto: Number(f.monto) })
      .then(() => {
        toast.success("Movimiento cargado");
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err));
  return (
    <Dialogo
      titulo="Movimiento de caja"
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={!(Number(f.monto) > 0)} onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <label className="block">
          <span className={etiqueta}>Qué es</span>
          <select className={campo} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
            <option value="DEPOSITO_BANCO">Depósito en el banco (sale)</option>
            <option value="RETIRO">Retiro (sale)</option>
            <option value="OTRO_EGRESO">Otro egreso (sale)</option>
            <option value="APORTE">Aporte / cambio (entra)</option>
            <option value="OTRO_INGRESO">Otro ingreso (entra)</option>
          </select>
        </label>
        <label className="block">
          <span className={etiqueta}>Importe</span>
          <input className={`${campo} cifra`} type="number" min="0" step="0.01" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} autoFocus />
        </label>
        <label className="block">
          <span className={etiqueta}>Detalle (opcional)</span>
          <input className={campo} maxLength={150} value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} />
        </label>
      </div>
    </Dialogo>
  );
}

function CerrarCaja({ esperado, onCerrar, onListo }) {
  const toast = useToast();
  const [modo, setModo] = useState("billetes");
  const [billetes, setBilletes] = useState({});
  const [total, setTotal] = useState("");
  const [obs, setObs] = useState("");
  const [cerrando, setCerrando] = useState(false);
  const contado = modo === "billetes" ? BILLETES.reduce((a, b) => a + b * Number(billetes[b] || 0), 0) + Number(billetes.monedas || 0) : Number(total || 0);
  const dif = Math.round((contado - esperado) * 100) / 100;
  const cerrar = () => {
    setCerrando(true);
    api
      .post("/internal/caja/cerrar", { contado, observaciones: obs || null })
      .then(({ data }) => {
        const r = data.data;
        if (r.diferencia === 0) toast.success("Caja cerrada: dio justo");
        else toast.info(`Caja cerrada con ${r.diferencia < 0 ? "faltante" : "sobrante"} de ${pesos(Math.abs(r.diferencia))}`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setCerrando(false));
  };
  return (
    <Dialogo
      titulo="Cerrar caja"
      onCerrar={onCerrar}
      ancho="max-w-lg"
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={cerrando} onClick={cerrar}>
            Cerrar con {pesos(contado)}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex gap-4">
          <label className="inline-flex items-center gap-1.5">
            <input type="radio" checked={modo === "billetes"} onChange={() => setModo("billetes")} /> Contar por billete
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input type="radio" checked={modo === "total"} onChange={() => setModo("total")} /> Poner el total
          </label>
        </div>
        {modo === "billetes" ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
            {BILLETES.map((b) => (
              <label key={b} className="flex items-center gap-2">
                <span className="w-20 cifra text-right text-slate-600">$ {b.toLocaleString("es-AR")}</span>
                <span className="text-slate-400">×</span>
                <input
                  className="w-20 h-8 px-2 text-right cifra border border-slate-300 rounded"
                  type="number"
                  min="0"
                  inputMode="numeric"
                  aria-label={`Billetes de ${b}`}
                  value={billetes[b] ?? ""}
                  onChange={(e) => setBilletes((x) => ({ ...x, [b]: e.target.value }))}
                />
              </label>
            ))}
            <label className="flex items-center gap-2 col-span-2">
              <span className="w-20 text-right text-slate-600">Monedas $</span>
              <input
                className="w-28 h-8 px-2 text-right cifra border border-slate-300 rounded"
                type="number"
                min="0"
                aria-label="Monedas"
                value={billetes.monedas ?? ""}
                onChange={(e) => setBilletes((x) => ({ ...x, monedas: e.target.value }))}
              />
            </label>
          </div>
        ) : (
          <input className={`${campo} cifra`} type="number" min="0" step="0.01" placeholder="Lo que contaste" value={total} onChange={(e) => setTotal(e.target.value)} autoFocus />
        )}
        <div className="grid grid-cols-3 gap-2 border-t border-slate-200 pt-3 cifra">
          <div>
            <div className="text-xs text-slate-500">Tiene que haber</div>
            <div className="font-semibold">{pesos(esperado)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Contaste</div>
            <div className="font-semibold">{pesos(contado)}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Diferencia</div>
            <div className={`font-semibold ${dif < 0 ? "text-rose-700" : dif > 0 ? "text-amber-700" : "text-emerald-700"}`}>{dif === 0 ? "Justo" : pesos(dif)}</div>
          </div>
        </div>
        {dif !== 0 && <input className={campo} maxLength={255} placeholder="¿Por qué hay diferencia? (opcional)" value={obs} onChange={(e) => setObs(e.target.value)} />}
      </div>
    </Dialogo>
  );
}

function NuevoGasto({ medioInicial = "EFECTIVO", onCerrar, onListo }) {
  const toast = useToast();
  const [categorias, setCategorias] = useState([]);
  const [f, setF] = useState({ fecha: hoyAR(), categoria: "", descripcion: "", monto: "", medio_pago: medioInicial, camion: "", comprobante: "" });
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    api.get("/internal/gastos/categorias").then(({ data }) => setCategorias(data.data)).catch(() => {});
  }, []);
  const guardar = () => {
    setGuardando(true);
    api
      .post("/internal/gastos", { ...f, monto: Number(f.monto), camion: f.camion || null, comprobante: f.comprobante || null, descripcion: f.descripcion || null })
      .then(() => {
        toast.success(`Gasto de ${pesos(Number(f.monto))} cargado`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setGuardando(false));
  };
  return (
    <Dialogo
      titulo="Nuevo gasto"
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={guardando || !f.categoria || !(Number(f.monto) > 0)} onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap gap-1.5">
          {categorias.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setF({ ...f, categoria: c })}
              className={`px-2.5 py-1.5 border text-xs cursor-pointer ${f.categoria === c ? "border-indigo-600 bg-indigo-50 text-indigo-800 font-semibold" : "border-slate-300 hover:bg-slate-50"}`}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className={etiqueta}>Importe</span>
            <input className={`${campo} cifra`} type="number" min="0" step="0.01" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} autoFocus />
          </label>
          <label>
            <span className={etiqueta}>Fecha</span>
            <input className={`${campo} cifra`} type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} />
          </label>
        </div>
        <label className="block">
          <span className={etiqueta}>Cómo se pagó</span>
          <select className={campo} value={f.medio_pago} onChange={(e) => setF({ ...f, medio_pago: e.target.value })}>
            {MEDIOS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={etiqueta}>Detalle (opcional)</span>
          <input className={campo} maxLength={150} value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className={etiqueta}>Camión (opcional)</span>
            <input className={campo} maxLength={80} value={f.camion} onChange={(e) => setF({ ...f, camion: e.target.value })} />
          </label>
          <label>
            <span className={etiqueta}>Comprobante (opcional)</span>
            <input className={campo} maxLength={60} value={f.comprobante} onChange={(e) => setF({ ...f, comprobante: e.target.value })} />
          </label>
        </div>
      </div>
    </Dialogo>
  );
}

function Gastos({ onError }) {
  const toast = useToast();
  const [desde, setDesde] = useState(() => `${hoyAR().slice(0, 7)}-01`);
  const [hasta, setHasta] = useState(hoyAR);
  const [datos, setDatos] = useState(null);
  const [nuevo, setNuevo] = useState(false);
  const cargar = useCallback(
    () =>
      api
        .get("/internal/gastos", { params: { desde, hasta } })
        .then(({ data }) => setDatos(data.data))
        .catch((err) => onError(err, toast)),
    [desde, hasta, onError, toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);
  const borrar = (g) =>
    api
      .delete(`/internal/gastos/${g.id}`)
      .then(() => {
        toast.success("Gasto borrado");
        cargar();
      })
      .catch((err) => toast.fromError(err));
  const cats = Object.entries(datos?.por_categoria || {}).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...cats.map(([, v]) => v));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label>
          <span className={etiqueta}>Desde</span>
          <input className={`${campo} cifra h-9`} type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label>
          <span className={etiqueta}>Hasta</span>
          <input className={`${campo} cifra h-9`} type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        <button type="button" className={`${btn.primario} ml-auto`} onClick={() => setNuevo(true)}>
          <Plus size={15} /> Nuevo gasto
        </button>
      </div>
      {datos && (
        <div className="grid lg:grid-cols-[18rem_1fr] gap-3 items-start">
          <div className="bg-white border border-slate-300 p-3 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Total del período</div>
            <div className="cifra text-2xl font-semibold">{pesos(datos.total)}</div>
            {cats.map(([c, v]) => (
              <div key={c} className="text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-700">{c}</span>
                  <span className="cifra">{pesos(v)}</span>
                </div>
                <div className="h-1.5 bg-slate-100">
                  <div className="h-1.5 bg-orange-500" style={{ width: `${(v / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="bg-white border border-slate-300 overflow-x-auto">
            <table className="w-full text-sm min-w-[600px]">
              <thead>
                <tr className="text-left text-xs">
                  <th className="py-2 px-3 w-24">Fecha</th>
                  <th className="py-2 px-3">Gasto</th>
                  <th className="py-2 px-3">Pago</th>
                  <th className="py-2 px-3 text-right w-32">Importe</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {datos.gastos.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-600">
                      No hay gastos cargados en el período.
                    </td>
                  </tr>
                ) : (
                  datos.gastos.map((g) => (
                    <tr key={g.id} className="border-b border-slate-200">
                      <td className="py-1.5 px-3 cifra">{fechaDia(g.fecha)}</td>
                      <td className="py-1.5 px-3">
                        {g.categoria}
                        <div className="text-xs text-slate-500">{[g.descripcion, g.camion, g.comprobante].filter(Boolean).join(" · ")}</div>
                      </td>
                      <td className="py-1.5 px-3 text-slate-600">{MEDIOS.find(([k]) => k === g.medio_pago)?.[1].replace(" (sale de la caja)", "")}</td>
                      <td className="py-1.5 px-3 text-right cifra">{pesos(g.monto)}</td>
                      <td className="text-center">
                        <button type="button" className="p-1 text-slate-400 hover:text-rose-700 cursor-pointer" aria-label={`Borrar gasto ${g.categoria}`} onClick={() => borrar(g)}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {nuevo && <NuevoGasto medioInicial="TRANSFERENCIA" onCerrar={() => setNuevo(false)} onListo={cargar} />}
    </div>
  );
}

// ───────────────────────── Rentabilidad ─────────────────────────

function periodo(clave) {
  const hoy = hoyAR();
  const [a, m] = hoy.split("-").map(Number);
  if (clave === "mes") return [`${hoy.slice(0, 7)}-01`, hoy];
  if (clave === "anterior") {
    const fin = new Date(Date.UTC(a, m - 1, 0));
    return [`${fin.toISOString().slice(0, 7)}-01`, fin.toISOString().slice(0, 10)];
  }
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (clave === "90" ? 89 : 29));
  return [d.toISOString().slice(0, 10), hoy];
}

function TablaMargen({ titulo, filas, conUnidades }) {
  return (
    <div className="bg-white border border-slate-300 overflow-x-auto">
      <div className="px-3 py-2.5 border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{titulo}</div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs">
            <th className="py-2 px-3" />
            {conUnidades && <th className="py-2 px-3 text-right">Unid.</th>}
            <th className="py-2 px-3 text-right">Venta</th>
            <th className="py-2 px-3 text-right">Margen</th>
            <th className="py-2 px-3 text-right w-16">%</th>
          </tr>
        </thead>
        <tbody>
          {filas.length === 0 ? (
            <tr>
              <td colSpan={5} className="py-4 text-center text-slate-500">
                Sin ventas.
              </td>
            </tr>
          ) : (
            filas.map((f) => (
              <tr key={f.nombre} className="border-b border-slate-200">
                <td className="py-1.5 px-3">{f.nombre}</td>
                {conUnidades && <td className="py-1.5 px-3 text-right cifra text-slate-600">{f.unidades}</td>}
                <td className="py-1.5 px-3 text-right cifra">{pesos(f.venta)}</td>
                <td className={`py-1.5 px-3 text-right cifra font-medium ${f.margen < 0 ? "text-rose-700" : ""}`}>{pesos(f.margen)}</td>
                <td className={`py-1.5 px-3 text-right cifra ${f.margen_pct < 10 ? "text-rose-700 font-semibold" : "text-slate-600"}`}>{f.margen_pct}%</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export function RentabilidadPage() {
  const toast = useToast();
  const [clave, setClave] = useState("mes");
  const [sinIva, setSinIva] = useState(null);
  const [datos, setDatos] = useState(null);
  const [falta, setFalta] = useState(null);
  const [desde, hasta] = useMemo(() => periodo(clave), [clave]);
  useEffect(() => {
    const t = setTimeout(
      () =>
        api
          .get("/internal/rentabilidad", { params: { desde, hasta, ...(sinIva === null ? {} : { sin_iva: sinIva ? "1" : "0" }) } })
          .then(({ data }) => setDatos(data.data))
          .catch((err) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err))),
      0,
    );
    return () => clearTimeout(t);
  }, [desde, hasta, sinIva, toast]);

  if (falta)
    return (
      <div className="space-y-4">
        <Encabezado titulo="Rentabilidad" bajada="Cuánto se gana de verdad" />
        <AvisoMigracion mensaje={falta} />
      </div>
    );

  return (
    <div className="space-y-4">
      <Encabezado titulo="Rentabilidad" bajada="Ventas, costo de lo vendido, gastos y mermas: cuánto se gana de verdad" />
      <div className="flex flex-wrap items-center gap-2">
        {[
          ["mes", "Este mes"],
          ["anterior", "Mes pasado"],
          ["30", "Últimos 30 días"],
          ["90", "Últimos 90 días"],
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
          <label className="ml-auto inline-flex items-center gap-2 text-sm">
            <input type="checkbox" checked={datos.sin_iva} onChange={(e) => setSinIva(e.target.checked)} />
            Ventas sin IVA (los costos de compra ya son netos)
          </label>
        )}
      </div>

      {!datos ? (
        <p className="text-sm text-slate-500">Calculando…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-2">
            <Kpi titulo="Ventas" valor={pesos(datos.ventas)} />
            <Kpi titulo="Costo de lo vendido" valor={pesos(datos.costo)} />
            <Kpi titulo="Margen bruto" valor={pesos(datos.margen_bruto)} nota={`${datos.margen_pct}% de la venta`} tono="indigo" />
            <Kpi titulo="Gastos" valor={pesos(datos.gastos)} tono="naranja" />
            <Kpi titulo="Mermas" valor={pesos(datos.mermas)} nota="Bajas de stock al costo" />
            <Kpi titulo="Resultado" valor={pesos(datos.resultado)} tono={datos.resultado >= 0 ? "verde" : "rojo"} nota={datos.resultado >= 0 ? "Ganancia del período" : "Pérdida del período"} />
          </div>
          {(datos.avisos.ventas_con_costo_estimado > 0 || datos.avisos.ventas_sin_costo > 0) && (
            <p className="text-xs border-l-4 border-amber-500 bg-amber-50 px-3 py-2 text-slate-700">
              {datos.avisos.ventas_con_costo_estimado > 0 &&
                `${pesos(datos.avisos.ventas_con_costo_estimado)} de ventas son de pedidos anteriores a esta versión: su costo se estimó con el costo actual. `}
              {datos.avisos.ventas_sin_costo > 0 && `${pesos(datos.avisos.ventas_sin_costo)} de ventas son de artículos sin costo cargado (cuentan como ganancia total).`}
            </p>
          )}
          <div className="grid lg:grid-cols-2 gap-3">
            <TablaMargen titulo="Por categoría" filas={datos.por_categoria} />
            <TablaMargen titulo="Por vendedor o canal" filas={datos.por_vendedor} />
            <TablaMargen titulo="Artículos que más ganancia dejan" filas={datos.productos_mas_rentables} conUnidades />
            <TablaMargen titulo="Artículos con menos margen" filas={datos.productos_menos_rentables} conUnidades />
            <TablaMargen titulo="Por zona" filas={datos.por_zona} />
            <TablaMargen titulo="Comercios que más ganancia dejan" filas={datos.por_comercio} />
          </div>
          {datos.gastos_por_categoria.length > 0 && (
            <div className="bg-white border border-slate-300 p-3 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">Gastos del período</div>
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                {datos.gastos_por_categoria.map((g) => (
                  <span key={g.categoria}>
                    {g.categoria}: <strong className="cifra">{pesos(g.total)}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
