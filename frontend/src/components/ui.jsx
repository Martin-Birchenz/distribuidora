/* Piezas visuales compartidas del tema D+F */
import { ESTADOS_PEDIDO } from "../utils/formato";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

/** Encabezado de pantalla: título condensado, bajada y acciones a la derecha. */
export function Encabezado({ titulo, bajada, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-slate-900 leading-tight">{titulo}</h1>
        {bajada && <p className="text-xs text-slate-500 mt-0.5">{bajada}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Estado de pedido con punto cuadrado de color y texto en castellano. */
export function EstadoPedido({ estado }) {
  const e = ESTADOS_PEDIDO[estado] || { label: estado, punto: "#9CA3AF" };
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] ${
        e.alerta ? "text-amber-700 font-bold" : e.apagado ? "text-slate-500" : "text-slate-800"
      }`}
    >
      <span aria-hidden="true" className="w-2 h-2 shrink-0" style={{ backgroundColor: e.punto }} />
      {e.label}
    </span>
  );
}

/** Menú desplegable liviano ("Más") para acciones secundarias de una fila. */
export function MenuMas({ children, etiqueta = "Más acciones" }) {
  const cerrar = (e) => {
    const d = e.currentTarget.closest("details");
    if (d && e.target.closest("button")) d.open = false;
  };
  return (
    <details className="relative group">
      <summary
        aria-label={etiqueta}
        className="list-none [&::-webkit-details-marker]:hidden inline-flex items-center justify-center h-8 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-xs font-medium cursor-pointer select-none whitespace-nowrap shrink-0"
      >
        Más ▾
      </summary>
      <div
        onClick={cerrar}
        className="absolute right-0 top-full mt-1 z-20 min-w-40 bg-white border border-slate-300 rounded shadow-md py-1 flex flex-col [&>button]:w-full [&>button]:justify-start [&>button]:border-0 [&>button]:rounded-none [&>button]:h-9 [&>button]:px-3"
      >
        {children}
      </div>
    </details>
  );
}

/** Aviso de carga con ícono girando. */
export function Cargando({ texto = "Cargando…", className = "" }) {
  return (
    <span role="status" className={`inline-flex items-center gap-2 text-sm text-slate-500 ${className}`}>
      <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
      {texto}
    </span>
  );
}

/** Sección que se abre y se cierra. Recuerda en este navegador cómo la dejó el usuario. `resumen` se ve también cerrada. */
export function Desplegable({ clave, titulo, resumen, abierto = true, className = "", children }) {
  const guardado = `gm:desplegable:${clave}`;
  const [inicial] = useState(() => {
    try {
      const v = localStorage.getItem(guardado);
      return v === null ? abierto : v === "1";
    } catch {
      return abierto;
    }
  });
  const recordar = (e) => {
    try {
      localStorage.setItem(guardado, e.currentTarget.open ? "1" : "0");
    } catch {
      /* sin almacenamiento: vale solo por ahora */
    }
  };
  return (
    <details open={inicial} onToggle={recordar} className={`group/seccion bg-white border border-slate-300 ${className}`}>
      <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center gap-3 px-4 py-3 cursor-pointer select-none hover:bg-slate-50">
        <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900">{titulo}</h2>
        {resumen && <span className="ml-auto text-right text-xs text-slate-600">{resumen}</span>}
        <span aria-hidden="true" className={`${resumen ? "" : "ml-auto"} text-slate-500 transition-transform group-open/seccion:rotate-180`}>
          ▾
        </span>
      </summary>
      {children}
    </details>
  );
}

/** Paginador de listados: "1–50 de 123" y anterior / siguiente. */
export function Paginador({ pagina, paginas, total, porPagina, onCambiar, cargando = false }) {
  if (!total) return null;
  const desde = (pagina - 1) * porPagina + 1;
  const hasta = Math.min(pagina * porPagina, total);
  const boton =
    "h-8 px-3 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
  return (
    <nav aria-label="Paginación" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-slate-200 print:hidden">
      <span className="text-xs text-slate-600 cifra">
        {desde}–{hasta} de {total}
      </span>
      {paginas > 1 && (
        <div className="flex items-center gap-1.5">
          <button type="button" className={boton} disabled={cargando || pagina <= 1} onClick={() => onCambiar(pagina - 1)}>
            ‹ Anterior
          </button>
          <span className="text-xs text-slate-600 cifra px-1">
            Pág. {pagina} de {paginas}
          </span>
          <button type="button" className={boton} disabled={cargando || pagina >= paginas} onClick={() => onCambiar(pagina + 1)}>
            Siguiente ›
          </button>
        </div>
      )}
    </nav>
  );
}

/** Diálogo modal simple: se cierra con Escape o tocando afuera. */
export function Dialogo({ titulo, onCerrar, children, ancho = "max-w-lg", pie }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onCerrar();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCerrar]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="presentation">
      <div className="absolute inset-0 bg-[#16191D]/55" onClick={onCerrar} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className={`relative w-full ${ancho} bg-white border border-slate-300 shadow-2xl max-h-[92vh] flex flex-col`}
      >
        <div className="flex items-center justify-between gap-3 px-4 h-12 border-b border-slate-300 shrink-0">
          <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900 truncate">{titulo}</h2>
          <button type="button" onClick={onCerrar} className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer" aria-label="Cerrar">
            ✕
          </button>
        </div>
        <div className="p-4 overflow-y-auto">{children}</div>
        {pie && <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap justify-end gap-2 shrink-0">{pie}</div>}
      </div>
    </div>
  );
}

/** Aviso cuando una función necesita una migración que todavía no se aplicó. */
export function AvisoMigracion({ mensaje }) {
  return (
    <div className="border border-slate-300 border-l-4 border-l-amber-600 bg-white p-5 max-w-2xl">
      <h2 className="font-semibold text-slate-900">Falta un paso en la base de datos</h2>
      <p className="text-sm text-slate-700 mt-1">{mensaje}</p>
      <p className="text-xs text-slate-500 mt-2">
        Es un archivo .sql que solo agrega tablas nuevas, no borra ni cambia nada de lo que ya está cargado. Se ejecuta una sola vez
        desde la consola de la base de datos.
      </p>
    </div>
  );
}
