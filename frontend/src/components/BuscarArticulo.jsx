import { useEffect, useRef, useState } from "react";
import Miniatura from "./Miniatura";
import api from "../config/api";
import { importe } from "../utils/formato";
import { leerMultiplicador } from "../utils/barras";
import EscanerCamara from "./EscanerCamara";

// Parece un código leído (o "3*código"): sin espacios, con al menos 4 caracteres
const PARECE_CODIGO = /^(\d{1,4}\s*\*\s*)?[0-9A-Za-z-]{4,32}$/;

/**
 * Campo para buscar un artículo por nombre, código o marca y elegirlo con el teclado.
 * Con un lector de códigos (o la cámara, si `conCamara`), el artículo se elige solo:
 * `onElegir(producto, cantidad)`, donde cantidad es lo que suma la lectura (la caja, sus unidades).
 */
export default function BuscarArticulo({ onElegir, placeholder = "Buscar artículo por nombre o código…", autoFocus = false, excluir = [], conCamara = false }) {
  const [texto, setTexto] = useState("");
  const [items, setItems] = useState([]);
  const [activo, setActivo] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const q = texto.trim();
    if (q.length < 2) return undefined;
    let vigente = true;
    const t = setTimeout(() => {
      api
        .get("/internal/productos", { params: { q, pagina: 1, por_pagina: 8 } })
        .then(({ data }) => {
          if (!vigente) return;
          setItems((data.data?.items || []).filter((p) => !excluir.includes(p.id)));
          setActivo(0);
          setAbierto(true);
        })
        .catch(() => {});
    }, 200);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [texto, excluir]);

  /** Busca el código exacto en el servidor (principal, de caja o SKU). Devuelve true si lo encontró. */
  const porCodigo = async (texto) => {
    const { veces, codigo } = leerMultiplicador(texto);
    try {
      const { data } = await api.get(`/internal/productos/por-codigo/${encodeURIComponent(codigo)}`);
      const r = data.data;
      onElegir(r.producto, r.cantidad * veces, r.descripcion);
      setTexto("");
      setItems([]);
      setAbierto(false);
      ref.current?.focus();
      return true;
    } catch {
      return false;
    }
  };

  const elegir = (p) => {
    onElegir(p, 1);
    setTexto("");
    setItems([]);
    setAbierto(false);
    ref.current?.focus();
  };

  return (
    <div className="relative flex gap-2">
      <div className="relative flex-1">
      <input
        ref={ref}
        autoFocus={autoFocus}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          if (e.target.value.trim().length < 2) setAbierto(false);
        }}
        onKeyDown={async (e) => {
          // Lector de códigos: manda el código y Enter enseguida, antes de que aparezca la lista
          if (e.key === "Enter" && PARECE_CODIGO.test(texto.trim())) {
            e.preventDefault();
            if (await porCodigo(texto.trim())) return;
            if (abierto && items.length) elegir(items[activo]);
            return;
          }
          if (!abierto || !items.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActivo((i) => Math.min(i + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActivo((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            elegir(items[activo]);
          } else if (e.key === "Escape") setAbierto(false);
        }}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        placeholder={placeholder}
        className="w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm"
        role="combobox"
        aria-expanded={abierto}
        aria-autocomplete="list"
      />
      {abierto && (
        <ul role="listbox" className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-300 shadow-lg max-h-72 overflow-y-auto">
          {items.length === 0 ? (
            <li className="px-3 py-2 text-sm text-slate-500">Sin resultados</li>
          ) : (
            items.map((p, i) => (
              <li
                key={p.id}
                role="option"
                aria-selected={i === activo}
                onMouseDown={(e) => {
                  e.preventDefault();
                  elegir(p);
                }}
                onMouseMove={() => setActivo(i)}
                className={`px-3 py-2 cursor-pointer flex items-center gap-3 text-sm ${i === activo ? "bg-indigo-600 text-white" : ""}`}
              >
                <span className={`cifra text-xs w-20 shrink-0 ${i === activo ? "text-indigo-100" : "text-slate-500"}`}>{p.sku}</span>
                <Miniatura src={p.image_url} tam="w-7 h-7" />
                <span className="flex-1 truncate">{p.nombre}</span>
                <span className={`cifra text-xs shrink-0 ${i === activo ? "text-indigo-100" : "text-slate-500"}`}>
                  stock {p.stock_actual} · costo {importe(p.costo_reposicion)}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
      </div>
      {conCamara && (
        <EscanerCamara
          continuo
          onLeer={(codigo) => {
            porCodigo(codigo);
          }}
        />
      )}
    </div>
  );
}
