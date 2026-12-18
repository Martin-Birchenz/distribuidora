import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Truck,
  CheckCircle,
  XCircle,
  Printer,
  ClipboardList,
  FileCheck2,
  Loader2,
} from "lucide-react";
import api from "../../config/api";
import { useDepositos } from "../../utils/depositos";
import { abrirPdf, enviarPorWhatsApp } from "../../utils/documentos";
import { FacturarPedido } from "./FacturacionPage";
import { Encabezado, EstadoPedido, MenuMas, Paginador } from "../../components/ui";
import { btn } from "../../utils/estilos";
import {
  importe,
  fechaCorta,
  ESTADOS_PEDIDO,
  CONDICION_PAGO,
  ORIGEN_PEDIDO,
} from "../../utils/formato";
import { useToast } from "../../components/ToastProvider";
import { useAuth } from "../../context/AuthContext";
import { esAdmin } from "../../utils/roles";
import { usePermisos } from "../../hooks/usePermisos";

const POR_PAGINA = 50;

export default function PedidosDepositoPage() {
  const toast = useToast();
  const { user } = useAuth();
  const admin = esAdmin(user?.role);
  const permisos = usePermisos();
  const [pedidos, setPedidos] = useState([]);
  const [filtroEstado, setFiltroEstado] = useState("");
  const [params] = useSearchParams();
  const [busqueda, setBusqueda] = useState(() => params.get("q") || "");
  const [facturando, setFacturando] = useState(null);
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [pagina, setPagina] = useState(1);
  const [info, setInfo] = useState({ total: 0, paginas: 1, por_pagina: POR_PAGINA, resumen: null });
  const [hojaCarga, setHojaCarga] = useState(null);
  const [loading, setLoading] = useState(true);

  const [seleccionados, setSeleccionados] = useState([]);
  const [modalCamion, setModalCamion] = useState(false);
  const [camionNombre, setCamionNombre] = useState("");
  const [asignandoCamion, setAsignandoCamion] = useState(false);

  const [pedidoDev, setPedidoDev] = useState(null);
  const [motivoDev, setMotivoDev] = useState("");
  const [cantidadesDev, setCantidadesDev] = useState({});
  const [guardandoDev, setGuardandoDev] = useState(false);

  const cargarPedidos = () =>
    api
      .get("/internal/pedidos", {
        params: {
          estado: filtroEstado || undefined,
          q: busqueda.trim() || undefined,
          desde: desde || undefined,
          hasta: hasta || undefined,
          pagina,
          por_pagina: POR_PAGINA,
        },
      })
      .then(({ data }) => {
        const d = data.data || {};
        setPedidos(d.items || []);
        setInfo({ total: d.total || 0, paginas: d.paginas || 1, por_pagina: d.por_pagina || POR_PAGINA, resumen: d.resumen });
        setSeleccionados([]);
      })
      .catch((err) => toast.fromError(err, "No se pudieron cargar los pedidos"))
      .finally(() => setLoading(false));

  // La búsqueda por texto espera a que se deje de tipear
  useEffect(() => {
    const t = setTimeout(cargarPedidos, busqueda ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroEstado, busqueda, desde, hasta, pagina]);

  const cambiarFiltro = (estado) => {
    if (estado === filtroEstado) return;
    setLoading(true);
    setPagina(1);
    setFiltroEstado(estado);
  };

  // Cualquier cambio de filtro vuelve a la primera página
  const conPrimeraPagina = (setter) => (valor) => {
    setPagina(1);
    setter(valor);
  };
  const hayFiltrosExtra = Boolean(busqueda || desde || hasta);

  const toggleSeleccion = (id) => {
    setSeleccionados((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleTodos = () => {
    if (seleccionados.length === pedidos.length) {
      setSeleccionados([]);
    } else {
      setSeleccionados(pedidos.map((p) => p.id));
    }
  };

  const abrirModalCamion = () => {
    if (seleccionados.length === 0) return;
    setCamionNombre("");
    setModalCamion(true);
  };

  const handleAsignarCamion = async (e) => {
    e.preventDefault();
    const camion = camionNombre.trim();
    if (camion.length < 2) return;
    setAsignandoCamion(true);
    try {
      const { data } = await api.post("/internal/reparto/asignar-camion", {
        pedido_ids: seleccionados,
        camion_asignado: camion,
      });
      const asignados = data.data?.actualizados ?? seleccionados.length;
      toast.success(`${asignados} pedidos asignados a ${camion}`);
      if (asignados < seleccionados.length) {
        toast.info(
          "Los pedidos entregados o cancelados no se reasignan a un camión.",
        );
      }
      setModalCamion(false);
      cargarPedidos();
    } catch (err) {
      toast.fromError(err, "Error al asignar camión");
    } finally {
      setAsignandoCamion(false);
    }
  };

  const cambiarEstado = async (id, estado) => {
    try {
      await api.patch(`/internal/pedidos/${id}/estado`, { estado });
      toast.success(`Pedido actualizado a ${estado.replace("_", " ").toLowerCase()}`);
      cargarPedidos();
    } catch (err) {
      toast.fromError(err, "No se pudo cambiar el estado");
    }
  };

  const abrirModalDevolucion = async (pedidoId) => {
    try {
      const { data } = await api.get(`/internal/pedidos/${pedidoId}`);
      setPedidoDev(data.data);
      setMotivoDev("");
      setCantidadesDev({});
    } catch (err) {
      toast.fromError(err, "No se pudo cargar el detalle del pedido");
    }
  };

  const handleConfirmarDevolucion = async (e) => {
    e.preventDefault();
    const items = Object.entries(cantidadesDev)
      .map(([producto_id, cantidad_devuelta]) => ({
        producto_id: Number(producto_id),
        cantidad_devuelta: Number(cantidad_devuelta),
      }))
      .filter((it) => it.cantidad_devuelta > 0);

    if (items.length === 0) {
      toast.error("Indicá al menos 1 bulto devuelto");
      return;
    }

    setGuardandoDev(true);
    try {
      const { data } = await api.post(
        `/internal/pedidos/${pedidoDev.id}/devoluciones`,
        {
          motivo: motivoDev,
          items,
        },
      );
      toast.success(
        `Devolución registrada. Crédito: $${Number(data.data.monto_acreditado).toLocaleString("es-AR")}` +
          (data.data.saldo_cuenta_corriente !== null &&
          data.data.saldo_cuenta_corriente !== undefined
            ? `. Nuevo saldo del comercio: $${Number(data.data.saldo_cuenta_corriente).toLocaleString("es-AR")}`
            : ""),
      );
      setPedidoDev(null);
      cargarPedidos();
    } catch (err) {
      toast.fromError(err, "Error al procesar devolución");
    } finally {
      setGuardandoDev(false);
    }
  };

  // Con varios depósitos, la comanda se arma por depósito (migración 011)
  const depositos = useDepositos();
  const [depositoHoja, setDepositoHoja] = useState("");
  const abrirHojaCarga = async (dep = depositoHoja) => {
    try {
      const { data } = await api.get("/internal/pedidos/hoja-carga", { params: dep ? { deposito: dep } : {} });
      setHojaCarga(data.data);
    } catch (err) {
      toast.fromError(err, "Error al generar la comanda consolidada");
    }
  };

  const abrirRemitoPdf = (pedidoId, formato = "a4") =>
    abrirPdf(`/internal/pedidos/${pedidoId}/remito-pdf`, { formato }).catch((err) =>
      toast.fromError(err, "No se pudo generar el remito PDF"),
    );

  const remitoPorWhatsApp = (p) =>
    enviarPorWhatsApp({ tipo: "remito", id: p.id })
      .then((d) => {
        if (!d.telefono_whatsapp) toast.info(`${p.cliente_nombre} no tiene un celular cargado: elegí el contacto en WhatsApp.`);
      })
      .catch((err) => toast.fromError(err, "No se pudo preparar el envío por WhatsApp"));

  const anular = (p) => {
    if (window.confirm(`¿Seguro que querés anular el pedido ${p.numero_pedido}?`)) {
      cambiarEstado(p.id, "CANCELADO");
    }
  };

  // Acción principal = el próximo paso del circuito; el resto va en "Más"
  const accionesPedido = (p) => {
    const puedeAnular =
      permisos.anular_pedidos && !["ENTREGADO", "CANCELADO"].includes(p.estado) && (p.estado !== "DESPACHADO" || admin);
    const puedeDevolver = p.estado !== "CANCELADO" && p.estado !== "PENDIENTE_APROBACION";
    return (
      <>
        {p.estado === "PENDIENTE_APROBACION" && (admin || permisos.aprobar_pedidos) && (
          <button onClick={() => cambiarEstado(p.id, "CONFIRMADO")} className={btn.senal + " h-8 px-2.5 text-xs"}>
            <CheckCircle className="w-3.5 h-3.5" aria-hidden="true" />
            Aprobar
          </button>
        )}
        {p.estado === "CONFIRMADO" && (
          <button onClick={() => cambiarEstado(p.id, "EN_PREPARACION")} className={btn.chico}>
            Preparar
          </button>
        )}
        {p.estado === "EN_PREPARACION" && (
          <button onClick={() => cambiarEstado(p.id, "DESPACHADO")} className={btn.chico}>
            Despachar
          </button>
        )}
        {p.estado === "DESPACHADO" && (
          <button onClick={() => cambiarEstado(p.id, "ENTREGADO")} className={btn.chico}>
            Entregado
          </button>
        )}
        <button onClick={() => abrirRemitoPdf(p.id, "a4")} className={btn.chico} title="Remito en hoja A4">
          Remito
        </button>
        <MenuMas etiqueta={`Más acciones para ${p.numero_pedido}`}>
          <button onClick={() => remitoPorWhatsApp(p)} className={btn.chico}>
            Enviar remito por WhatsApp
          </button>
          {admin && !["CANCELADO", "PENDIENTE_APROBACION"].includes(p.estado) && (
            <button onClick={() => setFacturando(p.id)} className={btn.chico}>
              Facturar (ARCA)
            </button>
          )}
          <button onClick={() => abrirRemitoPdf(p.id, "ticket")} className={btn.chico}>
            Remito ticket 80 mm
          </button>
          {p.estado === "CONFIRMADO" && (
            <button onClick={() => cambiarEstado(p.id, "DESPACHADO")} className={btn.chico}>
              Despachar directo
            </button>
          )}
          {puedeDevolver && (
            <button onClick={() => abrirModalDevolucion(p.id)} className={btn.chico}>
              Registrar devolución
            </button>
          )}
          {puedeAnular && (
            <button onClick={() => anular(p)} className={btn.peligro}>
              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Anular pedido
            </button>
          )}
        </MenuMas>
      </>
    );
  };

  // Totales de todo lo filtrado (no solo de esta página), calculados en el servidor
  const totalVigente = info.resumen?.importe_vigente ?? 0;
  const comercios = info.resumen?.comercios ?? 0;

  return (
    <div className="space-y-4">
      <Encabezado titulo="Registro de pedidos" bajada="Aprobación de crédito, preparación, despacho, remitos y devoluciones">
        {seleccionados.length > 0 && (
          <>
            <button onClick={abrirModalCamion} className={btn.senal}>
              <Truck className="w-4 h-4" aria-hidden="true" />
              Asignar camión ({seleccionados.length})
            </button>
            <button
              type="button"
              disabled
              title="La conexión con ARCA (WSFEv1) está en desarrollo. Facturá estos pedidos desde tu sistema fiscal."
              className={btn.suave}
            >
              <FileCheck2 className="w-4 h-4" aria-hidden="true" />
              Facturar ARCA (próximamente)
            </button>
          </>
        )}
        <button onClick={() => abrirHojaCarga()} className={btn.linea}>
          <ClipboardList className="w-4 h-4" aria-hidden="true" />
          Comanda de carga
        </button>
      </Encabezado>

      {/* Filtros rápidos */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por situación">
        {[
          { val: "", label: "Todos" },
          { val: "PENDIENTE_APROBACION", label: "A aprobar" },
          { val: "CONFIRMADO", label: "Confirmados" },
          { val: "EN_PREPARACION", label: "Preparando" },
          { val: "DESPACHADO", label: "Despachados" },
          { val: "ENTREGADO", label: "Entregados" },
        ].map((f) => (
          <button
            key={f.val}
            onClick={() => cambiarFiltro(f.val)}
            aria-pressed={filtroEstado === f.val}
            className={`h-8 px-3 rounded text-xs font-medium cursor-pointer ${
              filtroEstado === f.val
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-300 text-slate-800 hover:bg-slate-100"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Búsqueda y rango de fechas */}
      <div className="flex flex-wrap items-end gap-2">
        <label className="basis-full sm:basis-auto sm:flex-1 sm:min-w-52">
          <span className="sr-only">Buscar pedido</span>
          <input
            type="search"
            value={busqueda}
            onChange={(e) => conPrimeraPagina(setBusqueda)(e.target.value)}
            placeholder="Buscar por número o comercio"
            className="w-full h-9 px-3 border border-slate-300 rounded bg-white text-sm"
          />
        </label>
        <label className="flex-1 sm:flex-none text-xs text-slate-600">
          Desde
          <input
            type="date"
            value={desde}
            max={hasta || undefined}
            onChange={(e) => conPrimeraPagina(setDesde)(e.target.value)}
            className="block w-full h-9 px-2 border border-slate-300 rounded bg-white text-sm cifra"
          />
        </label>
        <label className="flex-1 sm:flex-none text-xs text-slate-600">
          Hasta
          <input
            type="date"
            value={hasta}
            min={desde || undefined}
            onChange={(e) => conPrimeraPagina(setHasta)(e.target.value)}
            className="block w-full h-9 px-2 border border-slate-300 rounded bg-white text-sm cifra"
          />
        </label>
        {hayFiltrosExtra && (
          <button
            type="button"
            className={btn.suave}
            onClick={() => {
              setPagina(1);
              setBusqueda("");
              setDesde("");
              setHasta("");
            }}
          >
            Limpiar
          </button>
        )}
      </div>

      {/* Comanda Consolidada */}
      {hojaCarga && (
        <section className="bg-white p-4 rounded border border-slate-300 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Comanda consolidada de depósito</h2>
              {depositos.length > 0 && (
                <select
                  aria-label="Depósito de la comanda"
                  className="mt-1 h-8 px-2 border border-slate-300 rounded bg-white text-xs print:hidden"
                  value={depositoHoja}
                  onChange={(e) => {
                    setDepositoHoja(e.target.value);
                    abrirHojaCarga(e.target.value);
                  }}
                >
                  <option value="">Todos los depósitos</option>
                  {depositos.map((d) => (
                    <option key={d.id} value={d.es_principal ? "principal" : d.id}>
                      {d.nombre}
                    </option>
                  ))}
                </select>
              )}
              <p className="text-xs text-slate-500">
                {hojaCarga.resumen.total_remitos} remitos · {hojaCarga.resumen.total_bultos_fisicos} bultos · Reparto{" "}
                <span className="cifra">{importe(hojaCarga.resumen.monto_total_reparto)}</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => window.print()} className={btn.linea}>
                <Printer className="w-4 h-4" aria-hidden="true" />
                Imprimir
              </button>
              <button onClick={() => setHojaCarga(null)} className={btn.suave}>
                Cerrar
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px] border-separate border-spacing-0">
              <thead>
                <tr>
                  <th scope="col" className="py-2 px-3" style={{ width: "18%" }}>Código</th>
                  <th scope="col" className="py-2 px-3" style={{ width: "46%" }}>Artículo a bajar</th>
                  <th scope="col" className="py-2 px-3" style={{ width: "20%" }}>Presentación</th>
                  <th scope="col" className="py-2 px-3 text-right" style={{ width: "16%" }}>Bultos</th>
                </tr>
              </thead>
              <tbody>
                {hojaCarga.consolidado_deposito.map((item) => (
                  <tr key={item.producto_id}>
                    <td className="py-2 px-3 border-b border-slate-200 cifra">{item.sku}</td>
                    <td className="py-2 px-3 border-b border-slate-200 font-semibold">{item.nombre}</td>
                    <td className="py-2 px-3 border-b border-slate-200">{item.unidad_venta}</td>
                    <td className="py-2 px-3 border-b border-slate-200 text-right cifra font-bold">{item.total_bultos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Listado de pedidos */}
      <section className="bg-white rounded border border-slate-300 overflow-hidden">
        {loading ? (
          <div className="py-12 flex flex-col items-center gap-2 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-slate-700" aria-hidden="true" />
            <span className="text-xs font-medium">Cargando pedidos...</span>
          </div>
        ) : pedidos.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            {hayFiltrosExtra
              ? "Ningún pedido coincide con la búsqueda."
              : `No hay pedidos ${filtroEstado ? `en "${ESTADOS_PEDIDO[filtroEstado]?.label}"` : "cargados todavía"}.`}
          </div>
        ) : (
          <>
            {/* Escritorio: grilla contable */}
            <div className="hidden md:block overflow-x-auto px-1.5">
              <table className="w-full text-left text-[13px] border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th scope="col" className="py-2.5 px-2" style={{ width: "3%" }}>
                      <input
                        type="checkbox"
                        aria-label="Seleccionar todos"
                        checked={pedidos.length > 0 && seleccionados.length === pedidos.length}
                        onChange={toggleTodos}
                      />
                    </th>
                    <th scope="col" className="py-2.5 px-2" style={{ width: "7%" }}>Fecha</th>
                    <th scope="col" className="py-2.5 px-2" style={{ width: "10%" }}>Comprobante</th>
                    <th scope="col" className="py-2.5 px-2" style={{ width: "24%" }}>Comercio</th>
                    <th scope="col" className="py-2.5 px-2" style={{ width: "7%" }}>Zona</th>
                    <th scope="col" className="py-2.5 px-2" style={{ width: "8%" }}>Condición</th>
                    <th scope="col" className="py-2.5 px-2 text-right" style={{ width: "10%" }}>Importe</th>
                    <th scope="col" className="py-2.5 px-2" style={{ width: "11%" }}>Situación</th>
                    <th scope="col" className="py-2.5 px-2 text-right" style={{ width: "20%" }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {pedidos.map((p) => {
                    const apagado = p.estado === "CANCELADO";
                    const alerta = p.estado === "PENDIENTE_APROBACION";
                    const celda = `py-2 px-2 border-b border-slate-200 align-middle ${alerta ? "!bg-amber-50" : ""} ${apagado ? "text-slate-500" : ""}`;
                    return (
                      <tr key={p.id}>
                        <td className={celda} style={alerta ? { boxShadow: "inset 3px 0 0 #EA580C" } : undefined}>
                          <input
                            type="checkbox"
                            aria-label={`Seleccionar ${p.numero_pedido}`}
                            checked={seleccionados.includes(p.id)}
                            onChange={() => toggleSeleccion(p.id)}
                          />
                        </td>
                        <td className={`${celda} cifra text-xs whitespace-nowrap`}>{fechaCorta(p.created_at)}</td>
                        <td className={`${celda} whitespace-nowrap`}>
                          <div className="cifra text-xs font-semibold">{p.numero_pedido}</div>
                          <div className="text-[11px] text-slate-500">
                            {ORIGEN_PEDIDO[p.origen] || p.origen}
                          </div>
                        </td>
                        <td className={celda}>
                          <div className={`font-semibold ${apagado ? "line-through" : ""}`}>{p.cliente_nombre}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-64">
                            {p.camion_asignado ? `${p.camion_asignado} · ` : ""}
                            {p.cliente_direccion}
                          </div>
                        </td>
                        <td className={celda}>{p.zona_reparto || "—"}</td>
                        <td className={`${celda} whitespace-nowrap`}>{CONDICION_PAGO[p.condicion_pago] || p.condicion_pago}</td>
                        <td className={`${celda} text-right cifra whitespace-nowrap ${apagado ? "line-through" : "font-semibold"}`}>
                          {importe(p.total)}
                        </td>
                        <td className={celda}>
                          <EstadoPedido estado={p.estado} />
                        </td>
                        <td className={celda}>
                          <div className="flex justify-end gap-1">{accionesPedido(p)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td className="py-2 px-2"><br /></td>
                    <td className="py-2 px-2 text-xs whitespace-nowrap">{info.total} reg.</td>
                    <td className="py-2 px-2"><br /></td>
                    <td className="py-2 px-2 text-xs">{comercios} comercios</td>
                    <td className="py-2 px-2"><br /></td>
                    <td className="py-2 px-2"><br /></td>
                    <td className="py-2 px-2 text-right cifra whitespace-nowrap">{importe(totalVigente)}</td>
                    <td className="py-2 px-2 text-xs font-medium text-slate-500 whitespace-nowrap">sin anulados</td>
                    <td className="py-2 px-2"><br /></td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Celular: fichas */}
            <ul className="md:hidden divide-y divide-slate-200">
              {pedidos.map((p) => (
                <li
                  key={p.id}
                  className={`p-3 space-y-2 ${p.estado === "PENDIENTE_APROBACION" ? "bg-amber-50 shadow-[inset_3px_0_0_#EA580C]" : ""}`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      className="mt-1"
                      aria-label={`Seleccionar ${p.numero_pedido}`}
                      checked={seleccionados.includes(p.id)}
                      onChange={() => toggleSeleccion(p.id)}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between gap-2 text-[11px] text-slate-500 cifra">
                        <span>{p.numero_pedido} · {fechaCorta(p.created_at)}</span>
                        <span>{p.zona_reparto || ""}</span>
                      </div>
                      <div className={`font-semibold text-[15px] ${p.estado === "CANCELADO" ? "line-through text-slate-500" : ""}`}>
                        {p.cliente_nombre}
                      </div>
                      <div className="flex justify-between items-center gap-2 mt-0.5">
                        <EstadoPedido estado={p.estado} />
                        <span className="cifra font-semibold text-sm">{importe(p.total)}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {CONDICION_PAGO[p.condicion_pago] || p.condicion_pago}
                        {p.camion_asignado ? ` · ${p.camion_asignado}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pl-6">{accionesPedido(p)}</div>
                </li>
              ))}
              <li className="p-3 flex justify-between text-sm font-bold border-t border-slate-900">
                <span>{info.total} pedidos · sin anulados</span>
                <span className="cifra">{importe(totalVigente)}</span>
              </li>
            </ul>
          </>
        )}
        <Paginador
          pagina={pagina}
          paginas={info.paginas}
          total={info.total}
          porPagina={info.por_pagina}
          cargando={loading}
          onCambiar={(n) => {
            setLoading(true);
            setPagina(n);
          }}
        />
      </section>

      {facturando && <FacturarPedido pedidoId={facturando} onCerrar={() => setFacturando(null)} />}

      {/* Modal Devolución */}
      {pedidoDev && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleConfirmarDevolucion}
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl"
          >
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm">
                Devolución / Nota de Crédito — {pedidoDev.numero_pedido}
              </h3>
              <button
                type="button"
                onClick={() => setPedidoDev(null)}
                className="text-slate-400 text-sm"
              >
                ✕
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Motivo de devolución
              </label>
              <input
                type="text"
                required
                value={motivoDev}
                onChange={(e) => setMotivoDev(e.target.value)}
                placeholder="Ej: Cajón roto en entrega / Rechazo parcial"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {(pedidoDev.items || []).map((it) => (
                <div
                  key={it.producto_id}
                  className="flex items-center justify-between bg-slate-50 p-2.5 rounded-xl text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-800">
                      {it.nombre_snapshot}
                    </p>
                    <p className="text-slate-500">
                      Entregado: {it.cantidad} • $
                      {Number(it.precio_unitario).toLocaleString("es-AR")} c/u
                    </p>
                  </div>
                  <input
                    type="number"
                    min="0"
                    max={it.cantidad}
                    placeholder="0"
                    value={cantidadesDev[it.producto_id] || ""}
                    onChange={(e) =>
                      setCantidadesDev((prev) => ({
                        ...prev,
                        [it.producto_id]: e.target.value,
                      }))
                    }
                    className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 text-right font-bold"
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setPedidoDev(null)}
                className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoDev}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {guardandoDev ? "Procesando..." : "Confirmar Devolución"}
              </button>
            </div>
          </form>
        </div>
      )}
      {modalCamion && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="titulo-modal-camion"
        >
          <form
            onSubmit={handleAsignarCamion}
            className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-5 space-y-4"
          >
            <div>
              <h2 id="titulo-modal-camion" className="text-sm font-extrabold text-slate-900">
                Asignar camión a {seleccionados.length} pedidos
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Los pedidos se agrupan por camión en la hoja de ruta y en la rendición.
              </p>
            </div>
            <label className="block text-xs font-bold text-slate-700">
              Camión o chofer
              <input
                autoFocus
                required
                minLength={2}
                maxLength={80}
                value={camionNombre}
                onChange={(e) => setCamionNombre(e.target.value)}
                placeholder="Ej: Camión 1 - Juan"
                className="mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-normal"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalCamion(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={asignandoCamion || camionNombre.trim().length < 2}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {asignandoCamion ? "Asignando..." : "Asignar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
