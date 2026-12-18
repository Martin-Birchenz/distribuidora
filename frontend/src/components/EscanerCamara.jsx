import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Dialogo } from "./ui";
import { puedeEscanearConCamara } from "../utils/barras";

const FORMATOS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "codabar"];

/**
 * Botón que abre la cámara del celular para leer códigos de barras.
 * `onLeer(codigo)` devuelve un texto para mostrar (por ejemplo "Agua 1,5 L +6") o nada.
 * Con `continuo` la cámara queda abierta para leer uno tras otro (conteo, compras);
 * si no, se cierra con la primera lectura.
 * Solo aparece en navegadores que pueden leer códigos (Chrome en Android, entre otros).
 */
export default function EscanerCamara({ onLeer, continuo = false, className = "" }) {
  const [abierto, setAbierto] = useState(false);
  if (!puedeEscanearConCamara()) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className={`inline-flex items-center justify-center gap-1.5 h-10 px-3 border border-slate-300 bg-white text-sm text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0 ${className}`}
        aria-label="Escanear con la cámara"
        title="Escanear con la cámara"
      >
        <Camera size={16} />
        <span className="hidden sm:inline">Cámara</span>
      </button>
      {abierto && <VistaCamara onLeer={onLeer} continuo={continuo} onCerrar={() => setAbierto(false)} />}
    </>
  );
}

function VistaCamara({ onLeer, continuo, onCerrar }) {
  const video = useRef(null);
  const [estado, setEstado] = useState("Abriendo la cámara…");
  const [ultimos, setUltimos] = useState([]);
  const leerRef = useRef(onLeer);
  const cerrarRef = useRef(onCerrar);
  useEffect(() => {
    leerRef.current = onLeer;
    cerrarRef.current = onCerrar;
  });

  useEffect(() => {
    let flujo = null;
    let activo = true;
    let ultimo = { codigo: "", en: 0 };
    (async () => {
      try {
        const soportados = await window.BarcodeDetector.getSupportedFormats();
        const detector = new window.BarcodeDetector({ formats: FORMATOS.filter((f) => soportados.includes(f)) });
        flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (!activo) return;
        video.current.srcObject = flujo;
        await video.current.play();
        setEstado("Apuntá al código de barras");
        const mirar = async () => {
          if (!activo) return;
          try {
            const vistos = await detector.detect(video.current);
            const codigo = vistos[0]?.rawValue?.trim();
            // El mismo código no se cuenta dos veces seguidas sin apartar la cámara
            if (codigo && !(codigo === ultimo.codigo && Date.now() - ultimo.en < 1800)) {
              ultimo = { codigo, en: Date.now() };
              navigator.vibrate?.(60);
              const texto = leerRef.current(codigo);
              if (!continuo) {
                cerrarRef.current();
                return;
              }
              setUltimos((u) => [texto || codigo, ...u].slice(0, 4));
            } else if (codigo) {
              ultimo.en = Date.now();
            }
          } catch {
            /* cuadro sin imagen todavía */
          }
          setTimeout(mirar, 180);
        };
        mirar();
      } catch (e) {
        setEstado(
          e?.name === "NotAllowedError"
            ? "No hay permiso para usar la cámara. Habilitalo en el candado de la barra de direcciones."
            : "No se pudo abrir la cámara de este dispositivo.",
        );
      }
    })();
    return () => {
      activo = false;
      flujo?.getTracks().forEach((t) => t.stop());
    };
  }, [continuo]);

  return (
    <Dialogo titulo="Escanear código" onCerrar={onCerrar} ancho="max-w-md">
      <div className="relative bg-black aspect-[4/3] overflow-hidden">
        <video ref={video} className="w-full h-full object-cover" muted playsInline />
        <div className="absolute inset-x-8 top-1/2 h-0.5 bg-[#F97316] shadow-[0_0_8px_#F97316]" aria-hidden="true" />
      </div>
      <p className="mt-3 text-sm text-slate-600" role="status">
        {estado}
      </p>
      {continuo && (
        <>
          <ul className="mt-2 space-y-1">
            {ultimos.map((t, i) => (
              <li key={`${t}-${i}`} className={`text-sm ${i === 0 ? "font-semibold text-emerald-700" : "text-slate-500"}`}>
                ✓ {t}
              </li>
            ))}
          </ul>
          <button type="button" onClick={onCerrar} className="mt-3 w-full h-10 bg-[#16191D] text-white text-sm font-semibold cursor-pointer">
            Listo
          </button>
        </>
      )}
    </Dialogo>
  );
}
