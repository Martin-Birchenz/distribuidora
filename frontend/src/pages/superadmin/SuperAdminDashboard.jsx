import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Plus,
  ExternalLink,
  LogOut,
  Power,
  Wrench,
  X,
  Loader2,
  Sparkles,
} from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { useAuth } from "../../context/AuthContext";
import { MarcaLogo } from "../../components/Marca";
import { importe } from "../../utils/formato";
import { Dialogo } from "../../components/ui";
import { btn } from "../../utils/estilos";
import Suscripciones from "./Suscripciones";

/** Datos de demostración: llena una distribuidora vacía para mostrarla, y los borra después. */
function DatosDemo({ dist, onCerrar, onCambio }) {
  const toast = useToast();
  const [e, setE] = useState(null);
  const [confirmacion, setConfirmacion] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const leer = () =>
    api
      .get(`/superadmin/distribuidoras/${dist.id}/demo`)
      .then(({ data }) => setE(data.data))
      .catch((err) => setE({ error: err?.response?.data?.message || "No se pudo leer el estado" }));
  useEffect(() => {
    leer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dist.id]);
  useEffect(() => {
    if (e?.estado !== "CARGANDO") return undefined;
    const t = setTimeout(leer, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e]);
  const cargar = () => {
    setTrabajando(true);
    api
      .post(`/superadmin/distribuidoras/${dist.id}/demo`)
      .then(({ data }) => {
        toast.success(data.message || "Cargando");
        return leer();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setTrabajando(false));
  };
  const borrar = () => {
    setTrabajando(true);
    api
      .post(`/superadmin/distribuidoras/${dist.id}/demo/borrar`, { confirmacion })
      .then(({ data }) => {
        toast.success(data.message || "Borrada");
        setConfirmacion("");
        onCambio?.();
        return leer();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setTrabajando(false));
  };
  const listo = e?.estado === "LISTA";
  return (
    <Dialogo titulo={`Demo · ${dist.nombre_fantasia}`} onCerrar={onCerrar}>
      {!e ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : e.error ? (
        <p className="text-sm text-amber-800">{e.error}</p>
      ) : e.estado === "CARGANDO" ? (
        <div className="flex items-center gap-2 text-sm text-slate-700">
          <Loader2 className="w-4 h-4 animate-spin" /> {e.detalle || "Cargando…"}
        </div>
      ) : !e.estado ? (
        <div className="space-y-3 text-sm">
          <p>
            Llena la cuenta con datos inventados para que se vea con movimiento: 38 artículos con foto, comercios, proveedores, compras,
            unos 45 días de pedidos, cobranzas, cheques, gastos, presupuestos, promociones y el reparto de hoy.
          </p>
          <p className="text-slate-500">Solo funciona si la cuenta está vacía (sin artículos, comercios ni pedidos). Las marcas y los comercios son ficticios.</p>
          <button type="button" className={btn.primario} disabled={trabajando} onClick={cargar}>
            <Sparkles className="w-4 h-4" /> Cargar datos de demostración
          </button>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          {listo ? (
            <p className="text-emerald-800">La demo está cargada. El cliente ya la puede recorrer.</p>
          ) : (
            <p className="text-amber-800">La carga se cortó: {e.detalle}. Borrala y volvé a cargarla.</p>
          )}
          <div className="border-t border-slate-200 pt-3 space-y-2">
            <p className="font-semibold">Borrar la demo</p>
            <p className="text-slate-500">
              Borra todos los datos de la cuenta (artículos, comercios, pedidos, caja…) y la deja vacía para arrancar en serio. Los usuarios del
              cliente quedan.
            </p>
            <label className="block">
              <span className="text-slate-600">Para confirmar, escribí «{dist.nombre_fantasia}»</span>
              <input
                className="mt-1 w-full h-9 px-2.5 rounded border border-slate-300"
                value={confirmacion}
                onChange={(ev) => setConfirmacion(ev.target.value)}
              />
            </label>
            <button type="button" className={btn.senal} disabled={trabajando || confirmacion.trim() !== dist.nombre_fantasia} onClick={borrar}>
              Borrar todos los datos
            </button>
          </div>
        </div>
      )}
    </Dialogo>
  );
}

/** Control de facturación ARCA de una distribuidora (solo SuperAdmin). */
function ControlArca({ dist, onCerrar }) {
  const toast = useToast();
  const [c, setC] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api
      .get(`/superadmin/distribuidoras/${dist.id}/arca`)
      .then(({ data }) => setC(data.data))
      .catch((err) => setError(err?.response?.data?.message || "No se pudo leer la configuración"));
  }, [dist.id]);
  const cambiar = (ambiente, habilitada) =>
    api
      .patch(`/superadmin/distribuidoras/${dist.id}/arca`, { ambiente, habilitada })
      .then(({ data }) => {
        setC((x) => ({ ...x, ...data.data }));
        toast.success(data.message || "Listo");
      })
      .catch((err) => toast.fromError(err));
  return (
    <Dialogo titulo={`ARCA · ${dist.nombre_fantasia}`} onCerrar={onCerrar}>
      {error ? (
        <p className="text-sm text-amber-800">{error}</p>
      ) : !c ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <div className="space-y-3 text-sm">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
            <dt className="text-slate-500">CUIT</dt>
            <dd className="cifra">{c.cuit || "—"}</dd>
            <dt className="text-slate-500">Punto de venta</dt>
            <dd className="cifra">{c.punto_venta || "—"}</dd>
            <dt className="text-slate-500">Condición</dt>
            <dd>{c.condicion_iva}</dd>
            <dt className="text-slate-500">Dice que delegó</dt>
            <dd>{c.delegacion_confirmada ? "Sí" : "No"}</dd>
          </dl>
          {c.faltantes.filter((f) => f !== "Probar y activar").length > 0 && (
            <p className="text-amber-800">Falta: {c.faltantes.filter((f) => f !== "Probar y activar").join(", ")}</p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" className={c.habilitada && c.ambiente === "HOMO" ? btn.primario : btn.suave} onClick={() => cambiar("HOMO", true)}>
              Habilitar en pruebas
            </button>
            <button
              type="button"
              className={c.habilitada && c.ambiente === "PROD" ? btn.primario : btn.suave}
              onClick={() => window.confirm("¿Pasar a producción? Desde ahora las facturas tienen validez fiscal.") && cambiar("PROD", true)}
            >
              Pasar a producción
            </button>
            {c.habilitada && (
              <button type="button" className={btn.peligro} onClick={() => cambiar(c.ambiente, false)}>
                Deshabilitar
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Estado: {c.habilitada ? `habilitada en ${c.ambiente === "PROD" ? "producción" : "pruebas"}` : "deshabilitada"}. Antes de producción, que la distribuidora use “Probar conexión”.
          </p>
        </div>
      )}
    </Dialogo>
  );
}

const SALUD = {
  activa: { label: "Activa", clase: "bg-indigo-600 text-white" },
  nueva: { label: "Nueva", clase: "bg-slate-200 text-slate-800" },
  en_riesgo: { label: "En riesgo", clase: "bg-amber-600 text-white" },
  inactiva: { label: "Inactiva", clase: "bg-amber-800 text-white" },
  suspendida: { label: "Suspendida", clase: "bg-slate-500 text-white" },
};
const ORIGEN_CORTO = { CALLE_APP: "calle", WEB_B2B: "portal", WEB_MINORISTA: "web", ADMIN_MANUAL: "oficina", WHATSAPP_IA: "WhatsApp" };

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
  const [resumen, setResumen] = useState(null);
  const [filtroSalud, setFiltroSalud] = useState("");
  const [cupos, setCupos] = useState({});
  const [arca, setArca] = useState(null);
  const [demo, setDemo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState("");

  const fetchDistribuidoras = () =>
    api
      .get("/superadmin/metricas")
      .then(({ data }) => {
        setDistribuidoras(data.data?.distribuidoras || []);
        setResumen(data.data?.resumen || null);
      })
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

  const toggleIA = async (dist) => {
    try {
      await api.patch(`/superadmin/distribuidoras/${dist.id}`, { has_ai_addon: !dist.has_ai_addon });
      fetchDistribuidoras();
    } catch (err) {
      toast.fromError(err, "No se pudo cambiar el add-on de IA");
    }
  };

  const guardarCupo = async (dist) => {
    const valor = Number(cupos[dist.id]);
    if (!Number.isInteger(valor) || valor < 1) return toast.error("El cupo tiene que ser 1 o más");
    try {
      await api.patch(`/superadmin/distribuidoras/${dist.id}`, { max_preventistas: valor });
      setCupos((c) => {
        const n = { ...c };
        delete n[dist.id];
        return n;
      });
      toast.success(`Cupo de ${dist.nombre_fantasia}: ${valor} preventistas`);
      fetchDistribuidoras();
    } catch (err) {
      toast.fromError(err, "No se pudo cambiar el cupo");
    }
  };

  const handleEntrarASoporte = (distId) => {
    impersonateDistribuidora(distId);
    navigate("/app/catalogo");
  };

  const visibles = filtroSalud
    ? distribuidoras.filter((d) =>
        filtroSalud === "en_riesgo" ? ["en_riesgo", "inactiva"].includes(d.salud) : d.salud === filtroSalud,
      )
    : distribuidoras;

  return (
    <div className="tema-df min-h-screen">
      <header className="bg-[#16191D] text-[#E5E7EB] px-4 min-h-11 flex items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-4 min-w-0">
          <MarcaLogo />
          <span className="font-['Archivo_Narrow'] uppercase tracking-[0.06em] text-[13px] font-semibold text-white bg-[#2A2F36] shadow-[inset_0_-2px_0_#F97316] px-3 self-stretch flex items-center">
            Consola SuperAdmin
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-[#C7CCD3] min-w-0">
          <span className="hidden sm:inline truncate">Operador: {user?.fullName}</span>
          <Link to="/superadmin/auditoria" className="px-2 py-1 rounded hover:bg-[#22262B] hover:text-white">
            Auditoría
          </Link>
          <button
            onClick={() => {
              logout();
              navigate("/login");
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-[#22262B] hover:text-white cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> Salir
          </button>
        </div>
      </header>

      <main className="max-w-[1500px] mx-auto p-3 sm:p-5 space-y-5">
        {/* Totales de la plataforma (últimos 30 días) */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          {[
            ["Distribuidoras activas", resumen ? `${resumen.distribuidoras_activas}` : "—", resumen?.suspendidas ? `${resumen.suspendidas} suspendidas` : ""],
            ["Nuevas (30 días)", resumen?.nuevas_30d ?? "—", resumen?.onboarding_incompleto ? `${resumen.onboarding_incompleto} sin terminar el alta` : ""],
            ["En riesgo", resumen?.en_riesgo ?? "—", "más de 7 días sin pedidos"],
            ["Pedidos (30 días)", resumen ? resumen.pedidos_30d.toLocaleString("es-AR") : "—", ""],
            ["Vendido por clientes (30 días)", resumen ? `$ ${importe(resumen.ventas_30d).replace(/,00$/, "")}` : "—", resumen ? `${resumen.con_portal} con portal · ${resumen.con_ia} con IA` : ""],
          ].map(([t, v, sub]) => (
            <div key={t} className="bg-white border border-slate-300 px-3 py-2.5 min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t}</div>
              <div className="cifra text-xl font-semibold text-slate-900 truncate">{v}</div>
              {sub && <div className="text-xs text-slate-500 truncate">{sub}</div>}
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] text-xl font-bold text-slate-900">Distribuidoras</h2>
            <p className="text-xs text-slate-500">Uso, salud, alta y plan de cada cliente.</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              ["", "Todas"],
              ["activa", "Activas"],
              ["en_riesgo", "En riesgo"],
              ["nueva", "Nuevas"],
              ["suspendida", "Suspendidas"],
            ].map(([v, l]) => (
              <button
                key={v}
                type="button"
                aria-pressed={filtroSalud === v}
                onClick={() => setFiltroSalud(v)}
                className={`h-8 px-3 rounded text-xs font-medium cursor-pointer ${
                  filtroSalud === v ? "bg-slate-900 text-white" : "bg-white border border-slate-300 text-slate-800 hover:bg-slate-100"
                }`}
              >
                {l}
              </button>
            ))}
            <button
              onClick={() => setShowModal(true)}
              className="inline-flex items-center justify-center gap-2 h-8 px-3 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nueva distribuidora
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-300 overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[1080px]">
            <thead>
              <tr className="text-xs">
                <th className="py-2 px-3">Distribuidora</th>
                <th className="py-2 px-3">Salud</th>
                <th className="py-2 px-3 text-right">Pedidos 30 d</th>
                <th className="py-2 px-3 text-right">Vendido 30 d</th>
                <th className="py-2 px-3">Alta</th>
                <th className="py-2 px-3">Plan</th>
                <th className="py-2 px-3">Preventistas</th>
                <th className="py-2 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="8" className="py-10 text-center text-slate-500">
                    <Loader2 className="w-5 h-5 animate-spin inline mr-2" />
                    Cargando…
                  </td>
                </tr>
              ) : visibles.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-10 px-4 text-center text-slate-500">
                    {distribuidoras.length === 0 ? 'Todavía no hay distribuidoras. Creá la primera con "Nueva distribuidora".' : "Ninguna distribuidora en este filtro."}
                  </td>
                </tr>
              ) : (
                visibles.map((dist) => {
                  const salud = SALUD[dist.salud] || SALUD.activa;
                  const tendencia =
                    dist.pedidos_30d_ant > 0 ? Math.round(((dist.pedidos_30d - dist.pedidos_30d_ant) / dist.pedidos_30d_ant) * 100) : null;
                  const cupoEditado = cupos[dist.id];
                  return (
                    <tr key={dist.id} className="border-b border-slate-200 align-top">
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{dist.nombre_fantasia}</div>
                        <div className="text-xs text-slate-500 flex flex-wrap gap-x-2">
                          <span className="cifra">{dist.cuit}</span>
                          <span className="cifra">/t/{dist.slug}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {dist.comercios} comercios · {dist.productos} artículos · {dist.usuarios} usuarios
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 ${salud.clase}`}>{salud.label}</span>
                        <div className="text-[11px] text-slate-500 mt-1">
                          {dist.dias_sin_pedidos === null
                            ? "Sin pedidos todavía"
                            : dist.dias_sin_pedidos === 0
                              ? "Último pedido: hoy"
                              : `Último pedido: hace ${dist.dias_sin_pedidos} d`}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="cifra font-semibold">{dist.pedidos_30d}</div>
                        {tendencia !== null && (
                          <div className={`text-[11px] cifra ${tendencia >= 0 ? "text-indigo-700" : "text-amber-700"}`}>
                            {tendencia >= 0 ? "▲" : "▼"} {Math.abs(tendencia)}%
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500">
                          {Object.entries(dist.origenes_30d || {})
                            .map(([o, n]) => `${ORIGEN_CORTO[o] || o} ${n}`)
                            .join(" · ")}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right cifra whitespace-nowrap">{importe(dist.ventas_30d)}</td>
                      <td className="py-2.5 px-3 min-w-36">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-20 bg-slate-200">
                            <div className="h-1.5 bg-indigo-600" style={{ width: `${dist.onboarding.porcentaje}%` }} />
                          </div>
                          <span className="cifra text-xs">
                            {dist.onboarding.hechos}/{dist.onboarding.total}
                          </span>
                        </div>
                        {dist.onboarding.pendientes.length > 0 && (
                          <div className="text-[11px] text-slate-500 mt-1" title={dist.onboarding.pendientes.join("\n")}>
                            Falta: {dist.onboarding.pendientes[0].replace(/^(Completá|Cargá|Sumá|Tomá|Habilitá) /, "").toLowerCase()}
                            {dist.onboarding.pendientes.length > 1 ? ` y ${dist.onboarding.pendientes.length - 1} más` : ""}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <button
                            onClick={() => toggleWebPortal(dist)}
                            title="Alternar plan Core / Full (portal web)"
                            className={`text-[11px] font-semibold px-2 py-0.5 border cursor-pointer ${
                              dist.has_web_portal ? "border-indigo-600 text-indigo-700" : "border-slate-300 text-slate-600"
                            }`}
                          >
                            {dist.has_web_portal ? "FULL · con portal" : "CORE · sin portal"}
                          </button>
                          <button
                            onClick={() => toggleIA(dist)}
                            title="Activar o quitar el add-on de IA"
                            className={`text-[11px] font-semibold px-2 py-0.5 border cursor-pointer ${
                              dist.has_ai_addon ? "border-indigo-600 text-indigo-700" : "border-slate-300 text-slate-600"
                            }`}
                          >
                            {dist.has_ai_addon ? `IA activa · ${dist.uso_ia_30d} usos` : "Sin IA"}
                          </button>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <span className={`cifra font-semibold ${dist.excede_cupo ? "text-amber-700" : ""}`}>{dist.preventistas_activos}</span>
                          <span className="text-slate-400">/</span>
                          <input
                            type="number"
                            min="1"
                            aria-label={`Cupo de preventistas de ${dist.nombre_fantasia}`}
                            value={cupoEditado ?? dist.max_preventistas}
                            onChange={(e) => setCupos((c) => ({ ...c, [dist.id]: e.target.value }))}
                            className="w-14 h-7 px-1.5 border border-slate-300 rounded text-sm cifra"
                          />
                          {cupoEditado !== undefined && Number(cupoEditado) !== dist.max_preventistas && (
                            <button type="button" onClick={() => guardarCupo(dist)} className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer">
                              Guardar
                            </button>
                          )}
                        </div>
                        {dist.excede_cupo && <div className="text-[11px] text-amber-700">Excede el cupo</div>}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleEntrarASoporte(dist.id)}
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs cursor-pointer"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            Gestionar
                          </button>
                          <button
                            type="button"
                            onClick={() => setArca(dist)}
                            className="inline-flex items-center h-8 px-2.5 rounded border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold text-xs cursor-pointer"
                          >
                            ARCA
                          </button>
                          {Boolean(dist.has_web_portal) && (
                            <a
                              href={`/t/${dist.slug}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold text-xs"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Tienda
                            </a>
                          )}
                          <button
                            onClick={() => setDemo(dist)}
                            title="Datos de demostración"
                            aria-label={`Datos de demostración de ${dist.nombre_fantasia}`}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-300 hover:bg-slate-100 text-slate-800 font-semibold text-xs cursor-pointer"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            Demo
                          </button>
                          <button
                            onClick={() => toggleStatus(dist)}
                            title={dist.is_active ? "Suspender cuenta" : "Reactivar cuenta"}
                            aria-label={dist.is_active ? `Suspender ${dist.nombre_fantasia}` : `Reactivar ${dist.nombre_fantasia}`}
                            className={`inline-flex items-center h-8 px-2 rounded border cursor-pointer ${
                              dist.is_active ? "border-slate-300 text-slate-600 hover:bg-slate-100" : "border-indigo-600 text-indigo-700"
                            }`}
                          >
                            <Power className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Suscripciones />
      </main>
      {arca && <ControlArca dist={arca} onCerrar={() => setArca(null)} />}
      {demo && <DatosDemo dist={demo} onCerrar={() => setDemo(null)} onCambio={fetchDistribuidoras} />}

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
                    className="px-5 py-2.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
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
