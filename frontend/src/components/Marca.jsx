/**
 * Marca de Gestor Mayorista: bultos apilados como un gráfico que sube, sobre la
 * doble raya contable. El bulto de arriba va en naranja (señal).
 *
 * - fondo: con el cuadrado oscuro (ícono de app). Sin fondo, para usar sobre la barra oscura.
 * - tono: "claro" (bultos claros, para fondo oscuro) u "oscuro" (bultos oscuros, para fondo claro).
 */
const BULTOS = [
  [11, 36],
  [26, 36],
  [26, 23],
  [41, 36],
  [41, 23],
];

export function MarcaIcono({ size = 24, fondo = false, tono = "claro", className = "", titulo }) {
  const tinta = "#16191D";
  const papel = "#EDEDEA";
  const caja = fondo || tono === "claro" ? papel : tinta;
  const cinta = fondo || tono === "claro" ? tinta : papel;
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role={titulo ? "img" : undefined}
      aria-hidden={titulo ? undefined : true}
      aria-label={titulo}
    >
      {fondo && <rect width="64" height="64" rx="13" fill={tinta} />}
      {BULTOS.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y} width="12" height="11" rx="1.2" fill={caja} />
          <rect x={x + 5.1} y={y} width="1.8" height="4.2" fill={cinta} opacity="0.28" />
        </g>
      ))}
      <rect x="41" y="10" width="12" height="11" rx="1.2" fill="#F97316" />
      <rect x="46.1" y="10" width="1.8" height="4.2" fill={tinta} opacity="0.35" />
      <rect x="10" y="48.9" width="44" height="2.6" fill={caja} />
      <rect x="10" y="53.6" width="44" height="1.6" fill={caja} />
    </svg>
  );
}

/** Logo completo para las barras oscuras: ícono + GESTOR·MAYORISTA. */
export function MarcaLogo({ className = "" }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <MarcaIcono size={22} className="shrink-0" />
      <span className="font-['Archivo_Narrow'] font-bold text-[15px] tracking-[0.08em] text-white whitespace-nowrap">
        GESTOR<span className="text-[#F97316]">·</span>MAYORISTA
      </span>
    </span>
  );
}
