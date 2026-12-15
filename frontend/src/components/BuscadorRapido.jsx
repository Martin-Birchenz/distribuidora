import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, CornerDownLeft } from "lucide-react";
import api from "../config/api";
import { importe } from "../utils/formato";

/**
 * Buscador rápido (Ctrl+K): ir a una pantalla, hacer una acción o encontrar
 * un comercio, un pedido o un artículo, todo con el teclado.
 */
export default function BuscadorRapido({ onCerrar, secciones, acciones }) {
  const navigate = useNavigate();
  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState({ comercios: [], pedidos: [], articulos: [] });
  const [activo, setActivo] = useState(0);
  const inputRef = useRef(null);
  const listaRef = useRef(null);

  // Se monta cada vez que se abre, así arranca vacío
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Búsqueda en el servidor (desde 2 letras), esperando a que se deje de tipear
  useEffect(() => {
    const q = texto.trim();
    if (q.length < 2) return undefined;
    let vigente = true;
    const t = setTimeout(() => {
      const puede = (id) => secciones.some((s) => s.id === id);
      Promise.all([
        puede("cuentas-corrientes") || puede("preventa")
          ? api.get("/internal/clientes", { params: { q } }).then((r) => r.data.data || []).catch(() => [])
          : [],
        puede("pedidos")
          ? api
              .get("/internal/pedidos", { params: { q, pagina: 1, por_pagina: 5 } })
              .then((r) => r.data.data?.items || [])
              .catch(() => [])
          : [],
        puede("catalogo")
          ? api
              .get("/internal/productos", { params: { q, pagina: 1, por_pagina: 5 } })
              .then((r) => r.data.data?.items || [])
              .catch(() => [])
          : [],
      ]).then(([comercios, pedidos, articulos]) => {
        if (vigente) setResultados({ comercios: comercios.slice(0, 5), pedidos, articulos });
      });
    }, 220);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [texto, secciones]);

  const opciones = useMemo(() => {
    const q = texto.trim().toLowerCase();
    const coincide = (s) => !q || s.toLowerCase().includes(q);
    const lista = [];
    acciones.filter((a) => coincide(a.label)).forEach((a) => lista.push({ grupo: "Acciones", ...a }));
    secciones
      .filter((s) => coincide(s.label) || coincide(s.grupo || ""))
      .forEach((s) => lista.push({ grupo: "Ir a", id: `ir-${s.id}`, label: s.label, detalle: s.grupo, to: s.to, icono: s.icono }));
    if (q.length >= 2) {
      const destinoComercio = secciones.some((s) => s.id === "cuentas-corrientes") ? "/app/cuentas-corrientes" : "/app/preventa";
      resultados.comercios.forEach((c) =>
        lista.push({
          grupo: "Comercios",
          id: `c-${c.id}`,
          label: c.nombre_fantasia,
          detalle: [c.zona_reparto, c.current_balance > 0 ? `debe $ ${importe(c.current_balance)}` : null].filter(Boolean).join(" · "),
          to: `${destinoComercio}?cliente=${c.id}`,
        }),
      );
      resultados.pedidos.forEach((p) =>
        lista.push({
          grupo: "Pedidos",
          id: `p-${p.id}`,
          label: `${p.numero_pedido} · ${p.cliente_nombre || "Mostrador"}`,
          detalle: `$ ${importe(p.total)}`,
          to: `/app/pedidos?q=${encodeURIComponent(p.numero_pedido)}`,
        }),
      );
      resultados.articulos.forEach((a) =>
        lista.push({
          grupo: "Artículos",
          id: `a-${a.id}`,
          label: a.nombre,
          detalle: `${a.sku} · stock ${a.stock_actual}`,
          to: `/app/catalogo?q=${encodeURIComponent(a.sku)}`,
        }),
      );
    }
    return lista;
  }, [texto, acciones, secciones, resultados]);

  useEffect(() => {
    listaRef.current?.querySelector(`[data-indice="${activo}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activo]);

  const elegir = (op) => {
    onCerrar();
    if (op.accion) op.accion();
    else if (op.to) navigate(op.to);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActivo((i) => Math.min(i + 1, opciones.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActivo((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && opciones[activo]) {
      e.preventDefault();
      elegir(opciones[activo]);
    } else if (e.key === "Escape") {
      onCerrar();
    }
  };

  let grupoAnterior = null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:pt-[12vh] print:hidden" role="presentation">
      <div className="absolute inset-0 bg-[#16191D]/55" onClick={onCerrar} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buscador rápido"
        className="relative w-full max-w-xl bg-white border border-slate-300 shadow-2xl"
      >
        <div className="flex items-center gap-2 px-3 border-b border-slate-300">
          <Search className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setActivo(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Buscá un comercio, pedido o artículo, o escribí adónde ir…"
            className="flex-1 h-12 text-sm outline-none bg-transparent"
            role="combobox"
            aria-expanded="true"
            aria-controls="buscador-opciones"
            aria-activedescendant={opciones[activo] ? `op-${opciones[activo].id}` : undefined}
          />
          <kbd className="hidden sm:inline text-[10px] text-slate-500 border border-slate-300 px-1.5 py-0.5">Esc</kbd>
        </div>
        <ul id="buscador-opciones" ref={listaRef} role="listbox" className="max-h-[60vh] overflow-y-auto py-1">
          {opciones.length === 0 && (
            <li className="px-4 py-6 text-sm text-slate-500 text-center">
              {texto.trim().length >= 2 ? "Sin resultados." : "Escribí para buscar."}
            </li>
          )}
          {opciones.map((op, i) => {
            const titulo = op.grupo !== grupoAnterior ? op.grupo : null;
            grupoAnterior = op.grupo;
            const Icono = op.icono;
            return (
              <li key={op.id} role="presentation">
                {titulo && (
                  <div className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">{titulo}</div>
                )}
                <div
                  id={`op-${op.id}`}
                  role="option"
                  aria-selected={i === activo}
                  data-indice={i}
                  onMouseMove={() => setActivo(i)}
                  onClick={() => elegir(op)}
                  className={`mx-1 px-2.5 py-2 flex items-center gap-2.5 cursor-pointer ${
                    i === activo ? "bg-indigo-600 text-white" : "text-slate-800"
                  }`}
                >
                  {Icono ? (
                    <Icono className={`w-4 h-4 shrink-0 ${i === activo ? "text-white" : "text-slate-500"}`} aria-hidden="true" />
                  ) : (
                    <span className="w-4" />
                  )}
                  <span className="flex-1 min-w-0 truncate text-sm">{op.label}</span>
                  {op.detalle && (
                    <span className={`text-xs truncate max-w-[45%] ${i === activo ? "text-indigo-100" : "text-slate-500"}`}>{op.detalle}</span>
                  )}
                  {op.atajo && (
                    <kbd className={`text-[10px] border px-1 ${i === activo ? "border-indigo-300" : "border-slate-300 text-slate-500"}`}>{op.atajo}</kbd>
                  )}
                  {i === activo && <CornerDownLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden sm:flex gap-4 px-3 py-1.5 border-t border-slate-200 text-[11px] text-slate-500">
          <span>↑↓ moverse</span>
          <span>Enter abrir</span>
          <span>Esc cerrar</span>
        </div>
      </div>
    </div>
  );
}
