import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, Circle, Download, FileText } from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { Cargando, AvisoMigracion, Dialogo, Encabezado } from "../../components/ui";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { importe, fechaCorta, fechaDia } from "../../utils/formato";
import { abrirPdf } from "../../utils/documentos";

const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";
const COND = [
  ["RESPONSABLE_INSCRIPTO", "Responsable Inscripto"],
  ["MONOTRIBUTO", "Monotributo"],
  ["EXENTO", "Exento"],
  ["CONSUMIDOR_FINAL", "Consumidor final"],
];
const mesActual = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 7);
const verPdf = (id, toast) => abrirPdf(`/internal/facturacion/${id}/pdf`).catch((err) => toast.fromError(err, "No se pudo abrir el comprobante"));

/** Diálogo para facturar un pedido: muestra qué se va a emitir y pide lo que falte. */
export function FacturarPedido({ pedidoId, onCerrar, onEmitida }) {
  const toast = useToast();
  const [cond, setCond] = useState("");
  const [v, setV] = useState(null);
  const [emitiendo, setEmitiendo] = useState(false);

  useEffect(() => {
    let vigente = true;
    api
      .get(`/internal/facturacion/pedidos/${pedidoId}/vista-previa`, { params: { receptor_cond_iva: cond || undefined } })
      .then(({ data }) => vigente && setV(data.data))
      .catch((err) => {
        toast.fromError(err, "No se pudo preparar la factura");
        onCerrar();
      });
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoId, cond]);

  const emitir = () => {
    setEmitiendo(true);
    api
      .post(`/internal/facturacion/pedidos/${pedidoId}`, { receptor_cond_iva: cond || undefined })
      .then(({ data }) => {
        const f = data.data;
        toast.success(`${f.tipo.nombre} ${f.tipo.letra} ${f.numero_completo} autorizada. CAE ${f.cae}`, undefined, {
          label: "Ver PDF",
          onClick: () => verPdf(f.id, toast),
        });
        onEmitida?.(f);
        onCerrar();
      })
      .catch((err) => toast.fromError(err, "ARCA no autorizó la factura"))
      .finally(() => setEmitiendo(false));
  };

  const problemas = v?.problemas || [];
  const faltaCond = problemas.includes("Falta la condición frente al IVA del comercio");
  return (
    <Dialogo
      titulo={v ? `Facturar ${v.pedido.numero}` : "Facturar pedido"}
      onCerrar={onCerrar}
      ancho="max-w-xl"
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} onClick={emitir} disabled={!v?.puede_emitir || emitiendo}>
            {emitiendo ? "Pidiendo CAE a ARCA…" : v ? `Emitir ${v.tipo.nombre} ${v.tipo.letra}` : "Emitir"}
          </button>
        </>
      }
    >
      {!v ? (
        <Cargando texto="Preparando…" />
      ) : (
        <div className="space-y-3 text-sm">
          {v.emisor.ambiente !== "PROD" && (
            <p className="text-xs border-l-4 border-amber-600 bg-amber-50 px-3 py-2">
              Ambiente de <strong>pruebas</strong> (homologación): el comprobante no tiene validez fiscal.
            </p>
          )}
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 border-2 border-slate-900 flex items-center justify-center font-['Archivo_Narrow'] text-3xl font-bold">{v.tipo.letra}</span>
            <div>
              <div className="font-semibold">
                {v.tipo.nombre} {v.tipo.letra} · punto de venta {v.emisor.punto_venta || "—"}
              </div>
              <div className="text-slate-600">
                {v.receptor.nombre} · {v.receptor.doc_tipo === 80 ? `CUIT ${v.receptor.doc_nro}` : "Consumidor final"}
              </div>
            </div>
          </div>
          {faltaCond && (
            <label className="block">
              <span className={etiqueta}>¿Cuál es la condición frente al IVA de este comercio? (queda guardada)</span>
              <select className={campo} value={cond} onChange={(e) => setCond(e.target.value)}>
                <option value="">Elegí…</option>
                {COND.slice(0, 3).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          )}
          <table className="w-full">
            <tbody>
              {v.tipo.letra === "A" &&
                [["Neto gravado", v.neto], ...(v.ivas || []).map((g) => [`IVA ${String(g.alicuota).replace(".", ",")}%`, g.importe])].map(([k, n]) => (
                  <tr key={k}>
                    <td className="py-0.5 text-slate-600">{k}</td>
                    <td className="py-0.5 text-right cifra">{importe(n)}</td>
                  </tr>
                ))}
              <tr className="border-t-2 border-double border-slate-900">
                <td className="py-1 font-semibold">Total</td>
                <td className="py-1 text-right cifra font-semibold">$ {importe(v.total)}</td>
              </tr>
            </tbody>
          </table>
          {(v.faltantes || []).length > 0 && (
            <p className="text-amber-800">
              Para facturar falta: {v.faltantes.join(", ")}. Completalo en Facturación → Configurar ARCA.
            </p>
          )}
          {problemas.filter((p) => p !== "Falta la condición frente al IVA del comercio" || !cond).length > 0 && (
            <ul className="text-amber-800 list-disc pl-5">
              {problemas.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dialogo>
  );
}

/** Nota de crédito total o de algunos artículos de una factura. */
function NotaCredito({ facturaId, onCerrar, onEmitida }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [cant, setCant] = useState({});
  const [emitiendo, setEmitiendo] = useState(false);

  useEffect(() => {
    api
      .get(`/internal/facturacion/${facturaId}/acreditable`)
      .then(({ data }) => setD(data.data))
      .catch((err) => {
        toast.fromError(err, "No se pudo abrir la factura");
        onCerrar();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facturaId]);

  const quedan = (d?.renglones || []).filter((r) => r.cantidad > 0);
  const elegidos = quedan.filter((r) => Number(cant[r.renglon]) > 0).map((r) => ({ ...r, elegida: Number(cant[r.renglon]) }));
  const valido = elegidos.length > 0 && elegidos.every((r) => Number.isInteger(r.elegida) && r.elegida <= r.cantidad);
  const total = elegidos.reduce((a, r) => a + Math.round((r.subtotal / r.cantidad) * r.elegida * 100) / 100, 0);

  const emitir = () => {
    setEmitiendo(true);
    api
      .post(`/internal/facturacion/${facturaId}/nota-credito`, { items: elegidos.map((r) => ({ renglon: r.renglon, cantidad: r.elegida })) })
      .then(({ data }) => {
        toast.success(`Nota de crédito ${data.data.tipo.letra} ${data.data.numero_completo} autorizada`, undefined, { label: "Ver PDF", onClick: () => verPdf(data.data.id, toast) });
        onEmitida();
        onCerrar();
      })
      .catch((err) => toast.fromError(err, "ARCA no autorizó la nota de crédito"))
      .finally(() => setEmitiendo(false));
  };

  return (
    <Dialogo
      titulo={d ? `Nota de crédito de ${d.factura.tipo.letra} ${d.factura.numero_completo}` : "Nota de crédito"}
      onCerrar={onCerrar}
      ancho="max-w-xl"
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} onClick={emitir} disabled={!valido || emitiendo}>
            {emitiendo ? "Pidiendo CAE a ARCA…" : valido ? `Emitir por $ ${importe(total)}` : "Emitir"}
          </button>
        </>
      }
    >
      {!d ? (
        <Cargando />
      ) : (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-slate-700">Poné cuánto se devuelve de cada artículo.</p>
            <button type="button" className={btn.chico} onClick={() => setCant(Object.fromEntries(quedan.map((r) => [r.renglon, String(r.cantidad)])))}>
              {d.acreditado > 0 ? "Todo lo que queda" : "Toda la factura"}
            </button>
          </div>
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {quedan.map((r) => (
              <li key={r.renglon}>
                <label className="flex items-center gap-3 py-2">
                  <span className="flex-1 min-w-0">
                    {r.descripcion}
                    <span className="block text-xs text-slate-500">
                      Quedan {r.cantidad} · $ {importe(r.subtotal)}
                    </span>
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={r.cantidad}
                    step={1}
                    inputMode="numeric"
                    placeholder="0"
                    aria-label={`Cantidad a acreditar de ${r.descripcion}`}
                    value={cant[r.renglon] ?? ""}
                    onChange={(e) => setCant((c) => ({ ...c, [r.renglon]: e.target.value }))}
                    className={`${campo} !w-20 text-right cifra`}
                  />
                </label>
              </li>
            ))}
          </ul>
          {elegidos.length > 0 && !valido && (
            <p role="alert" className="text-red-700">
              Revisá las cantidades: tienen que ser enteras y no pasarse de lo que queda.
            </p>
          )}
          <p className="text-xs text-slate-600">
            Esto emite solo el comprobante en ARCA. El stock y la cuenta corriente se corrigen con la devolución, en Pedidos.
          </p>
        </div>
      )}
    </Dialogo>
  );
}

function Comprobantes() {
  const toast = useToast();
  const [mes, setMes] = useState(mesActual);
  const [q, setQ] = useState("");
  const [filas, setFilas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [acreditar, setAcreditar] = useState(null);

  const cargar = () =>
    api
      .get("/internal/facturacion", { params: { mes, q: q.trim() || undefined } })
      .then(({ data }) => setFilas(data.data))
      .catch((err) => toast.fromError(err))
      .finally(() => setCargando(false));

  useEffect(() => {
    const t = setTimeout(cargar, q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mes, q]);

  const descargarLibro = () =>
    api
      .get("/internal/facturacion/libro-iva", { params: { mes }, responseType: "blob" })
      .then((res) => {
        const url = URL.createObjectURL(res.data);
        const a = document.createElement("a");
        a.href = url;
        a.download = `libro-iva-ventas-${mes}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      })
      .catch((err) => toast.fromError(err, "No se pudo generar el libro IVA"));

  const facturas = filas.filter((f) => [1, 6, 11].includes(f.cbte_tipo) && !f.anulada);
  const total = facturas.reduce((a, f) => a + f.total - f.acreditado, 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label>
          <span className={etiqueta}>Mes</span>
          <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="h-9 px-2 border border-slate-300 rounded text-sm cifra" />
        </label>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por comercio, CUIT o pedido" className="h-9 px-3 border border-slate-300 rounded text-sm w-full sm:w-72" />
        <span className="text-sm text-slate-600 ml-auto">
          {facturas.length} facturas vigentes · <span className="cifra font-semibold">$ {importe(total)}</span>
        </span>
        <button type="button" className={btn.suave} onClick={descargarLibro}>
          <Download className="w-4 h-4" aria-hidden="true" /> Libro IVA para el contador
        </button>
      </div>
      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[820px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3 w-24">Fecha</th>
              <th className="py-2 px-3 w-44">Comprobante</th>
              <th className="py-2 px-3">Comercio</th>
              <th className="py-2 px-3 w-24">Pedido</th>
              <th className="py-2 px-3 text-right w-32">Total</th>
              <th className="py-2 px-3 w-36">CAE</th>
              <th className="py-2 px-3 text-right w-44">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  <Cargando />
                </td>
              </tr>
            ) : filas.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-600">
                  No hay comprobantes en este mes.
                </td>
              </tr>
            ) : (
              filas.map((f) => (
                <tr key={f.id} className={`border-b border-slate-200 ${f.anulada ? "text-slate-400" : ""}`}>
                  <td className="py-2 px-3 cifra">{fechaDia(f.fecha)}</td>
                  <td className="py-2 px-3">
                    <span className="font-semibold">
                      {f.tipo.nombre === "Factura" ? "FC" : "NC"} {f.tipo.letra}
                    </span>{" "}
                    <span className="cifra text-xs">{f.numero_completo}</span>
                    {f.ambiente !== "PROD" && <span className="ml-1 text-[10px] text-amber-700 font-semibold">PRUEBA</span>}
                    {f.anulada && <span className="ml-1 text-[10px] font-semibold">ANULADA</span>}
                    {!f.anulada && f.acreditado > 0 && <span className="block text-[11px] text-amber-700">Acreditado: $ {importe(f.acreditado)}</span>}
                  </td>
                  <td className="py-2 px-3 truncate max-w-0">{f.receptor_nombre}</td>
                  <td className="py-2 px-3 cifra text-xs">{f.numero_pedido || "—"}</td>
                  <td className={`py-2 px-3 text-right cifra ${f.tipo.nombre !== "Factura" ? "text-amber-700" : ""}`}>
                    {f.tipo.nombre !== "Factura" ? "−" : ""}
                    {importe(f.total)}
                  </td>
                  <td className="py-2 px-3 cifra text-xs">{f.cae}</td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    <button type="button" className={btn.chico} onClick={() => verPdf(f.id, toast)}>
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" /> PDF
                    </button>{" "}
                    {f.tipo.nombre === "Factura" && !f.anulada && (
                      <button type="button" className={btn.chico} onClick={() => setAcreditar(f.id)}>
                        Nota de crédito
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {acreditar && <NotaCredito facturaId={acreditar} onCerrar={() => setAcreditar(null)} onEmitida={cargar} />}
    </div>
  );
}

function Pendientes({ onCambio }) {
  const toast = useToast();
  const [filas, setFilas] = useState([]);
  const [sel, setSel] = useState(new Set());
  const [cargando, setCargando] = useState(true);
  const [emitiendo, setEmitiendo] = useState(false);
  const [uno, setUno] = useState(null);

  const cargar = () =>
    api
      .get("/internal/facturacion/pendientes")
      .then(({ data }) => {
        setFilas(data.data);
        setSel(new Set());
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setCargando(false));

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const emitirLote = () => {
    setEmitiendo(true);
    api
      .post("/internal/facturacion/lote", { pedido_ids: [...sel] })
      .then(({ data }) => {
        const r = data.data;
        const fallidas = r.resultados.filter((x) => !x.ok);
        if (r.emitidas) toast.success(`${r.emitidas} factura(s) autorizadas por ARCA`);
        if (fallidas.length) toast.error(`${fallidas.length} no se pudieron emitir: ${fallidas[0].error}`, 10000);
        cargar();
        onCambio();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setEmitiendo(false));
  };

  const elegibles = filas.filter((f) => !f.falta_condicion);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-600">Pedidos de los últimos 60 días que todavía no tienen factura.</p>
        <button type="button" className={`${btn.primario} ml-auto`} onClick={emitirLote} disabled={!sel.size || emitiendo}>
          {emitiendo ? "Emitiendo…" : `Facturar ${sel.size || ""} seleccionados`}
        </button>
      </div>
      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[680px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3 w-10">
                <input
                  type="checkbox"
                  aria-label="Elegir todos"
                  checked={elegibles.length > 0 && sel.size === elegibles.length}
                  onChange={(e) => setSel(e.target.checked ? new Set(elegibles.map((f) => f.id)) : new Set())}
                />
              </th>
              <th className="py-2 px-3 w-24">Fecha</th>
              <th className="py-2 px-3 w-28">Pedido</th>
              <th className="py-2 px-3">Comercio</th>
              <th className="py-2 px-3 text-right w-32">Total</th>
              <th className="py-2 px-3 text-right w-28" />
            </tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  <Cargando />
                </td>
              </tr>
            ) : filas.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-600">
                  Está todo facturado.
                </td>
              </tr>
            ) : (
              filas.map((f) => (
                <tr key={f.id} className="border-b border-slate-200">
                  <td className="py-2 px-3">
                    <input
                      type="checkbox"
                      aria-label={`Elegir ${f.numero_pedido}`}
                      disabled={f.falta_condicion}
                      checked={sel.has(f.id)}
                      onChange={(e) =>
                        setSel((s) => {
                          const n = new Set(s);
                          if (e.target.checked) n.add(f.id);
                          else n.delete(f.id);
                          return n;
                        })
                      }
                    />
                  </td>
                  <td className="py-2 px-3 cifra">{fechaCorta(f.created_at)}</td>
                  <td className="py-2 px-3 cifra">{f.numero_pedido}</td>
                  <td className="py-2 px-3">
                    {f.comercio}
                    {f.falta_condicion && <span className="block text-[11px] text-amber-700">Falta su condición de IVA: facturalo de a uno</span>}
                  </td>
                  <td className="py-2 px-3 text-right cifra">{importe(f.total)}</td>
                  <td className="py-2 px-3 text-right">
                    <button type="button" className={btn.chico} onClick={() => setUno(f.id)}>
                      Facturar
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {uno && (
        <FacturarPedido
          pedidoId={uno}
          onCerrar={() => setUno(null)}
          onEmitida={() => {
            cargar();
            onCambio();
          }}
        />
      )}
    </div>
  );
}

function ConfigurarArca({ onCambio }) {
  const toast = useToast();
  const [c, setC] = useState(null);
  const [f, setF] = useState(null);
  const [diag, setDiag] = useState(null);
  const [probando, setProbando] = useState(false);
  const [confirmo, setConfirmo] = useState(false);
  const [sinGuardar, setSinGuardar] = useState(false);
  const [problema, setProblema] = useState(null);

  const cargar = () =>
    api.get("/internal/facturacion/config").then(({ data }) => {
      setC(data.data);
      setF({
        cuit: data.data.cuit || "",
        razon_social: data.data.razon_social || "",
        domicilio_fiscal: data.data.domicilio_fiscal || "",
        condicion_iva: data.data.condicion_iva || "RESPONSABLE_INSCRIPTO",
        ingresos_brutos: data.data.ingresos_brutos || "",
        inicio_actividades: data.data.inicio_actividades ? String(data.data.inicio_actividades).slice(0, 10) : "",
        punto_venta: data.data.punto_venta || "",
        delegacion_confirmada: data.data.delegacion_confirmada,
      });
    });

  useEffect(() => {
    cargar().catch((err) => toast.fromError(err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!c || !f) return <Cargando />;

  const guardar = (e) => {
    e.preventDefault();
    api
      .put("/internal/facturacion/config", { ...f, punto_venta: f.punto_venta ? Number(f.punto_venta) : undefined, inicio_actividades: f.inicio_actividades || null })
      .then(({ data }) => {
        setC(data.data);
        setSinGuardar(false);
        toast.success("Datos fiscales guardados");
        onCambio();
      })
      .catch((err) => toast.fromError(err, "No se pudieron guardar"));
  };
  const probar = () => {
    setProbando(true);
    api
      .post("/internal/facturacion/diagnostico")
      .then(({ data }) => setDiag(data.data))
      .catch((err) => toast.fromError(err))
      .finally(() => setProbando(false));
  };
  const set = (k) => (e) => {
    const valor = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setSinGuardar(true);
    setF((x) => ({ ...x, [k]: valor }));
  };
  const activa = c.habilitada && c.ambiente === "PROD";
  const puedeActivar = !activa && c.faltantes.every((x) => x === "Probar y activar");
  const activar = () => {
    setProbando(true);
    setProblema(null);
    api
      .post("/internal/facturacion/activar", { confirmo: true })
      .then(async ({ data }) => {
        if (!data.data.activada) return setProblema(data.data.mensaje);
        toast.success(data.data.mensaje);
        await cargar();
        onCambio();
      })
      .catch((err) => setProblema(err.response?.data?.message || "No se pudo probar la conexión."))
      .finally(() => setProbando(false));
  };
  const paso = (hecho, texto) => (
    <li className="flex items-start gap-2">
      {hecho ? <CheckCircle2 className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" /> : <Circle className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />}
      <span className={hecho ? "text-slate-500" : ""}>{texto}</span>
    </li>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
      <form onSubmit={guardar} className="bg-white border border-slate-300 p-4 grid gap-3 sm:grid-cols-2">
        <h2 className="sm:col-span-2 font-semibold">Datos fiscales de la distribuidora</h2>
        <label>
          <span className={etiqueta}>CUIT</span>
          <input className={`${campo} cifra`} value={f.cuit} onChange={set("cuit")} placeholder="30-71234567-8" required />
        </label>
        <label>
          <span className={etiqueta}>Condición frente al IVA</span>
          <select className={campo} value={f.condicion_iva} onChange={set("condicion_iva")}>
            {COND.slice(0, 3).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className={etiqueta}>Razón social</span>
          <input className={campo} value={f.razon_social} onChange={set("razon_social")} required />
        </label>
        <label className="sm:col-span-2">
          <span className={etiqueta}>Domicilio fiscal</span>
          <input className={campo} value={f.domicilio_fiscal} onChange={set("domicilio_fiscal")} />
        </label>
        <label>
          <span className={etiqueta}>Ingresos Brutos</span>
          <input className={campo} value={f.ingresos_brutos} onChange={set("ingresos_brutos")} />
        </label>
        <label>
          <span className={etiqueta}>Inicio de actividades</span>
          <input type="date" className={campo} value={f.inicio_actividades} onChange={set("inicio_actividades")} />
        </label>
        <label>
          <span className={etiqueta}>Punto de venta (Web Services)</span>
          <input type="number" min="1" className={`${campo} cifra`} value={f.punto_venta} onChange={set("punto_venta")} placeholder="Ej.: 3" />
        </label>
        <label className="flex items-center gap-2 text-sm self-end h-10">
          <input type="checkbox" checked={f.delegacion_confirmada} onChange={set("delegacion_confirmada")} />
          Ya delegué el servicio en ARCA
        </label>
        <div className="sm:col-span-2 flex justify-end">
          <button type="submit" className={btn.primario}>
            Guardar
          </button>
        </div>
      </form>

      <aside className="space-y-3">
        <section className="bg-white border border-slate-300 p-4 text-sm">
          <h2 className="font-semibold mb-2">Pasos para empezar a facturar</h2>
          <ol className="space-y-2">
            {paso(Boolean(c.cuit && c.razon_social && c.domicilio_fiscal), "Completar los datos fiscales")}
            {paso(Boolean(c.punto_venta), "En ARCA: Administración de puntos de venta → Agregar → sistema “RECE para aplicativo y web services”. Anotar el número acá.")}
            {paso(
              c.delegacion_confirmada,
              <>
                En ARCA: Administrador de Relaciones de Clave Fiscal → Nueva relación → servicio “Facturación Electrónica” (WebServices) → representante:{" "}
                <strong className="cifra">{c.representante || "el CUIT de MB Software"}</strong>.
              </>,
            )}
            {paso(activa, "Tocar “Probar y activar”. Se prueba la conexión con ARCA sin emitir ninguna factura.")}
          </ol>
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className={`text-xs font-semibold ${c.ambiente === "PROD" ? "text-indigo-700" : "text-amber-700"}`}>
              Ambiente: {c.ambiente === "PROD" ? "Producción" : "Pruebas (homologación)"}
            </span>
            <button type="button" className={btn.suave} onClick={probar} disabled={probando}>
              {probando ? "Probando…" : "Probar conexión"}
            </button>
          </div>
        </section>
        {puedeActivar && (
          <section className="bg-white border-2 border-amber-600 p-4 text-sm space-y-3">
            <h2 className="font-semibold">Último paso: probar y activar</h2>
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
              El CUIT es de mi distribuidora y entiendo que, al activar, las facturas que emita van a ser reales.
            </label>
            {problema && <p role="alert" className="border-l-4 border-red-600 pl-3 text-red-700 font-medium">{problema}</p>}
            {sinGuardar && <p className="text-slate-600">Cambiaste datos: guardalos antes de activar.</p>}
            <button type="button" className={btn.senal} disabled={!confirmo || sinGuardar || probando} onClick={activar}>
              {probando ? "Probando…" : "Probar y activar"}
            </button>
          </section>
        )}
        {diag && (
          <section className="bg-white border border-slate-300 p-4 text-sm">
            <h2 className="font-semibold mb-2">Resultado de la prueba</h2>
            <ul className="space-y-1.5">
              {diag.pasos.map((p) => (
                <li key={p.nombre} className="flex gap-2">
                  {p.ok ? <CheckCircle2 className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" /> : <Circle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />}
                  <span>
                    <strong>{p.nombre}</strong>
                    {p.detalle && <span className="block text-xs text-slate-600">{p.detalle}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}

export default function FacturacionPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [config, setConfig] = useState(null);
  const [faltaMigracion, setFaltaMigracion] = useState(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    api
      .get("/internal/facturacion/config")
      .then(({ data }) => setConfig(data.data))
      .catch((err) => (esFaltaMigracion(err) ? setFaltaMigracion(err.response.data.message) : toast.fromError(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  if (faltaMigracion) return <AvisoMigracion mensaje={faltaMigracion} />;
  if (!config) return <Cargando />;

  const lista = config.faltantes.length === 0;
  const pestana = params.get("p") || (lista ? "pendientes" : "config");
  return (
    <div className="space-y-4">
      <Encabezado titulo="Facturación" bajada={`Facturas electrónicas con ARCA${config.ambiente !== "PROD" ? " · ambiente de pruebas" : ""}`} />
      {!lista && (
        <p className="text-sm border-l-4 border-amber-600 bg-white px-3 py-2">
          Para facturar falta: <strong>{config.faltantes.join(", ")}</strong>.
        </p>
      )}
      <div role="tablist" className="flex border-b border-slate-300 overflow-x-auto">
        {[
          ["pendientes", "Para facturar"],
          ["comprobantes", "Comprobantes"],
          ["config", "Configurar ARCA"],
        ].map(([v, l]) => (
          <button
            key={v}
            role="tab"
            type="button"
            aria-selected={pestana === v}
            onClick={() => setParams({ p: v })}
            className={`px-3 h-10 text-sm font-medium border-b-2 -mb-px whitespace-nowrap cursor-pointer ${
              pestana === v ? "border-indigo-600 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            {l}
          </button>
        ))}
      </div>
      {pestana === "pendientes" && <Pendientes onCambio={() => setVersion((n) => n + 1)} />}
      {pestana === "comprobantes" && <Comprobantes key={version} />}
      {pestana === "config" && <ConfigurarArca onCambio={() => setVersion((n) => n + 1)} />}
    </div>
  );
}
