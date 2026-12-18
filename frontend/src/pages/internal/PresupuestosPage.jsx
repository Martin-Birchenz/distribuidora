import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FileText, MessageCircle, Plus, Search, Trash2, ShoppingCart } from "lucide-react";
import api from "../../config/api";
import { AvisoMigracion, Dialogo, Encabezado } from "../../components/ui";
import { useToast } from "../../components/ToastProvider";
import BuscarArticulo from "../../components/BuscarArticulo";
import { importe, LISTA_PRECIO } from "../../utils/formato";
import { abrirPdf, enviarPorWhatsApp } from "../../utils/documentos";
import { esFaltaMigracion } from "../../utils/estilos";
import { useAuth } from "../../context/AuthContext";
import { esAdmin } from "../../utils/roles";
import { usePermisos } from "../../hooks/usePermisos";

const ESTADOS = {
  ABIERTO: { l: "Abierto", c: "bg-indigo-50 text-indigo-800 border-indigo-200" },
  POR_VENCER: { l: "Por vencer", c: "bg-amber-50 text-amber-900 border-amber-300" },
  VENCIDO: { l: "Vencido", c: "bg-red-50 text-red-800 border-red-200" },
  ACEPTADO: { l: "Aceptado", c: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  NO_ACEPTADO: { l: "No aceptado", c: "bg-slate-100 text-slate-700 border-slate-300" },
  ANULADO: { l: "Anulado", c: "bg-slate-100 text-slate-500 border-slate-300 line-through" },
};
const FILTROS = [
  ["ABIERTO", "Abiertos"],
  ["POR_VENCER", "Por vencer"],
  ["VENCIDO", "Vencidos"],
  ["ACEPTADO", "Aceptados"],
  ["NO_ACEPTADO", "No aceptados"],
  ["", "Todos"],
];
const campo = "w-full h-10 px-3 border border-slate-300 bg-white text-sm";
const fechaDMA = (iso) => (iso ? iso.split("-").reverse().join("/") : "");

function Estado({ e }) {
  const x = ESTADOS[e] || ESTADOS.ABIERTO;
  return <span className={`inline-block text-[11px] font-semibold px-1.5 py-0.5 border ${x.c}`}>{x.l}</span>;
}

export default function PresupuestosPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const filtro = FILTROS.some(([k]) => k === params.get("estado")) ? params.get("estado") : params.get("estado") === "" ? "" : "ABIERTO";
  const [q, setQ] = useState("");
  const [datos, setDatos] = useState(null);
  const [falta, setFalta] = useState(null);
  const [abierto, setAbierto] = useState(null); // id del presupuesto que se está viendo
  const [editor, setEditor] = useState(null); // null | {} (nuevo) | presupuesto a editar

  const cargar = () =>
    api
      .get("/internal/presupuestos", { params: { estado: filtro, q } })
      .then(({ data }) => setDatos(data.data))
      .catch((err) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err, "No se pudieron cargar los presupuestos")));

  useEffect(() => {
    const t = setTimeout(cargar, q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro, q]);

  if (falta)
    return (
      <div className="space-y-4">
        <Encabezado titulo="Presupuestos" bajada="Cotizaciones que se pasan a pedido en un toque" />
        <AvisoMigracion mensaje={falta} />
      </div>
    );

  const r = datos?.resumen;
  return (
    <div className="space-y-4">
      <Encabezado titulo="Presupuestos" bajada="Cotizaciones con validez, en PDF o por WhatsApp, que se pasan a pedido en un toque">
        <button type="button" onClick={() => setEditor({})} className="inline-flex items-center gap-2 h-10 px-4 bg-[#F97316] text-[#16191D] text-sm font-semibold cursor-pointer">
          <Plus className="w-4 h-4" /> Nuevo presupuesto
        </button>
      </Encabezado>

      {r && (
        <div className="grid grid-cols-3 gap-px bg-slate-300 border border-slate-300">
          <div className="bg-white p-3">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Abiertos</div>
            <div className="cifra text-lg font-semibold">{r.abiertos}</div>
            <div className="cifra text-xs text-slate-500">$ {importe(r.monto_abierto)}</div>
          </div>
          <div className="bg-white p-3">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Vencen en 2 días</div>
            <div className={`cifra text-lg font-semibold ${r.por_vencer ? "text-amber-700" : ""}`}>{r.por_vencer}</div>
          </div>
          <div className="bg-white p-3">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Vencidos sin respuesta</div>
            <div className={`cifra text-lg font-semibold ${r.vencidos ? "text-red-700" : ""}`}>{r.vencidos}</div>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por estado">
          {FILTROS.map(([k, l]) => (
            <button
              key={k || "todos"}
              type="button"
              aria-pressed={filtro === k}
              onClick={() => setParams(k === "ABIERTO" ? {} : { estado: k }, { replace: true })}
              className={`h-8 px-3 text-xs border cursor-pointer ${filtro === k ? "bg-[#16191D] text-white border-[#16191D]" : "bg-white border-slate-300 text-slate-700"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <label className="relative sm:ml-auto sm:w-72">
          <span className="sr-only">Buscar</span>
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cliente, referencia o número" className={`${campo} pl-9`} />
        </label>
      </div>

      {!datos ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : datos.presupuestos.length === 0 ? (
        <div className="bg-white border border-slate-300 p-6 text-sm text-slate-600">
          No hay presupuestos {filtro ? `en "${FILTROS.find(([k]) => k === filtro)?.[1].toLowerCase()}"` : "todavía"}.{" "}
          <button type="button" onClick={() => setEditor({})} className="font-semibold text-indigo-700 hover:underline cursor-pointer">
            Hacer uno
          </button>
        </div>
      ) : (
        <ul className="bg-white border border-slate-300 divide-y divide-slate-200">
          {datos.presupuestos.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setAbierto(p.id)} className="w-full text-left px-4 py-3 hover:bg-slate-50 cursor-pointer grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="cifra text-xs text-slate-500">{p.numero_texto}</span>
                    <span className="font-semibold text-slate-900 truncate">{p.cliente}</span>
                    <Estado e={p.estado_vista} />
                  </span>
                  <span className="block text-xs text-slate-500 mt-0.5">
                    {p.referencia ? `${p.referencia} · ` : ""}
                    {p.renglones} {p.renglones === 1 ? "artículo" : "artículos"} · {fechaDMA(p.fecha)} · vence {fechaDMA(p.vence_el)}
                    {p.numero_pedido ? ` · pedido ${p.numero_pedido}` : ""}
                  </span>
                </span>
                <span className="cifra font-semibold text-slate-900 self-center">$ {importe(p.total)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {abierto && (
        <DetallePresupuesto
          id={abierto}
          onCerrar={() => setAbierto(null)}
          onCambio={cargar}
          onEditar={(p) => {
            setAbierto(null);
            setEditor(p);
          }}
        />
      )}
      {editor && (
        <EditorPresupuesto
          inicial={editor}
          onCerrar={() => setEditor(null)}
          onGuardado={(p) => {
            setEditor(null);
            cargar();
            setAbierto(p.id);
          }}
        />
      )}
    </div>
  );
}

/** Ver un presupuesto y hacer lo que sigue: mandarlo, pasarlo a pedido, marcar la respuesta. */
function DetallePresupuesto({ id, onCerrar, onCambio, onEditar }) {
  const toast = useToast();
  const [p, setP] = useState(null);
  const [pasando, setPasando] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  useEffect(() => {
    api
      .get(`/internal/presupuestos/${id}`)
      .then(({ data }) => setP(data.data))
      .catch((err) => {
        toast.fromError(err, "No se pudo abrir el presupuesto");
        onCerrar();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const estado = (nuevo, texto) => {
    setTrabajando(true);
    api
      .patch(`/internal/presupuestos/${id}/estado`, { estado: nuevo })
      .then(({ data }) => {
        setP(data.data);
        toast.success(texto);
        onCambio();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setTrabajando(false));
  };

  if (!p) return null;
  const abierto = p.estado === "ABIERTO" && p.pedido_id === null;
  const chico = "h-9 px-3 border border-slate-300 bg-white text-sm hover:bg-slate-50 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60";

  return (
    <Dialogo titulo={`Presupuesto ${p.numero_texto}`} onCerrar={onCerrar} ancho="max-w-3xl">
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="font-semibold text-slate-900 text-base">{p.cliente}</div>
            <div className="text-xs text-slate-500">
              {p.referencia ? `${p.referencia} · ` : ""}Lista {LISTA_PRECIO[p.lista_precio] || p.lista_precio} · hecho el {fechaDMA(p.fecha)}
              {p.creado_por_nombre ? ` por ${p.creado_por_nombre}` : ""} · vence el {fechaDMA(p.vence_el)}
            </div>
          </div>
          <Estado e={p.estado_vista} />
        </div>

        {p.numero_pedido && (
          <p className="border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
            Pasó al pedido{" "}
            <Link to={`/app/pedidos?q=${encodeURIComponent(p.numero_pedido)}`} className="font-semibold underline">
              {p.numero_pedido}
            </Link>
            .
          </p>
        )}

        <div className="border border-slate-300">
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-300 bg-slate-50">
                <th className="py-1.5 px-2">Artículo</th>
                <th className="py-1.5 px-2 text-right">Cant.</th>
                <th className="py-1.5 px-2 text-right hidden sm:table-cell">P. unit.</th>
                <th className="py-1.5 px-2 text-right">Importe</th>
              </tr>
            </thead>
            <tbody>
              {p.items.map((i) => (
                <tr key={i.id} className="border-b border-slate-100">
                  <td className="py-1.5 px-2">
                    <div className="font-medium text-slate-900">{i.nombre}</div>
                    <div className="text-xs text-slate-500">
                      {i.sku}
                      <span className="sm:hidden"> · $ {importe(i.precio_unitario)} c/u</span>
                      {i.descuento_pct ? ` · ${i.descuento_pct}% de descuento` : ""}
                      {i.promo_texto ? ` · ${i.promo_texto}` : ""}
                    </div>
                  </td>
                  <td className="py-1.5 px-2 text-right cifra">{i.cantidad}</td>
                  <td className="py-1.5 px-2 text-right cifra hidden sm:table-cell">{importe(i.precio_unitario)}</td>
                  <td className="py-1.5 px-2 text-right cifra">{importe(i.subtotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-double border-slate-400">
                <td colSpan={2} className="py-2 px-2 text-right font-semibold sm:hidden">
                  Total
                </td>
                <td colSpan={3} className="py-2 px-2 text-right font-semibold hidden sm:table-cell">
                  Total
                </td>
                <td className="py-2 px-2 text-right cifra font-semibold text-base whitespace-nowrap">$ {importe(p.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {p.observaciones && <p className="text-xs text-slate-600 italic">Observaciones: {p.observaciones}</p>}

        <div className="flex flex-wrap gap-2">
          {(abierto || p.estado === "ACEPTADO") && p.pedido_id === null && (
            <button type="button" onClick={() => setPasando(true)} className="h-9 px-3 bg-[#16191D] text-white text-sm font-semibold cursor-pointer inline-flex items-center gap-1.5">
              <ShoppingCart className="w-4 h-4" /> Pasar a pedido
            </button>
          )}
          <button type="button" className={chico} onClick={() => abrirPdf(`/internal/presupuestos/${id}/pdf`).catch((e) => toast.fromError(e))}>
            <FileText className="w-4 h-4" /> PDF
          </button>
          <button type="button" className={chico} onClick={() => enviarPorWhatsApp({ tipo: "presupuesto", id }).catch((e) => toast.fromError(e))}>
            <MessageCircle className="w-4 h-4" /> WhatsApp
          </button>
          {abierto && (
            <button type="button" className={chico} onClick={() => onEditar(p)}>
              Editar
            </button>
          )}
          <span className="flex-1" />
          {abierto && (
            <>
              <button type="button" className={chico} disabled={trabajando} onClick={() => estado("NO_ACEPTADO", "Marcado como no aceptado")}>
                No lo aceptó
              </button>
              <button type="button" className={`${chico} text-red-700`} disabled={trabajando} onClick={() => estado("ANULADO", "Presupuesto anulado")}>
                Anular
              </button>
            </>
          )}
          {["NO_ACEPTADO", "ANULADO"].includes(p.estado) && (
            <button type="button" className={chico} disabled={trabajando} onClick={() => estado("ABIERTO", "Presupuesto reabierto")}>
              Reabrir
            </button>
          )}
        </div>
      </div>
      {pasando && (
        <PasarAPedido
          p={p}
          onCerrar={() => setPasando(false)}
          onListo={(r) => {
            setPasando(false);
            setP(r.presupuesto);
            onCambio();
          }}
        />
      )}
    </Dialogo>
  );
}

function PasarAPedido({ p, onCerrar, onListo }) {
  const toast = useToast();
  const [clientes, setClientes] = useState([]);
  const [comercio, setComercio] = useState(p.cliente_comercio_id ? String(p.cliente_comercio_id) : "");
  const [condicion, setCondicion] = useState("CUENTA_CORRIENTE");
  const vencido = p.estado_vista === "VENCIDO";
  const [respetar, setRespetar] = useState(!vencido);
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    if (!p.cliente_comercio_id) api.get("/internal/clientes").then(({ data }) => setClientes(data.data?.items || data.data || []));
  }, [p.cliente_comercio_id]);

  const pasar = () => {
    if (!comercio) return toast.error("Elegí el comercio");
    setEnviando(true);
    api
      .post(`/internal/presupuestos/${p.id}/pedido`, { cliente_comercio_id: Number(comercio), condicion_pago: condicion, respetar_precios: respetar })
      .then(({ data }) => {
        const r = data.data;
        toast.success(
          r.pedido.requiereAprobacionCredito
            ? `Pedido ${r.pedido.numeroPedido} cargado: queda esperando aprobación porque pasa el tope de crédito`
            : `Pedido ${r.pedido.numeroPedido} cargado por $ ${importe(r.pedido.total)}`,
        );
        onListo(r);
      })
      .catch((err) => toast.fromError(err, "No se pudo pasar a pedido"))
      .finally(() => setEnviando(false));
  };

  return (
    <Dialogo
      titulo="Pasar a pedido"
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className="px-4 py-2 border border-slate-300 text-sm cursor-pointer" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className="px-4 py-2 bg-[#16191D] text-white text-sm font-semibold cursor-pointer disabled:opacity-60" onClick={pasar} disabled={enviando}>
            {enviando ? "Cargando…" : "Cargar pedido"}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {!p.cliente_comercio_id && (
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">¿A qué comercio? ({p.cliente} no está cargado como comercio)</span>
            <select className={campo} value={comercio} onChange={(e) => setComercio(e.target.value)}>
              <option value="">Elegí…</option>
              {clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre_fantasia}
                </option>
              ))}
            </select>
            <span className="block text-xs text-slate-500 mt-1">
              Si es nuevo, dalo de alta primero en{" "}
              <Link to="/app/preventa" className="text-indigo-700 underline">
                Tomar pedido
              </Link>
              .
            </span>
          </label>
        )}
        <label className="block">
          <span className="block text-xs font-semibold text-slate-600 mb-1">Condición de pago</span>
          <select className={campo} value={condicion} onChange={(e) => setCondicion(e.target.value)}>
            <option value="CUENTA_CORRIENTE">Cuenta corriente</option>
            <option value="CONTADO_ENTREGA">Contado contra entrega</option>
            <option value="TRANSFERENCIA">Transferencia</option>
          </select>
        </label>
        <fieldset>
          <legend className="block text-xs font-semibold text-slate-600 mb-1">Precios</legend>
          <label className="flex items-start gap-2 py-1">
            <input type="radio" checked={respetar} onChange={() => setRespetar(true)} className="mt-1" />
            <span>
              Los del presupuesto (total $ {importe(p.total)})
              {vencido && <span className="block text-xs text-amber-800">El presupuesto venció el {fechaDMA(p.vence_el)}.</span>}
            </span>
          </label>
          <label className="flex items-start gap-2 py-1">
            <input type="radio" checked={!respetar} onChange={() => setRespetar(false)} className="mt-1" />
            <span>Los de hoy, con las promociones vigentes</span>
          </label>
        </fieldset>
        <p className="text-xs text-slate-500">Se descuenta el stock como en cualquier pedido. Si falta mercadería, te avisa antes de cargarlo.</p>
      </div>
    </Dialogo>
  );
}

/** Hacer o editar un presupuesto: los precios los calcula el servidor (lista, promos y bonificación). */
function EditorPresupuesto({ inicial, onCerrar, onGuardado }) {
  const toast = useToast();
  const { user } = useAuth();
  const permisos = usePermisos();
  const admin = esAdmin(user?.role) || permisos.elegir_lista;
  const descuentoMax = esAdmin(user?.role) ? 50 : Number(permisos.descuento_max || 0);
  const [clientes, setClientes] = useState([]);
  const [modo, setModo] = useState(inicial.id && !inicial.cliente_comercio_id ? "otro" : "comercio");
  const [f, setF] = useState(() => ({
    cliente_comercio_id: inicial.cliente_comercio_id ? String(inicial.cliente_comercio_id) : "",
    cliente_nombre: inicial.cliente_comercio_id ? "" : inicial.cliente_nombre || "",
    cliente_telefono: inicial.cliente_comercio_id ? "" : inicial.cliente_telefono || "",
    referencia: inicial.referencia || "",
    lista_precio: inicial.lista_precio || "MAYORISTA",
    validez_dias: inicial.validez_dias || 7,
    observaciones: inicial.observaciones || "",
  }));
  const [items, setItems] = useState(() => (inicial.items || []).map((i) => ({ producto_id: i.producto_id, nombre: i.nombre, sku: i.sku, cantidad: i.cantidad, descuento_pct: i.descuento_pct || 0 })));
  const [calc, setCalc] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const pedidoCalc = useRef(0);

  useEffect(() => {
    api.get("/internal/clientes").then(({ data }) => setClientes(data.data?.items || data.data || []));
  }, []);

  // Recalcular precios en el servidor cuando cambian artículos, cantidades, comercio o lista
  const clave = JSON.stringify([items.map((i) => [i.producto_id, i.cantidad, i.descuento_pct]), modo === "comercio" ? f.cliente_comercio_id : "", f.lista_precio]);
  useEffect(() => {
    if (!items.length) return;
    const n = ++pedidoCalc.current;
    const t = setTimeout(() => {
      api
        .post("/internal/presupuestos/calcular", {
          cliente_comercio_id: modo === "comercio" && f.cliente_comercio_id ? Number(f.cliente_comercio_id) : null,
          lista_precio: f.lista_precio,
          items: items.map((i) => ({ producto_id: i.producto_id, cantidad: Number(i.cantidad) || 1, descuento_pct: Number(i.descuento_pct) || 0 })),
        })
        .then(({ data }) => n === pedidoCalc.current && setCalc(data.data))
        .catch(() => {});
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
  const renglon = useMemo(() => new Map((items.length ? calc?.items || [] : []).map((i) => [i.producto_id, i])), [calc, items.length]);

  const agregar = (prod, cantidad = 1) =>
    setItems((its) =>
      its.some((i) => i.producto_id === prod.id)
        ? its.map((i) => (i.producto_id === prod.id ? { ...i, cantidad: Number(i.cantidad) + cantidad } : i))
        : [...its, { producto_id: prod.id, nombre: prod.nombre, sku: prod.sku, cantidad, descuento_pct: 0 }],
    );
  const cambiar = (id, k, v) => setItems((its) => its.map((i) => (i.producto_id === id ? { ...i, [k]: v } : i)));

  const guardar = () => {
    if (modo === "comercio" && !f.cliente_comercio_id) return toast.error("Elegí el comercio");
    if (modo === "otro" && f.cliente_nombre.trim().length < 2) return toast.error("Escribí el nombre del cliente");
    if (!items.length) return toast.error("Agregá al menos un artículo");
    setGuardando(true);
    const body = {
      ...f,
      cliente_comercio_id: modo === "comercio" ? Number(f.cliente_comercio_id) : null,
      cliente_nombre: modo === "otro" ? f.cliente_nombre : null,
      cliente_telefono: modo === "otro" ? f.cliente_telefono : null,
      validez_dias: Number(f.validez_dias) || 7,
      items: items.map((i) => ({ producto_id: i.producto_id, cantidad: Number(i.cantidad) || 1, descuento_pct: Number(i.descuento_pct) || 0 })),
    };
    (inicial.id ? api.put(`/internal/presupuestos/${inicial.id}`, body) : api.post("/internal/presupuestos", body))
      .then(({ data }) => {
        toast.success(`Presupuesto ${data.data.numero_texto} guardado`);
        onGuardado(data.data);
      })
      .catch((err) => toast.fromError(err, "No se pudo guardar"))
      .finally(() => setGuardando(false));
  };

  const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";
  const listaEfectiva = calc?.lista_precio || f.lista_precio;
  return (
    <Dialogo
      titulo={inicial.id ? `Editar ${inicial.numero_texto}` : "Nuevo presupuesto"}
      onCerrar={onCerrar}
      ancho="max-w-3xl"
      pie={
        <>
          <span className="mr-auto cifra font-semibold text-slate-900">Total $ {importe(items.length ? calc?.total || 0 : 0)}</span>
          <button type="button" className="px-4 py-2 border border-slate-300 text-sm cursor-pointer" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className="px-4 py-2 bg-[#16191D] text-white text-sm font-semibold cursor-pointer disabled:opacity-60" onClick={guardar} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="flex gap-1.5" role="group" aria-label="Tipo de cliente">
          {[
            ["comercio", "Comercio cargado"],
            ["otro", "Otro cliente"],
          ].map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={modo === k}
              onClick={() => setModo(k)}
              className={`h-8 px-3 text-xs border cursor-pointer ${modo === k ? "bg-[#16191D] text-white border-[#16191D]" : "bg-white border-slate-300 text-slate-700"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {modo === "comercio" ? (
            <label className="block sm:col-span-2">
              <span className={etiqueta}>Comercio</span>
              <select className={campo} value={f.cliente_comercio_id} onChange={(e) => setF({ ...f, cliente_comercio_id: e.target.value })}>
                <option value="">Elegí…</option>
                {clientes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre_fantasia}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <>
              <label className="block">
                <span className={etiqueta}>Nombre del cliente</span>
                <input className={campo} value={f.cliente_nombre} onChange={(e) => setF({ ...f, cliente_nombre: e.target.value })} maxLength={150} />
              </label>
              <label className="block">
                <span className={etiqueta}>Teléfono (para mandarlo por WhatsApp)</span>
                <input className={campo} value={f.cliente_telefono} onChange={(e) => setF({ ...f, cliente_telefono: e.target.value })} inputMode="tel" maxLength={40} />
              </label>
            </>
          )}
          <label className="block">
            <span className={etiqueta}>Referencia (opcional)</span>
            <input className={campo} value={f.referencia} onChange={(e) => setF({ ...f, referencia: e.target.value })} placeholder="Obra, sucursal, evento…" maxLength={120} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className={etiqueta}>Lista</span>
              <select className={campo} value={f.lista_precio} onChange={(e) => setF({ ...f, lista_precio: e.target.value })} disabled={!admin && modo === "comercio"}>
                <option value="MAYORISTA">Mayorista</option>
                <option value="MINORISTA">Minorista</option>
                <option value="ESPECIAL">Especial</option>
              </select>
            </label>
            <label className="block">
              <span className={etiqueta}>Válido por (días)</span>
              <input type="number" min="1" max="90" className={campo} value={f.validez_dias} onChange={(e) => setF({ ...f, validez_dias: e.target.value })} />
            </label>
          </div>
        </div>
        {!admin && modo === "comercio" && listaEfectiva !== f.lista_precio && (
          <p className="text-xs text-slate-500">Se cotiza con la lista del comercio ({LISTA_PRECIO[listaEfectiva] || listaEfectiva}).</p>
        )}

        <div>
          <span className={etiqueta}>Artículos</span>
          <BuscarArticulo conCamara onElegir={agregar} placeholder="Agregar artículo: nombre o código y Enter" />
        </div>
        {items.length > 0 && (
          <div className="border border-slate-300 divide-y divide-slate-200">
            {items.map((i) => {
              const c = renglon.get(i.producto_id);
              const sinStock = c && c.stock < Number(i.cantidad);
              return (
                <div key={i.producto_id} className="grid grid-cols-[1fr_4.5rem_4.5rem_6.5rem_auto] gap-2 items-center px-2 py-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 truncate">{i.nombre}</div>
                    <div className="text-xs text-slate-500 truncate">
                      {i.sku}
                      {c ? ` · lista $ ${importe(c.precio_lista)}` : ""}
                      {c?.promo_texto ? ` · ${c.promo_texto}` : ""}
                      {sinStock && <span className="text-amber-800"> · hay {c.stock} en stock</span>}
                    </div>
                  </div>
                  <input
                    aria-label={`Cantidad de ${i.nombre}`}
                    type="number"
                    min="1"
                    className="h-9 px-2 border border-slate-300 text-right cifra"
                    value={i.cantidad}
                    onChange={(e) => cambiar(i.producto_id, "cantidad", e.target.value)}
                  />
                  <label className="relative">
                    <span className="sr-only">Descuento de {i.nombre} (hasta {descuentoMax}%)</span>
                    <input
                      type="number"
                      min="0"
                      max={descuentoMax}
                      disabled={descuentoMax === 0}
                      step="0.5"
                      className="h-9 w-full pl-2 pr-5 border border-slate-300 text-right cifra"
                      value={i.descuento_pct}
                      onChange={(e) => cambiar(i.producto_id, "descuento_pct", Math.min(descuentoMax, Math.max(0, Number(e.target.value) || 0)))}
                      title={descuentoMax ? `Descuento % (tu máximo: ${descuentoMax}%)` : "Sin permiso para descuentos"}
                    />
                    <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">%</span>
                  </label>
                  <div className="text-right cifra font-semibold">{c ? importe(c.subtotal) : "…"}</div>
                  <button type="button" onClick={() => setItems((its) => its.filter((x) => x.producto_id !== i.producto_id))} className="p-1.5 text-slate-500 hover:text-red-600 cursor-pointer" aria-label={`Quitar ${i.nombre}`}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <label className="block">
          <span className={etiqueta}>Observaciones (salen en el PDF)</span>
          <textarea className="w-full p-2 border border-slate-300" rows={2} maxLength={500} value={f.observaciones} onChange={(e) => setF({ ...f, observaciones: e.target.value })} />
        </label>
      </div>
    </Dialogo>
  );
}
