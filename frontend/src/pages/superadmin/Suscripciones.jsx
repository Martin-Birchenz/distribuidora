import { useCallback, useEffect, useMemo, useState } from "react";
import { MessageCircle, Settings } from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { Dialogo } from "../../components/ui";
import { btn } from "../../utils/estilos";
import { importe } from "../../utils/formato";

const ESTADO = {
  SIN_CONTROL: ["Sin control", "text-slate-500"],
  EN_PRUEBA: ["En prueba", "text-indigo-700"],
  AL_DIA: ["Al día", "text-emerald-700"],
  POR_VENCER: ["Por vencer", "text-amber-800"],
  VENCIDO: ["Vencido", "text-rose-700"],
  SOLO_LECTURA: ["Solo lectura", "text-rose-800 font-bold"],
};
const FILTROS = [
  ["", "Todas"],
  ["al_dia", "Al día"],
  ["semana", "Vencen esta semana"],
  ["deuda", "Con deuda"],
  ["solo_lectura", "Solo lectura"],
  ["sin_control", "Sin control"],
];
const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";
const fechaDMA = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

/** Cobro del sistema a cada distribuidora (SuperAdmin, migración 021). */
export default function Suscripciones() {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [falta, setFalta] = useState(null);
  const [filtro, setFiltro] = useState("");
  const [pago, setPago] = useState(null); // { dist, aviso }
  const [config, setConfig] = useState(null); // dist
  const [plataforma, setPlataforma] = useState(false);
  const cargar = useCallback(
    () =>
      api
        .get("/superadmin/suscripciones")
        .then(({ data }) => setDatos(data.data))
        .catch((err) => (err.response?.data?.codigo === "FALTA_MIGRACION" ? setFalta(err.response.data.message) : toast.fromError(err))),
    [toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const lista = useMemo(() => {
    const todos = datos?.distribuidoras || [];
    if (filtro === "al_dia") return todos.filter((d) => ["AL_DIA", "EN_PRUEBA"].includes(d.estado));
    if (filtro === "semana") return todos.filter((d) => d.dias !== null && d.dias >= 0 && d.dias <= 7);
    if (filtro === "deuda") return todos.filter((d) => d.deuda > 0);
    if (filtro === "solo_lectura") return todos.filter((d) => d.estado === "SOLO_LECTURA");
    if (filtro === "sin_control") return todos.filter((d) => d.estado === "SIN_CONTROL");
    return todos;
  }, [datos, filtro]);

  const recordar = async (d) => {
    const w = window.open("about:blank", "_blank");
    try {
      const { data } = await api.get(`/superadmin/suscripciones/${d.id}/recordatorio`);
      if (w) w.location.href = data.data.whatsapp_url;
      if (!data.data.whatsapp) toast.info(`${d.nombre} no tiene un teléfono cargado: elegí el contacto en WhatsApp.`);
    } catch (err) {
      if (w) w.close();
      toast.fromError(err);
    }
  };
  const rechazar = (a) =>
    api
      .post(`/superadmin/suscripciones/avisos/${a.id}/rechazar`)
      .then(() => (toast.success("Aviso rechazado"), cargar()))
      .catch((err) => toast.fromError(err));

  if (falta)
    return (
      <section className="bg-white border border-slate-300 border-l-4 border-l-amber-600 p-4 text-sm">
        <h2 className="font-semibold text-slate-900">Suscripciones</h2>
        <p className="text-slate-700 mt-1">{falta}</p>
      </section>
    );
  if (!datos) return null;
  return (
    <section className="space-y-3" aria-labelledby="titulo-susc">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 id="titulo-susc" className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] text-xl font-bold text-slate-900">
            Suscripciones
          </h2>
          <p className="text-xs text-slate-500">
            A cobrar por mes: <strong className="cifra">$ {importe(datos.totales.mensual)}</strong> · Deuda acumulada:{" "}
            <strong className={`cifra ${datos.totales.deuda ? "text-rose-700" : ""}`}>$ {importe(datos.totales.deuda)}</strong>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTROS.map(([k, l]) => (
            <button
              key={k || "todas"}
              type="button"
              aria-pressed={filtro === k}
              onClick={() => setFiltro(k)}
              className={`h-8 px-3 text-xs border cursor-pointer ${filtro === k ? "bg-[#16191D] text-white border-[#16191D]" : "bg-white border-slate-300 text-slate-700"}`}
            >
              {l}
            </button>
          ))}
          <button type="button" className={btn.chico} onClick={() => setPlataforma(true)}>
            <Settings className="w-3.5 h-3.5" aria-hidden="true" /> Precios y datos de cobro
          </button>
        </div>
      </div>

      {datos.avisos.length > 0 && (
        <div className="bg-white border border-slate-300 border-l-4 border-l-[#F97316]">
          <div className="px-3 py-2 text-sm font-semibold text-slate-900 border-b border-slate-200">Pagos informados para revisar</div>
          <ul className="divide-y divide-slate-100">
            {datos.avisos.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
                <span className="flex-1 min-w-[12rem]">
                  <strong>{a.nombre_fantasia}</strong> transfirió <span className="cifra">$ {importe(a.monto)}</span> el {fechaDMA(a.fecha)}
                  {a.referencia ? <span className="text-slate-500"> · {a.referencia}</span> : null}
                </span>
                <button
                  type="button"
                  className={btn.primario}
                  onClick={() => setPago({ dist: datos.distribuidoras.find((d) => d.id === a.distribuidora_id), aviso: a })}
                >
                  Acreditar
                </button>
                <button type="button" className={btn.chico} onClick={() => rechazar(a)}>
                  No llegó
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[900px]">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b-2 border-double border-slate-400">
              <th className="py-2 px-3">Distribuidora</th>
              <th className="py-2 px-3">Estado</th>
              <th className="py-2 px-3">Vence</th>
              <th className="py-2 px-3 text-right">Por mes</th>
              <th className="py-2 px-3 text-right">Deuda</th>
              <th className="py-2 px-3">Último pago</th>
              <th className="py-2 px-3" aria-label="Acciones" />
            </tr>
          </thead>
          <tbody>
            {lista.map((d) => {
              const [et, color] = ESTADO[d.estado];
              return (
                <tr key={d.id} className="border-b border-slate-100">
                  <td className="py-2 px-3">
                    <div className="font-semibold text-slate-900">{d.nombre}</div>
                    <div className="text-xs text-slate-500">
                      {d.plan}
                      {d.precio_especial !== null ? " · precio especial" : ""}
                      {d.descuento_pct ? ` · ${d.descuento_pct}% de descuento` : ""}
                      {!d.activa ? " · suspendida" : ""}
                    </div>
                  </td>
                  <td className={`py-2 px-3 text-xs ${color}`}>
                    {et}
                    {d.avisos_pendientes ? <span className="block text-[#C2410C]">pago informado</span> : null}
                  </td>
                  <td className="py-2 px-3 cifra text-xs">{fechaDMA(d.vence_el)}</td>
                  <td className="py-2 px-3 text-right cifra">{d.estado === "SIN_CONTROL" ? "—" : importe(d.mensual)}</td>
                  <td className={`py-2 px-3 text-right cifra ${d.deuda ? "text-rose-700 font-semibold" : "text-slate-400"}`}>{d.deuda ? importe(d.deuda) : "—"}</td>
                  <td className="py-2 px-3 text-xs text-slate-600">{d.ultimo_pago ? new Date(d.ultimo_pago).toLocaleDateString("es-AR") : "—"}</td>
                  <td className="py-2 px-3">
                    <div className="flex justify-end gap-1.5">
                      <button type="button" className={btn.primario} onClick={() => setPago({ dist: d })}>
                        Registrar pago
                      </button>
                      <button type="button" className={btn.chico} onClick={() => setConfig(d)}>
                        Configurar
                      </button>
                      {d.vence_el && (
                        <button type="button" className={btn.chico} onClick={() => recordar(d)} aria-label={`Recordar a ${d.nombre} por WhatsApp`}>
                          <MessageCircle className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        5 días antes del vencimiento la distribuidora ve el aviso; vencida, tiene 5 días de gracia y después queda en solo lectura (no carga pedidos, presupuestos ni
        compras; puede consultar y cobrar). Sin vencimiento cargado no hay control.
      </p>

      {pago && <RegistrarPago {...pago} onCerrar={() => setPago(null)} onListo={() => (setPago(null), cargar())} />}
      {config && <Configurar d={config} onCerrar={() => setConfig(null)} onListo={() => (setConfig(null), cargar())} />}
      {plataforma && <Plataforma config={datos.config} onCerrar={() => setPlataforma(false)} onListo={() => (setPlataforma(false), cargar())} />}
    </section>
  );
}

function RegistrarPago({ dist, aviso, onCerrar, onListo }) {
  const toast = useToast();
  const [f, setF] = useState({ monto: aviso?.monto ?? dist.mensual ?? "", meses: 1, medio: "TRANSFERENCIA", comprobante: aviso?.referencia || "" });
  const [enviando, setEnviando] = useState(false);
  const guardar = () => {
    setEnviando(true);
    api
      .post(`/superadmin/suscripciones/${dist.id}/pagos`, { ...f, monto: Number(f.monto), meses: Number(f.meses), aviso_id: aviso?.id || null })
      .then(({ data }) => {
        toast.success(`Pago de ${dist.nombre} registrado. Vence el ${fechaDMA(data.data.vence_el)}`);
        onListo();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setEnviando(false));
  };
  return (
    <Dialogo
      titulo={`Registrar pago de ${dist.nombre}`}
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.chico} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} onClick={guardar} disabled={enviando || !(Number(f.monto) > 0)}>
            {enviando ? "Registrando…" : "Registrar"}
          </button>
        </>
      }
    >
      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        <label>
          <span className={etiqueta}>Importe</span>
          <input className={`${campo} cifra`} type="number" min="0" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} />
        </label>
        <label>
          <span className={etiqueta}>Meses que paga</span>
          <input className={`${campo} cifra`} type="number" min="1" max="24" value={f.meses} onChange={(e) => setF({ ...f, meses: e.target.value })} />
        </label>
        <label>
          <span className={etiqueta}>Medio</span>
          <select className={campo} value={f.medio} onChange={(e) => setF({ ...f, medio: e.target.value })}>
            <option value="TRANSFERENCIA">Transferencia</option>
            <option value="EFECTIVO">Efectivo</option>
            <option value="MERCADO_PAGO">Mercado Pago</option>
            <option value="OTRO">Otro</option>
          </select>
        </label>
        <label>
          <span className={etiqueta}>Comprobante (opcional)</span>
          <input className={campo} value={f.comprobante} onChange={(e) => setF({ ...f, comprobante: e.target.value })} maxLength={80} />
        </label>
        <p className="sm:col-span-2 text-xs text-slate-500">
          El vencimiento se corre {f.meses} {Number(f.meses) === 1 ? "mes" : "meses"} desde {dist.vence_el ? `el ${fechaDMA(dist.vence_el)}` : "hoy"} (si pagó atrasado, no se
          pierden los días adeudados).
        </p>
      </div>
    </Dialogo>
  );
}

function Configurar({ d, onCerrar, onListo }) {
  const toast = useToast();
  const [f, setF] = useState({
    vence_el: d.vence_el || hoyAR(),
    en_prueba: d.en_prueba,
    precio_especial: d.precio_especial ?? "",
    descuento_pct: d.descuento_pct || 0,
    notas: d.notas || "",
  });
  const [enviando, setEnviando] = useState(false);
  const guardar = () => {
    setEnviando(true);
    api
      .put(`/superadmin/suscripciones/${d.id}`, { ...f, precio_especial: f.precio_especial === "" ? null : Number(f.precio_especial), descuento_pct: Number(f.descuento_pct) })
      .then(() => (toast.success("Suscripción actualizada"), onListo()))
      .catch((err) => toast.fromError(err))
      .finally(() => setEnviando(false));
  };
  const quitar = () =>
    api
      .delete(`/superadmin/suscripciones/${d.id}`)
      .then(() => (toast.success(`${d.nombre} queda sin control de vencimiento`), onListo()))
      .catch((err) => toast.fromError(err));
  return (
    <Dialogo
      titulo={`Suscripción de ${d.nombre}`}
      onCerrar={onCerrar}
      pie={
        <>
          {d.vence_el && (
            <button type="button" className="mr-auto px-3 py-2 text-xs font-semibold text-rose-700 hover:underline cursor-pointer" onClick={quitar}>
              Quitar control de vencimiento
            </button>
          )}
          <button type="button" className={btn.chico} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} onClick={guardar} disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        <label>
          <span className={etiqueta}>Vence el</span>
          <input className={`${campo} cifra`} type="date" value={f.vence_el} onChange={(e) => setF({ ...f, vence_el: e.target.value })} />
        </label>
        <label className="flex items-end gap-2 pb-2">
          <input type="checkbox" checked={f.en_prueba} onChange={(e) => setF({ ...f, en_prueba: e.target.checked })} />
          <span>Período de prueba hasta esa fecha</span>
        </label>
        <label>
          <span className={etiqueta}>Precio especial por mes (vacío = el del plan)</span>
          <input className={`${campo} cifra`} type="number" min="0" value={f.precio_especial} onChange={(e) => setF({ ...f, precio_especial: e.target.value })} />
        </label>
        <label>
          <span className={etiqueta}>Descuento (%)</span>
          <input className={`${campo} cifra`} type="number" min="0" max="100" value={f.descuento_pct} onChange={(e) => setF({ ...f, descuento_pct: e.target.value })} />
        </label>
        <label className="sm:col-span-2">
          <span className={etiqueta}>Notas internas</span>
          <input className={campo} value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} maxLength={255} />
        </label>
      </div>
    </Dialogo>
  );
}

function Plataforma({ config, onCerrar, onListo }) {
  const toast = useToast();
  const [f, setF] = useState(() => Object.fromEntries(Object.entries(config).map(([k, v]) => [k, v.valor])));
  const guardar = () =>
    api
      .put("/superadmin/suscripciones/config", f)
      .then(() => (toast.success("Datos guardados"), onListo()))
      .catch((err) => toast.fromError(err));
  return (
    <Dialogo
      titulo="Precios y datos de cobro"
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.chico} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        {Object.entries(config).map(([k, v]) => (
          <label key={k}>
            <span className={etiqueta}>{v.titulo}</span>
            <input
              className={`${campo} ${v.tipo === "monto" ? "cifra" : ""}`}
              type={v.tipo === "monto" ? "number" : "text"}
              min="0"
              value={f[k]}
              onChange={(e) => setF({ ...f, [k]: e.target.value })}
            />
          </label>
        ))}
        <p className="sm:col-span-2 text-xs text-slate-500">Lo ven las distribuidoras en "Mi suscripción" para saber cuánto pagan y a dónde transferir.</p>
      </div>
    </Dialogo>
  );
}
