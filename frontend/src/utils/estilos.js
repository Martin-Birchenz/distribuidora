/* Clases de botón del tema D+F (compartidas por todas las pantallas) */
export const btn = {
  primario:
    "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
  senal:
    "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50",
  linea:
    "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded border border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-[13px] font-medium cursor-pointer disabled:opacity-50",
  suave:
    "inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-[13px] font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed",
  chico:
    "inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-xs font-medium cursor-pointer whitespace-nowrap",
  peligro:
    "inline-flex items-center justify-center gap-1 h-8 px-2.5 rounded border border-slate-300 bg-white hover:bg-rose-50 text-rose-700 text-xs font-medium cursor-pointer whitespace-nowrap",
};

/** La API avisa que falta aplicar una migración opcional (503 FALTA_MIGRACION). */
export const esFaltaMigracion = (err) => err?.response?.status === 503 && err?.response?.data?.codigo === "FALTA_MIGRACION";
