import { useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeftRight,
  BrainCircuit,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  ExternalLink,
  Factory,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Package,
  PackagePlus,
  Plus,
  Receipt,
  Route,
  Search,
  Bell,
  Trash2,
  CreditCard,
  FileText,
  Settings,
  Store,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  X,
  Banknote,
  Vault,
  HandCoins,
  TrendingUp,
  CalendarClock,
  BadgePercent,
  Landmark,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { esAdmin, puedeVer, puedeVerSeccion, tieneIA } from "../utils/roles";
import { useToast } from "../components/ToastProvider";
import { useBandejaPedidos } from "../hooks/useBandejaPedidos";
import { MarcaIcono, MarcaLogo } from "../components/Marca";
import BuscadorRapido from "../components/BuscadorRapido";
import { PanelAvisos } from "../components/Avisos";
import GuiaPasos from "../components/GuiaPasos";
import { GUIAS } from "../utils/guias";
import AsistenteChat from "../components/AsistenteChat";
import AvisoSuscripcion from "../components/AvisoSuscripcion";
import { useAvisos } from "../hooks/useAvisos";

/**
 * Secciones agrupadas por cómo trabaja una distribuidora:
 * vender → mover la mercadería → tener el depósito al día → administrar.
 */
const GRUPOS = [
  { titulo: null, items: [{ id: "tablero", to: "/app", label: "Tablero", icono: LayoutDashboard, end: true }] },
  {
    titulo: "Ventas",
    items: [
      { id: "preventa", to: "/app/preventa", label: "Tomar pedido", icono: ShoppingCart },
      { id: "presupuestos", to: "/app/presupuestos", label: "Presupuestos", icono: FileText },
      { id: "pedidos", to: "/app/pedidos", label: "Pedidos", icono: ClipboardList },
      { id: "comercios", to: "/app/comercios", label: "Comercios", icono: Store },
      { id: "precios", to: "/app/precios", label: "Precios y promos", icono: BadgePercent },
    ],
  },
  {
    titulo: "Finanzas",
    items: [
      { id: "cuentas-corrientes", to: "/app/cuentas-corrientes", label: "Cuentas y cobros", icono: Wallet },
      { id: "cheques", to: "/app/cheques", label: "Cheques", icono: Banknote },
      { id: "banco", to: "/app/banco", label: "Banco", icono: Landmark },
      { id: "caja", to: "/app/caja", label: "Caja y gastos", icono: Vault },
      { id: "rentabilidad", to: "/app/rentabilidad", label: "Rentabilidad", icono: TrendingUp },
      { id: "comisiones", to: "/app/comisiones", label: "Comisiones", icono: HandCoins },
      { id: "facturacion", to: "/app/facturacion", label: "Facturación", icono: Receipt },
    ],
  },
  {
    titulo: "Logística",
    items: [
      { id: "camiones", to: "/app/camiones", label: "Camiones", icono: Truck },
      { id: "hoja-ruta", to: "/app/hoja-ruta", label: "Reparto del día", icono: Route },
    ],
  },
  {
    titulo: "Depósito",
    items: [
      { id: "catalogo", to: "/app/catalogo", label: "Artículos y stock", icono: Package },
      { id: "deposito", to: "/app/deposito", label: "Control de stock", icono: CalendarClock },
      { id: "compras", to: "/app/compras", label: "Compras", icono: PackagePlus },
      { id: "proveedores", to: "/app/proveedores", label: "Proveedores", icono: Factory },
    ],
  },
  {
    titulo: "Gestión",
    items: [
      { id: "inteligencia", to: "/app/inteligencia", label: "Inteligencia", icono: BrainCircuit },
      { id: "usuarios", to: "/app/usuarios", label: "Equipo", icono: Users },
      { id: "configuracion", to: "/app/configuracion", label: "Configuración", icono: Settings },
      { id: "suscripcion", to: "/app/suscripcion", label: "Mi suscripción", icono: CreditCard },
      { id: "auditoria", to: "/app/auditoria", label: "Auditoría", icono: History },
      { id: "papelera", to: "/app/papelera", label: "Papelera", icono: Trash2 },
    ],
  },
];

const ROL_LABEL = {
  SUPERADMIN: "Soporte",
  ADMIN: "Administración",
  DEPOSITO: "Depósito",
  PREVENTISTA: "Preventa",
  REPARTIDOR: "Reparto",
};

const CLAVE_COLAPSADA = "gm:barra-colapsada";

function leerColapsada() {
  try {
    return localStorage.getItem(CLAVE_COLAPSADA) === "1";
  } catch {
    return false;
  }
}

function useEnLinea() {
  const [enLinea, setEnLinea] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setEnLinea(true);
    const off = () => setEnLinea(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return enLinea;
}

const esMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");

/** Contenido de la barra: se usa fija en escritorio y como cajón en el celular. */
function ContenidoBarra({ grupos, colapsada, puedeVender, pendientes, onNavegar, onBuscar, user, onSalir, onVolverSuperAdmin, avisos, onAvisos, onGuia }) {
  const claseItem = ({ isActive }) =>
    `group relative flex items-center gap-3 h-9 rounded-[3px] text-[13.5px] transition-colors ${
      colapsada ? "justify-center px-0" : "px-2.5"
    } ${
      isActive
        ? "bg-[#2A2F36] text-white before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:bg-[#F97316]"
        : "text-[#B5BBC3] hover:text-white hover:bg-[#20242A]"
    }`;

  return (
    <div className="flex flex-col h-full">
      {/* Marca y distribuidora */}
      <div className={`flex items-center h-14 shrink-0 ${colapsada ? "justify-center" : "px-4"}`}>
        {colapsada ? <MarcaIcono size={24} titulo="Gestor Mayorista" /> : <MarcaLogo />}
      </div>
      {!colapsada && (
        <div className="px-4 pb-3 -mt-1">
          <div className="text-[12px] text-[#E5E7EB] font-medium truncate" title={user?.distribuidoraNombre}>
            {user?.distribuidoraNombre || "Modo soporte"}
          </div>
          <div className="text-[11px] text-[#8A919B] uppercase tracking-wider">
            Plan {user?.planType === "FULL" ? "Full" : "Core"}
            {user?.hasAiAddon ? " · IA" : ""}
          </div>
        </div>
      )}

      {/* Acciones principales: siempre a mano */}
      <div className={`space-y-1.5 pb-3 ${colapsada ? "px-2" : "px-3"}`}>
        {puedeVender && (
          <NavLink
            to="/app/preventa"
            onClick={onNavegar}
            title="Nuevo pedido (F2)"
            className={`flex items-center gap-2 h-9 rounded-[3px] bg-[#F97316] hover:bg-[#EA6A0C] text-[#16191D] font-semibold text-[13.5px] ${
              colapsada ? "justify-center" : "px-2.5"
            }`}
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            {!colapsada && (
              <>
                <span className="flex-1">Nuevo pedido</span>
                <kbd className="text-[10px] font-mono border border-[#16191D]/30 px-1">F2</kbd>
              </>
            )}
            {colapsada && <span className="sr-only">Nuevo pedido</span>}
          </NavLink>
        )}
        <button
          type="button"
          onClick={onBuscar}
          title={`Buscar (${esMac ? "⌘" : "Ctrl"}+K)`}
          className={`w-full flex items-center gap-2 h-9 rounded-[3px] border border-[#2F353D] text-[#B5BBC3] hover:text-white hover:border-[#4A515B] text-[13px] cursor-pointer ${
            colapsada ? "justify-center" : "px-2.5"
          }`}
        >
          <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
          {!colapsada && (
            <>
              <span className="flex-1 text-left">Buscar…</span>
              <kbd className="text-[10px] font-mono border border-[#3A4048] px-1">{esMac ? "⌘K" : "Ctrl K"}</kbd>
            </>
          )}
          {colapsada && <span className="sr-only">Buscar</span>}
        </button>
        <button
          type="button"
          onClick={onAvisos}
          title="Avisos del día"
          className={`relative w-full flex items-center gap-2 h-9 rounded-[3px] border border-[#2F353D] text-[#B5BBC3] hover:text-white hover:border-[#4A515B] text-[13px] cursor-pointer ${
            colapsada ? "justify-center" : "px-2.5"
          }`}
        >
          <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
          {!colapsada && <span className="flex-1 text-left">Avisos del día</span>}
          {avisos.total > 0 && (
            <span
              className={`cifra text-[11px] font-bold min-w-5 h-5 px-1 rounded-full flex items-center justify-center ${
                avisos.pendientes > 0 ? "bg-[#F97316] text-[#16191D]" : "bg-[#2F353D] text-[#E5E7EB]"
              } ${colapsada ? "absolute -top-1.5 -right-1.5" : ""}`}
            >
              {avisos.total}
            </span>
          )}
          <span className="sr-only">
            {avisos.total ? `${avisos.total} avisos, ${avisos.pendientes} para resolver` : "sin avisos"}
          </span>
        </button>
        {onGuia && (
          <button
            type="button"
            onClick={onGuia}
            title="Paso a paso de esta pantalla"
            className={`w-full flex items-center gap-2 h-9 rounded-[3px] border border-[#2F353D] text-[#B5BBC3] hover:text-white hover:border-[#4A515B] text-[13px] cursor-pointer ${
              colapsada ? "justify-center" : "px-2.5"
            }`}
          >
            <ListChecks className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className={colapsada ? "sr-only" : ""}>Paso a paso</span>
          </button>
        )}
      </div>

      {/* Secciones */}
      <nav aria-label="Secciones" className={`flex-1 overflow-y-auto pb-3 ${colapsada ? "px-2" : "px-3"}`}>
        {grupos.map((g, gi) => (
          <div key={g.titulo || gi} className={gi > 0 ? "mt-4" : ""}>
            {g.titulo &&
              (colapsada ? (
                <div className="mx-2 mb-2 border-t border-[#2A2F36]" aria-hidden="true" />
              ) : (
                <div className="px-2.5 mb-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#6E7680]">{g.titulo}</div>
              ))}
            <ul className="space-y-0.5">
              {g.items.map((m) => {
                const Icono = m.icono;
                const badge = m.id === "preventa" && pendientes > 0 ? pendientes : null;
                return (
                  <li key={m.id}>
                    <NavLink to={m.to} end={m.end} onClick={onNavegar} className={claseItem} title={colapsada ? m.label : undefined}>
                      <Icono className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                      {colapsada ? <span className="sr-only">{m.label}</span> : <span className="flex-1 truncate">{m.label}</span>}
                      {badge && (
                        <span
                          className={`text-[10px] font-mono font-semibold bg-[#F97316] text-[#16191D] px-1.5 ${
                            colapsada ? "absolute top-0.5 right-0.5 px-1" : ""
                          }`}
                          title={`${badge} pedido(s) sin enviar`}
                        >
                          {badge}
                        </span>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Usuario */}
      <div className={`border-t border-[#2A2F36] py-2 space-y-0.5 ${colapsada ? "px-2" : "px-3"}`}>
        {user?.distribuidoraSlug && (
          <a
            href={`/t/${user.distribuidoraSlug}`}
            target="_blank"
            rel="noopener noreferrer"
            title="Ver el portal de pedidos de los comercios"
            className={`flex items-center gap-3 h-8 rounded-[3px] text-[13px] text-[#B5BBC3] hover:text-white hover:bg-[#20242A] ${colapsada ? "justify-center" : "px-2.5"}`}
          >
            <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
            {colapsada ? <span className="sr-only">Portal de comercios</span> : "Portal de comercios"}
          </a>
        )}
        {user?.role === "SUPERADMIN" && (
          <button
            type="button"
            onClick={onVolverSuperAdmin}
            className={`w-full flex items-center gap-3 h-8 rounded-[3px] text-[13px] text-[#FDBA74] hover:bg-[#20242A] cursor-pointer ${colapsada ? "justify-center" : "px-2.5"}`}
          >
            <ArrowLeftRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            {colapsada ? <span className="sr-only">Volver a SuperAdmin</span> : "Volver a SuperAdmin"}
          </button>
        )}
        <div className={`flex items-center gap-2.5 pt-1.5 ${colapsada ? "flex-col" : "px-1"}`}>
          <span
            className="w-8 h-8 shrink-0 rounded-[3px] bg-[#2A2F36] text-white text-xs font-semibold flex items-center justify-center"
            aria-hidden="true"
          >
            {(user?.fullName || "?")
              .split(" ")
              .map((p) => p[0])
              .slice(0, 2)
              .join("")
              .toUpperCase()}
          </span>
          {!colapsada && (
            <div className="flex-1 min-w-0">
              <div className="text-[13px] text-white truncate">{user?.fullName}</div>
              <div className="text-[11px] text-[#8A919B]">{ROL_LABEL[user?.role] || user?.role}</div>
            </div>
          )}
          <button
            type="button"
            onClick={onSalir}
            title="Cerrar sesión"
            className="p-1.5 rounded-[3px] text-[#B5BBC3] hover:text-white hover:bg-[#20242A] cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span className="sr-only">Cerrar sesión</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function InternalLayout() {
  const { user, logout, impersonateDistribuidora } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [cajon, setCajon] = useState(false);
  const [colapsada, setColapsada] = useState(leerColapsada);
  const [buscador, setBuscador] = useState(false);
  const enLinea = useEnLinea();
  const toast = useToast();

  // Pedidos tomados sin conexión: se envían solos y se avisa cuando entran
  const alEnviar = useCallback(
    (enviados) => {
      const numeros = enviados.map((e) => e.numeroPedido).join(", ");
      toast.success(
        enviados.length === 1
          ? `El pedido sin conexión de ${enviados[0].comercio} ya se cargó (${numeros}).`
          : `${enviados.length} pedidos tomados sin conexión ya se cargaron: ${numeros}.`,
        8000,
      );
    },
    [toast],
  );
  const bandeja = useBandejaPedidos(user, { onEnviados: alEnviar });
  // En modo soporte la distribuidora elegida no está en el usuario: la guarda impersonateDistribuidora
  const enSoporte = Boolean(localStorage.getItem("superadmin_target_dist_id"));
  const avisos = useAvisos(Boolean(user?.distribuidoraId || user?.role !== "SUPERADMIN" || enSoporte));
  const [panelAvisos, setPanelAvisos] = useState(false);
  const [guia, setGuia] = useState(false);
  const esSuperAdminSinTenant = user?.role === "SUPERADMIN" && !user?.distribuidoraId;

  const grupos = GRUPOS.map((g) => ({ ...g, items: g.items.filter((m) => puedeVerSeccion(user, m.id)) })).filter(
    (g) => g.items.length > 0,
  );
  const secciones = grupos.flatMap((g) => g.items.map((m) => ({ ...m, grupo: g.titulo })));
  const puedeVender = puedeVer(user?.role, "preventa");
  const actual = secciones.find((s) => (s.end ? location.pathname === s.to : location.pathname.startsWith(s.to)));

  const acciones = [
    puedeVender && { id: "nuevo-pedido", label: "Nuevo pedido", to: "/app/preventa", icono: Plus, atajo: "F2" },
    puedeVerSeccion(user, "cuentas-corrientes") && { id: "cobro", label: "Registrar un cobro", to: "/app/cuentas-corrientes", icono: Wallet },
    puedeVerSeccion(user, "catalogo") && { id: "importar", label: "Actualizar precios con Excel", to: "/app/catalogo", icono: Package },
    puedeVerSeccion(user, "camiones") && { id: "cerrar-camion", label: "Cerrar un camión", to: "/app/camiones", icono: Truck },
    puedeVerSeccion(user, "caja") && { id: "gasto", label: "Cargar un gasto", to: "/app/caja?p=gastos", icono: Vault },
    puedeVerSeccion(user, "caja") && { id: "cerrar-caja", label: "Cerrar la caja", to: "/app/caja", icono: Vault },
    puedeVerSeccion(user, "comisiones") && { id: "comisiones", label: "Liquidar comisiones", to: "/app/comisiones", icono: HandCoins },
    puedeVerSeccion(user, "rentabilidad") && { id: "rentabilidad", label: "Ver cuánto se ganó este mes", to: "/app/rentabilidad", icono: TrendingUp },
    puedeVerSeccion(user, "deposito") && { id: "vencimientos", label: "Ver qué está por vencer", to: "/app/deposito", icono: CalendarClock },
    puedeVerSeccion(user, "deposito") && { id: "conteo", label: "Contar inventario", to: "/app/deposito?p=conteo", icono: CalendarClock },
    puedeVerSeccion(user, "deposito") && { id: "envases", label: "Envases que deben los comercios", to: "/app/deposito?p=envases", icono: CalendarClock },
    puedeVerSeccion(user, "precios") && { id: "aumento", label: "Aumentar precios", to: "/app/precios?p=aumentos", icono: BadgePercent },
    puedeVerSeccion(user, "precios") && { id: "promo", label: "Nueva promoción", to: "/app/precios", icono: BadgePercent },
    puedeVerSeccion(user, "banco") && { id: "extracto", label: "Conciliar el extracto del banco", to: "/app/banco", icono: Landmark },
    puedeVerSeccion(user, "cheques") && { id: "depositar", label: "Cheques para depositar", to: "/app/cheques", icono: Banknote },
    puedeVerSeccion(user, "facturacion") && { id: "facturar", label: "Facturar pedidos entregados", to: "/app/facturacion?p=pendientes", icono: Receipt },
    puedeVerSeccion(user, "compras") && { id: "nueva-compra", label: "Cargar una compra", to: "/app/compras/nueva", icono: PackagePlus },
    puedeVerSeccion(user, "proveedores") && { id: "lista-prov", label: "Actualizar lista de un proveedor", to: "/app/proveedores", icono: Factory },
  ].filter(Boolean);

  const cambiarColapsada = () => {
    setColapsada((v) => {
      try {
        localStorage.setItem(CLAVE_COLAPSADA, v ? "0" : "1");
      } catch {
        /* sin almacenamiento: solo por esta vez */
      }
      return !v;
    });
  };

  // Atajos: F2 nuevo pedido, Ctrl/⌘+K buscador
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "F2" && puedeVender && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        navigate("/app/preventa");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setBuscador((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, puedeVender]);

  // Cajón del celular: se cierra con Escape
  useEffect(() => {
    if (!cajon) return undefined;
    const onKey = (e) => e.key === "Escape" && setCajon(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cajon]);

  const salir = () => {
    logout();
    navigate("/login");
  };
  const volverSuperAdmin = () => {
    impersonateDistribuidora(null);
    navigate("/superadmin");
  };

  const props = {
    grupos,
    puedeVender,
    pendientes: bandeja.pendientes.length + bandeja.conError.length,
    user,
    onBuscar: () => {
      setCajon(false);
      setBuscador(true);
    },
    onSalir: salir,
    onVolverSuperAdmin: volverSuperAdmin,
    avisos: { total: avisos.avisos.length, pendientes: avisos.pendientes },
    onAvisos: () => {
      setCajon(false);
      setPanelAvisos(true);
    },
    onGuia: actual && GUIAS[actual.id] ? () => {
      setCajon(false);
      setGuia(true);
    } : null,
  };

  return (
    <div className="tema-df min-h-screen lg:flex">
      {/* Barra lateral (escritorio) */}
      <aside
        className={`hidden lg:block print:hidden shrink-0 bg-[#16191D] sticky top-0 h-screen transition-[width] duration-150 ${
          colapsada ? "w-[60px]" : "w-[236px]"
        }`}
      >
        <ContenidoBarra {...props} colapsada={colapsada} onNavegar={undefined} />
        <button
          type="button"
          onClick={cambiarColapsada}
          title={colapsada ? "Expandir menú" : "Achicar menú"}
          className="absolute top-[18px] -right-3 w-6 h-6 rounded-full bg-white border border-slate-300 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center cursor-pointer"
        >
          {colapsada ? <ChevronsRight className="w-3.5 h-3.5" /> : <ChevronsLeft className="w-3.5 h-3.5" />}
          <span className="sr-only">{colapsada ? "Expandir menú" : "Achicar menú"}</span>
        </button>
      </aside>

      {/* Barra superior (celular y tablet) */}
      <header className="lg:hidden print:hidden sticky top-0 z-30 bg-[#16191D] text-white flex items-center gap-2 h-12 px-2">
        <button
          type="button"
          onClick={() => setCajon(true)}
          className="p-2 rounded hover:bg-[#22262B] cursor-pointer"
          aria-label="Abrir menú"
          aria-expanded={cajon}
        >
          <Menu className="w-5 h-5" />
        </button>
        <span className="font-['Archivo_Narrow'] uppercase tracking-[0.06em] text-[14px] font-bold truncate flex-1">
          {actual?.label || "Gestor Mayorista"}
        </span>
        {props.onGuia && (
          <button type="button" onClick={props.onGuia} className="p-2 rounded hover:bg-[#22262B] cursor-pointer" aria-label="Paso a paso de esta pantalla">
            <ListChecks className="w-5 h-5" />
          </button>
        )}
        <button type="button" onClick={() => setBuscador(true)} className="p-2 rounded hover:bg-[#22262B] cursor-pointer" aria-label="Buscar">
          <Search className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => setPanelAvisos(true)}
          className="relative p-2 rounded hover:bg-[#22262B] cursor-pointer"
          aria-label={avisos.avisos.length ? `Avisos del día: ${avisos.avisos.length}` : "Avisos del día"}
        >
          <Bell className="w-5 h-5" />
          {avisos.avisos.length > 0 && (
            <span
              className={`absolute top-0.5 right-0.5 cifra text-[10px] font-bold min-w-4 h-4 px-0.5 rounded-full flex items-center justify-center ${
                avisos.pendientes > 0 ? "bg-[#F97316] text-[#16191D]" : "bg-[#4A515B] text-white"
              }`}
              aria-hidden="true"
            >
              {avisos.avisos.length}
            </span>
          )}
        </button>
        {puedeVender && (
          <NavLink to="/app/preventa" className="h-8 px-2.5 rounded-[3px] bg-[#F97316] text-[#16191D] font-semibold text-[13px] flex items-center gap-1">
            <Plus className="w-4 h-4" aria-hidden="true" /> Pedido
          </NavLink>
        )}
      </header>

      {/* Cajón (celular) */}
      {cajon && (
        <div className="lg:hidden fixed inset-0 z-40 print:hidden" role="dialog" aria-modal="true" aria-label="Menú">
          <div className="absolute inset-0 bg-black/50" onClick={() => setCajon(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] bg-[#16191D] shadow-2xl">
            <button
              type="button"
              onClick={() => setCajon(false)}
              className="absolute top-3 right-2 p-2 text-[#B5BBC3] hover:text-white cursor-pointer"
              aria-label="Cerrar menú"
            >
              <X className="w-5 h-5" />
            </button>
            <ContenidoBarra {...props} colapsada={false} onNavegar={() => setCajon(false)} />
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col min-h-screen lg:min-h-0">
        <main key={location.pathname} className="flex-1 w-full max-w-[1600px] mx-auto p-3 sm:p-4 lg:p-6">
          {!esSuperAdminSinTenant && <AvisoSuscripcion esAdmin={["ADMIN", "SUPERADMIN"].includes(user?.role)} />}
          <Outlet context={{ bandeja, avisos }} />
        </main>

        <footer className="print:hidden border-t border-slate-300 bg-[#E4E4E0] text-slate-600 font-mono text-[11px] flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-1.5 lg:sticky lg:bottom-0">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`w-2 h-2 rounded-full ${enLinea ? "bg-green-600" : "bg-red-600"}`} />
            {enLinea ? "En línea" : "Sin conexión: los pedidos se guardan y se envían solos"}
          </span>
          {bandeja.pendientes.length > 0 && (
            <span className="text-amber-800">
              ⇡ {bandeja.pendientes.length} pedido{bandeja.pendientes.length === 1 ? "" : "s"} sin enviar
            </span>
          )}
          {bandeja.conError.length > 0 && <span className="text-red-700">{bandeja.conError.length} con error para revisar</span>}
          <span className="ml-auto hidden sm:inline">
            {puedeVender && "F2 nuevo pedido · "}
            {esMac ? "⌘K" : "Ctrl+K"} buscar
          </span>
        </footer>
      </div>

      {(!esSuperAdminSinTenant || enSoporte) && esAdmin(user?.role) && tieneIA(user) && <AsistenteChat />}
      {guia && props.onGuia && <GuiaPasos seccion={actual} secciones={secciones} onCerrar={() => setGuia(false)} />}
      {panelAvisos && <PanelAvisos avisos={avisos.avisos} onCerrar={() => setPanelAvisos(false)} onRecargar={avisos.recargar} />}
      {buscador && <BuscadorRapido onCerrar={() => setBuscador(false)} secciones={secciones} acciones={acciones} />}
    </div>
  );
}
