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
import SuperAdminDashboard from "./pages/superadmin/SuperAdminDashboard";
import DashboardPage from "./pages/internal/DashboardPage";
import PreventaPage from "./pages/internal/PreventaPage";
import PedidosDepositoPage from "./pages/internal/PedidosDepositoPage";
import HojaRutaPage from "./pages/internal/HojaRutaPage";
import CamionesPage from "./pages/internal/CamionesPage";
import InteligenciaPage from "./pages/internal/InteligenciaPage";
import ComprasPage, { NuevaCompraPage } from "./pages/internal/ComprasPage";
import ProveedoresPage from "./pages/internal/ProveedoresPage";
import FacturacionPage from "./pages/internal/FacturacionPage";
import ChequesPage from "./pages/internal/ChequesPage";
import ComisionesPage from "./pages/internal/ComisionesPage";
import PreciosPage from "./pages/internal/PreciosPage";
import DepositoPage from "./pages/internal/DepositoPage";
import CajaPage, { RentabilidadPage } from "./pages/internal/FinanzasPage";
import ConciliacionPage from "./pages/internal/ConciliacionPage";
import CatalogoPage from "./pages/internal/CatalogoPage";
import CuentasCorrientesPage from "./pages/internal/CuentasCorrientesPage";
import UsuariosPage from "./pages/internal/UsuariosPage";
import ConfiguracionPage from "./pages/internal/ConfiguracionPage";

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
    return <Navigate to={user?.role === "SUPERADMIN" ? "/superadmin" : rutaInicial(user?.role)} replace />;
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

            {/* Consola Comercial SuperAdmin */}
            <Route
              path="/superadmin"
              element={
                <RequireSuperAdmin>
                  <SuperAdminDashboard />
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
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
