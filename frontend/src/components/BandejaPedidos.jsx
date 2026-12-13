import { CloudOff, RotateCw, Trash2 } from "lucide-react";
import { reintentarPedido, descartarPedido } from "../utils/sincronizacion";
import { importe, fechaHora } from "../utils/formato";

/** Lista de pedidos tomados sin conexión que todavía no llegaron al servidor. */
export default function BandejaPedidos({ user, items, onSincronizar }) {
  if (!items.length) return null;
  const conError = items.filter((p) => p.estado_envio === "ERROR").length;

  return (
    <section
      aria-label="Pedidos sin enviar"
      className={`rounded border p-3 space-y-2 ${conError ? "bg-red-50 border-red-200" : "bg-amber-50 border-amber-200"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <CloudOff className="w-4 h-4" aria-hidden="true" />
          Bandeja de salida · {items.length} pedido{items.length === 1 ? "" : "s"} sin enviar
        </h2>
        <button
          type="button"
          onClick={onSincronizar}
          disabled={!navigator.onLine}
          className="inline-flex items-center gap-1 h-8 px-2.5 rounded border border-slate-900 bg-white text-xs font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          {navigator.onLine ? "Enviar ahora" : "Sin conexión"}
        </button>
      </div>
      <p className="text-xs text-slate-700">
        Se envían solos cuando vuelve la señal. Al llegar, el sistema confirma precio, stock y crédito.
      </p>
      <ul className="divide-y divide-slate-200 bg-white rounded border border-slate-200">
        {items.map((p) => (
          <li key={p.local_id} className="p-2.5 flex flex-wrap items-center gap-2 text-xs">
            <div className="flex-1 min-w-40">
              <div className="font-semibold text-sm text-slate-900">{p.comercio_nombre}</div>
              <div className="text-slate-500 cifra">
                {fechaHora(p.created_at)} · {p.bultos} bultos · aprox. {importe(p.total_estimado)}
              </div>
              {p.estado_envio === "ERROR" && (
                <div className="text-red-700 font-semibold mt-0.5">No se pudo cargar: {p.error}</div>
              )}
            </div>
            {p.estado_envio === "ERROR" ? (
              <>
                <button
                  type="button"
                  onClick={() => reintentarPedido(p.local_id, user)}
                  className="h-8 px-2.5 rounded border border-slate-300 bg-white text-xs font-medium cursor-pointer"
                >
                  Reintentar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`¿Descartar el pedido de ${p.comercio_nombre}? No se va a enviar.`)) {
                      descartarPedido(p.local_id);
                    }
                  }}
                  className="h-8 px-2.5 rounded border border-slate-300 bg-white text-red-700 text-xs font-medium cursor-pointer inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Descartar
                </button>
              </>
            ) : (
              <span className="px-2 py-1 rounded bg-amber-100 text-amber-800 font-semibold">Pendiente</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
