import { useState, useEffect, useMemo } from "react";
import Miniatura from "../../components/Miniatura";
import { useOutletContext, useSearchParams } from "react-router-dom";
import {
  Search,
  Store,
  Plus,
  Minus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  UserPlus,
  ShoppingBag,
  X,
  Pencil,
  Sparkles,
} from "lucide-react";
import api from "../../config/api";
import { useDepositos, depositoGuardado, guardarDeposito } from "../../utils/depositos";
import { precioRenglon, proximaEscala, promosDe } from "../../utils/promos";
import { importe, fechaHora } from "../../utils/formato";
import {
  guardarCacheLocal,
  leerCacheLocal,
  leerFechaCacheLocal,
  encolarPedidoOffline,
  nuevaReferenciaLocal,
} from "../../utils/offlineStore";
import { esErrorDeConexion } from "../../utils/sincronizacion";
import { buscarPorCodigo, leerMultiplicador, tieneCodigo } from "../../utils/barras";
import EscanerCamara from "../../components/EscanerCamara";
import BandejaPedidos from "../../components/BandejaPedidos";
import { useAuth } from "../../context/AuthContext";
import { usePermisos } from "../../hooks/usePermisos";
import { useToast } from "../../components/ToastProvider";
import { esAdmin, tieneIA, puedeVerSeccion } from "../../utils/roles";

const INITIAL_NUEVO_CLIENTE = {
  nombre_fantasia: "",
  cuit: "",
  direccion: "",
  zona_reparto: "",
  telefono: "",
  lista_precio_default: "MAYORISTA",
  credit_limit: 0,
  saldo_inicial: 0,
  web_access_enabled: false,
  web_pin: "",
};

const precioSegunLista = (prod, lista) => {
  if (lista === "MINORISTA") return Number(prod.precio_minorista);
  if (lista === "ESPECIAL") return Number(prod.precio_especial);
  return Number(prod.precio_mayorista);
};

export default function PreventaPage() {
  const { user } = useAuth();
  // Cómo viene el mes del vendedor (comisiones, migración 010); si no está, no se muestra
  const [miMes, setMiMes] = useState(null);
  useEffect(() => {
    if (user?.role !== "PREVENTISTA" || !navigator.onLine) return;
    api
      .get("/internal/comisiones/mi-mes")
      .then(({ data }) => setMiMes(data.data))
      .catch(() => {});
  }, [user?.role]);
  const toast = useToast();
  const { bandeja } = useOutletContext() || {};
  const [avisoOffline, setAvisoOffline] = useState(null);
  const permisos = usePermisos();
  const puedeCambiarLista = esAdmin(user?.role) || permisos.elegir_lista;
  const iaHabilitada = tieneIA(user);
  const [clientes, setClientes] = useState([]);
  const [productos, setProductos] = useState([]);
  const [promosInfo, setPromosInfo] = useState({ promos: [], bonificaciones: {} });
  const [loading, setLoading] = useState(true);

  const [params] = useSearchParams();
  const [clienteId, setClienteId] = useState(() => params.get("cliente") || "");
  const [listaPrecio, setListaPrecio] = useState("MAYORISTA");
  const [condicionPago, setCondicionPago] = useState("CUENTA_CORRIENTE");
  const [notas, setNotas] = useState("");
  const [busquedaProd, setBusquedaProd] = useState("");
  const [carrito, setCarrito] = useState([]);

  const [enviando, setEnviando] = useState(false);
  const [resultadoPedido, setResultadoPedido] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");

  // Solo texto de WhatsApp (sin audio)
  const [waTexto, setWaTexto] = useState("");
  const [procesandoIA, setProcesandoIA] = useState(false);
  const [ambiguosIA, setAmbiguosIA] = useState([]);

  // Modal alta rápida comercio
  const [showNuevoCliente, setShowNuevoCliente] = useState(false);
  const [nuevoCliente, setNuevoCliente] = useState(INITIAL_NUEVO_CLIENTE);
  const [guardandoCliente, setGuardandoCliente] = useState(false);

  // Modal edición rápida de límite de crédito
  const [showEditarTope, setShowEditarTope] = useState(false);
  const [nuevoTopeValor, setNuevoTopeValor] = useState(0);
  const [guardandoTope, setGuardandoTope] = useState(false);

  // Con señal: datos frescos y copia en el celular. Sin señal: la última copia guardada.
  const claveCache = (k) => `preventa:${user?.distribuidoraId}:${k}`;
  // Varios depósitos (migración 011): el pedido sale del elegido y el stock es el de ese depósito
  const depositos = useDepositos();
  const [depositoElegido, setDepositoElegido] = useState(depositoGuardado);
  const depositoId = depositos.length
    ? (depositos.find((d) => d.id === depositoElegido) || depositos.find((d) => d.es_principal) || depositos[0]).id
    : null;
  const cargarDatos = () =>
    Promise.all([
      api.get("/internal/clientes", { timeout: 15000 }),
      api.get(`/internal/productos?solo_con_stock=true${depositoId ? `&deposito_id=${depositoId}` : ""}`, { timeout: 15000 }),
      // Promos del día: si falla, se sigue a precio de lista (el servidor calcula igual al guardar)
      api.get("/internal/promociones/vigentes", { timeout: 15000 }).then((r) => r.data.data).catch(() => null),
    ])
      .then(([resCli, resProd, promosHoy]) => {
        if (promosHoy) {
          setPromosInfo(promosHoy);
          guardarCacheLocal(claveCache("promos"), promosHoy).catch(() => {});
        }
        const cli = resCli.data.data || [];
        const prod = resProd.data.data || [];
        setClientes(cli);
        setProductos(prod);
        setAvisoOffline(null);
        guardarCacheLocal(claveCache("clientes"), cli).catch(() => {});
        guardarCacheLocal(claveCache(depositoId ? `productos:${depositoId}` : "productos"), prod).catch(() => {});
      })
      .catch(async (err) => {
        if (!esErrorDeConexion(err)) {
          setErrorMsg(err.response?.data?.message || "No pudimos cargar los clientes o el catálogo.");
          return;
        }
        try {
          const [cli, prod, fecha] = await Promise.all([
            leerCacheLocal(claveCache("clientes")),
            leerCacheLocal(claveCache(depositoId ? `productos:${depositoId}` : "productos")),
            leerFechaCacheLocal(claveCache(depositoId ? `productos:${depositoId}` : "productos")),
          ]);
          if (cli && prod) {
            setClientes(cli);
            setProductos(prod);
            leerCacheLocal(claveCache("promos"))
              .then((pr) => pr && setPromosInfo(pr))
              .catch(() => {});
            setAvisoOffline(fecha ? fechaHora(new Date(fecha).toISOString()) : "una sesión anterior");
          } else {
            setErrorMsg(
              "Sin conexión y sin catálogo guardado en este celular. Abrí la preventa una vez con señal para poder trabajar sin conexión.",
            );
          }
        } catch {
          setErrorMsg("Sin conexión: no se pudo leer el catálogo guardado.");
        }
      })
      .finally(() => setLoading(false));

  useEffect(() => {
    cargarDatos();
    // Al volver la señal, se actualiza el catálogo guardado
    const alVolver = () => cargarDatos();
    window.addEventListener("online", alVolver);
    return () => window.removeEventListener("online", alVolver);
    // Se recarga al cambiar de depósito: el stock disponible es el de ese depósito
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depositoId]);

  const clienteSeleccionado = useMemo(
    () => clientes.find((c) => String(c.id) === String(clienteId)) || null,
    [clientes, clienteId],
  );

  const handleSeleccionarCliente = (id) => {
    setClienteId(id);
    setResultadoPedido(null);
    const encontrado = clientes.find((c) => String(c.id) === String(id));
    if (encontrado) {
      setListaPrecio(encontrado.lista_precio_default || "MAYORISTA");
    }
  };

  const getPrecioProducto = (prod) => precioSegunLista(prod, listaPrecio);
  const bonificacion = Number(promosInfo.bonificaciones?.[clienteId] || 0);
  /** Precio del renglón con la mejor promo o bonificación (igual que calcula el servidor). */
  const calcularRenglon = (prod, cantidad) => {
    const args = { producto: prod, cantidad, precio: getPrecioProducto(prod), lista: listaPrecio, promos: promosInfo.promos || [], bonificacion };
    return { ...precioRenglon(args), proxima: proximaEscala(args) };
  };

  const productosFiltrados = useMemo(() => {
    // "3*código" busca el código (el 3 es cuántas veces sumarlo al apretar Enter)
    const crudo = leerMultiplicador(busquedaProd).codigo;
    const q = crudo.toLowerCase().trim();
    if (!q) return productos.slice(0, 40);
    return productos.filter(
      (p) =>
        p.nombre.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.marca && p.marca.toLowerCase().includes(q)) ||
        tieneCodigo(p, crudo),
    );
  }, [productos, busquedaProd]);

  const agregarAlCarrito = (prod, delta = 1) => {
    setResultadoPedido(null);
    setCarrito((prev) => {
      const idx = prev.findIndex((item) => item.producto_id === prod.id);
      if (idx === -1) {
        if (delta <= 0) return prev;
        return [
          ...prev,
          {
            producto_id: prod.id,
            nombre: prod.nombre,
            unidad_venta: prod.unidad_venta,
            stock_max: prod.stock_actual,
            cantidad: Math.min(delta, prod.stock_actual),
            prodRef: prod,
          },
        ];
      }
      const nuevaCant = prev[idx].cantidad + delta;
      if (nuevaCant <= 0) {
        return prev.filter((item) => item.producto_id !== prod.id);
      }
      const copia = [...prev];
      copia[idx] = {
        ...copia[idx],
        cantidad: Math.min(nuevaCant, prod.stock_actual),
      };
      return copia;
    });
  };

  /**
   * Código leído (lector USB, cámara o tipeado + Enter). El código de la caja suma las
   * unidades que tenga cargadas y "3*código" suma tres lecturas. Devuelve lo que se sumó.
   */
  const escanear = (texto) => {
    const { veces, codigo } = leerMultiplicador(texto);
    const hit = buscarPorCodigo(productos, codigo);
    if (!hit) {
      toast.error(`No hay ningún artículo con el código ${codigo}`);
      return null;
    }
    const suma = hit.cantidad * veces;
    const enCarrito = carrito.find((i) => i.producto_id === hit.producto.id)?.cantidad || 0;
    agregarAlCarrito(hit.producto, suma);
    const detalle = `${hit.producto.nombre} +${suma}${hit.descripcion ? ` (${hit.descripcion})` : ""}`;
    if (enCarrito + suma > Number(hit.producto.stock_actual)) toast.error(`${hit.producto.nombre}: solo hay ${hit.producto.stock_actual} en stock`);
    return detalle;
  };

  const handleProcesarWhatsAppIA = async () => {
    if (!waTexto.trim()) return;
    setProcesandoIA(true);
    setAmbiguosIA([]);
    setErrorMsg("");
    try {
      const { data } = await api.post("/internal/pedidos/parse-whatsapp", {
        texto: waTexto,
      });

      const { items_listos = [], items_ambiguos = [] } = data.data || {};
      setAmbiguosIA(items_ambiguos);

      items_listos.forEach((it) => {
        const prodObj = productos.find((p) => p.id === it.producto_id);
        if (prodObj && prodObj.stock_actual > 0) {
          agregarAlCarrito(prodObj, it.cantidad);
        }
      });

      setWaTexto("");
    } catch (err) {
      setErrorMsg(
        err.response?.data?.message ||
          "No pudimos interpretar el mensaje. Podés cargarlo manualmente.",
      );
    } finally {
      setProcesandoIA(false);
    }
  };

  const renglones = useMemo(
    () =>
      new Map(
        carrito.map((item) => [
          item.producto_id,
          calcularRenglon(item.prodRef, item.cantidad),
        ]),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [carrito, listaPrecio, promosInfo, bonificacion],
  );
  const totalPedido = useMemo(
    () => Math.round([...renglones.values()].reduce((acc, r) => acc + r.subtotal, 0) * 100) / 100,
    [renglones],
  );
  const ahorroPedido = useMemo(
    () => Math.round([...renglones.values()].reduce((acc, r) => acc + r.ahorro, 0) * 100) / 100,
    [renglones],
  );

  const excedeCredito = useMemo(() => {
    if (!clienteSeleccionado || condicionPago !== "CUENTA_CORRIENTE")
      return false;
    const limite = Number(clienteSeleccionado.credit_limit || 0);
    if (limite <= 0) return false;
    const deudaActual = Number(clienteSeleccionado.current_balance || 0);
    const retenidoActual = Number(
      clienteSeleccionado.deuda_pendiente_aprobacion || 0,
    );
    return deudaActual + retenidoActual + totalPedido > limite;
  }, [clienteSeleccionado, condicionPago, totalPedido]);

  // El mismo carrito queda como presupuesto (migración 016) para pasarlo a pedido cuando confirme
  const guardarComoPresupuesto = async () => {
    if (!clienteId || carrito.length === 0) return;
    setEnviando(true);
    try {
      const { data } = await api.post("/internal/presupuestos", {
        cliente_comercio_id: Number(clienteId),
        lista_precio: listaPrecio,
        validez_dias: 7,
        observaciones: notas.trim() || null,
        items: carrito.map((c) => ({ producto_id: c.producto_id, cantidad: c.cantidad })),
      });
      setCarrito([]);
      setNotas("");
      toast.success(`Presupuesto ${data.data.numero_texto} guardado por $ ${Number(data.data.total).toLocaleString("es-AR")}. Lo encontrás en Presupuestos.`);
    } catch (err) {
      if (esErrorDeConexion(err)) toast.error("Sin conexión: el presupuesto necesita internet para guardarse.");
      else toast.fromError(err, "No se pudo guardar el presupuesto");
    } finally {
      setEnviando(false);
    }
  };

  const handleCrearPedido = async (e) => {
    e.preventDefault();
    if (!clienteId || carrito.length === 0) return;
    setEnviando(true);
    setErrorMsg("");
    // Referencia única: si la señal se corta durante el envío, el reintento no duplica
    const payload = {
      client_ref: nuevaReferenciaLocal(),
      cliente_comercio_id: Number(clienteId),
      lista_aplicada: listaPrecio,
      condicion_pago: condicionPago,
      notas: notas.trim() || undefined,
      ...(depositoId ? { deposito_id: depositoId } : {}),
      items: carrito.map((c) => ({
        producto_id: c.producto_id,
        cantidad: c.cantidad,
      })),
    };
    const guardarEnBandeja = async () => {
      await encolarPedidoOffline({
        local_id: payload.client_ref,
        user_id: user.id,
        distribuidora_id: user.distribuidoraId,
        comercio_nombre: clienteSeleccionado?.nombre_fantasia || "Comercio",
        bultos: carrito.reduce((acc, c) => acc + c.cantidad, 0),
        total_estimado: totalPedido,
        payload: { ...payload, tomado_en: new Date().toISOString() },
      });
      window.dispatchEvent(new CustomEvent("bandeja-pedidos-cambio"));
      toast.info(
        "Sin conexión: el pedido quedó guardado en el celular y se envía solo cuando vuelva la señal.",
        8000,
      );
      setResultadoPedido(null);
      setCarrito([]);
      setNotas("");
      setAmbiguosIA([]);
    };
    try {
      if (!navigator.onLine) {
        await guardarEnBandeja();
        return;
      }
      const { data } = await api.post("/internal/pedidos", payload, { timeout: 20000 });
      setResultadoPedido(data.data);
      if (data.data?.requiereAprobacionCredito) {
        toast.info(
          "El pedido supera el límite de crédito: quedó retenido hasta que Administración lo apruebe.",
          8000,
        );
      }
      setCarrito([]);
      setNotas("");
      setAmbiguosIA([]);
      await cargarDatos();
    } catch (err) {
      if (esErrorDeConexion(err)) {
        try {
          await guardarEnBandeja();
        } catch {
          setErrorMsg("Sin conexión y no se pudo guardar el pedido en el celular.");
        }
      } else {
        setErrorMsg(
          err.response?.data?.message || "No se pudo registrar el pedido.",
        );
      }
    } finally {
      setEnviando(false);
    }
  };

  const handleCrearClienteRapido = async (e) => {
    e.preventDefault();
    setGuardandoCliente(true);
    try {
      const { data } = await api.post("/internal/clientes", {
        ...nuevoCliente,
        credit_limit: Number(nuevoCliente.credit_limit || 0),
        saldo_inicial: Number(nuevoCliente.saldo_inicial || 0),
      });
      const creado = data.data;
      await cargarDatos();
      if (creado?.id) {
        setClienteId(String(creado.id));
        setListaPrecio(creado.lista_precio_default || "MAYORISTA");
      }
      setShowNuevoCliente(false);
      setNuevoCliente(INITIAL_NUEVO_CLIENTE);
    } catch (err) {
      toast.fromError(err, "No se pudo crear el cliente.");
    } finally {
      setGuardandoCliente(false);
    }
  };

  const abrirModalTope = () => {
    if (!clienteSeleccionado) return;
    setNuevoTopeValor(Number(clienteSeleccionado.credit_limit || 0));
    setShowEditarTope(true);
  };

  const handleGuardarTope = async (e) => {
    e.preventDefault();
    if (!clienteSeleccionado) return;
    setGuardandoTope(true);
    try {
      await api.patch(`/internal/clientes/${clienteSeleccionado.id}`, {
        credit_limit: Number(nuevoTopeValor || 0),
      });
      await cargarDatos();
      setShowEditarTope(false);
    } catch (err) {
      toast.fromError(err, "No se pudo actualizar el tope.");
    } finally {
      setGuardandoTope(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Preventa y Toma de Pedidos
          </h1>
          <p className="text-xs text-slate-500">
            Cargá pedidos por cliente, lista de precios o pegando el mensaje de
            WhatsApp
          </p>
          {miMes && miMes.pedidos > 0 && (
            <p className="text-xs text-slate-700 mt-1">
              Este mes: <strong className="cifra">${miMes.venta.toLocaleString("es-AR")}</strong> en {miMes.pedidos} pedido{miMes.pedidos === 1 ? "" : "s"}
              {miMes.config?.activo && miMes.comision > 0 && (
                <>
                  {" "}· tu comisión va <strong className="cifra text-emerald-700">${miMes.comision.toLocaleString("es-AR")}</strong>
                </>
              )}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowNuevoCliente(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          Nuevo Comercio
        </button>
      </div>

      {avisoOffline && (
        <div role="status" className="p-3 rounded border border-amber-200 bg-amber-50 text-amber-900 text-xs font-semibold">
          Trabajando sin conexión con el catálogo guardado el {avisoOffline}: los precios y el stock se confirman al enviar.
        </div>
      )}

      {bandeja && (
        <BandejaPedidos user={user} items={bandeja.items} onSincronizar={bandeja.sincronizar} />
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg("")}
            className="p-1 hover:bg-red-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {resultadoPedido && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              Pedido {resultadoPedido.numeroPedido} registrado por $
              {Number(resultadoPedido.total || 0).toLocaleString("es-AR")}
              {resultadoPedido.requiereAprobacionCredito
                ? " — pendiente de aprobación de crédito."
                : "."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setResultadoPedido(null)}
            className="p-1 hover:bg-emerald-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Columna Izquierda: Cliente + Texto WhatsApp IA + Catálogo */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Comercio / Cliente *
                </label>
                <select
                  value={clienteId}
                  onChange={(e) => handleSeleccionarCliente(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="">Seleccionar comercio...</option>
                  {clientes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre_fantasia}{" "}
                      {c.zona_reparto ? `(${c.zona_reparto})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Lista de Precios
                </label>
                <select
                  value={listaPrecio}
                  onChange={(e) => setListaPrecio(e.target.value)}
                  disabled={!puedeCambiarLista}
                  title={
                    puedeCambiarLista
                      ? undefined
                      : "Se aplica la lista asignada al comercio. Para cambiarla hace falta el permiso de Administración."
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm disabled:bg-slate-100 disabled:text-slate-600"
                >
                  <option value="MAYORISTA">Mayorista</option>
                  <option value="MINORISTA">Minorista</option>
                  <option value="ESPECIAL">Especial</option>
                </select>
              </div>
              {depositos.length > 0 && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Sale de</label>
                  <select
                    value={depositoId || ""}
                    onChange={(e) => {
                      setDepositoElegido(Number(e.target.value));
                      guardarDeposito(e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  >
                    {depositos.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {clienteSeleccionado && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Store className="w-4 h-4 text-slate-600" />
                  <span className="font-bold text-slate-800">
                    Saldo actual: $
                    {Number(
                      clienteSeleccionado.current_balance || 0,
                    ).toLocaleString("es-AR")}
                  </span>
                  <span className="text-slate-400">•</span>
                  <span className="text-slate-700">
                    Tope crédito:{" "}
                    <strong>
                      $
                      {Number(
                        clienteSeleccionado.credit_limit || 0,
                      ).toLocaleString("es-AR")}
                    </strong>
                  </span>
                </div>
                {puedeCambiarLista && (
                <button
                  type="button"
                  onClick={abrirModalTope}
                  className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 font-semibold cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Editar tope
                </button>
                )}
              </div>
            )}
          </div>

          {/* Pegar texto de WhatsApp (solo texto) */}
          {iaHabilitada && (
          <div className="bg-indigo-50/70 p-3.5 rounded-2xl border border-indigo-200 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
              <Sparkles className="w-4 h-4 text-indigo-700" />
              <span>Pegar texto de WhatsApp para armar el carrito</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={waTexto}
                onChange={(e) => setWaTexto(e.target.value)}
                placeholder='Ej: "Mandame 3 packs de cola 2.25 y 2 cajones de cerveza"'
                className="flex-1 px-3 py-2 rounded-xl bg-white border border-indigo-200 text-xs"
              />
              <button
                type="button"
                onClick={handleProcesarWhatsAppIA}
                disabled={procesandoIA || !waTexto.trim()}
                className="px-4 py-2 rounded-xl bg-indigo-900 hover:bg-indigo-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {procesandoIA ? "Analizando..." : "Armar Carrito IA"}
              </button>
            </div>
            {ambiguosIA.length > 0 && (
              <div className="p-2.5 rounded-xl bg-amber-100 text-amber-900 text-xs flex items-start justify-between gap-2">
                <div>
                  <strong>Revisar manualmente:</strong> {ambiguosIA.join(" • ")}
                </div>
                <button
                  type="button"
                  onClick={() => setAmbiguosIA([])}
                  className="p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
          )}

          {/* Buscador y listado de productos */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busquedaProd}
                onChange={(e) => setBusquedaProd(e.target.value)}
                onKeyDown={(e) => {
                  // Lector de código de barras (o Enter con el código): suma al carrito; la caja suma sus unidades
                  if (e.key !== "Enter") return;
                  const t = busquedaProd.trim();
                  if (!t) return;
                  e.preventDefault();
                  if (buscarPorCodigo(productos, leerMultiplicador(t).codigo)) {
                    escanear(t);
                    setBusquedaProd("");
                    return;
                  }
                  const unico = productosFiltrados.length === 1 ? productosFiltrados[0] : null;
                  if (unico) {
                    agregarAlCarrito(unico, leerMultiplicador(t).veces);
                    setBusquedaProd("");
                  }
                }}
                placeholder="Buscar o escanear: nombre, SKU, marca o código (3*código suma 3)"
                className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <EscanerCamara onLeer={escanear} />
            </div>

            {loading ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Cargando productos...
              </p>
            ) : (
              <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                {productosFiltrados.map((prod) => (
                  <div
                    key={prod.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <Miniatura src={prod.image_url} tam="w-11 h-11" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] text-slate-500 cifra">
                        {prod.sku} · stock {prod.stock_actual}
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        {prod.nombre}
                      </div>
                      <div className="text-xs text-slate-500">
                        {prod.unidad_venta}
                        {promosDe(prod, promosInfo.promos || [], listaPrecio).map((pr) => (
                          <span key={pr.id} className="ml-1.5 inline-block px-1 text-[10px] font-semibold border border-orange-300 text-orange-700 bg-orange-50">
                            {pr.texto}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-sm font-semibold text-slate-900 cifra">
                        {importe(getPrecioProducto(prod))}
                      </span>
                      <button
                        type="button"
                        onClick={() => agregarAlCarrito(prod, 1)}
                        aria-label={`Agregar ${prod.nombre}`}
                        className="h-11 min-w-11 px-3 rounded border border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-sm font-semibold cursor-pointer whitespace-nowrap"
                      >
                        + <span className="hidden sm:inline">Agregar</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Columna Derecha: Carrito y Confirmación */}
        <div className="lg:col-span-5">
          <form
            onSubmit={handleCrearPedido}
            className="bg-white p-4 rounded-2xl border border-slate-200 space-y-4 sticky top-4"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <ShoppingBag className="w-4 h-4" />
                <span>Detalle del Pedido ({carrito.length})</span>
              </div>
              {carrito.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCarrito([])}
                  className="text-xs text-red-600 hover:underline cursor-pointer"
                >
                  Vaciar
                </button>
              )}
            </div>

            {carrito.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                Agregá productos desde el catálogo o pegá un pedido de WhatsApp.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto">
                {carrito.map((item) => {
                  const r = renglones.get(item.producto_id) || calcularRenglon(item.prodRef, item.cantidad);
                  return (
                    <div
                      key={item.producto_id}
                      className="p-2.5 rounded-xl bg-slate-50 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          {item.nombre}
                        </div>
                        <div className="text-slate-500">
                          {r.promo ? (
                            <s className="text-slate-400">${r.precio_lista.toLocaleString("es-AR")}</s>
                          ) : null}{" "}
                          ${r.precio_unitario.toLocaleString("es-AR")} x {item.cantidad} ={" "}
                          <strong className="text-slate-800">${r.subtotal.toLocaleString("es-AR")}</strong>
                        </div>
                        {r.promo && (
                          <div className="text-emerald-700 font-semibold">
                            {r.promo.texto} · ahorra ${r.ahorro.toLocaleString("es-AR")}
                          </div>
                        )}
                        {r.proxima && item.cantidad + r.proxima.faltan <= item.stock_max && (
                          <button
                            type="button"
                            onClick={() => agregarAlCarrito(item.prodRef, r.proxima.faltan)}
                            className="text-orange-700 font-semibold hover:underline cursor-pointer text-left"
                          >
                            +{r.proxima.faltan} y tiene {r.proxima.texto}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => agregarAlCarrito(item.prodRef, -1)}
                          className="w-6 h-6 rounded-lg border border-slate-300 bg-white flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="font-bold w-6 text-center">
                          {item.cantidad}
                        </span>
                        <button
                          type="button"
                          onClick={() => agregarAlCarrito(item.prodRef, 1)}
                          className="w-6 h-6 rounded-lg border border-slate-300 bg-white flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setCarrito((prev) =>
                              prev.filter(
                                (x) => x.producto_id !== item.producto_id,
                              ),
                            )
                          }
                          className="p-1 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2.5 pt-2 border-t text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Condición de Pago
                </label>
                <select
                  value={condicionPago}
                  onChange={(e) => setCondicionPago(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="CUENTA_CORRIENTE">Cuenta Corriente</option>
                  <option value="CONTADO">Contado / Efectivo</option>
                  <option value="TRANSFERENCIA">Transferencia</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Notas para reparto
                </label>
                <input
                  type="text"
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Ej: Entregar por la mañana..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            {excedeCredito && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>
                  Este pedido supera el límite de crédito disponible del
                  cliente.
                </span>
              </div>
            )}

            {ahorroPedido > 0 && (
              <div className="flex items-center justify-between pt-2 border-t text-xs text-emerald-700 font-semibold">
                <span>{bonificacion > 0 ? `Promos y bonificación del comercio (${bonificacion}%)` : "Ahorro por promociones"}</span>
                <span className="cifra">− ${ahorroPedido.toLocaleString("es-AR")}</span>
              </div>
            )}
            <div className="flex items-center justify-between pt-2 border-t">
              <span className="text-sm font-semibold text-slate-600">
                Total Estimado
              </span>
              <span className="text-xl font-extrabold text-slate-900">
                ${totalPedido.toLocaleString("es-AR")}
              </span>
            </div>

            <button
              type="submit"
              disabled={!clienteId || carrito.length === 0 || enviando}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {enviando ? "Registrando..." : "Confirmar Pedido"}
            </button>
            {puedeVerSeccion(user, "presupuestos") && (
              <button
                type="button"
                onClick={guardarComoPresupuesto}
                disabled={!clienteId || carrito.length === 0 || enviando}
                className="w-full py-2 text-sm font-semibold text-indigo-700 hover:underline cursor-pointer disabled:opacity-50 disabled:no-underline"
              >
                El cliente lo quiere pensar: guardar como presupuesto
              </button>
            )}
          </form>
        </div>
      </div>

      {/* Modal Nuevo Comercio */}
      {showNuevoCliente && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCrearClienteRapido}
            className="bg-white rounded-3xl max-w-md w-full p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm">
                Alta Rápida de Comercio
              </h3>
              <button
                type="button"
                onClick={() => setShowNuevoCliente(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Nombre o Razón Social *
                </label>
                <input
                  required
                  value={nuevoCliente.nombre_fantasia}
                  onChange={(e) =>
                    setNuevoCliente({
                      ...nuevoCliente,
                      nombre_fantasia: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Zona
                  </label>
                  <input
                    value={nuevoCliente.zona_reparto}
                    onChange={(e) =>
                      setNuevoCliente({
                        ...nuevoCliente,
                        zona_reparto: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Tope Crédito ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={nuevoCliente.credit_limit}
                    onChange={(e) =>
                      setNuevoCliente({
                        ...nuevoCliente,
                        credit_limit: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                onClick={() => setShowNuevoCliente(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoCliente}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                {guardandoCliente ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Editar Tope */}
      {showEditarTope && clienteSeleccionado && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleGuardarTope}
            className="bg-white rounded-3xl max-w-sm w-full p-5 space-y-3 shadow-2xl"
          >
            <h3 className="font-bold text-slate-900 text-sm">
              Tope de Crédito — {clienteSeleccionado.nombre_fantasia}
            </h3>
            <input
              type="number"
              min="0"
              value={nuevoTopeValor}
              onChange={(e) => setNuevoTopeValor(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEditarTope(false)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoTope}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
              >
                {guardandoTope ? "Guardando..." : "Actualizar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
