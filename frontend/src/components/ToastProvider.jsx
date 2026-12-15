import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";

const ToastContext = createContext(null);

const ESTILOS = {
  success: {
    icon: CheckCircle2,
    box: "bg-emerald-50 border-emerald-200 text-emerald-900",
    iconColor: "text-emerald-600",
  },
  error: {
    icon: AlertTriangle,
    box: "bg-rose-50 border-rose-200 text-rose-900",
    iconColor: "text-rose-600",
  },
  info: {
    icon: Info,
    box: "bg-slate-50 border-slate-200 text-slate-900",
    iconColor: "text-slate-600",
  },
};

let siguienteId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const cerrar = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const mostrar = useCallback(
    (tipo, mensaje, duracion = tipo === "error" ? 7000 : 4000, accion = null) => {
      const id = siguienteId++;
      setToasts((prev) => [...prev.slice(-3), { id, tipo, mensaje, accion }]);
      if (duracion > 0) setTimeout(() => cerrar(id), duracion);
      return id;
    },
    [cerrar],
  );

  const api = useMemo(
    () => ({
      // accion opcional: { label: "Deshacer", onClick }
      success: (m, d, accion) => mostrar("success", m, d ?? (accion ? 10000 : undefined), accion),
      error: (m, d, accion) => mostrar("error", m, d, accion),
      info: (m, d, accion) => mostrar("info", m, d ?? (accion ? 10000 : undefined), accion),
      /** Muestra el mensaje del backend o un texto por defecto. */
      fromError: (err, porDefecto = "Ocurrió un error inesperado") =>
        mostrar("error", err?.response?.data?.message || porDefecto),
    }),
    [mostrar],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="fixed z-[100] bottom-4 right-4 left-4 sm:left-auto sm:w-96 flex flex-col gap-2 pointer-events-none"
        role="status"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const estilo = ESTILOS[t.tipo] || ESTILOS.info;
          const Icon = estilo.icon;
          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-2.5 p-3 rounded-xl border shadow-lg text-xs font-semibold ${estilo.box}`}
            >
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${estilo.iconColor}`} />
              <span className="flex-1 leading-relaxed">{t.mensaje}</span>
              {t.accion && (
                <button
                  type="button"
                  onClick={() => {
                    cerrar(t.id);
                    t.accion.onClick();
                  }}
                  className="shrink-0 px-2 py-0.5 rounded border border-current/30 hover:bg-black/5 cursor-pointer underline-offset-2"
                >
                  {t.accion.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => cerrar(t.id)}
                className="p-0.5 rounded-md hover:bg-black/5 cursor-pointer"
                aria-label="Cerrar aviso"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast debe usarse dentro de <ToastProvider>");
  return ctx;
}
