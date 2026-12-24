import { useEffect, useState } from "react";
import { cifraPesos } from "../../utils/formato";
import { Link, useOutletContext } from "react-router-dom";
import { Desplegable } from "../../components/ui";
import { ListaAvisos } from "../../components/Avisos";
import api from "../../config/api.js";
import { PrimerosPasos, VencimientosProveedores } from "../../components/PrimerosPasos";

export default function DashboardPage() {
  const { avisos } = useOutletContext() || {};
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/internal/dashboard/resumen")
      .then((res) => setData(res.data.data))
      .catch((err) =>
        setError(
          err.response?.data?.message || "No se pudo cargar el tablero.",
        ),
      )
      .finally(() => setLoading(false));
  }, []);

  if (loading)
    return (
      <p className="text-xs text-slate-500">Cargando tablero ejecutivo...</p>
    );
  if (!data)
    return (
      <div
        role="alert"
        className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold"
      >
        {error || "No hay datos para mostrar."}
      </div>
    );

  const { kpis, top_deudores, stock_critico, ultimos_logs } = data;
  const fmt = (n) => `$${cifraPesos(Number(n || 0))}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-extrabold text-slate-900">
          Tablero Ejecutivo
        </h1>
        <p className="text-xs text-slate-500">
          Resumen financiero, cartera en calle y alertas de depósito
        </p>
      </div>

      {avisos?.cargado && (
        <Desplegable clave="atender" titulo="Lo que hay para atender" resumen={avisos.avisos.length ? `${avisos.avisos.length} para ver` : "Todo al día"}>
          <div className="px-4 pb-4">
            <ListaAvisos avisos={avisos.avisos} />
          </div>
        </Desplegable>
      )}
      <PrimerosPasos />
      <VencimientosProveedores />

      {/* KPIs Principales */}
      <Desplegable clave="numeros" titulo="Números del día" resumen={<>Hoy: <strong className="cifra">{fmt(kpis.ventas_hoy)}</strong></>}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4 px-4 pb-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <p className="text-[11px] font-bold uppercase text-slate-400">
              Vendido Hoy
            </p>
            <p className="text-xl font-semibold text-slate-900 mt-1 cifra">
              {fmt(kpis.ventas_hoy)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {kpis.pedidos_hoy} pedidos ingresados
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <p className="text-[11px] font-bold uppercase text-slate-400">
              Acumulado del Mes
            </p>
            <p className="text-xl font-semibold text-slate-900 mt-1 cifra">
              {fmt(kpis.ventas_mes)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              Sin cancelados ni retenidos por crédito
            </p>
          </div>

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <p className="text-[11px] font-bold uppercase text-slate-400">
              Dinero en la Calle
            </p>
            <p className="text-xl font-semibold text-slate-900 mt-1 cifra">
              {fmt(kpis.total_en_calle)}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {kpis.comercios_excedidos} comercios excedidos de tope
            </p>
          </div>

          <Link
            to="/app/pedidos"
            className="bg-amber-50 p-4 rounded-2xl border border-amber-200 hover:bg-amber-100 transition block"
          >
            <p className="text-[11px] font-bold uppercase text-amber-800">
              Por Aprobar Crédito
            </p>
            <p className="text-xl font-semibold text-amber-900 mt-1 cifra">
              {kpis.pendientes_aprobacion}
            </p>
            <p className="text-xs text-amber-800 mt-0.5">
              Ver pedidos retenidos →
            </p>
          </Link>
        </div>
      </Desplegable>

      {/* Grilla Deudores + Stock Crítico */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <Desplegable clave="deudores" titulo="Mayores saldos en cuenta corriente">
          <div className="px-4 pb-4 space-y-3">
            <Link
              to="/app/cuentas-corrientes"
              className="text-xs font-semibold text-indigo-700"
            >
              Ver todos →
            </Link>
            {top_deudores.length === 0 ? (
              <p className="text-xs text-slate-400">
                Sin saldos pendientes de cobro.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {top_deudores.map((c) => (
                  <div
                    key={c.id}
                    className="py-2 flex justify-between items-center text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {c.nombre_fantasia}
                      </p>
                      <p className="text-slate-500">
                        {c.zona_reparto || "Sin zona"}
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className={`cifra ${
                          Number(c.credit_limit) > 0 &&
                          Number(c.saldo_actual) > Number(c.credit_limit)
                            ? "font-bold text-red-700"
                            : "font-semibold text-slate-900"
                        }`}
                      >
                        {fmt(c.saldo_actual)}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Límite: {fmt(c.credit_limit)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Desplegable>

        <Desplegable clave="stock" titulo="Stock en o bajo el mínimo">
          <div className="px-4 pb-4 space-y-3">
            <Link
              to="/app/catalogo"
              className="text-xs font-semibold text-indigo-700"
            >
              Reponer →
            </Link>
            {stock_critico.length === 0 ? (
              <p className="text-xs text-slate-400">
                Todo el catálogo tiene stock saludable.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {stock_critico.map((p) => (
                  <div
                    key={p.id}
                    className="py-2 flex justify-between items-center text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900">{p.nombre}</p>
                      <p className="text-slate-500">
                        {p.sku} • {p.unidad_venta} • mín. {p.stock_minimo}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full font-extrabold text-[11px] ${
                        p.stock_actual <= 0
                          ? "bg-rose-100 text-rose-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {p.stock_actual} disp.
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Desplegable>
      </div>

      {/* Auditoría */}
      {ultimos_logs.length > 0 && (
        <Desplegable clave="actividad" titulo="Actividad reciente auditada" abierto={false}>
          <div className="divide-y divide-slate-100 text-xs px-4 pb-4">
            {ultimos_logs.map((l) => (
              <div key={l.id} className="py-2 flex justify-between gap-4">
                <span className="text-slate-700">
                  <strong>{l.usuario_nombre || "Sistema"}:</strong> {l.detalle}
                </span>
                <span className="text-slate-400 shrink-0">
                  {new Date(l.created_at).toLocaleString("es-AR", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
              </div>
            ))}
          </div>
        </Desplegable>
      )}
    </div>
  );
}
