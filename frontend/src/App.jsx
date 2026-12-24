import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ToastProvider } from "./components/ToastProvider";
import { puedeVerSeccion, rutaInicial } from "./utils/roles";

// Layouts
import InternalLayout from "./layouts/InternalLayout";
import PublicB2BLayout from "./layouts/PublicB2BLayout";

// Páginas Públicas
import LandingPage from "./pages/public/LandingPage";
import PortalTiendaPage from "./pages/portal/PortalTiendaPage";

// Páginas Internas & SuperAdmin
import Login from "./pages/auth/LoginPage";
const ContrasenaPage = lazy(() => import("./pages/auth/ContrasenaPage"));
const LegalPage = lazy(() => import("./pages/public/LegalPage"));
const SuperAdminDashboard = lazy(
  () => import("./pages/superadmin/SuperAdminDashboard"),
);
const DashboardPage = lazy(() => import("./pages/internal/DashboardPage"));
import PreventaPage from "./pages/internal/PreventaPage";
const PedidosDepositoPage = lazy(
  () => import("./pages/internal/PedidosDepositoPage"),
);
import HojaRutaPage from "./pages/internal/HojaRutaPage";
import { Cargando } from "./components/ui";
const CamionesPage = lazy(() => import("./pages/internal/CamionesPage"));
const InteligenciaPage = lazy(
  () => import("./pages/internal/InteligenciaPage"),
);
const ComprasPage = lazy(() => import("./pages/internal/ComprasPage"));
const NuevaCompraPage = lazy(() =>
  import("./pages/internal/ComprasPage").then((m) => ({
    default: m.NuevaCompraPage,
  })),
);
const ProveedoresPage = lazy(() => import("./pages/internal/ProveedoresPage"));
const FacturacionPage = lazy(() => import("./pages/internal/FacturacionPage"));
const ChequesPage = lazy(() => import("./pages/internal/ChequesPage"));
const ComisionesPage = lazy(() => import("./pages/internal/ComisionesPage"));
const PresupuestosPage = lazy(() => import("./pages/internal/PresupuestosPage"));
const PapeleraPage = lazy(() => import("./pages/internal/PapeleraPage"));
const AuditoriaPage = lazy(() => import("./pages/internal/AuditoriaPage"));
const SuscripcionPage = lazy(() => import("./pages/internal/SuscripcionPage"));
const PreciosPage = lazy(() => import("./pages/internal/PreciosPage"));
const DepositoPage = lazy(() => import("./pages/internal/DepositoPage"));
const CajaPage = lazy(() => import("./pages/internal/FinanzasPage"));
const RentabilidadPage = lazy(() =>
  import("./pages/internal/FinanzasPage").then((m) => ({
    default: m.RentabilidadPage,
  })),
);
const ConciliacionPage = lazy(
  () => import("./pages/internal/ConciliacionPage"),
);
const ComerciosPage = lazy(() => import("./pages/internal/ComerciosPage"));
const CatalogoPage = lazy(() => import("./pages/internal/CatalogoPage"));
const CuentasCorrientesPage = lazy(
  () => import("./pages/internal/CuentasCorrientesPage"),
);
const UsuariosPage = lazy(() => import("./pages/internal/UsuariosPage"));
const ConfiguracionPage = lazy(
  () => import("./pages/internal/ConfiguracionPage"),
);

function RequireSuperAdmin({ children }) {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.role !== "SUPERADMIN") return <Navigate to="/app" replace />;
  return children;
}

function RequireStaff({ children }) {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return children;
}

/** La raíz: quien ya inició sesión va a su panel; el resto ve la página del producto. */
function Inicio() {
  const { user, isAuthenticated } = useAuth();
  if (isAuthenticated) {
    return (
      <Navigate
        to={
          user?.role === "SUPERADMIN" ? "/superadmin" : rutaInicial(user?.role)
        }
        replace
      />
    );
  }
  return <LandingPage />;
}

/** Evita que un rol entre por URL a una sección que no le corresponde. */
function Seccion({ id, children }) {
  const { user } = useAuth();
  if (!puedeVerSeccion(user, id)) {
    return <Navigate to={rutaInicial(user?.role)} replace />;
  }
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
          {/* Las pantallas menos usadas se cargan al abrirlas; preventa y reparto vienen siempre (funcionan sin señal) */}
          <Suspense
            fallback={
              <Cargando className="p-6" />
            }
          >
            <Routes>
              {/* Página del producto: en la raíz (o el panel si ya hay sesión) y en /promo */}
              <Route path="/" element={<Inicio />} />
              <Route path="/promo" element={<LandingPage />} />

              {/* Portal Público B2B Multi-Tenant (Modo Camaleón) */}
              <Route path="/t/:slug" element={<PublicB2BLayout />}>
                <Route index element={<PortalTiendaPage />} />
              </Route>

              {/* Login Unificado */}
              <Route path="/login" element={<Login />} />
              <Route path="/olvide" element={<ContrasenaPage />} />
              <Route path="/restablecer" element={<ContrasenaPage conEnlace />} />
              <Route path="/terminos" element={<LegalPage tipo="terminos" />} />
              <Route path="/privacidad" element={<LegalPage tipo="privacidad" />} />

              {/* Consola Comercial SuperAdmin */}
              <Route
                path="/superadmin"
                element={
                  <RequireSuperAdmin>
                    <SuperAdminDashboard />
                  </RequireSuperAdmin>
                }
              />

              <Route
                path="/superadmin/auditoria"
                element={
                  <RequireSuperAdmin>
                    <AuditoriaPage central />
                  </RequireSuperAdmin>
                }
              />

              {/* Panel Operativo de la Distribuidora */}
              <Route
                path="/app"
                element={
                  <RequireStaff>
                    <InternalLayout />
                  </RequireStaff>
                }
              >
                <Route
                  index
                  element={
                    <Seccion id="tablero">
                      <DashboardPage />
                    </Seccion>
                  }
                />
                <Route
                  path="preventa"
                  element={
                    <Seccion id="preventa">
                      <PreventaPage />
                    </Seccion>
                  }
                />
                <Route
                  path="pedidos"
                  element={
                    <Seccion id="pedidos">
                      <PedidosDepositoPage />
                    </Seccion>
                  }
                />
                <Route
                  path="hoja-ruta"
                  element={
                    <Seccion id="hoja-ruta">
                      <HojaRutaPage />
                    </Seccion>
                  }
                />
                <Route
                  path="catalogo"
                  element={
                    <Seccion id="catalogo">
                      <CatalogoPage />
                    </Seccion>
                  }
                />
                <Route
                  path="suscripcion"
                  element={
                    <Seccion id="suscripcion">
                      <SuscripcionPage />
                    </Seccion>
                  }
                />
                <Route
                  path="comercios"
                  element={
                    <Seccion id="comercios">
                      <ComerciosPage />
                    </Seccion>
                  }
                />
                <Route
                  path="auditoria"
                  element={
                    <Seccion id="auditoria">
                      <AuditoriaPage />
                    </Seccion>
                  }
                />
                <Route
                  path="papelera"
                  element={
                    <Seccion id="papelera">
                      <PapeleraPage />
                    </Seccion>
                  }
                />
                <Route
                  path="presupuestos"
                  element={
                    <Seccion id="presupuestos">
                      <PresupuestosPage />
                    </Seccion>
                  }
                />
                <Route
                  path="comisiones"
                  element={
                    <Seccion id="comisiones">
                      <ComisionesPage />
                    </Seccion>
                  }
                />
                <Route
                  path="caja"
                  element={
                    <Seccion id="caja">
                      <CajaPage />
                    </Seccion>
                  }
                />
                <Route
                  path="rentabilidad"
                  element={
                    <Seccion id="rentabilidad">
                      <RentabilidadPage />
                    </Seccion>
                  }
                />
                <Route
                  path="deposito"
                  element={
                    <Seccion id="deposito">
                      <DepositoPage />
                    </Seccion>
                  }
                />
                <Route
                  path="precios"
                  element={
                    <Seccion id="precios">
                      <PreciosPage />
                    </Seccion>
                  }
                />
                <Route
                  path="cheques"
                  element={
                    <Seccion id="cheques">
                      <ChequesPage />
                    </Seccion>
                  }
                />
                <Route
                  path="banco"
                  element={
                    <Seccion id="banco">
                      <ConciliacionPage />
                    </Seccion>
                  }
                />
                <Route
                  path="facturacion"
                  element={
                    <Seccion id="facturacion">
                      <FacturacionPage />
                    </Seccion>
                  }
                />
                <Route
                  path="compras"
                  element={
                    <Seccion id="compras">
                      <ComprasPage />
                    </Seccion>
                  }
                />
                <Route
                  path="compras/nueva"
                  element={
                    <Seccion id="compras">
                      <NuevaCompraPage />
                    </Seccion>
                  }
                />
                <Route
                  path="proveedores"
                  element={
                    <Seccion id="proveedores">
                      <ProveedoresPage />
                    </Seccion>
                  }
                />
                <Route
                  path="inteligencia"
                  element={
                    <Seccion id="inteligencia">
                      <InteligenciaPage />
                    </Seccion>
                  }
                />
                <Route
                  path="camiones"
                  element={
                    <Seccion id="camiones">
                      <CamionesPage />
                    </Seccion>
                  }
                />
                <Route
                  path="cuentas-corrientes"
                  element={
                    <Seccion id="cuentas-corrientes">
                      <CuentasCorrientesPage />
                    </Seccion>
                  }
                />
                <Route
                  path="usuarios"
                  element={
                    <Seccion id="usuarios">
                      <UsuariosPage />
                    </Seccion>
                  }
                />
                <Route
                  path="configuracion"
                  element={
                    <Seccion id="configuracion">
                      <ConfiguracionPage />
                    </Seccion>
                  }
                />
              </Route>

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
