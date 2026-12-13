import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  Plus,
  ExternalLink,
  LogOut,
  ShieldCheck,
  Power,
  Globe,
  Users,
  ShoppingBag,
  Wrench,
  X,
  Loader2,
} from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { useAuth } from "../../context/AuthContext";

const INITIAL_FORM = {
  razon_social: "",
  nombre_fantasia: "",
  cuit: "",
  slug: "",
  plan_type: "FULL",
  has_web_portal: true,
  has_ai_addon: false,
  max_preventistas: 3,
  primary_color: "#1E3A8A",
  secondary_color: "#0F172A",
  accent_color: "#F59E0B",
  whatsapp_pedidos: "",
  admin_name: "",
  admin_email: "",
  admin_password: "",
};

export default function SuperAdminDashboard() {
  const { user, logout, impersonateDistribuidora } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [distribuidoras, setDistribuidoras] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState("");

  const fetchDistribuidoras = () =>
    api
      .get("/superadmin/distribuidoras")
      .then(({ data }) => setDistribuidoras(data.data || []))
      .catch((err) => toast.fromError(err, "No se pudieron cargar las distribuidoras"))
      .finally(() => setLoading(false));

  useEffect(() => {
    impersonateDistribuidora(null);
    fetchDistribuidoras();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNameChange = (value) => {
    const generatedSlug = value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    setForm((prev) => ({
      ...prev,
      nombre_fantasia: value,
      slug: generatedSlug,
    }));
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback("");

    try {
      await api.post("/superadmin/distribuidoras", {
        ...form,
        has_web_portal: form.plan_type === "FULL" ? true : form.has_web_portal,
      });
      setShowModal(false);
      setForm(INITIAL_FORM);
      fetchDistribuidoras();
    } catch (err) {
      const apiErrors = err.response?.data?.errors;
      if (Array.isArray(apiErrors)) {
        setFeedback(
          apiErrors.map((x) => `${x.field}: ${x.message}`).join(" | "),
        );
      } else {
        setFeedback(
          err.response?.data?.message || "Error al crear distribuidora",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const toggleStatus = async (dist) => {
    try {
      await api.patch(`/superadmin/distribuidoras/${dist.id}`, {
        is_active: !dist.is_active,
      });
      fetchDistribuidoras();
    } catch (err) {
      toast.fromError(err, "No se pudo cambiar el estado");
    }
  };

  const toggleWebPortal = async (dist) => {
    try {
      const nextPortal = !dist.has_web_portal;
      await api.patch(`/superadmin/distribuidoras/${dist.id}`, {
        has_web_portal: nextPortal,
        plan_type: nextPortal ? "FULL" : "CORE",
      });
      fetchDistribuidoras();
    } catch (err) {
      toast.fromError(err, "Error al cambiar plan");
    }
  };

  const handleEntrarASoporte = (distId) => {
    impersonateDistribuidora(distId);
    navigate("/app/catalogo");
  };

  const totalPreventistas = distribuidoras.reduce(
    (acc, d) => acc + Number(d.preventistas_activos || 0),
    0,
  );
  const totalPedidos = distribuidoras.reduce(
    (acc, d) => acc + Number(d.total_pedidos || 0),
    0,
  );

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="bg-slate-950 text-white px-4 sm:px-6 py-4 flex items-center justify-between border-b border-slate-800 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="truncate">
            <p className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
              MB Software • Control Central
            </p>
            <h1 className="font-extrabold text-base sm:text-lg leading-tight truncate">
              Consola SuperAdmin
            </h1>
            <p className="text-xs text-slate-400 truncate">
              Operador: {user?.fullName}
            </p>
          </div>
        </div>

        <button
          onClick={() => {
            logout();
            navigate("/login");
          }}
          className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-rose-950 text-slate-200 hover:text-rose-300 border border-slate-800 text-xs font-semibold transition cursor-pointer shrink-0"
        >
          <LogOut className="w-4 h-4" />
          <span>Salir</span>
        </button>
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
            <div className="p-3 rounded-xl bg-slate-900 text-amber-400 shrink-0">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Distribuidoras activas
              </p>
              <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                {distribuidoras.filter((d) => d.is_active).length} /{" "}
                {distribuidoras.length}
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
            <div className="p-3 rounded-xl bg-slate-900 text-amber-400 shrink-0">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Preventistas en calle
              </p>
              <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                {totalPreventistas}
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 flex items-center gap-4">
            <div className="p-3 rounded-xl bg-slate-900 text-amber-400 shrink-0">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Pedidos procesados
              </p>
              <p className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                {totalPedidos}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-extrabold text-slate-900">
              Distribuidoras
            </h2>
            <p className="text-xs text-slate-500">
              Administrá cuentas, planes, cupos y accesos de soporte.
            </p>
          </div>
          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-sm shadow-sm transition cursor-pointer"
          >
            <Plus className="w-5 h-5" />
            Nueva Distribuidora
          </button>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-900 border-b border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  <th className="py-3.5 px-4">Distribuidora</th>
                  <th className="py-3.5 px-4">Plan / Canal Web</th>
                  <th className="py-3.5 px-4">Preventistas</th>
                  <th className="py-3.5 px-4 text-center">Pedidos</th>
                  <th className="py-3.5 px-4">Estado Abono</th>
                  <th className="py-3.5 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan="6" className="py-12 text-center">
                      <div className="inline-flex flex-col items-center gap-2.5 text-slate-500">
                        <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
                        <span className="text-xs font-medium">
                          Cargando distribuidoras...
                        </span>
                      </div>
                    </td>
                  </tr>
                ) : distribuidoras.length === 0 ? (
                  <tr>
                    <td
                      colSpan="6"
                      className="py-12 px-4 text-center text-slate-400"
                    >
                      Aún no hay distribuidoras creadas. Hacé clic en{" "}
                      <span className="font-semibold text-slate-700">
                        "Nueva Distribuidora"
                      </span>{" "}
                      para comenzar.
                    </td>
                  </tr>
                ) : (
                  distribuidoras.map((dist) => (
                    <tr
                      key={dist.id}
                      className="hover:bg-slate-50/90 transition-colors align-middle"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 leading-snug">
                          {dist.nombre_fantasia}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>CUIT: {dist.cuit}</span>
                          <span className="text-slate-300">•</span>
                          <span className="font-mono text-[11px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                            /t/{dist.slug}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <button
                          onClick={() => toggleWebPortal(dist)}
                          title="Clic para alternar Plan Core / Plan Full"
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
                            dist.has_web_portal
                              ? "bg-amber-100 text-amber-900 hover:bg-amber-200/80"
                              : "bg-slate-100 text-slate-700 hover:bg-slate-200/80"
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5" />
                          {dist.has_web_portal
                            ? "PLAN FULL (Con Web)"
                            : "PLAN CORE (Interno)"}
                        </button>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-bold text-slate-800 tabular-nums">
                          {dist.preventistas_activos}
                        </span>
                        <span className="text-slate-400 tabular-nums">
                          {" "}
                          / {dist.max_preventistas}
                        </span>
                        <span className="text-xs text-slate-500 ml-1">
                          cupos
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-md bg-slate-100 font-bold text-slate-800 tabular-nums">
                          {dist.total_pedidos}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                            dist.is_active
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-rose-100 text-rose-700"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              dist.is_active ? "bg-emerald-600" : "bg-rose-600"
                            }`}
                          />
                          {dist.is_active ? "ACTIVA" : "SUSPENDIDA"}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleEntrarASoporte(dist.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold text-xs transition cursor-pointer"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            Gestionar
                          </button>

                          {Boolean(dist.has_web_portal) && (
                            <a
                              href={`/t/${dist.slug}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs transition"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Tienda
                            </a>
                          )}

                          <button
                            onClick={() => toggleStatus(dist)}
                            title={
                              dist.is_active
                                ? "Suspender cuenta"
                                : "Reactivar cuenta"
                            }
                            className={`inline-flex items-center p-1.5 rounded-lg transition cursor-pointer ${
                              dist.is_active
                                ? "text-rose-600 hover:bg-rose-50"
                                : "text-emerald-600 hover:bg-emerald-50"
                            }`}
                          >
                            <Power className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* Modal Alta Rápida de Distribuidora */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-950/75 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-800 overflow-hidden my-8">
            <div className="bg-slate-900 px-6 py-4 flex items-center justify-between border-b border-slate-800">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-amber-400">
                  Onboarding Multi-Tenant
                </p>
                <h3 className="text-base font-extrabold text-white">
                  Alta rápida de distribuidora
                </h3>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6">
              {feedback && (
                <div className="mb-4 p-3 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold border border-rose-200">
                  {feedback}
                </div>
              )}

              <form onSubmit={handleCreate} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nombre Fantasía *
                    </label>
                    <input
                      required
                      value={form.nombre_fantasia}
                      onChange={(e) => handleNameChange(e.target.value)}
                      placeholder="Ej: Distribuidora El Litoral"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Slug URL (/t/slug) *
                    </label>
                    <input
                      required
                      value={form.slug}
                      onChange={(e) =>
                        setForm({ ...form, slug: e.target.value })
                      }
                      placeholder="distribuidora-el-litoral"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Razón Social *
                    </label>
                    <input
                      required
                      value={form.razon_social}
                      onChange={(e) =>
                        setForm({ ...form, razon_social: e.target.value })
                      }
                      placeholder="El Litoral SRL"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      CUIT *
                    </label>
                    <input
                      required
                      value={form.cuit}
                      onChange={(e) =>
                        setForm({ ...form, cuit: e.target.value })
                      }
                      placeholder="30-71234567-9"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Plan Contratado
                    </label>
                    <select
                      value={form.plan_type}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          plan_type: e.target.value,
                          has_web_portal: e.target.value === "FULL",
                        })
                      }
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    >
                      <option value="CORE">
                        Plan Core (Solo Operación Interna)
                      </option>
                      <option value="FULL">
                        Plan Full (Operación + Portal Web Público)
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Cupo Preventistas Incluidos
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={form.max_preventistas}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          max_preventistas: Number(e.target.value),
                        })
                      }
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                {/* Modo Camaleón */}
                <div className="pt-3 border-t border-slate-100">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Identidad visual del portal cliente
                  </p>
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Color Primario
                      </label>
                      <input
                        type="color"
                        value={form.primary_color}
                        onChange={(e) =>
                          setForm({ ...form, primary_color: e.target.value })
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 cursor-pointer"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Color Secundario
                      </label>
                      <input
                        type="color"
                        value={form.secondary_color}
                        onChange={(e) =>
                          setForm({ ...form, secondary_color: e.target.value })
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 cursor-pointer"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Color Acento
                      </label>
                      <input
                        type="color"
                        value={form.accent_color}
                        onChange={(e) =>
                          setForm({ ...form, accent_color: e.target.value })
                        }
                        className="w-full h-10 rounded-xl border border-slate-200 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Usuario Administrador Inicial */}
                <div className="pt-3 border-t border-slate-100">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Usuario Administrador del Cliente
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      placeholder="Nombre del Dueño"
                      value={form.admin_name}
                      onChange={(e) =>
                        setForm({ ...form, admin_name: e.target.value })
                      }
                      className="px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                    <input
                      required
                      type="email"
                      placeholder="Email de acceso"
                      value={form.admin_email}
                      onChange={(e) =>
                        setForm({ ...form, admin_email: e.target.value })
                      }
                      className="px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                    <input
                      required
                      placeholder="Clave inicial (mín 6)"
                      value={form.admin_password}
                      onChange={(e) =>
                        setForm({ ...form, admin_password: e.target.value })
                      }
                      className="px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer transition"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-sm font-extrabold cursor-pointer transition disabled:opacity-50 shadow-xs"
                  >
                    {submitting ? "Creando..." : "Crear Distribuidora"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
