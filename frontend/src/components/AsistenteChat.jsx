import { useEffect, useRef, useState } from "react";
import { MessageCircleQuestion, Send, X } from "lucide-react";
import api from "../config/api";
import { btn } from "../utils/estilos";
import { Cargando } from "./ui";

const SUGERENCIAS = [
  "¿Quién me debe más plata?",
  "¿Cuánto vendí esta semana?",
  "¿Qué me conviene reponer?",
  "¿Qué artículos me dejan más ganancia este mes?",
  "¿Cómo cargo una compra?",
];

/** Preguntas de Administración sobre su distribuidora o sobre cómo usar el sistema. Solo consulta. */
export default function AsistenteChat() {
  const [abierto, setAbierto] = useState(false);
  const [mensajes, setMensajes] = useState([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const fin = useRef(null);

  useEffect(() => {
    fin.current?.scrollIntoView({ block: "end" });
  }, [mensajes, abierto, enviando]);
  useEffect(() => {
    if (!abierto) return undefined;
    const esc = (e) => e.key === "Escape" && setAbierto(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [abierto]);

  const enviar = async (pregunta) => {
    const t = pregunta.trim();
    if (!t || enviando) return;
    const historial = mensajes.filter((m) => !m.error).slice(-6);
    const sumar = (m) => setMensajes((p) => [...p, m]);
    sumar({ rol: "user", texto: t });
    setTexto("");
    setEnviando(true);
    try {
      const { data } = await api.post("/internal/inteligencia/asistente", { mensaje: t, historial });
      sumar({ rol: "assistant", texto: data.data.respuesta });
    } catch (e) {
      sumar({ rol: "assistant", texto: e.response?.data?.message || "No pude responder. Revisá la conexión y probá de nuevo.", error: true });
    } finally {
      setEnviando(false);
    }
  };

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Abrir el asistente"
        className="print:hidden fixed bottom-12 right-4 z-30 inline-flex items-center gap-2 h-11 px-3.5 rounded bg-[#16191D] text-white text-[13px] font-semibold shadow-lg hover:bg-[#2A2F36] cursor-pointer"
      >
        <MessageCircleQuestion className="w-5 h-5 text-[#F97316]" aria-hidden="true" />
        <span className="hidden sm:inline">Preguntale al asistente</span>
      </button>
    );
  }
  return (
    <section
      role="dialog"
      aria-label="Asistente"
      className="print:hidden fixed z-50 bottom-0 right-0 sm:bottom-4 sm:right-4 w-full sm:w-[400px] h-[78vh] sm:h-[560px] bg-white border border-slate-300 shadow-2xl flex flex-col"
    >
      <header className="flex items-center justify-between px-4 py-3 bg-[#16191D] text-white">
        <div>
          <h2 className="text-sm font-semibold">Asistente</h2>
          <p className="text-xs text-[#B5BBC3]">Solo consulta: no modifica nada</p>
        </div>
        <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="p-2 rounded hover:bg-[#2A2F36] cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-slate-50 text-sm" aria-live="polite">
        {mensajes.length === 0 && (
          <>
            <p className="text-slate-600">Preguntame sobre tu distribuidora o cómo usar el sistema. Por ejemplo:</p>
            {SUGERENCIAS.map((s) => (
              <button key={s} type="button" onClick={() => enviar(s)} className="block w-full text-left bg-white border border-slate-300 rounded px-3 py-2 hover:border-slate-500 cursor-pointer">
                {s}
              </button>
            ))}
          </>
        )}
        {mensajes.map((m, i) => (
          <p
            key={i}
            className={`w-fit max-w-[85%] whitespace-pre-wrap rounded px-3 py-2 ${
              m.rol === "user" ? "ml-auto bg-[#16191D] text-white" : m.error ? "bg-rose-50 text-rose-800 border border-rose-200" : "bg-white border border-slate-300"
            }`}
          >
            {m.texto}
          </p>
        ))}
        {enviando && <Cargando texto="Pensando…" />}
        <div ref={fin} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          enviar(texto);
        }}
        className="flex items-center gap-2 p-3 border-t border-slate-300"
      >
        <input
          autoFocus
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={1000}
          placeholder="Escribí tu pregunta…"
          aria-label="Tu pregunta"
          className="flex-1 min-w-0 h-9 border border-slate-300 rounded px-3 text-sm"
        />
        <button type="submit" disabled={enviando || !texto.trim()} aria-label="Enviar" className={btn.senal}>
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
}
