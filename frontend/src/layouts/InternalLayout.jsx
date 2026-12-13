import { useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  ExternalLink,
  LogOut,
  Menu,
  X,
  ArrowLeftRight,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { puedeVer, puedeVerSeccion } from "../utils/roles";
import { useToast } from "../components/ToastProvider";
import { useBandejaPedidos } from "../hooks/useBandejaPedidos";
import { MarcaLogo } from "../components/Marca";

const MODULOS = [
  { id: "tablero", to: "/app", label: "Tablero", end: true },
  { id: "preventa", to: "/app/preventa", label: "Preventa" },
  { id: "pedidos", to: "/app/pedidos", label: "Pedidos" },
  { id: "hoja-ruta", to: "/app/hoja-ruta", label: "Reparto" },
  { id: "camiones", to: "/app/camiones", label: "Camiones" },
  { id: "catalogo", to: "/app/catalogo", label: "Artículos" },
  { id: "cuentas-corrientes", to: "/app/cuentas-corrientes", label: "Cuentas" },
  { id: "inteligencia", to: "/app/inteligencia", label: "Inteligencia" },
  { id: "usuarios", to: "/app/usuarios", label: "Equipo" },
  { id: "configuracion", to: "/app/configuracion", label: "Configuración" },
];

const ROL_LABEL = {
  SUPERADMIN: "Soporte",
  ADMIN: "Administración",
  DEPOSITO: "Depósito",
  PREVENTISTA: "Preventa",
  REPARTIDOR: "Reparto",
};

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

export default function InternalLayout() {
  const { user, logout, impersonateDistribuidora } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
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

  const modulos = MODULOS.filter((m) => puedeVerSeccion(user, m.id));
  const puedeVender = puedeVer(user?.role, "preventa");

  // Atajo real: F2 abre la toma de pedido (como en los sistemas de mostrador)
  useEffect(() => {
    if (!puedeVender) return undefined;
    const onKey = (e) => {
      if (e.key === "F2" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        navigate("/app/preventa");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, puedeVender]);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const handleVolverSuperAdmin = () => {
    impersonateDistribuidora(null);
    navigate("/superadmin");
  };

  const claseModulo = ({ isActive }) =>
    `font-['Archivo_Narrow'] uppercase tracking-[0.04em] 2xl:tracking-[0.06em] text-[13px] font-semibold px-2.5 2xl:px-3 transition ${
      isActive
        ? "text-white bg-[#2A2F36] shadow-[inset_0_-2px_0_#F97316]"
        : "text-[#C7CCD3] hover:text-white hover:bg-[#22262B]"
    }`;

  return (
    <div className="tema-df min-h-screen flex flex-col">
      <header className="bg-[#16191D] text-[#E5E7EB] sticky top-0 z-30 print:hidden">
        <div className="flex items-stretch gap-3 px-3 sm:px-4 min-h-11">
          <MarcaLogo className="self-center" />

          <nav aria-label="Módulos" className="hidden xl:flex items-stretch gap-0.5 flex-1 min-w-0">
            {modulos.map((m) => (
              <NavLink key={m.to} to={m.to} end={m.end} className={(s) => `${claseModulo(s)} flex items-center`}>
                {m.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex-1 xl:hidden" />

          <div className="hidden md:flex items-center gap-3 text-xs text-[#C7CCD3] min-w-0">
            <span className="hidden md:block xl:hidden 2xl:block truncate max-w-56" title={user?.distribuidoraNombre}>
              {user?.distribuidoraNombre || "Modo soporte"}
            </span>
            {user?.distribuidoraSlug && (
              <a
                href={`/t/${user.distribuidoraSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-white"
              >
                Portal <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
            {user?.role === "SUPERADMIN" && (
              <button
                onClick={handleVolverSuperAdmin}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#3A4048] hover:bg-[#22262B] text-white cursor-pointer"
              >
                <ArrowLeftRight className="w-3 h-3" aria-hidden="true" /> SuperAdmin
              </button>
            )}
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[#22262B] hover:text-white cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> Salir
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="xl:hidden self-center p-2 -mr-1 rounded text-white hover:bg-[#22262B] cursor-pointer"
            aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {menuOpen && (
          <div className="xl:hidden border-t border-[#2A2F36] pb-2">
            <nav aria-label="Módulos" className="flex flex-col">
              {modulos.map((m) => (
                <NavLink
                  key={m.to}
                  to={m.to}
                  end={m.end}
                  onClick={() => setMenuOpen(false)}
                  className={(s) => `${claseModulo(s)} py-3 px-4`}
                >
                  {m.label}
                </NavLink>
              ))}
            </nav>
            <div className="md:hidden flex flex-wrap gap-2 px-4 pt-2 text-xs text-[#C7CCD3]">
              <span className="w-full truncate">{user?.distribuidoraNombre}</span>
              {user?.distribuidoraSlug && (
                <a href={`/t/${user.distribuidoraSlug}`} target="_blank" rel="noopener noreferrer" className="px-2 py-2 rounded border border-[#3A4048]">
                  Ver portal
                </a>
              )}
              {user?.role === "SUPERADMIN" && (
                <button onClick={handleVolverSuperAdmin} className="px-2 py-2 rounded border border-[#3A4048] text-white cursor-pointer">
                  Volver a SuperAdmin
                </button>
              )}
              <button onClick={handleLogout} className="px-2 py-2 rounded border border-[#3A4048] cursor-pointer">
                Cerrar sesión
              </button>
            </div>
          </div>
        )}
      </header>

      <main key={location.pathname} className="flex-1 w-full max-w-[1600px] mx-auto p-3 sm:p-4 lg:p-5">
        <Outlet context={{ bandeja }} />
      </main>

      <footer className="print:hidden bg-[#16191D] text-[#C7CCD3] font-mono text-xs flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-1.5">
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`w-2 h-2 rounded-full ${enLinea ? "bg-[#4ADE80]" : "bg-[#F87171]"}`}
          />
          {enLinea ? "En línea" : "Sin conexión"}
        </span>
        <span className="truncate">
          {user?.fullName} · {ROL_LABEL[user?.role] || user?.role}
        </span>
        {bandeja.pendientes.length > 0 && (
          <span className="text-[#FDBA74]">
            ⇡ {bandeja.pendientes.length} pedido{bandeja.pendientes.length === 1 ? "" : "s"} sin enviar
          </span>
        )}
        {bandeja.conError.length > 0 && (
          <span className="text-[#FCA5A5]">
            {bandeja.conError.length} con error para revisar
          </span>
        )}
        {puedeVender && <span className="ml-auto hidden sm:inline">F2 Nuevo pedido</span>}
      </footer>
    </div>
  );
}
