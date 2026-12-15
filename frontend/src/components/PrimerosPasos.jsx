import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../config/api";
import { useAuth } from "../context/AuthContext";

/** Checklist de alta: se calcula con los datos reales y desaparece al completarse. */
export function PrimerosPasos() {
  const { user } = useAuth();
  const clave = `gm:primeros-pasos-oculto:${user?.distribuidoraId}`;
  const [estado, setEstado] = useState(null);
  const [oculto, setOculto] = useState(() => {
    try {
      return localStorage.getItem(clave) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (oculto) return;
    api
      .get("/internal/onboarding")
      .then(({ data }) => setEstado(data.data))
      .catch(() => setEstado(null));
  }, [oculto]);

  if (oculto || !estado || estado.porcentaje >= 100) return null;

  const ocultar = () => {
    try {
      localStorage.setItem(clave, "1");
    } catch {
      /* sin almacenamiento: se oculta solo por ahora */
    }
    setOculto(true);
  };

  return (
    <section className="bg-white border border-slate-300 border-l-4 border-l-indigo-600">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <div>
          <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900">Primeros pasos</h2>
          <p className="text-xs text-slate-500">
            {estado.hechos} de {estado.total} listos. Con esto el sistema queda andando.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="h-1.5 w-32 bg-slate-200" aria-hidden="true">
            <div className="h-1.5 bg-indigo-600" style={{ width: `${estado.porcentaje}%` }} />
          </div>
          <button type="button" onClick={ocultar} className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer">
            Ocultar
          </button>
        </div>
      </div>
      <ol className="grid gap-px bg-slate-200 mt-3 sm:grid-cols-2 lg:grid-cols-3 border-t border-slate-200">
        {estado.pasos.map((p, i) => (
          <li key={p.id} className="bg-white px-4 py-3 flex gap-3">
            <span
              className={`shrink-0 w-6 h-6 flex items-center justify-center text-xs font-bold cifra ${
                p.hecho ? "bg-indigo-600 text-white" : "border border-slate-400 text-slate-600"
              }`}
              aria-hidden="true"
            >
              {p.hecho ? "✓" : i + 1}
            </span>
            <div className="min-w-0">
              <div className={`text-sm font-semibold ${p.hecho ? "text-slate-500 line-through" : "text-slate-900"}`}>
                {p.titulo}
                <span className="sr-only">{p.hecho ? " (hecho)" : " (pendiente)"}</span>
              </div>
              {!p.hecho && (
                <>
                  <p className="text-xs text-slate-600">{p.detalle}</p>
                  <Link to={p.ruta} className="text-xs font-semibold text-indigo-700 hover:underline">
                    Ir →
                  </Link>
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Qué incluye el plan y cuánto se usa (Configuración). */
export function PlanContratado() {
  const [plan, setPlan] = useState(null);
  useEffect(() => {
    api
      .get("/internal/plan")
      .then(({ data }) => setPlan(data.data))
      .catch(() => setPlan(null));
  }, []);
  if (!plan) return null;

  const lleno = plan.preventistas_activos >= plan.max_preventistas;
  const fila = (titulo, valor, incluido = true) => (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-200 last:border-0">
      <span className="text-sm text-slate-700">{titulo}</span>
      <span className={`text-sm font-semibold ${incluido ? "text-slate-900" : "text-slate-400"}`}>{valor}</span>
    </div>
  );
  return (
    <section className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
      <h2 className="font-bold text-slate-900 text-sm mb-2">Tu plan: {plan.plan_type === "FULL" ? "Full" : "Core"}</h2>
      {fila("Preventa, depósito, reparto y cuentas", "Incluido")}
      {fila("Portal web para comercios", plan.portal_web ? "Incluido" : "No incluido", plan.portal_web)}
      {fila("Inteligencia artificial", plan.inteligencia_artificial ? "Incluida" : "No incluida", plan.inteligencia_artificial)}
      <div className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-sm text-slate-700">Preventistas activos</span>
        <span className={`text-sm font-semibold cifra ${lleno ? "text-amber-700" : "text-slate-900"}`}>
          {plan.preventistas_activos} de {plan.max_preventistas}
        </span>
      </div>
      {(lleno || !plan.portal_web || !plan.inteligencia_artificial) && (
        <p className="text-xs text-slate-500 mt-2">Para sumar preventistas o funciones, pedile a tu proveedor del sistema que amplíe el plan.</p>
      )}
    </section>
  );
}

/** Pagos a proveedores vencidos o que vencen esta semana (Tablero). */
export function VencimientosProveedores() {
  const [v, setV] = useState(null);
  useEffect(() => {
    api
      .get("/internal/proveedores/vencimientos", { params: { dias: 7 } })
      .then(({ data }) => setV(data.data))
      .catch(() => setV(null)); // sin migración 004 o sin permiso: no se muestra
  }, []);
  if (!v || (v.vencidas.length === 0 && v.proximas.length === 0)) return null;
  const fmt = (n) => Number(n).toLocaleString("es-AR", { maximumFractionDigits: 0 });
  const filas = [...v.vencidas, ...v.proximas].slice(0, 5);
  return (
    <section className={`bg-white border border-slate-300 border-l-4 ${v.vencidas.length ? "border-l-amber-600" : "border-l-slate-500"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900">Pagos a proveedores</h2>
        <Link to="/app/proveedores" className="text-xs font-semibold text-indigo-700 hover:underline">
          Ver proveedores →
        </Link>
      </div>
      <p className="px-4 text-sm text-slate-700">
        {v.vencidas.length > 0 && (
          <>
            Vencido: <strong className="cifra text-amber-800">$ {fmt(v.total_vencido)}</strong>.{" "}
          </>
        )}
        {v.proximas.length > 0 && (
          <>
            Vence esta semana: <strong className="cifra">$ {fmt(v.total_proximo)}</strong>.
          </>
        )}
      </p>
      <ul className="mt-2 border-t border-slate-200 divide-y divide-slate-200">
        {filas.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-1.5 text-sm">
            <span className={`cifra text-xs w-16 ${c.vencida ? "text-amber-800 font-semibold" : "text-slate-500"}`}>
              {String(c.fecha_vencimiento).slice(8, 10)}/{String(c.fecha_vencimiento).slice(5, 7)}
            </span>
            <Link to={`/app/proveedores?id=${c.proveedor_id}`} className="flex-1 truncate hover:underline">
              {c.proveedor} · <span className="cifra text-xs text-slate-500">{c.numero}</span>
            </Link>
            <span className="cifra">$ {fmt(c.pendiente)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
