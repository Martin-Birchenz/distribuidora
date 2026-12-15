import { useCallback, useEffect, useRef, useState } from "react";
import { Upload, CheckCircle2 } from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { AvisoMigracion, Encabezado } from "../../components/ui";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { importe, pesos, fechaDia } from "../../utils/formato";

const campo = "h-8 px-2 border border-slate-300 rounded bg-white text-xs";
const VISTAS = [
  ["pendientes", "Para conciliar"],
  ["sin-confirmar", "Cargadas que no vimos en el banco"],
  ["historial", "Conciliadas"],
];

/** Lo que el sistema propone para una línea del banco, en una sola acción. */
const propuesta = (l) =>
  l.cobranza_cargada
    ? { tipo: "vincular", texto: `Es la transferencia de ${l.cobranza_cargada.comercio}`, segura: true }
    : l.sugeridos[0]
      ? { tipo: "cobrar", texto: `Cobrar a ${l.sugeridos[0].nombre}`, segura: l.sugeridos[0].seguro, id: l.sugeridos[0].cliente_comercio_id }
      : null;

export default function ConciliacionPage() {
  const toast = useToast();
  const archivo = useRef(null);
  const [vista, setVista] = useState("pendientes");
  const [resumen, setResumen] = useState(null);
  const [filas, setFilas] = useState([]);
  const [comercios, setComercios] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [subiendo, setSubiendo] = useState(false);
  const [trabajando, setTrabajando] = useState(new Set());
  const [faltaMigracion, setFaltaMigracion] = useState(null);

  const cargar = useCallback(() => {
    setCargando(true);
    const url = { pendientes: "/internal/conciliacion/pendientes", "sin-confirmar": "/internal/conciliacion/sin-confirmar", historial: "/internal/conciliacion/historial" }[vista];
    return Promise.all([api.get(url), api.get("/internal/conciliacion/resumen")])
      .then(([l, r]) => {
        setFilas(l.data.data);
        setResumen(r.data.data);
      })
      .catch((err) => (esFaltaMigracion(err) ? setFaltaMigracion(err.response.data.message) : toast.fromError(err, "No se pudo cargar la conciliación")))
      .finally(() => setCargando(false));
  }, [vista, toast]);

  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);
  useEffect(() => {
    api.get("/internal/cuentas-corrientes/resumen").then(({ data }) => setComercios(data.data.detalle || [])).catch(() => {});
  }, []);

  const subir = (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    setSubiendo(true);
    api
      .post("/internal/conciliacion/extracto", fd, { headers: { "Content-Type": "multipart/form-data" } })
      .then(({ data }) => {
        const r = data.data;
        toast.success(
          `${r.nuevas} ingreso${r.nuevas === 1 ? "" : "s"} nuevo${r.nuevas === 1 ? "" : "s"} del ${fechaDia(r.desde)} al ${fechaDia(r.hasta)}${r.ya_importadas ? ` (${r.ya_importadas} ya estaban)` : ""}.`,
        );
        setVista("pendientes");
        cargar();
      })
      .catch((err) => toast.fromError(err, "No se pudo leer el extracto"))
      .finally(() => setSubiendo(false));
  };

  const ocupado = (id, on) =>
    setTrabajando((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  /** Ejecuta una acción sobre una línea y la saca de la lista sin recargar todo. */
  const resolver = async (l, accion, { silencio = false } = {}) => {
    ocupado(l.id, true);
    try {
      let msg;
      if (accion.tipo === "vincular") {
        await api.post(`/internal/conciliacion/${l.id}/vincular`, { movimiento_id: l.cobranza_cargada.movimiento_id });
        msg = `Confirmada la transferencia de ${l.cobranza_cargada.comercio}`;
      } else if (accion.tipo === "cobrar") {
        const { data } = await api.post(`/internal/conciliacion/${l.id}/cobrar`, { cliente_comercio_id: accion.id });
        msg = `${pesos(l.importe)} imputados a ${data.data.comercio}. Saldo: ${pesos(data.data.saldo_actual)}`;
      } else {
        await api.post(`/internal/conciliacion/${l.id}/ignorar`);
        if (!silencio)
          toast.info("Descartada: no era un cobro", undefined, {
            label: "Deshacer",
            onClick: () => api.post(`/internal/conciliacion/${l.id}/restaurar`).then(cargar),
          });
      }
      setFilas((fs) => fs.filter((x) => x.id !== l.id));
      if (msg && !silencio) toast.success(msg);
      return true;
    } catch (err) {
      toast.fromError(err);
      return false;
    } finally {
      ocupado(l.id, false);
    }
  };

  const seguras = vista === "pendientes" ? filas.filter((l) => propuesta(l)?.segura) : [];
  const confirmarSeguras = async () => {
    let ok = 0;
    for (const l of seguras) if (await resolver(l, propuesta(l), { silencio: true })) ok++;
    toast.success(`${ok} ingreso${ok === 1 ? "" : "s"} conciliado${ok === 1 ? "" : "s"}`);
    cargar();
  };

  if (faltaMigracion) {
    return (
      <div className="space-y-5">
        <Encabezado titulo="Banco" bajada="Conciliación de transferencias" />
        <AvisoMigracion mensaje={faltaMigracion} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Encabezado titulo="Banco" bajada="Conciliá las transferencias de los comercios con el extracto del banco">
        <input ref={archivo} type="file" accept=".xlsx,.csv,.txt" className="hidden" onChange={subir} />
        <button type="button" className={btn.primario} onClick={() => archivo.current?.click()} disabled={subiendo}>
          <Upload size={15} /> {subiendo ? "Leyendo…" : "Subir extracto"}
        </button>
      </Encabezado>

      {resumen && !resumen.ultimo_extracto && (
        <div className="bg-white border border-slate-300 border-l-4 border-l-indigo-600 p-4 text-sm space-y-1">
          <p className="font-semibold text-slate-900">Cómo funciona</p>
          <ol className="list-decimal pl-5 text-slate-700 space-y-0.5">
            <li>En el home banking, bajá los movimientos de la cuenta en Excel o CSV (cualquier banco sirve).</li>
            <li>Subilo acá con «Subir extracto». Solo se leen los ingresos, y si lo subís dos veces no se duplica nada.</li>
            <li>El sistema te dice de qué comercio es cada transferencia (por CUIT, nombre, importe o lo que ya conciliaste antes). Vos confirmás.</li>
          </ol>
        </div>
      )}

      {resumen && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="bg-white border border-slate-300 px-4 py-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Ingresos sin conciliar</div>
            <div className="cifra text-xl font-semibold">{pesos(resumen.total_pendiente)}</div>
            <div className="text-xs text-slate-500">
              {resumen.pendientes} movimiento{resumen.pendientes === 1 ? "" : "s"}
              {resumen.ultimo_extracto ? ` · extracto hasta el ${fechaDia(resumen.ultimo_extracto)}` : ""}
            </div>
          </div>
          <div className={`bg-white border border-slate-300 px-4 py-3 ${resumen.sin_confirmar.cantidad ? "border-l-4 border-l-orange-500" : ""}`}>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Cargadas que no vimos en el banco</div>
            <div className="cifra text-xl font-semibold">{pesos(resumen.sin_confirmar.total)}</div>
            <div className="text-xs text-slate-500">
              {resumen.sin_confirmar.cantidad} transferencia{resumen.sin_confirmar.cantidad === 1 ? "" : "s"} informada{resumen.sin_confirmar.cantidad === 1 ? "" : "s"} por el equipo
            </div>
          </div>
          <div className="bg-white border border-slate-300 px-4 py-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Conciliadas este mes</div>
            <div className="cifra text-xl font-semibold">{resumen.conciliados_mes}</div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2 border-b border-slate-300">
        {VISTAS.map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => setVista(k)}
            className={`px-3 py-2 text-sm -mb-px border-b-2 cursor-pointer ${vista === k ? "border-indigo-600 text-slate-900 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {l}
          </button>
        ))}
        {seguras.length > 1 && (
          <button type="button" className={`${btn.primario} ml-auto mb-1.5`} onClick={confirmarSeguras}>
            <CheckCircle2 size={15} /> Confirmar las {seguras.length} seguras
          </button>
        )}
      </div>

      {cargando && filas.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">Cargando…</p>
      ) : vista === "pendientes" ? (
        filas.length === 0 ? (
          <p className="text-sm text-slate-600 py-10 text-center bg-white border border-slate-300">
            {resumen?.ultimo_extracto ? "Está todo conciliado." : "Todavía no subiste ningún extracto."}
          </p>
        ) : (
          <div className="bg-white border border-slate-300 divide-y divide-slate-200">
            {filas.map((l) => (
              <LineaBanco key={l.id} l={l} comercios={comercios} ocupada={trabajando.has(l.id)} onResolver={(a) => resolver(l, a)} />
            ))}
          </div>
        )
      ) : (
        <div className="bg-white border border-slate-300 overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-left text-xs">
                <th className="py-2 px-3 w-24">Fecha</th>
                <th className="py-2 px-3">{vista === "historial" ? "Banco" : "Comercio"}</th>
                <th className="py-2 px-3">{vista === "historial" ? "Comercio" : "Cargó"}</th>
                <th className="py-2 px-3 text-right w-32">Importe</th>
              </tr>
            </thead>
            <tbody>
              {filas.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-slate-600">
                    {vista === "historial" ? "Todavía no hay nada conciliado." : "Todas las transferencias cargadas aparecieron en el banco."}
                  </td>
                </tr>
              ) : (
                filas.map((m) => (
                  <tr key={m.id} className="border-b border-slate-200">
                    <td className="py-2 px-3 cifra">{fechaDia(m.fecha)}</td>
                    <td className="py-2 px-3">{vista === "historial" ? m.descripcion : m.comercio}</td>
                    <td className="py-2 px-3 text-slate-600">{vista === "historial" ? m.comercio || "—" : m.registrado_por || "—"}</td>
                    <td className="py-2 px-3 text-right cifra">{importe(vista === "historial" ? m.importe : m.monto)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {vista === "sin-confirmar" && filas.length > 0 && (
            <p className="text-xs text-slate-500 px-3 py-2 border-t border-slate-200">
              Son cobros que alguien cargó como transferencia y todavía no aparecen en ningún extracto subido. Si pasaron varios días, conviene
              pedirle el comprobante al comercio.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function LineaBanco({ l, comercios, ocupada, onResolver }) {
  const [otro, setOtro] = useState("");
  const p = propuesta(l);
  return (
    <div className={`grid grid-cols-1 md:grid-cols-[6rem_1fr_8rem_minmax(18rem,26rem)] gap-x-4 gap-y-2 px-3 py-3 items-center ${ocupada ? "opacity-50" : ""}`}>
      <div className="cifra text-sm text-slate-600">{fechaDia(l.fecha)}</div>
      <div className="min-w-0">
        <div className="text-sm text-slate-900 break-words">{l.descripcion}</div>
        {(l.referencia || l.cuit_detectado) && (
          <div className="text-xs text-slate-500">
            {l.referencia ? `Ref. ${l.referencia}` : ""}
            {l.referencia && l.cuit_detectado ? " · " : ""}
            {l.cuit_detectado ? `CUIT ${l.cuit_detectado}` : ""}
          </div>
        )}
      </div>
      <div className="cifra text-base font-semibold md:text-right">{importe(l.importe)}</div>
      <div className="space-y-1.5">
        {p && (
          <div className="flex items-center gap-2">
            <button type="button" className={`${p.segura ? btn.primario : btn.linea} flex-1 justify-start`} disabled={ocupada} onClick={() => onResolver(p)}>
              <CheckCircle2 size={15} /> <span className="truncate">{p.texto}</span>
            </button>
          </div>
        )}
        <div className="text-[11px] text-slate-500">
          {l.cobranza_cargada
            ? `La cargó ${l.cobranza_cargada.registrado_por || "el equipo"} el ${fechaDia(l.cobranza_cargada.fecha)}: solo se confirma, no se cobra dos veces.`
            : l.sugeridos[0]
              ? `Por ${l.sugeridos[0].motivos.join(", ")}${l.sugeridos[0].saldo > 0 ? ` · debe ${pesos(l.sugeridos[0].saldo)}` : ""}`
              : "No encontré de quién es: elegí el comercio."}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {l.sugeridos.slice(l.cobranza_cargada ? 0 : 1).map((s) => (
            <button key={s.cliente_comercio_id} type="button" className={btn.chico} disabled={ocupada} onClick={() => onResolver({ tipo: "cobrar", id: s.cliente_comercio_id })}>
              {s.nombre}
            </button>
          ))}
          <select
            className={`${campo} max-w-[11rem]`}
            aria-label="Cobrar a otro comercio"
            value={otro}
            disabled={ocupada}
            onChange={(e) => {
              setOtro(e.target.value);
              if (e.target.value) onResolver({ tipo: "cobrar", id: Number(e.target.value) });
            }}
          >
            <option value="">Otro comercio…</option>
            {comercios.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre_fantasia}
              </option>
            ))}
          </select>
          <button type="button" className="text-xs text-slate-500 hover:text-slate-900 underline cursor-pointer ml-auto" disabled={ocupada} onClick={() => onResolver({ tipo: "ignorar" })}>
            No es un cobro
          </button>
        </div>
      </div>
    </div>
  );
}
