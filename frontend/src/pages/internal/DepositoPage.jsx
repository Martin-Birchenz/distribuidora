import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus, Search, X } from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { AvisoMigracion, Dialogo, Encabezado } from "../../components/ui";
import BuscarArticulo from "../../components/BuscarArticulo";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { olvidarDepositos, useDepositos } from "../../utils/depositos";
import { pesos, fechaDia, fechaHora } from "../../utils/formato";

const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";
const VISTAS = [
  ["vencimientos", "Vencimientos"],
  ["ajustes", "Bajas y ajustes"],
  ["conteo", "Conteo de inventario"],
  ["envases", "Envases"],
  ["depositos", "Depósitos y traspasos"],
];
const MOTIVOS = {
  VENCIDO: { label: "Vencido", signo: -1 },
  ROTO: { label: "Roto / dañado", signo: -1 },
  FALTANTE: { label: "Faltante / robo", signo: -1 },
  CONSUMO_INTERNO: { label: "Consumo interno", signo: -1 },
  DEVOLUCION_PROVEEDOR: { label: "Devuelto al proveedor", signo: -1 },
  INGRESO: { label: "Ingreso sin compra", signo: 1 },
  CONTEO: { label: "Conteo de inventario", signo: 0 },
  OTRO: { label: "Otro", signo: 0 },
};

const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);

function Kpi({ titulo, valor, nota, tono }) {
  const borde = { rojo: "border-l-4 border-l-rose-600", naranja: "border-l-4 border-l-orange-500" }[tono] || "";
  return (
    <div className={`bg-white border border-slate-300 px-4 py-3 ${borde}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{titulo}</div>
      <div className="cifra text-xl font-semibold text-slate-900 mt-0.5">{valor}</div>
      {nota && <div className="text-xs text-slate-500">{nota}</div>}
    </div>
  );
}

export default function DepositoPage() {
  const [params, setParams] = useSearchParams();
  const vista = VISTAS.some(([k]) => k === params.get("p")) ? params.get("p") : "vencimientos";
  const [falta, setFalta] = useState(null);
  const setVista = (k) => setParams(k === "vencimientos" ? {} : { p: k }, { replace: true });
  const onError = useCallback((err, toast) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err)), []);
  return (
    <div className="space-y-4">
      <Encabezado titulo="Depósito" bajada="Vencimientos, mermas, conteos de inventario y envases retornables" />
      {falta ? (
        <AvisoMigracion mensaje={falta} />
      ) : (
        <>
          <div className="flex flex-wrap gap-1 border-b border-slate-300">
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
          </div>
          {vista === "vencimientos" && <Vencimientos onError={onError} />}
          {vista === "ajustes" && <Ajustes onError={onError} />}
          {vista === "conteo" && <Conteo onError={onError} />}
          {vista === "envases" && <Envases onError={onError} />}
          {vista === "depositos" && <Depositos onError={onError} />}
        </>
      )}
    </div>
  );
}

// ───────────────────────── Vencimientos ─────────────────────────

function Vencimientos({ onError }) {
  const toast = useToast();
  const [dias, setDias] = useState(60);
  const [datos, setDatos] = useState(null);
  const [dialogo, setDialogo] = useState(null);
  const cargar = useCallback(
    () =>
      api
        .get("/internal/deposito/vencimientos", { params: { dias } })
        .then(({ data }) => setDatos(data.data))
        .catch((err) => onError(err, toast)),
    [dias, onError, toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);
  const r = datos?.resumen;
  return (
    <div className="space-y-3">
      {r && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <Kpi titulo="Vencidos con stock" valor={pesos(r.vencidos.valor)} nota={`${r.vencidos.unidades} unidades: dar de baja`} tono={r.vencidos.cantidad ? "rojo" : null} />
          <Kpi titulo="Vencen esta semana" valor={pesos(r.semana.valor)} nota={`${r.semana.unidades} unidades: liquidar ya`} tono={r.semana.cantidad ? "naranja" : null} />
          <Kpi titulo="Vencen en 30 días" valor={pesos(r.mes.valor)} nota={`${r.mes.unidades} unidades`} />
          <Kpi titulo={`Hasta ${datos.dias} días`} valor={pesos(r.despues.valor)} nota={`${r.despues.unidades} unidades`} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-slate-600 inline-flex items-center gap-2">
          Mostrar lo que vence en los próximos
          <select className="h-9 px-2 border border-slate-300 rounded bg-white" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
            {[15, 30, 60, 90, 180].map((d) => (
              <option key={d} value={d}>
                {d} días
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={`${btn.suave} ml-auto`} onClick={() => setDialogo({ tipo: "cargar" })}>
          <Plus size={15} /> Cargar vencimiento
        </button>
      </div>
      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3 w-28">Vence</th>
              <th className="py-2 px-3">Artículo</th>
              <th className="py-2 px-3 w-24">Lote</th>
              <th className="py-2 px-3 text-right w-24">Quedan</th>
              <th className="py-2 px-3 text-right w-32">Valor (costo)</th>
              <th className="py-2 px-3 w-56" />
            </tr>
          </thead>
          <tbody>
            {!datos ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  Cargando…
                </td>
              </tr>
            ) : datos.lotes.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-600">
                  No hay nada por vencer en ese plazo. Los vencimientos se cargan al recibir una compra o con «Cargar vencimiento».
                </td>
              </tr>
            ) : (
              datos.lotes.map((l) => (
                <tr key={l.lote_id} className="border-b border-slate-200">
                  <td className="py-2 px-3">
                    <div className="cifra">{fechaDia(l.vencimiento)}</div>
                    <div className={`text-xs font-semibold ${l.dias_restantes < 0 ? "text-rose-700" : l.dias_restantes <= 7 ? "text-orange-700" : "text-slate-500"}`}>
                      {l.dias_restantes < 0 ? `Venció hace ${-l.dias_restantes} d` : l.dias_restantes === 0 ? "Vence hoy" : `En ${l.dias_restantes} d`}
                    </div>
                  </td>
                  <td className="py-2 px-3">
                    {l.nombre} <span className="text-xs text-slate-500 cifra">{l.sku}</span>
                  </td>
                  <td className="py-2 px-3 cifra text-slate-600">{l.codigo || "—"}</td>
                  <td className="py-2 px-3 text-right cifra font-medium">{l.quedan}</td>
                  <td className="py-2 px-3 text-right cifra">{pesos(l.valor)}</td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    {l.dias_restantes < 0 ? (
                      <button type="button" className={btn.chico} onClick={() => setDialogo({ tipo: "baja", lote: l })}>
                        Dar de baja
                      </button>
                    ) : (
                      <Link className={btn.chico} to={`/app/precios?nueva=${l.producto_id}&nombre=${encodeURIComponent(l.nombre)}`}>
                        Armar promo para liquidar
                      </Link>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Lo que queda de cada lote se calcula con el stock actual, suponiendo que sale primero lo que vence primero.
      </p>
      {dialogo?.tipo === "cargar" && <CargarLote onCerrar={() => setDialogo(null)} onListo={cargar} />}
      {dialogo?.tipo === "baja" && (
        <Ajuste
          inicial={{ producto_id: dialogo.lote.producto_id, nombre: dialogo.lote.nombre, motivo: "VENCIDO", cantidad: dialogo.lote.quedan, detalle: `Vencido el ${fechaDia(dialogo.lote.vencimiento)}` }}
          onCerrar={() => setDialogo(null)}
          onListo={cargar}
        />
      )}
    </div>
  );
}

function CargarLote({ onCerrar, onListo }) {
  const toast = useToast();
  const [prod, setProd] = useState(null);
  const [f, setF] = useState({ vencimiento: "", cantidad: "", codigo: "" });
  const [guardando, setGuardando] = useState(false);
  const guardar = () => {
    setGuardando(true);
    api
      .post("/internal/deposito/lotes", { producto_id: prod.id, vencimiento: f.vencimiento, cantidad: Number(f.cantidad), codigo: f.codigo || null })
      .then(() => {
        toast.success("Vencimiento cargado");
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setGuardando(false));
  };
  return (
    <Dialogo
      titulo="Cargar vencimiento"
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={!prod || !f.vencimiento || !(Number(f.cantidad) > 0) || guardando} onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">Para mercadería que ya está en el depósito. No cambia el stock: solo registra cuándo vence.</p>
        {prod ? (
          <div className="flex items-center justify-between border border-slate-300 px-3 py-2">
            <span className="font-medium">
              {prod.nombre} <span className="text-xs text-slate-500">· stock {prod.stock_actual}</span>
            </span>
            <button type="button" className="text-xs text-indigo-700 underline cursor-pointer" onClick={() => setProd(null)}>
              Cambiar
            </button>
          </div>
        ) : (
          <BuscarArticulo onElegir={setProd} />
        )}
        <div className="grid grid-cols-3 gap-2">
          <label>
            <span className={etiqueta}>Vence</span>
            <input className={`${campo} cifra`} type="date" value={f.vencimiento} onChange={(e) => setF({ ...f, vencimiento: e.target.value })} />
          </label>
          <label>
            <span className={etiqueta}>Unidades</span>
            <input className={`${campo} cifra`} type="number" min="1" value={f.cantidad} onChange={(e) => setF({ ...f, cantidad: e.target.value })} />
          </label>
          <label>
            <span className={etiqueta}>Lote (opcional)</span>
            <input className={campo} value={f.codigo} onChange={(e) => setF({ ...f, codigo: e.target.value })} />
          </label>
        </div>
      </div>
    </Dialogo>
  );
}

// ───────────────────────── Ajustes ─────────────────────────

function Ajuste({ inicial = {}, onCerrar, onListo }) {
  const toast = useToast();
  const [prod, setProd] = useState(inicial.producto_id ? { id: inicial.producto_id, nombre: inicial.nombre } : null);
  const [motivo, setMotivo] = useState(inicial.motivo || "ROTO");
  const [cantidad, setCantidad] = useState(inicial.cantidad ? String(inicial.cantidad) : "");
  const [sentido, setSentido] = useState(-1);
  const [detalle, setDetalle] = useState(inicial.detalle || "");
  const [guardando, setGuardando] = useState(false);
  const depositos = useDepositos();
  const [deposito, setDeposito] = useState("");
  const signo = MOTIVOS[motivo].signo || sentido;
  const guardar = () => {
    setGuardando(true);
    api
      .post("/internal/deposito/ajustes", {
        producto_id: prod.id,
        motivo,
        cantidad: signo * Math.abs(Number(cantidad)),
        detalle: detalle || null,
        ...(deposito ? { deposito_id: Number(deposito) } : {}),
      })
      .then(({ data }) => {
        const r = data.data;
        toast.success(`${r.nombre}: stock ${r.stock_anterior} → ${r.stock_actual}${r.valor < 0 ? ` (${pesos(-r.valor)} de pérdida)` : ""}`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setGuardando(false));
  };
  return (
    <Dialogo
      titulo="Baja o ajuste de stock"
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={!prod || !(Number(cantidad) > 0) || guardando} onClick={guardar}>
            {signo < 0 ? `Dar de baja ${cantidad || ""}` : `Sumar ${cantidad || ""}`}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {prod ? (
          <div className="flex items-center justify-between border border-slate-300 px-3 py-2">
            <span className="font-medium">
              {prod.nombre}
              {prod.stock_actual !== undefined && <span className="text-xs text-slate-500"> · stock {prod.stock_actual}</span>}
            </span>
            {!inicial.producto_id && (
              <button type="button" className="text-xs text-indigo-700 underline cursor-pointer" onClick={() => setProd(null)}>
                Cambiar
              </button>
            )}
          </div>
        ) : (
          <BuscarArticulo onElegir={setProd} />
        )}
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className={etiqueta}>Motivo</span>
            <select className={campo} value={motivo} onChange={(e) => setMotivo(e.target.value)}>
              {Object.entries(MOTIVOS)
                .filter(([k]) => k !== "CONTEO")
                .map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <span className={etiqueta}>Unidades</span>
            <input className={`${campo} cifra`} type="number" min="1" value={cantidad} onChange={(e) => setCantidad(e.target.value)} autoFocus={Boolean(inicial.producto_id)} />
          </label>
        </div>
        {MOTIVOS[motivo].signo === 0 && (
          <div className="flex gap-4">
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" checked={sentido < 0} onChange={() => setSentido(-1)} /> Resta stock
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input type="radio" checked={sentido > 0} onChange={() => setSentido(1)} /> Suma stock
            </label>
          </div>
        )}
        {depositos.length > 0 && (
          <label className="block">
            <span className={etiqueta}>En qué depósito</span>
            <select className={campo} value={deposito} onChange={(e) => setDeposito(e.target.value)}>
              {depositos.map((d) => (
                <option key={d.id} value={d.es_principal ? "" : d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className={etiqueta}>Detalle (opcional)</span>
          <input className={campo} maxLength={150} value={detalle} onChange={(e) => setDetalle(e.target.value)} />
        </label>
      </div>
    </Dialogo>
  );
}

function Ajustes({ onError }) {
  const toast = useToast();
  const [desde, setDesde] = useState(() => `${hoyAR().slice(0, 7)}-01`);
  const [hasta, setHasta] = useState(hoyAR);
  const [datos, setDatos] = useState(null);
  const [nuevo, setNuevo] = useState(false);
  const cargar = useCallback(
    () =>
      api
        .get("/internal/deposito/ajustes", { params: { desde, hasta } })
        .then(({ data }) => setDatos(data.data))
        .catch((err) => onError(err, toast)),
    [desde, hasta, onError, toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);
  const motivos = Object.entries(datos?.por_motivo || {}).sort((a, b) => a[1].valor - b[1].valor);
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
          <Plus size={15} /> Registrar baja o ajuste
        </button>
      </div>
      {datos && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <Kpi titulo="Pérdidas del período" valor={pesos(datos.perdidas)} nota="Bajas y faltantes, al costo" tono={datos.perdidas > 0 ? "rojo" : null} />
          {motivos.slice(0, 3).map(([k, m]) => (
            <Kpi key={k} titulo={MOTIVOS[k]?.label || k} valor={pesos(Math.abs(m.valor))} nota={`${m.unidades > 0 ? "+" : ""}${m.unidades} unidades`} />
          ))}
        </div>
      )}
      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3 w-32">Fecha</th>
              <th className="py-2 px-3">Artículo</th>
              <th className="py-2 px-3">Motivo</th>
              <th className="py-2 px-3 text-right w-20">Cant.</th>
              <th className="py-2 px-3 text-right w-28">Valor</th>
              <th className="py-2 px-3">Quién</th>
            </tr>
          </thead>
          <tbody>
            {(datos?.ajustes || []).length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-600">
                  {datos ? "No hubo ajustes en el período." : "Cargando…"}
                </td>
              </tr>
            ) : (
              datos.ajustes.map((a) => (
                <tr key={a.id} className="border-b border-slate-200">
                  <td className="py-1.5 px-3 cifra text-slate-600">{fechaHora(a.created_at)}</td>
                  <td className="py-1.5 px-3">{a.nombre}</td>
                  <td className="py-1.5 px-3">
                    {MOTIVOS[a.motivo]?.label || a.motivo}
                    {a.detalle && <div className="text-xs text-slate-500">{a.detalle}</div>}
                  </td>
                  <td className={`py-1.5 px-3 text-right cifra ${a.cantidad < 0 ? "text-rose-700" : "text-emerald-700"}`}>
                    {a.cantidad > 0 ? `+${a.cantidad}` : a.cantidad}
                  </td>
                  <td className="py-1.5 px-3 text-right cifra">{pesos(a.valor)}</td>
                  <td className="py-1.5 px-3 text-slate-600">{a.usuario || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {nuevo && <Ajuste onCerrar={() => setNuevo(false)} onListo={cargar} />}
    </div>
  );
}

// ───────────────────────── Conteo ─────────────────────────

function Conteo({ onError }) {
  const toast = useToast();
  const [categorias, setCategorias] = useState([]);
  const [categoria, setCategoria] = useState("");
  const depositos = useDepositos();
  const [depositoConteo, setDepositoConteo] = useState("");
  const [productos, setProductos] = useState(null);
  const [contados, setContados] = useState({});
  const [aCiegas, setACiegas] = useState(false);
  const [q, setQ] = useState("");
  const [escaneo, setEscaneo] = useState("");
  const [ultimo, setUltimo] = useState(null);
  const [confirmar, setConfirmar] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  useEffect(() => {
    api.get("/internal/categorias").then(({ data }) => setCategorias(data.data || [])).catch(() => {});
  }, []);
  const empezar = () =>
    api
      .get("/internal/deposito/conteo", { params: { categoria_id: categoria || undefined, deposito_id: depositoConteo || undefined } })
      .then(({ data }) => {
        setProductos(data.data);
        setContados({});
      })
      .catch((err) => onError(err, toast));

  const filas = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (productos || []).filter((p) => !t || p.nombre.toLowerCase().includes(t) || String(p.sku).toLowerCase().includes(t));
  }, [productos, q]);
  const resumen = useMemo(() => {
    let faltante = 0;
    let sobrante = 0;
    let contadosN = 0;
    let conDif = 0;
    for (const p of productos || []) {
      const v = contados[p.id];
      if (v === undefined || v === "") continue;
      contadosN++;
      const dif = Number(v) - p.stock_actual;
      if (dif) conDif++;
      if (dif < 0) faltante += -dif * p.costo_reposicion;
      if (dif > 0) sobrante += dif * p.costo_reposicion;
    }
    return { faltante, sobrante, contadosN, conDif };
  }, [productos, contados]);

  const aplicar = () => {
    setAplicando(true);
    const items = Object.entries(contados)
      .filter(([, v]) => v !== "")
      .map(([id, v]) => ({ producto_id: Number(id), contado: Number(v) }));
    const dep = depositos.find((d) => String(d.id) === depositoConteo);
    const nombre = `Conteo ${categorias.find((c) => String(c.id) === categoria)?.nombre || "general"}${dep ? ` ${dep.nombre}` : ""} ${new Date().toLocaleDateString("es-AR")}`.slice(0, 40);
    api
      .post("/internal/deposito/conteo", { nombre, items, ...(depositoConteo ? { deposito_id: Number(depositoConteo) } : {}) })
      .then(({ data }) => {
        const r = data.data;
        toast.success(`Conteo aplicado: ${r.ajustados} artículos corregidos. Faltante ${pesos(r.faltante)}, sobrante ${pesos(r.sobrante)}.`);
        setProductos(null);
        setContados({});
        setConfirmar(false);
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setAplicando(false));
  };

  if (!productos) {
    return (
      <div className="bg-white border border-slate-300 p-4 space-y-3 max-w-xl text-sm">
        <p className="text-slate-700">
          Contá lo que hay en el depósito (todo o una categoría por vez). Al final, el sistema corrige el stock de los artículos con diferencia y te dice
          cuánto faltaba o sobraba, al costo.
        </p>
        <label className="block">
          <span className={etiqueta}>Qué vas a contar</span>
          <select className={campo} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            <option value="">Todo el depósito</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        {depositos.length > 0 && (
          <label className="block">
            <span className={etiqueta}>En qué depósito</span>
            <select className={campo} value={depositoConteo} onChange={(e) => setDepositoConteo(e.target.value)}>
              {depositos.map((d) => (
                <option key={d.id} value={d.es_principal ? "" : d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={aCiegas} onChange={(e) => setACiegas(e.target.checked)} />
          Conteo a ciegas (no mostrar el stock del sistema a quien cuenta)
        </label>
        <button type="button" className={btn.primario} onClick={empezar}>
          Empezar a contar
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="sticky top-2 z-10 flex flex-wrap items-center gap-3 bg-slate-900 text-white px-3 py-2 text-sm">
        <span>
          {resumen.contadosN} de {productos.length} contados · {resumen.conDif} con diferencia
        </span>
        {!aCiegas && (
          <span className="cifra">
            Faltante <strong className="text-rose-300">{pesos(resumen.faltante)}</strong> · Sobrante <strong className="text-emerald-300">{pesos(resumen.sobrante)}</strong>
          </span>
        )}
        <span className="ml-auto flex gap-2">
          <button type="button" className={btn.suave} onClick={() => setProductos(null)}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={!resumen.contadosN} onClick={() => setConfirmar(true)}>
            Terminar conteo
          </button>
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="relative block w-full sm:w-72">
          <Search size={15} className="absolute left-2.5 top-3 text-slate-400" />
          <input className={`${campo} pl-8`} placeholder="Buscar artículo" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label className="relative block w-full sm:w-72">
          <input
            className={`${campo} border-indigo-400`}
            placeholder="Escanear: cada lectura suma 1"
            aria-label="Escanear código de barras"
            value={escaneo}
            onChange={(e) => setEscaneo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const t = escaneo.trim();
              const p = productos.find((x) => (x.codigo_barras && x.codigo_barras === t) || String(x.sku).toLowerCase() === t.toLowerCase());
              setEscaneo("");
              if (!p) return toast.error(`No hay ningún artículo con el código ${t}`);
              setContados((c) => ({ ...c, [p.id]: String(Number(c[p.id] || 0) + 1) }));
              setUltimo(`${p.nombre}: ${Number(contados[p.id] || 0) + 1}`);
            }}
          />
        </label>
        {ultimo && <span className="self-center text-sm text-emerald-700 font-semibold">✓ {ultimo}</span>}
      </div>
      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3">Artículo</th>
              {!aCiegas && <th className="py-2 px-3 text-right w-24">Sistema</th>}
              <th className="py-2 px-3 text-right w-32">Contado</th>
              {!aCiegas && <th className="py-2 px-3 text-right w-24">Diferencia</th>}
            </tr>
          </thead>
          <tbody>
            {filas.map((p, i) => {
              const v = contados[p.id];
              const dif = v === undefined || v === "" ? null : Number(v) - p.stock_actual;
              return (
                <tr key={p.id} className={`border-b border-slate-200 ${dif ? "bg-amber-50" : ""}`}>
                  <td className="py-1.5 px-3">
                    {p.nombre} <span className="text-xs text-slate-500 cifra">{p.sku}</span>
                    <div className="text-xs text-slate-500">{p.unidad_venta}</div>
                  </td>
                  {!aCiegas && <td className="py-1.5 px-3 text-right cifra text-slate-600">{p.stock_actual}</td>}
                  <td className="py-1 px-3 text-right">
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      aria-label={`Contado de ${p.nombre}`}
                      value={v ?? ""}
                      onChange={(e) => setContados((c) => ({ ...c, [p.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          document.querySelectorAll("input[aria-label^='Contado de']")[i + 1]?.focus();
                        }
                      }}
                      className="w-24 h-9 px-2 text-right cifra border border-slate-300 rounded"
                    />
                  </td>
                  {!aCiegas && (
                    <td className={`py-1.5 px-3 text-right cifra font-semibold ${dif < 0 ? "text-rose-700" : dif > 0 ? "text-emerald-700" : "text-slate-400"}`}>
                      {dif === null ? "" : dif > 0 ? `+${dif}` : dif}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">Enter pasa al siguiente. Los artículos sin contar no se tocan.</p>
      {confirmar && (
        <Dialogo
          titulo="Terminar el conteo"
          onCerrar={() => setConfirmar(false)}
          pie={
            <>
              <button type="button" className={btn.suave} onClick={() => setConfirmar(false)}>
                Seguir contando
              </button>
              <button type="button" className={btn.primario} disabled={aplicando} onClick={aplicar}>
                Corregir el stock
              </button>
            </>
          }
        >
          <div className="text-sm space-y-2">
            <p>
              Contaste <strong>{resumen.contadosN}</strong> artículos y <strong>{resumen.conDif}</strong> tienen diferencia con el sistema.
            </p>
            <p className="cifra">
              Faltante: <strong className="text-rose-700">{pesos(resumen.faltante)}</strong> · Sobrante:{" "}
              <strong className="text-emerald-700">{pesos(resumen.sobrante)}</strong> (al costo)
            </p>
            <p className="text-slate-600">El stock de esos artículos pasa a ser lo contado, y queda registrado en «Bajas y ajustes».</p>
          </div>
        </Dialogo>
      )}
    </div>
  );
}

// ───────────────────────── Envases ─────────────────────────

function Envases({ onError }) {
  const toast = useToast();
  const [envases, setEnvases] = useState(null);
  const [saldos, setSaldos] = useState([]);
  const [editando, setEditando] = useState(null);
  const [devolucion, setDevolucion] = useState(null);
  const cargar = useCallback(
    () =>
      Promise.all([api.get("/internal/deposito/envases"), api.get("/internal/deposito/envases/saldos")])
        .then(([e, s]) => {
          setEnvases(e.data.data);
          setSaldos(s.data.data);
        })
        .catch((err) => onError(err, toast)),
    [onError, toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);
  const valorCalle = saldos.reduce((a, c) => a + c.valor, 0);

  return (
    <div className="space-y-4">
      <div className="grid lg:grid-cols-[1fr_1.3fr] gap-4 items-start">
        <div className="bg-white border border-slate-300">
          <div className="flex items-center px-3 py-2.5 border-b border-slate-300">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 flex-1">Tipos de envase</span>
            <button type="button" className={btn.chico} onClick={() => setEditando({})}>
              <Plus size={13} /> Nuevo
            </button>
          </div>
          {envases?.length === 0 && (
            <p className="text-sm text-slate-600 p-4">
              Cargá los envases que prestás (cajón de cerveza, bidón de 20 l…) y a qué artículos van. Al entregar un pedido, el comercio queda debiéndolos.
            </p>
          )}
          <ul className="divide-y divide-slate-200">
            {(envases || []).map((e) => (
              <li key={e.id} className="px-3 py-2.5 text-sm">
                <div className="flex items-center gap-2">
                  <button type="button" className="font-semibold text-slate-900 hover:underline cursor-pointer" onClick={() => setEditando(e)}>
                    {e.nombre}
                  </button>
                  {!e.activo && <span className="text-xs text-slate-500">(inactivo)</span>}
                  <span className="ml-auto text-xs text-slate-600 cifra">
                    {e.en_la_calle} en la calle · {pesos(e.en_la_calle * e.valor)}
                  </span>
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  {e.productos.length ? e.productos.map((p) => `${p.nombre}${p.cantidad > 1 ? ` (×${p.cantidad})` : ""}`).join(" · ") : "Sin artículos vinculados"}
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-white border border-slate-300">
          <div className="px-3 py-2.5 border-b border-slate-300 flex items-center">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 flex-1">Comercios que tienen envases</span>
            <span className="text-xs text-slate-600 cifra">Total {pesos(valorCalle)}</span>
          </div>
          {saldos.length === 0 ? (
            <p className="text-sm text-slate-600 p-4">Ningún comercio debe envases.</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {saldos.map((c) => (
                <li key={c.cliente_comercio_id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-slate-900 truncate">
                      {c.nombre_fantasia}
                      {c.zona_reparto && <span className="text-xs text-slate-500 font-normal"> · {c.zona_reparto}</span>}
                    </div>
                    <div className="text-xs text-slate-600">{c.envases.map((e) => `${e.saldo} ${e.envase}`).join(" · ")}</div>
                  </div>
                  <span className="cifra text-xs text-slate-600">{pesos(c.valor)}</span>
                  <button type="button" className={btn.chico} onClick={() => setDevolucion(c)}>
                    Devolvió
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {editando && <EditarEnvase envase={editando} onCerrar={() => setEditando(null)} onListo={cargar} />}
      {devolucion && <DevolucionEnvases comercio={devolucion} envases={envases || []} onCerrar={() => setDevolucion(null)} onListo={cargar} />}
    </div>
  );
}

function EditarEnvase({ envase, onCerrar, onListo }) {
  const toast = useToast();
  const [f, setF] = useState({ nombre: envase.nombre || "", valor: envase.valor ?? "", activo: envase.activo ?? true });
  const [productos, setProductos] = useState(envase.productos || []);
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true);
    try {
      const body = { nombre: f.nombre, valor: Number(f.valor || 0), activo: f.activo };
      const id = envase.id ? (await api.put(`/internal/deposito/envases/${envase.id}`, body), envase.id) : (await api.post("/internal/deposito/envases", body)).data.data.id;
      const antes = new Map((envase.productos || []).map((p) => [p.producto_id, p.cantidad]));
      for (const p of productos) {
        if (antes.get(p.producto_id) !== p.cantidad) await api.post(`/internal/deposito/envases/${id}/productos`, { producto_id: p.producto_id, cantidad: p.cantidad });
      }
      for (const [pid] of antes) if (!productos.some((p) => p.producto_id === pid)) await api.delete(`/internal/deposito/envases/${id}/productos/${pid}`);
      toast.success("Envase guardado");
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
      titulo={envase.id ? "Editar envase" : "Nuevo envase"}
      onCerrar={onCerrar}
      ancho="max-w-xl"
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={f.nombre.trim().length < 2 || guardando} onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="grid grid-cols-[1fr_9rem] gap-2">
          <label>
            <span className={etiqueta}>Nombre</span>
            <input className={campo} placeholder="Cajón cerveza 1 l" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} autoFocus />
          </label>
          <label>
            <span className={etiqueta}>Valor de reposición</span>
            <input className={`${campo} cifra`} type="number" min="0" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
          </label>
        </div>
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} />
          Activo (se cuenta al entregar pedidos)
        </label>
        <div>
          <span className={etiqueta}>Artículos que van en este envase (cuántos envases por unidad de venta)</span>
          <ul className="border border-slate-300 divide-y divide-slate-200 mb-2">
            {productos.map((p) => (
              <li key={p.producto_id} className="flex items-center gap-2 px-3 py-1.5">
                <span className="flex-1">{p.nombre}</span>
                <input
                  type="number"
                  min="1"
                  aria-label={`Envases por unidad de ${p.nombre}`}
                  className="w-16 h-8 px-2 text-right cifra border border-slate-300 rounded"
                  value={p.cantidad}
                  onChange={(e) => setProductos((xs) => xs.map((x) => (x.producto_id === p.producto_id ? { ...x, cantidad: Math.max(1, Number(e.target.value) || 1) } : x)))}
                />
                <button type="button" className="p-1 text-slate-500 hover:text-rose-700 cursor-pointer" aria-label={`Quitar ${p.nombre}`} onClick={() => setProductos((xs) => xs.filter((x) => x.producto_id !== p.producto_id))}>
                  <X size={15} />
                </button>
              </li>
            ))}
            {productos.length === 0 && <li className="px-3 py-2 text-slate-500">Ninguno todavía.</li>}
          </ul>
          <BuscarArticulo onElegir={(p) => !productos.some((x) => x.producto_id === p.id) && setProductos((xs) => [...xs, { producto_id: p.id, nombre: p.nombre, cantidad: 1 }])} />
        </div>
      </div>
    </Dialogo>
  );
}

export function DevolucionEnvases({ comercio, envases, onCerrar, onListo }) {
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

// ───────────────────────── Depósitos y traspasos ─────────────────────────

function Depositos({ onError }) {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [traspasos, setTraspasos] = useState([]);
  const [q, setQ] = useState("");
  const [editando, setEditando] = useState(null);
  const [traspasando, setTraspasando] = useState(false);
  const cargar = useCallback(
    () =>
      Promise.all([api.get("/internal/depositos/stock", { params: { q: q || undefined } }), api.get("/internal/depositos/traspasos")])
        .then(([s, t]) => {
          setDatos(s.data.data);
          setTraspasos(t.data.data);
        })
        .catch((err) => onError(err, toast)),
    [q, onError, toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [cargar, q]);

  if (!datos) return <p className="text-sm text-slate-500 py-6">Cargando…</p>;
  const activos = datos.depositos.filter((d) => d.activo);
  const listo = () => {
    olvidarDepositos();
    cargar();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-stretch">
        {datos.depositos.map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => setEditando(d)}
            className={`text-left bg-white border px-4 py-3 min-w-[11rem] cursor-pointer hover:border-slate-500 ${d.es_principal ? "border-l-4 border-l-indigo-600 border-slate-300" : "border-slate-300"} ${d.activo ? "" : "opacity-60"}`}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{d.es_principal ? "Principal" : d.activo ? "Depósito" : "Desactivado"}</div>
            <div className="font-semibold text-slate-900">{d.nombre}</div>
            <div className="text-xs text-slate-600 cifra">{d.unidades.toLocaleString("es-AR")} unidades</div>
          </button>
        ))}
        <button type="button" className={btn.suave} onClick={() => setEditando({})}>
          <Plus size={15} /> Nuevo depósito
        </button>
        {activos.length > 1 && (
          <button type="button" className={`${btn.primario} ml-auto self-center`} onClick={() => setTraspasando(true)}>
            Traspasar mercadería
          </button>
        )}
      </div>

      {activos.length < 2 ? (
        <p className="bg-white border border-slate-300 p-4 text-sm text-slate-700">
          Si tenés otra sucursal o un segundo depósito, cargalo con «Nuevo depósito». Después le pasás mercadería con un traspaso, y cada pedido o compra
          elige de qué depósito sale o a cuál entra. Mientras tengas uno solo, todo funciona como siempre.
        </p>
      ) : (
        <>
          <label className="relative block max-w-sm">
            <Search size={15} className="absolute left-2.5 top-3 text-slate-400" />
            <input className={`${campo} pl-8`} placeholder="Buscar artículo" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="bg-white border border-slate-300 overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="text-left text-xs">
                  <th className="py-2 px-3">Artículo</th>
                  {activos.map((d) => (
                    <th key={d.id} className="py-2 px-3 text-right">
                      {d.nombre}
                    </th>
                  ))}
                  <th className="py-2 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {datos.articulos.map((a) => (
                  <tr key={a.id} className="border-b border-slate-200">
                    <td className="py-1.5 px-3">
                      {a.nombre} <span className="text-xs text-slate-500 cifra">{a.sku}</span>
                    </td>
                    {activos.map((d) => {
                      const n = a.por_deposito[d.id] || 0;
                      return (
                        <td key={d.id} className={`py-1.5 px-3 text-right cifra ${n < 0 ? "text-rose-700 font-semibold" : n === 0 ? "text-slate-400" : ""}`}>
                          {n}
                        </td>
                      );
                    })}
                    <td className="py-1.5 px-3 text-right cifra font-semibold">{a.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {traspasos.length > 0 && (
        <div className="bg-white border border-slate-300">
          <div className="px-3 py-2.5 border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Últimos traspasos</div>
          <ul className="divide-y divide-slate-200 text-sm">
            {traspasos.map((t) => (
              <li key={t.id} className="px-3 py-2 flex flex-wrap gap-x-3">
                <span className="cifra text-slate-600">{fechaHora(t.created_at)}</span>
                <span>
                  {t.origen} → <strong>{t.destino}</strong>
                </span>
                <span className="text-slate-600">
                  {t.articulos} artículo{t.articulos === 1 ? "" : "s"}, {t.unidades} unidades
                </span>
                {t.nota && <span className="text-slate-500">· {t.nota}</span>}
                <span className="ml-auto text-xs text-slate-500">{t.usuario}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {editando && <EditarDeposito deposito={editando} onCerrar={() => setEditando(null)} onListo={listo} />}
      {traspasando && <Traspaso depositos={activos} stock={datos.articulos} onCerrar={() => setTraspasando(false)} onListo={listo} />}
    </div>
  );
}

function EditarDeposito({ deposito, onCerrar, onListo }) {
  const toast = useToast();
  const [f, setF] = useState({ nombre: deposito.nombre || "", direccion: deposito.direccion || "", activo: deposito.activo ?? true });
  const guardar = () =>
    (deposito.id ? api.put(`/internal/depositos/${deposito.id}`, f) : api.post("/internal/depositos", f))
      .then(() => {
        toast.success(deposito.id ? "Depósito guardado" : "Depósito creado");
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err));
  return (
    <Dialogo
      titulo={deposito.id ? "Editar depósito" : "Nuevo depósito"}
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={f.nombre.trim().length < 2} onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <label className="block">
          <span className={etiqueta}>Nombre</span>
          <input className={campo} placeholder="Sucursal Norte" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} autoFocus />
        </label>
        <label className="block">
          <span className={etiqueta}>Dirección (opcional)</span>
          <input className={campo} value={f.direccion} onChange={(e) => setF({ ...f, direccion: e.target.value })} />
        </label>
        {deposito.id && !deposito.es_principal && (
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} />
            Activo (para desactivarlo tiene que estar vacío)
          </label>
        )}
      </div>
    </Dialogo>
  );
}

function Traspaso({ depositos, stock, onCerrar, onListo }) {
  const toast = useToast();
  const principal = depositos.find((d) => d.es_principal) || depositos[0];
  const [origen, setOrigen] = useState(principal.id);
  const [destino, setDestino] = useState(depositos.find((d) => d.id !== principal.id)?.id);
  const [items, setItems] = useState([]);
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);
  const enOrigen = (id) => stock.find((a) => a.id === id)?.por_deposito[origen] ?? null;
  const enviar = () => {
    setEnviando(true);
    api
      .post("/internal/depositos/traspasos", { origen_id: origen, destino_id: destino, nota: nota || null, items: items.map((i) => ({ producto_id: i.id, cantidad: Number(i.cantidad) })) })
      .then(({ data }) => {
        toast.success(`${data.data.unidades} unidades pasadas de ${data.data.origen} a ${data.data.destino}`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setEnviando(false));
  };
  const validos = items.filter((i) => Number(i.cantidad) > 0);
  return (
    <Dialogo
      titulo="Traspasar mercadería"
      onCerrar={onCerrar}
      ancho="max-w-xl"
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={enviando || !validos.length || origen === destino} onClick={enviar}>
            Traspasar {validos.reduce((a, i) => a + Number(i.cantidad), 0)} unidades
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className={etiqueta}>Desde</span>
            <select className={campo} value={origen} onChange={(e) => setOrigen(Number(e.target.value))}>
              {depositos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={etiqueta}>Hacia</span>
            <select className={campo} value={destino} onChange={(e) => setDestino(Number(e.target.value))}>
              {depositos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </label>
        </div>
        {origen === destino && <p className="text-rose-700 text-xs">Elegí dos depósitos distintos.</p>}
        <ul className="border border-slate-300 divide-y divide-slate-200">
          {items.map((i) => {
            const hay = enOrigen(i.id);
            return (
              <li key={i.id} className="flex items-center gap-2 px-3 py-1.5">
                <span className="flex-1">
                  {i.nombre}
                  {hay !== null && <span className="text-xs text-slate-500"> · hay {hay}</span>}
                </span>
                <input
                  type="number"
                  min="1"
                  aria-label={`Cantidad de ${i.nombre}`}
                  className={`w-20 h-8 px-2 text-right cifra border rounded ${hay !== null && Number(i.cantidad) > hay ? "border-rose-500" : "border-slate-300"}`}
                  value={i.cantidad}
                  onChange={(e) => setItems((xs) => xs.map((x) => (x.id === i.id ? { ...x, cantidad: e.target.value } : x)))}
                />
                <button type="button" className="p-1 text-slate-500 hover:text-rose-700 cursor-pointer" aria-label={`Quitar ${i.nombre}`} onClick={() => setItems((xs) => xs.filter((x) => x.id !== i.id))}>
                  <X size={15} />
                </button>
              </li>
            );
          })}
          {items.length === 0 && <li className="px-3 py-2 text-slate-500">Agregá los artículos que pasás.</li>}
        </ul>
        <BuscarArticulo onElegir={(p) => !items.some((x) => x.id === p.id) && setItems((xs) => [...xs, { id: p.id, nombre: p.nombre, cantidad: "" }])} />
        <input className={campo} maxLength={150} placeholder="Nota (opcional): remito, chofer…" value={nota} onChange={(e) => setNota(e.target.value)} />
      </div>
    </Dialogo>
  );
}
