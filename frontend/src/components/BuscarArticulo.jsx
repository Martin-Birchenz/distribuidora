import { useEffect, useRef, useState } from "react";
import api from "../config/api";
import { importe } from "../utils/formato";

/** Campo para buscar un artículo por nombre, código o marca y elegirlo con el teclado. */
export default function BuscarArticulo({ onElegir, placeholder = "Buscar artículo por nombre o código…", autoFocus = false, excluir = [] }) {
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

  const elegir = (p) => {
    onElegir(p);
    setTexto("");
    setItems([]);
    setAbierto(false);
    ref.current?.focus();
  };

  return (
    <div className="relative">
      <input
        ref={ref}
        autoFocus={autoFocus}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          if (e.target.value.trim().length < 2) setAbierto(false);
        }}
        onKeyDown={(e) => {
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
  );
}
