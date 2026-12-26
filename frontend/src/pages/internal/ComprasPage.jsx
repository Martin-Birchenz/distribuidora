import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";
import api from "../../config/api";
import { useDepositos } from "../../utils/depositos";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../components/ToastProvider";
import { Cargando, AvisoMigracion, Dialogo, Encabezado } from "../../components/ui";
import BuscarArticulo from "../../components/BuscarArticulo";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { importe, fechaDia } from "../../utils/formato";
import { esAdmin } from "../../utils/roles";
import { telefonoWa } from "../../utils/whatsapp";

const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const ESTADO = {
  PEDIDA: { label: "Orden de compra", clase: "bg-slate-900 text-white" },
  RECIBIDA: { label: "Recibida", clase: "bg-indigo-600 text-white" },
  ANULADA: { label: "Anulada", clase: "bg-slate-300 text-slate-700" },
};
const COMPROBANTES = [
  ["FACTURA_A", "Factura A"],
  ["FACTURA_B", "Factura B"],
  ["FACTURA_C", "Factura C"],
  ["REMITO", "Remito"],
  ["OTRO", "Otro"],
];
const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";

function Estado({ estado }) {
  const e = ESTADO[estado] || ESTADO.PEDIDA;
  return <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 whitespace-nowrap ${e.clase}`}>{e.label}</span>;
}

/** Texto de la orden de compra para mandar por WhatsApp al proveedor. */
function textoOrden(c, distribuidora) {
  const lineas = c.items.map((i) => `• ${i.cantidad} × ${i.descripcion}${i.sku ? ` (${i.sku})` : ""}`).join("\n");
  return `Hola, les paso la orden de compra ${c.numero} de ${distribuidora}:\n\n${lineas}\n\n¿Me confirman disponibilidad y fecha de entrega? Gracias.`;
}

function DetalleCompra({ id, onCerrar, onCambio }) {
  const toast = useToast();
  const { user } = useAuth();
  const [c, setC] = useState(null);
  const [recibiendo, setRecibiendo] = useState(false);
  const [recibidas, setRecibidas] = useState({});
  const [vencen, setVencen] = useState({});
  const [comprobante, setComprobante] = useState({ tipo_comprobante: "", numero_comprobante: "", fecha_vencimiento: "" });
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    api
      .get(`/internal/compras/${id}`)
      .then(({ data }) => setC(data.data))
      .catch((err) => toast.fromError(err, "No se pudo abrir la compra"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!c) return null;

  const recibir = () => {
    setEnviando(true);
    api
      .post(`/internal/compras/${id}/recibir`, {
        items: c.items.map((i) => ({
          producto_id: i.producto_id,
          cantidad_recibida: Number(recibidas[i.producto_id] ?? i.cantidad),
          ...(vencen[i.producto_id] ? { vencimiento: vencen[i.producto_id] } : {}),
        })),
        tipo_comprobante: comprobante.tipo_comprobante || null,
        numero_comprobante: comprobante.numero_comprobante || null,
        fecha_vencimiento: comprobante.fecha_vencimiento || null,
        actualizar_costos: true,
      })
      .then(({ data }) => {
        setC(data.data);
        setRecibiendo(false);
        toast.success(`Mercadería de ${data.data.numero} ingresada al stock`);
        onCambio();
      })
      .catch((err) => toast.fromError(err, "No se pudo registrar la recepción"))
      .finally(() => setEnviando(false));
  };

  const anular = () => {
    if (!window.confirm(`¿Anular ${c.numero}? ${c.estado === "RECIBIDA" ? "Se descuenta del stock lo que se recibió y se ajusta la deuda." : ""}`)) return;
    api
      .post(`/internal/compras/${id}/anular`)
      .then(({ data }) => {
        setC(data.data);
        toast.success(`${data.data.numero} anulada`);
        onCambio();
      })
      .catch((err) => toast.fromError(err, "No se pudo anular"));
  };

  const wa = telefonoWa(c.proveedor_telefono);
  return (
    <Dialogo
      titulo={`${c.numero} · ${c.proveedor}`}
      onCerrar={onCerrar}
      ancho="max-w-3xl"
      pie={
        recibiendo ? (
          <>
            <button type="button" className={btn.suave} onClick={() => setRecibiendo(false)}>
              Volver
            </button>
            <button type="button" className={btn.primario} onClick={recibir} disabled={enviando}>
              {enviando ? "Ingresando…" : "Confirmar recepción"}
            </button>
          </>
        ) : (
          <>
            {esAdmin(user?.role) && c.estado !== "ANULADA" && (
              <button type="button" className={btn.peligro} onClick={anular}>
                Anular
              </button>
            )}
            {c.estado === "PEDIDA" && (
              <a
                className={btn.suave}
                target="_blank"
                rel="noopener noreferrer"
                href={`https://wa.me/${wa || ""}?text=${encodeURIComponent(textoOrden(c, user?.distribuidoraNombre || ""))}`}
              >
                Enviar orden por WhatsApp
              </a>
            )}
            {c.estado === "PEDIDA" && (
              <button type="button" className={btn.primario} onClick={() => setRecibiendo(true)}>
                Recibir mercadería
              </button>
            )}
          </>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm mb-3">
        <Estado estado={c.estado} />
        <span>Fecha {fechaDia(c.fecha)}</span>
        {c.numero_comprobante && <span className="cifra">{c.tipo_comprobante?.replace("_", " ")} {c.numero_comprobante}</span>}
        <span>{c.condicion === "CONTADO" ? "Contado" : "Cuenta corriente"}</span>
        {c.fecha_vencimiento && <span>Vence {fechaDia(c.fecha_vencimiento)}</span>}
      </div>
      {recibiendo && (
        <div className="grid sm:grid-cols-3 gap-2 mb-3">
          <label>
            <span className={etiqueta}>Comprobante</span>
            <select className={campo} value={comprobante.tipo_comprobante} onChange={(e) => setComprobante((x) => ({ ...x, tipo_comprobante: e.target.value }))}>
              <option value="">—</option>
              {COMPROBANTES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={etiqueta}>Número</span>
            <input className={campo} value={comprobante.numero_comprobante} onChange={(e) => setComprobante((x) => ({ ...x, numero_comprobante: e.target.value }))} placeholder="0001-00001234" />
          </label>
          <label>
            <span className={etiqueta}>Vencimiento</span>
            <input type="date" className={campo} value={comprobante.fecha_vencimiento} onChange={(e) => setComprobante((x) => ({ ...x, fecha_vencimiento: e.target.value }))} />
          </label>
        </div>
      )}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs">
            <th className="py-2 px-2">Artículo</th>
            <th className="py-2 px-2 text-right w-24">Pedido</th>
            <th className="py-2 px-2 text-right w-28">{recibiendo ? "Llegó" : "Recibido"}</th>
            {recibiendo && <th className="py-2 px-2 w-36">Vence (opcional)</th>}
            <th className="py-2 px-2 text-right w-28 hidden sm:table-cell">Costo</th>
            <th className="py-2 px-2 text-right w-32 hidden sm:table-cell">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {c.items.map((i) => (
            <tr key={i.id} className="border-b border-slate-200">
              <td className="py-1.5 px-2">
                <span className="cifra text-xs text-slate-500 mr-2">{i.sku}</span>
                {i.descripcion}
              </td>
              <td className="py-1.5 px-2 text-right cifra">{i.cantidad}</td>
              <td className="py-1 px-2 text-right">
                {recibiendo ? (
                  <input
                    type="number"
                    min="0"
                    aria-label={`Cantidad recibida de ${i.descripcion}`}
                    value={recibidas[i.producto_id] ?? i.cantidad}
                    onChange={(e) => setRecibidas((r) => ({ ...r, [i.producto_id]: e.target.value }))}
                    className="w-20 h-8 px-2 text-right cifra border border-slate-300 rounded"
                  />
                ) : (
                  <span className={`cifra ${c.estado === "RECIBIDA" && i.cantidad_recibida < i.cantidad ? "text-amber-700 font-semibold" : ""}`}>
                    {c.estado === "PEDIDA" ? "—" : i.cantidad_recibida}
                  </span>
                )}
              </td>
              {recibiendo && (
                <td className="py-1 px-2">
                  <input
                    type="date"
                    aria-label={`Vencimiento de ${i.descripcion}`}
                    value={vencen[i.producto_id] || ""}
                    onChange={(e) => setVencen((v) => ({ ...v, [i.producto_id]: e.target.value }))}
                    className="w-36 h-8 px-2 cifra border border-slate-300 rounded"
                  />
                </td>
              )}
              <td className="py-1.5 px-2 text-right cifra hidden sm:table-cell">{importe(i.costo_unitario)}</td>
              <td className="py-1.5 px-2 text-right cifra hidden sm:table-cell">{importe(i.subtotal)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="py-1.5 px-2" colSpan={3}>
              Subtotal {importe(c.subtotal)} · IVA {importe(c.iva)}
              {c.otros_impuestos > 0 && ` · Percepciones ${importe(c.otros_impuestos)}`}
            </td>
            <td className="py-1.5 px-2 text-right cifra font-semibold" colSpan={2}>
              Total $ {importe(c.total)}
            </td>
          </tr>
        </tfoot>
      </table>
      {recibiendo && <p className="text-xs text-slate-500 mt-2">Lo que llegó suma al stock y actualiza el costo de reposición. Si algo no vino, poné 0.</p>}
    </Dialogo>
  );
}

export default function ComprasPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [estado, setEstado] = useState("");
  const [q, setQ] = useState("");
  const [compras, setCompras] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [faltaMigracion, setFaltaMigracion] = useState(null);
  const abierta = params.get("compra");

  const cargar = () =>
    api
      .get("/internal/compras", { params: { estado: estado || undefined, q: q.trim() || undefined } })
      .then(({ data }) => setCompras(data.data))
      .catch((err) => (esFaltaMigracion(err) ? setFaltaMigracion(err.response.data.message) : toast.fromError(err, "No se pudieron cargar las compras")))
      .finally(() => setCargando(false));

  useEffect(() => {
    const t = setTimeout(cargar, q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado, q]);

  if (faltaMigracion) return <AvisoMigracion mensaje={faltaMigracion} />;

  const abiertas = compras.filter((c) => c.estado === "PEDIDA").length;
  return (
    <div className="space-y-4">
      <Encabezado titulo="Compras" bajada="Órdenes de compra y mercadería que entra al depósito">
        <button type="button" className={btn.primario} onClick={() => navigate("/app/compras/nueva")}>
          <Plus className="w-4 h-4" aria-hidden="true" /> Nueva compra
        </button>
      </Encabezado>

      <div className="flex flex-wrap items-center gap-2">
        {[
          ["", "Todas"],
          ["PEDIDA", `Órdenes abiertas${abiertas ? ` (${abiertas})` : ""}`],
          ["RECIBIDA", "Recibidas"],
          ["ANULADA", "Anuladas"],
        ].map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-pressed={estado === v}
            onClick={() => setEstado(v)}
            className={`h-8 px-3 rounded text-xs font-medium cursor-pointer ${estado === v ? "bg-slate-900 text-white" : "bg-white border border-slate-300 hover:bg-slate-100"}`}
          >
            {l}
          </button>
        ))}
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por número, comprobante o proveedor"
          className="ml-auto w-full sm:w-80 h-9 px-3 border border-slate-300 rounded bg-white text-sm"
        />
      </div>

      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3 w-24">Fecha</th>
              <th className="py-2 px-3 w-28">Número</th>
              <th className="py-2 px-3">Proveedor</th>
              <th className="py-2 px-3">Comprobante</th>
              <th className="py-2 px-3">Situación</th>
              <th className="py-2 px-3 w-28">Vence</th>
              <th className="py-2 px-3 text-right w-36">Total</th>
            </tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  <Cargando />
                </td>
              </tr>
            ) : compras.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-600">
                  {q || estado ? "Ninguna compra coincide." : "Todavía no cargaste compras. Empezá con “Nueva compra”."}
                </td>
              </tr>
            ) : (
              compras.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => setParams({ compra: String(c.id) })}
                  className="border-b border-slate-200 hover:bg-indigo-50/50 cursor-pointer"
                >
                  <td className="py-2 px-3 cifra">{fechaDia(c.fecha)}</td>
                  <td className="py-2 px-3 cifra">{c.numero}</td>
                  <td className="py-2 px-3">{c.proveedor}</td>
                  <td className="py-2 px-3 cifra text-xs text-slate-600">{c.numero_comprobante || "—"}</td>
                  <td className="py-2 px-3">
                    <Estado estado={c.estado} />
                  </td>
                  <td className="py-2 px-3 cifra">{c.fecha_vencimiento ? fechaDia(c.fecha_vencimiento) : "—"}</td>
                  <td className="py-2 px-3 text-right cifra">{importe(c.total)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {abierta && <DetalleCompra id={abierta} onCerrar={() => setParams({})} onCambio={cargar} />}
    </div>
  );
}

/** Carga de una compra: con la mercadería en la mano, o como orden de compra al proveedor. */
export function NuevaCompraPage() {
  const toast = useToast();
  const depositos = useDepositos();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const precargados = location.state?.items || [];
  const [proveedores, setProveedores] = useState([]);
  const [faltaMigracion, setFaltaMigracion] = useState(null);
  const [form, setForm] = useState({
    proveedor_id: params.get("proveedor") || location.state?.proveedor_id || "",
    estado: precargados.length ? "PEDIDA" : "RECIBIDA",
    tipo_comprobante: "",
    numero_comprobante: "",
    fecha: hoyAR(),
    fecha_vencimiento: "",
    condicion: "CUENTA_CORRIENTE",
    deposito_id: "",
    iva: "",
    otros_impuestos: "",
    notas: "",
    actualizar_costos: true,
  });
  const [items, setItems] = useState(() =>
    precargados.map((p) => ({ producto_id: p.producto_id, sku: p.sku, nombre: p.nombre, cantidad: p.cantidad, costo_unitario: p.costo ?? "" })),
  );
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    api
      .get("/internal/proveedores", { params: { activos: "1" } })
      .then(({ data }) => setProveedores(data.data))
      .catch((err) => (esFaltaMigracion(err) ? setFaltaMigracion(err.response.data.message) : toast.fromError(err, "No se pudieron cargar los proveedores")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Costo sugerido: el de la lista del proveedor si el artículo está vinculado
  const sugerir = (proveedorId, ids) => {
    if (!proveedorId || !ids.length) return;
    api
      .post("/internal/compras/costos-sugeridos", { proveedor_id: proveedorId, productos: ids })
      .then(({ data }) => setItems((its) => its.map((i) => (ids.includes(i.producto_id) && data.data[i.producto_id] !== undefined ? { ...i, costo_unitario: data.data[i.producto_id] } : i))))
      .catch(() => {});
  };

  useEffect(() => {
    if (form.proveedor_id && items.length) sugerir(form.proveedor_id, items.map((i) => i.producto_id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.proveedor_id]);

  const subtotal = useMemo(() => items.reduce((a, i) => a + Number(i.cantidad || 0) * Number(i.costo_unitario || 0), 0), [items]);
  const total = subtotal + Number(form.iva || 0) + Number(form.otros_impuestos || 0);
  const cambiar = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  if (faltaMigracion) return <AvisoMigracion mensaje={faltaMigracion} />;

  // Al escanear de nuevo un artículo que ya está, suma la cantidad (la caja suma sus unidades)
  const agregar = (p, cantidad = 1, descripcion = null) => {
    if (items.some((i) => i.producto_id === p.id)) {
      setItems((its) => its.map((i) => (i.producto_id === p.id ? { ...i, cantidad: Number(i.cantidad || 0) + cantidad } : i)));
      toast.info(`${p.nombre}: +${cantidad}${descripcion ? ` (${descripcion})` : ""}`);
      return;
    }
    setItems((its) => [...its, { producto_id: p.id, sku: p.sku, nombre: p.nombre, cantidad, costo_unitario: Number(p.costo_reposicion || 0) }]);
    sugerir(form.proveedor_id, [p.id]);
  };

  const guardar = (e) => {
    e.preventDefault();
    if (!form.proveedor_id) return toast.error("Elegí el proveedor");
    if (!items.length) return toast.error("Agregá al menos un artículo");
    setGuardando(true);
    api
      .post("/internal/compras", {
        ...form,
        proveedor_id: Number(form.proveedor_id),
        tipo_comprobante: form.tipo_comprobante || null,
        fecha_vencimiento: form.fecha_vencimiento || null,
        iva: Number(form.iva || 0),
        otros_impuestos: Number(form.otros_impuestos || 0),
        ...(form.deposito_id ? { deposito_id: Number(form.deposito_id) } : {}),
        items: items.map((i) => ({
          producto_id: i.producto_id,
          cantidad: Number(i.cantidad),
          costo_unitario: Number(i.costo_unitario || 0),
          ...(form.estado === "RECIBIDA" && i.vencimiento ? { vencimiento: i.vencimiento } : {}),
        })),
      })
      .then(({ data }) => {
        const c = data.data;
        toast.success(c.estado === "PEDIDA" ? `Orden ${c.numero} creada. Mandásela al proveedor desde el detalle.` : `${c.numero}: mercadería ingresada al stock`);
        navigate(`/app/compras?compra=${c.id}`);
      })
      .catch((err) => toast.fromError(err, "No se pudo guardar la compra"))
      .finally(() => setGuardando(false));
  };

  const proveedor = proveedores.find((p) => String(p.id) === String(form.proveedor_id));
  return (
    <form onSubmit={guardar} className="space-y-4 pb-24">
      <Encabezado titulo="Nueva compra" bajada="Elegí el proveedor, cargá los artículos y listo">
        <Link to="/app/compras" className={btn.suave}>
          Cancelar
        </Link>
      </Encabezado>

      <section className="bg-white border border-slate-300 p-4 grid gap-3 md:grid-cols-4">
        <label className="md:col-span-2">
          <span className={etiqueta}>Proveedor</span>
          <select className={campo} value={form.proveedor_id} onChange={(e) => cambiar("proveedor_id", e.target.value)} required>
            <option value="">Elegí…</option>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre_fantasia || p.razon_social}
              </option>
            ))}
          </select>
          {proveedores.length === 0 && (
            <Link to="/app/proveedores?nuevo=1" className="text-xs text-indigo-700 hover:underline">
              Cargá tu primer proveedor →
            </Link>
          )}
        </label>
        <fieldset className="md:col-span-2">
          <span className={etiqueta}>¿Qué estás cargando?</span>
          <div className="grid grid-cols-2 gap-1">
            {[
              ["RECIBIDA", "Llegó la mercadería"],
              ["PEDIDA", "Orden de compra"],
            ].map(([v, l]) => (
              <button
                key={v}
                type="button"
                aria-pressed={form.estado === v}
                onClick={() => cambiar("estado", v)}
                className={`h-10 rounded border text-sm font-medium cursor-pointer ${form.estado === v ? "bg-indigo-600 border-indigo-600 text-white" : "bg-white border-slate-300"}`}
              >
                {l}
              </button>
            ))}
          </div>
        </fieldset>
        {form.estado === "RECIBIDA" && (
          <>
            <label>
              <span className={etiqueta}>Comprobante</span>
              <select className={campo} value={form.tipo_comprobante} onChange={(e) => cambiar("tipo_comprobante", e.target.value)}>
                <option value="">—</option>
                {COMPROBANTES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={etiqueta}>Número</span>
              <input className={campo} value={form.numero_comprobante} onChange={(e) => cambiar("numero_comprobante", e.target.value)} placeholder="0001-00001234" />
            </label>
          </>
        )}
        <label>
          <span className={etiqueta}>Fecha</span>
          <input type="date" className={campo} value={form.fecha} onChange={(e) => cambiar("fecha", e.target.value)} />
        </label>
        {depositos.length > 0 && (
          <label>
            <span className={etiqueta}>Entra a</span>
            <select className={campo} value={form.deposito_id || ""} onChange={(e) => cambiar("deposito_id", e.target.value)}>
              {depositos.map((d) => (
                <option key={d.id} value={d.es_principal ? "" : d.id}>
                  {d.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span className={etiqueta}>Pago</span>
          <select className={campo} value={form.condicion} onChange={(e) => cambiar("condicion", e.target.value)}>
            <option value="CUENTA_CORRIENTE">Cuenta corriente</option>
            <option value="CONTADO">Contado</option>
          </select>
        </label>
        {form.condicion === "CUENTA_CORRIENTE" && (
          <label>
            <span className={etiqueta}>Vence</span>
            <input type="date" className={campo} value={form.fecha_vencimiento} onChange={(e) => cambiar("fecha_vencimiento", e.target.value)} />
            {!form.fecha_vencimiento && proveedor?.plazo_pago_dias > 0 && (
              <span className="text-[11px] text-slate-500">Si lo dejás vacío: a {proveedor.plazo_pago_dias} días</span>
            )}
          </label>
        )}
      </section>

      <section className="bg-white border border-slate-300">
        <div className="p-3 border-b border-slate-200">
          <BuscarArticulo conCamara onElegir={agregar} excluir={items.map((i) => i.producto_id)} placeholder="Agregar artículo: nombre o código y Enter, o escaneá" />
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-8">Todavía no agregaste artículos.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="text-left text-xs">
                  <th className="py-2 px-3">Artículo</th>
                  <th className="py-2 px-3 text-right w-28">Cantidad</th>
                  <th className="py-2 px-3 text-right w-36">Costo unit. (neto)</th>
                  {form.estado === "RECIBIDA" && <th className="py-2 px-3 w-36">Vence (opcional)</th>}
                  <th className="py-2 px-3 text-right w-36">Subtotal</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {items.map((i, n) => (
                  <tr key={i.producto_id} className="border-b border-slate-200">
                    <td className="py-1.5 px-3">
                      <span className="cifra text-xs text-slate-500 mr-2">{i.sku}</span>
                      {i.nombre}
                    </td>
                    <td className="py-1 px-3 text-right">
                      <input
                        type="number"
                        min="1"
                        aria-label={`Cantidad de ${i.nombre}`}
                        value={i.cantidad}
                        onChange={(e) => setItems((its) => its.map((x, k) => (k === n ? { ...x, cantidad: e.target.value } : x)))}
                        className="w-20 h-8 px-2 text-right cifra border border-slate-300 rounded"
                      />
                    </td>
                    <td className="py-1 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`Costo de ${i.nombre}`}
                        value={i.costo_unitario}
                        onChange={(e) => setItems((its) => its.map((x, k) => (k === n ? { ...x, costo_unitario: e.target.value } : x)))}
                        className="w-28 h-8 px-2 text-right cifra border border-slate-300 rounded"
                      />
                    </td>
                    {form.estado === "RECIBIDA" && (
                      <td className="py-1 px-3">
                        <input
                          type="date"
                          aria-label={`Vencimiento de ${i.nombre}`}
                          value={i.vencimiento || ""}
                          onChange={(e) => setItems((its) => its.map((x, k) => (k === n ? { ...x, vencimiento: e.target.value } : x)))}
                          className="w-36 h-8 px-2 cifra border border-slate-300 rounded"
                        />
                      </td>
                    )}
                    <td className="py-1.5 px-3 text-right cifra">{importe(Number(i.cantidad || 0) * Number(i.costo_unitario || 0))}</td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() => setItems((its) => its.filter((_, k) => k !== n))}
                        className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                        aria-label={`Quitar ${i.nombre}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-300 p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
        <label>
          <span className={etiqueta}>IVA</span>
          <div className="flex gap-1">
            <input type="number" min="0" step="0.01" className={`${campo} cifra`} value={form.iva} onChange={(e) => cambiar("iva", e.target.value)} placeholder="0,00" />
            <button type="button" className={btn.chico} onClick={() => cambiar("iva", (subtotal * 0.21).toFixed(2))}>
              21%
            </button>
            <button type="button" className={btn.chico} onClick={() => cambiar("iva", (subtotal * 0.105).toFixed(2))}>
              10,5%
            </button>
          </div>
        </label>
        <label>
          <span className={etiqueta}>Percepciones / otros</span>
          <input type="number" min="0" step="0.01" className={`${campo} cifra`} value={form.otros_impuestos} onChange={(e) => cambiar("otros_impuestos", e.target.value)} placeholder="0,00" />
        </label>
        <label className="flex items-center gap-2 text-sm h-10">
          <input type="checkbox" checked={form.actualizar_costos} onChange={(e) => cambiar("actualizar_costos", e.target.checked)} />
          Actualizar el costo de reposición
        </label>
        <div className="text-right">
          <div className="text-xs text-slate-500 cifra">Subtotal {importe(subtotal)}</div>
          <div className="font-['Archivo_Narrow'] text-2xl font-bold cifra">$ {importe(total)}</div>
        </div>
      </section>

      <div className="fixed bottom-0 inset-x-0 lg:left-auto lg:w-[calc(100%-236px)] bg-white border-t border-slate-300 px-4 py-3 flex justify-end gap-2 z-20">
        <span className="mr-auto self-center text-sm text-slate-600">
          {items.length} artículo(s) · <span className="cifra font-semibold">$ {importe(total)}</span>
        </span>
        <button type="submit" className={btn.primario} disabled={guardando}>
          {guardando ? "Guardando…" : form.estado === "PEDIDA" ? "Crear orden de compra" : "Ingresar al stock"}
        </button>
      </div>
    </form>
  );
}
