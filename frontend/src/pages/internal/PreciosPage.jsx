import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Search, Undo2 } from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { AvisoMigracion, Dialogo, Encabezado, MenuMas } from "../../components/ui";
import BuscarArticulo from "../../components/BuscarArticulo";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { importe, fechaDia, fechaHora } from "../../utils/formato";
import { textoPromo } from "../../utils/promos";

const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";
const VISTAS = [
  ["promos", "Promociones"],
  ["aumentos", "Aumentos de precios"],
  ["bonificaciones", "Bonificación por comercio"],
  ["dolar", "Dólar"],
];
const LISTAS = [
  ["MINORISTA", "Minorista"],
  ["MAYORISTA", "Mayorista"],
  ["ESPECIAL", "Especial"],
];
const ESTADO = {
  VIGENTE: { label: "Vigente", punto: "#16A34A" },
  PROGRAMADA: { label: "Programada", punto: "#4F46E5" },
  PAUSADA: { label: "Pausada", punto: "#94A3B8" },
  TERMINADA: { label: "Terminada", punto: "#64748B" },
};

function Pestanas({ vista, setVista }) {
  return (
    <div className="flex flex-wrap gap-1 border-b border-slate-300">
      {VISTAS.map(([k, l]) => (
        <button
          key={k}
          type="button"
          onClick={() => setVista(k)}
          className={`px-3 py-2 text-sm -mb-px border-b-2 cursor-pointer ${vista === k ? "border-indigo-600 text-slate-900 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export default function PreciosPage() {
  const [params, setParams] = useSearchParams();
  const vista = VISTAS.some(([k]) => k === params.get("p")) ? params.get("p") : "promos";
  const setVista = (k) => setParams(k === "promos" ? {} : { p: k }, { replace: true });
  return (
    <div className="space-y-4">
      <Encabezado titulo="Precios y promos" bajada="Promociones por cantidad, aumentos masivos con vista previa y bonificaciones" />
      <Pestanas vista={vista} setVista={setVista} />
      {vista === "promos" && <Promociones />}
      {vista === "aumentos" && <Aumentos />}
      {vista === "bonificaciones" && <Bonificaciones />}
      {vista === "dolar" && <Dolar />}
    </div>
  );
}

// ───────────────────────── Promociones ─────────────────────────

function alcanceTexto(p) {
  if (p.alcance === "PRODUCTO") return p.producto_nombre || "Un artículo";
  if (p.alcance === "CATEGORIA") return `Categoría ${p.categoria_nombre || ""}`;
  if (p.alcance === "MARCA") return `Marca ${p.marca}`;
  return "Todo el catálogo";
}

function Promociones() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [lista, setLista] = useState(null);
  const [falta, setFalta] = useState(null);
  // Desde Depósito → Vencimientos: «Armar promo para liquidar» abre la promo con el artículo elegido
  const [editando, setEditando] = useState(() =>
    params.get("nueva") ? { alcance: "PRODUCTO", producto_id: Number(params.get("nueva")), producto_nombre: params.get("nombre") || "", porcentaje: 20, nombre: "Liquidación por vencimiento" } : null,
  );
  const cerrarEdicion = () => {
    setEditando(null);
    if (params.get("nueva")) setParams({}, { replace: true });
  };

  const cargar = useCallback(
    () =>
      api
        .get("/internal/promociones")
        .then(({ data }) => setLista(data.data))
        .catch((err) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err))),
    [toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const activar = (p, activa) =>
    api
      .patch(`/internal/promociones/${p.id}/activa`, { activa })
      .then(() => {
        toast.success(activa ? "Promoción activada" : "Promoción pausada");
        cargar();
      })
      .catch((err) => toast.fromError(err));
  const eliminar = (p) =>
    api
      .delete(`/internal/promociones/${p.id}`)
      .then(() => {
        toast.success("Promoción eliminada. Los pedidos ya hechos no cambian.");
        cargar();
      })
      .catch((err) => toast.fromError(err));

  if (falta) return <AvisoMigracion mensaje={falta} />;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-600 flex-1 min-w-[16rem]">
          Se aplican solas en la preventa, el portal y el bot. A cada renglón se le aplica la que más le conviene al cliente (no se suman).
        </p>
        <button type="button" className={btn.primario} onClick={() => setEditando({})}>
          <Plus size={15} /> Nueva promoción
        </button>
      </div>
      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3">Promoción</th>
              <th className="py-2 px-3">A qué aplica</th>
              <th className="py-2 px-3">Listas</th>
              <th className="py-2 px-3">Vigencia</th>
              <th className="py-2 px-3">Estado</th>
              <th className="py-2 px-3 w-12" />
            </tr>
          </thead>
          <tbody>
            {lista === null ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500">
                  Cargando…
                </td>
              </tr>
            ) : lista.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-600">
                  Todavía no hay promociones. Probá con una escala: «5% desde 6 unidades» y «10% desde 12» del mismo artículo.
                </td>
              </tr>
            ) : (
              lista.map((p) => (
                <tr key={p.id} className="border-b border-slate-200">
                  <td className="py-2 px-3">
                    <button type="button" className="font-medium text-slate-900 hover:underline cursor-pointer text-left" onClick={() => setEditando(p)}>
                      {textoPromo(p)}
                    </button>
                    {p.nombre && <div className="text-xs text-slate-500">{textoPromo({ ...p, nombre: null })}</div>}
                  </td>
                  <td className="py-2 px-3">{alcanceTexto(p)}</td>
                  <td className="py-2 px-3 text-slate-600">{p.listas?.length ? p.listas.map((l) => l[0] + l.slice(1).toLowerCase()).join(", ") : "Todas"}</td>
                  <td className="py-2 px-3 cifra text-slate-600 whitespace-nowrap">
                    {p.desde || p.hasta ? `${p.desde ? fechaDia(p.desde) : "…"} → ${p.hasta ? fechaDia(p.hasta) : "…"}` : "Sin fecha"}
                  </td>
                  <td className="py-2 px-3">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span aria-hidden="true" className="w-2 h-2" style={{ backgroundColor: ESTADO[p.estado].punto }} />
                      {ESTADO[p.estado].label}
                    </span>
                  </td>
                  <td className="py-2 px-3 text-right">
                    <MenuMas etiqueta={`Acciones de ${textoPromo(p)}`}>
                      <button type="button" className="block w-full text-left px-3 py-2 text-sm hover:bg-slate-100" onClick={() => setEditando(p)}>
                        Editar
                      </button>
                      <button type="button" className="block w-full text-left px-3 py-2 text-sm hover:bg-slate-100" onClick={() => setEditando({ ...p, id: undefined })}>
                        Duplicar
                      </button>
                      <button type="button" className="block w-full text-left px-3 py-2 text-sm hover:bg-slate-100" onClick={() => activar(p, !p.activa)}>
                        {p.activa ? "Pausar" : "Activar"}
                      </button>
                      <button type="button" className="block w-full text-left px-3 py-2 text-sm text-rose-700 hover:bg-rose-50" onClick={() => eliminar(p)}>
                        Eliminar
                      </button>
                    </MenuMas>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {editando && <EditarPromo inicial={editando} onCerrar={cerrarEdicion} onListo={cargar} />}
    </div>
  );
}

function EditarPromo({ inicial, onCerrar, onListo }) {
  const toast = useToast();
  const [f, setF] = useState(() => ({
    nombre: inicial.nombre || "",
    tipo: inicial.tipo || "DESCUENTO",
    alcance: inicial.alcance || "PRODUCTO",
    producto_id: inicial.producto_id || null,
    producto_nombre: inicial.producto_nombre || "",
    categoria_id: inicial.categoria_id || "",
    marca: inicial.marca || "",
    listas: inicial.listas || [],
    porcentaje: inicial.porcentaje ?? "",
    cantidad_minima: inicial.cantidad_minima ?? 1,
    lleva: inicial.lleva ?? 12,
    paga: inicial.paga ?? 11,
    desde: inicial.desde || "",
    hasta: inicial.hasta || "",
    activa: inicial.activa ?? true,
  }));
  const [categorias, setCategorias] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    api.get("/internal/categorias").then(({ data }) => setCategorias(data.data || [])).catch(() => {});
  }, []);
  const vista = textoPromo({
    ...f,
    nombre: f.nombre.trim() || null,
    porcentaje: Number(f.porcentaje || 0),
    cantidad_minima: Number(f.cantidad_minima || 1),
  });

  const guardar = () => {
    const body = {
      nombre: f.nombre.trim() || null,
      tipo: f.tipo,
      alcance: f.alcance,
      producto_id: f.producto_id,
      categoria_id: f.categoria_id ? Number(f.categoria_id) : null,
      marca: f.marca.trim() || null,
      listas: f.listas,
      porcentaje: f.tipo === "DESCUENTO" ? Number(f.porcentaje) : null,
      cantidad_minima: Number(f.cantidad_minima || 1),
      lleva: f.tipo === "LLEVA_PAGA" ? Number(f.lleva) : null,
      paga: f.tipo === "LLEVA_PAGA" ? Number(f.paga) : null,
      desde: f.desde || null,
      hasta: f.hasta || null,
      activa: f.activa,
    };
    setGuardando(true);
    (inicial.id ? api.put(`/internal/promociones/${inicial.id}`, body) : api.post("/internal/promociones", body))
      .then(() => {
        toast.success(inicial.id ? "Promoción guardada" : "Promoción creada: ya se aplica en los pedidos");
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setGuardando(false));
  };

  return (
    <Dialogo
      titulo={inicial.id ? "Editar promoción" : "Nueva promoción"}
      onCerrar={onCerrar}
      ancho="max-w-xl"
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={guardando} onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="grid grid-cols-2 gap-2">
          {[
            ["DESCUENTO", "% de descuento", "Desde cierta cantidad (escalas)"],
            ["LLEVA_PAGA", "Lleva X, paga Y", "Ej.: 12x11, 3x2"],
          ].map(([k, t, d]) => (
            <button
              key={k}
              type="button"
              onClick={() => set("tipo", k)}
              className={`text-left border p-2.5 cursor-pointer ${f.tipo === k ? "border-indigo-600 bg-indigo-50" : "border-slate-300 hover:bg-slate-50"}`}
            >
              <div className="font-semibold text-slate-900">{t}</div>
              <div className="text-xs text-slate-600">{d}</div>
            </button>
          ))}
        </div>

        {f.tipo === "DESCUENTO" ? (
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className={etiqueta}>Descuento (%)</span>
              <input className={`${campo} cifra`} type="number" min="0.5" max="99" step="0.5" value={f.porcentaje} onChange={(e) => set("porcentaje", e.target.value)} autoFocus />
            </label>
            <label>
              <span className={etiqueta}>Desde cuántas unidades</span>
              <input className={`${campo} cifra`} type="number" min="1" step="1" value={f.cantidad_minima} onChange={(e) => set("cantidad_minima", e.target.value)} />
            </label>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <label>
              <span className={etiqueta}>Lleva</span>
              <input className={`${campo} cifra`} type="number" min="2" step="1" value={f.lleva} onChange={(e) => set("lleva", e.target.value)} />
            </label>
            <label>
              <span className={etiqueta}>Paga</span>
              <input className={`${campo} cifra`} type="number" min="1" step="1" value={f.paga} onChange={(e) => set("paga", e.target.value)} />
            </label>
          </div>
        )}

        <label className="block">
          <span className={etiqueta}>A qué artículos</span>
          <select className={campo} value={f.alcance} onChange={(e) => set("alcance", e.target.value)}>
            <option value="PRODUCTO">Un artículo</option>
            <option value="CATEGORIA">Una categoría</option>
            <option value="MARCA">Una marca</option>
            <option value="TODOS">Todo el catálogo</option>
          </select>
        </label>
        {f.alcance === "PRODUCTO" &&
          (f.producto_id ? (
            <div className="flex items-center justify-between border border-slate-300 px-3 py-2">
              <span className="font-medium">{f.producto_nombre}</span>
              <button type="button" className="text-xs text-indigo-700 underline cursor-pointer" onClick={() => setF((x) => ({ ...x, producto_id: null, producto_nombre: "" }))}>
                Cambiar
              </button>
            </div>
          ) : (
            <BuscarArticulo onElegir={(p) => setF((x) => ({ ...x, producto_id: p.id, producto_nombre: p.nombre }))} />
          ))}
        {f.alcance === "CATEGORIA" && (
          <select className={campo} value={f.categoria_id} onChange={(e) => set("categoria_id", e.target.value)}>
            <option value="">Elegí la categoría…</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        )}
        {f.alcance === "MARCA" && <input className={campo} placeholder="Marca (igual que en los artículos)" value={f.marca} onChange={(e) => set("marca", e.target.value)} />}

        <div>
          <span className={etiqueta}>Para qué listas de precios</span>
          <div className="flex flex-wrap gap-3">
            {LISTAS.map(([k, l]) => (
              <label key={k} className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={f.listas.includes(k)}
                  onChange={(e) => set("listas", e.target.checked ? [...f.listas, k] : f.listas.filter((x) => x !== k))}
                />
                {l}
              </label>
            ))}
            <span className="text-xs text-slate-500">{f.listas.length ? "" : "(ninguna marcada = todas)"}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className={etiqueta}>Desde (opcional)</span>
            <input className={`${campo} cifra`} type="date" value={f.desde} onChange={(e) => set("desde", e.target.value)} />
          </label>
          <label>
            <span className={etiqueta}>Hasta (opcional)</span>
            <input className={`${campo} cifra`} type="date" value={f.hasta} onChange={(e) => set("hasta", e.target.value)} />
          </label>
        </div>
        <label className="block">
          <span className={etiqueta}>Nombre para mostrar (opcional)</span>
          <input className={campo} maxLength={80} placeholder="Ej.: Promo verano" value={f.nombre} onChange={(e) => set("nombre", e.target.value)} />
        </label>
        <p className="border-l-4 border-orange-500 bg-orange-50 px-3 py-2 text-slate-800">
          Así lo ven el preventista, el portal y el remito: <strong>{vista}</strong>
        </p>
      </div>
    </Dialogo>
  );
}

// ───────────────────────── Aumentos ─────────────────────────

function Aumentos() {
  const toast = useToast();
  const [f, setF] = useState({ alcance: "CATEGORIA", categoria_id: "", marca: "", proveedor_id: "", porcentaje: "", redondeo: 10, campos: ["precio_minorista", "precio_mayorista", "precio_especial"] });
  const [categorias, setCategorias] = useState([]);
  const [proveedores, setProveedores] = useState(null);
  const [previa, setPrevia] = useState(null);
  const [lotes, setLotes] = useState([]);
  const [falta, setFalta] = useState(null);
  const [trabajando, setTrabajando] = useState(false);
  const set = (k, v) => {
    setF((x) => ({ ...x, [k]: v }));
    setPrevia(null);
  };
  const cargarLotes = useCallback(
    () =>
      api
        .get("/internal/precios/cambios")
        .then(({ data }) => setLotes(data.data))
        .catch((err) => esFaltaMigracion(err) && setFalta(err.response.data.message)),
    [],
  );
  useEffect(() => {
    api.get("/internal/categorias").then(({ data }) => setCategorias(data.data || [])).catch(() => {});
    api.get("/internal/proveedores").then(({ data }) => setProveedores(data.data)).catch(() => setProveedores([]));
    const t = setTimeout(cargarLotes, 0);
    return () => clearTimeout(t);
  }, [cargarLotes]);

  const body = () => ({
    alcance: f.alcance,
    categoria_id: f.categoria_id ? Number(f.categoria_id) : undefined,
    marca: f.marca || undefined,
    proveedor_id: f.proveedor_id ? Number(f.proveedor_id) : undefined,
    porcentaje: Number(String(f.porcentaje).replace(",", ".")),
    redondeo: Number(f.redondeo),
    campos: f.campos,
  });
  const verPrevia = () => {
    setTrabajando(true);
    api
      .post("/internal/precios/aumento", body())
      .then(({ data }) => setPrevia(data.data))
      .catch((err) => toast.fromError(err))
      .finally(() => setTrabajando(false));
  };
  const deshacer = (lote) =>
    api
      .post(`/internal/precios/cambios/${lote}/deshacer`)
      .then(({ data }) => {
        toast.success(`Se volvieron ${data.data.revertidos} precios a como estaban${data.data.omitidos ? ` (${data.data.omitidos} se cambiaron después y quedaron)` : ""}`);
        cargarLotes();
      })
      .catch((err) => toast.fromError(err));
  const aplicar = () => {
    setTrabajando(true);
    api
      .post("/internal/precios/aumento", { ...body(), confirmar: true })
      .then(({ data }) => {
        toast.success(`${data.data.motivo}: ${data.data.aplicados} precios actualizados`, 10000, { label: "Deshacer", onClick: () => deshacer(data.data.lote) });
        setPrevia(null);
        set("porcentaje", "");
        cargarLotes();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setTrabajando(false));
  };

  if (falta) return <AvisoMigracion mensaje={falta} />;

  const NOMBRE_CAMPO = { costo_reposicion: "Costo", precio_minorista: "Minorista", precio_mayorista: "Mayorista", precio_especial: "Especial" };
  const pct = Number(String(f.porcentaje).replace(",", "."));

  return (
    <div className="grid lg:grid-cols-[22rem_1fr] gap-4 items-start">
      <div className="bg-white border border-slate-300 p-4 space-y-3 text-sm">
        <label className="block">
          <span className={etiqueta}>A qué artículos</span>
          <select className={campo} value={f.alcance} onChange={(e) => set("alcance", e.target.value)}>
            <option value="CATEGORIA">Una categoría</option>
            <option value="MARCA">Una marca</option>
            <option value="PROVEEDOR">Los de un proveedor</option>
            <option value="TODOS">Todo el catálogo</option>
          </select>
        </label>
        {f.alcance === "CATEGORIA" && (
          <select className={campo} value={f.categoria_id} onChange={(e) => set("categoria_id", e.target.value)} aria-label="Categoría">
            <option value="">Elegí la categoría…</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        )}
        {f.alcance === "MARCA" && <input className={campo} placeholder="Marca" value={f.marca} onChange={(e) => set("marca", e.target.value)} />}
        {f.alcance === "PROVEEDOR" && (
          <select className={campo} value={f.proveedor_id} onChange={(e) => set("proveedor_id", e.target.value)} aria-label="Proveedor">
            <option value="">{proveedores ? "Elegí el proveedor…" : "Cargando…"}</option>
            {(proveedores || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre_fantasia || p.razon_social}
              </option>
            ))}
          </select>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className={etiqueta}>Porcentaje</span>
            <input
              className={`${campo} cifra`}
              inputMode="decimal"
              placeholder="Ej.: 8 o -5"
              value={f.porcentaje}
              onChange={(e) => set("porcentaje", e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && verPrevia()}
            />
          </label>
          <label>
            <span className={etiqueta}>Redondear</span>
            <select className={campo} value={f.redondeo} onChange={(e) => set("redondeo", e.target.value)}>
              <option value={0}>Centavos</option>
              <option value={1}>A $1</option>
              <option value={10}>A $10</option>
              <option value={50}>A $50</option>
              <option value={100}>A $100</option>
            </select>
          </label>
        </div>
        <div>
          <span className={etiqueta}>Qué cambiar</span>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {Object.entries(NOMBRE_CAMPO).map(([k, l]) => (
              <label key={k} className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={f.campos.includes(k)} onChange={(e) => set("campos", e.target.checked ? [...f.campos, k] : f.campos.filter((x) => x !== k))} />
                {l}
              </label>
            ))}
          </div>
        </div>
        <button type="button" className={`${btn.primario} w-full justify-center`} disabled={trabajando || !pct} onClick={verPrevia}>
          Ver cómo quedan
        </button>
        <p className="text-xs text-slate-500">Primero ves la lista con los precios nuevos; recién se aplica cuando confirmás, y se puede deshacer.</p>
      </div>

      <div className="space-y-4 min-w-0">
        {previa && (
          <div className="bg-white border border-slate-300">
            <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-slate-300">
              <div className="flex-1 min-w-[12rem]">
                <div className="font-semibold text-slate-900">{previa.motivo}</div>
                <div className="text-xs text-slate-600">
                  {previa.articulos} artículos · {previa.cambios} precios cambian
                </div>
              </div>
              <button type="button" className={btn.suave} onClick={() => setPrevia(null)}>
                Cancelar
              </button>
              <button type="button" className={btn.primario} disabled={trabajando || !previa.cambios} onClick={aplicar}>
                Aplicar a {previa.articulos} artículos
              </button>
            </div>
            <div className="overflow-x-auto max-h-[28rem]">
              <table className="w-full text-sm min-w-[560px]">
                <thead className="sticky top-0 bg-white">
                  <tr className="text-left text-xs">
                    <th className="py-2 px-3">Artículo</th>
                    {previa.campos.map((c) => (
                      <th key={c} className="py-2 px-3 text-right">
                        {NOMBRE_CAMPO[c]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previa.muestra.map((p) => (
                    <tr key={p.id} className="border-b border-slate-200">
                      <td className="py-1.5 px-3">
                        {p.nombre} <span className="text-xs text-slate-500 cifra">{p.sku}</span>
                      </td>
                      {previa.campos.map((c) => (
                        <td key={c} className="py-1.5 px-3 text-right cifra whitespace-nowrap">
                          <span className="text-slate-400">{importe(p[c].anterior)}</span> → <strong>{importe(p[c].nuevo)}</strong>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {previa.articulos > previa.muestra.length && (
                <p className="text-xs text-slate-500 px-3 py-2">Se muestran los primeros {previa.muestra.length}; se aplica a los {previa.articulos}.</p>
              )}
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-300">
          <div className="px-3 py-2.5 border-b border-slate-300 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Últimos cambios de precios</div>
          {lotes.length === 0 ? (
            <p className="text-sm text-slate-600 px-3 py-6 text-center">Todavía no hay cambios masivos.</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {lotes.map((l) => (
                <li key={l.lote} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <div className="flex-1 min-w-0">
                    <div className="text-slate-900 truncate">{l.motivo}</div>
                    <div className="text-xs text-slate-500">
                      {fechaHora(l.fecha)} · {l.productos} artículos
                    </div>
                  </div>
                  {l.deshecho_en ? (
                    <span className="text-xs text-slate-500">Deshecho</span>
                  ) : (
                    <button type="button" className={btn.chico} onClick={() => deshacer(l.lote)}>
                      <Undo2 size={13} /> Deshacer
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── Bonificaciones ─────────────────────────

function Bonificaciones() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [lista, setLista] = useState(null);
  const [falta, setFalta] = useState(null);
  const [editados, setEditados] = useState({});
  useEffect(() => {
    const t = setTimeout(
      () =>
        api
          .get("/internal/promociones/bonificaciones", { params: { q: q || undefined } })
          .then(({ data }) => setLista(data.data))
          .catch((err) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err))),
      q ? 250 : 0,
    );
    return () => clearTimeout(t);
  }, [q, toast]);
  const conBonif = useMemo(() => (lista || []).filter((c) => c.bonificacion_pct > 0).length, [lista]);

  const guardar = (c) => {
    const valor = editados[c.id];
    if (valor === undefined || Number(valor) === c.bonificacion_pct) return;
    api
      .put(`/internal/promociones/bonificaciones/${c.id}`, { bonificacion_pct: Number(String(valor).replace(",", ".") || 0) })
      .then(({ data }) => {
        setLista((xs) => xs.map((x) => (x.id === c.id ? { ...x, bonificacion_pct: data.data.bonificacion_pct } : x)));
        setEditados((x) => {
          const n = { ...x };
          delete n[c.id];
          return n;
        });
        toast.success(`${c.nombre_fantasia}: ${data.data.bonificacion_pct}% de bonificación`);
      })
      .catch((err) => toast.fromError(err));
  };

  if (falta) return <AvisoMigracion mensaje={falta} />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-600 flex-1 min-w-[16rem]">
          Un porcentaje general para un comercio, sobre su lista de precios. Si un artículo tiene una promo mejor, se aplica la promo (no se suman).
          {conBonif ? ` Hay ${conBonif} comercio${conBonif === 1 ? "" : "s"} con bonificación.` : ""}
        </p>
        <label className="relative w-full sm:w-64">
          <Search size={15} className="absolute left-2.5 top-3 text-slate-400" />
          <input className={`${campo} pl-8`} placeholder="Buscar comercio" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[520px]">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3">Comercio</th>
              <th className="py-2 px-3">Lista</th>
              <th className="py-2 px-3 w-40">Bonificación</th>
            </tr>
          </thead>
          <tbody>
            {(lista || []).map((c) => (
              <tr key={c.id} className="border-b border-slate-200">
                <td className="py-1.5 px-3">
                  {c.nombre_fantasia}
                  {c.zona_reparto && <span className="text-xs text-slate-500"> · {c.zona_reparto}</span>}
                </td>
                <td className="py-1.5 px-3 text-slate-600">{c.lista_precio_default?.[0] + c.lista_precio_default?.slice(1).toLowerCase()}</td>
                <td className="py-1.5 px-3">
                  <label className="inline-flex items-center gap-1">
                    <input
                      className="h-8 w-20 px-2 border border-slate-300 rounded text-right cifra"
                      inputMode="decimal"
                      aria-label={`Bonificación de ${c.nombre_fantasia}`}
                      value={editados[c.id] ?? (c.bonificacion_pct || "")}
                      placeholder="0"
                      onChange={(e) => setEditados((x) => ({ ...x, [c.id]: e.target.value }))}
                      onBlur={() => guardar(c)}
                      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    />
                    %
                  </label>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ───────────────────────── Costos en dólares ─────────────────────────

function Dolar() {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [falta, setFalta] = useState(null);
  const [cot, setCot] = useState("");
  const [margen, setMargen] = useState(true);
  const [redondeo, setRedondeo] = useState(10);
  const [previa, setPrevia] = useState(null);
  const [trabajando, setTrabajando] = useState(false);
  const [refs, setRefs] = useState(null);
  const [trayendo, setTrayendo] = useState(false);
  const traer = () => {
    setTrayendo(true);
    api
      .get("/internal/dolar/referencias")
      .then(({ data }) => setRefs(data.data.cotizaciones))
      .catch((err) => toast.fromError(err, "No se pudo traer la cotización: cargala a mano"))
      .finally(() => setTrayendo(false));
  };
  const cargar = useCallback(
    () =>
      api
        .get("/internal/dolar")
        .then(({ data }) => setDatos(data.data))
        .catch((err) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err))),
    [toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const enviar = (confirmar) => {
    setTrabajando(true);
    return api
      .post("/internal/dolar/actualizar", { cotizacion: Number(cot), mantener_margen: margen, redondeo: Number(redondeo), confirmar })
      .then(({ data }) => {
        if (!confirmar) return setPrevia(data.data);
        const r = data.data;
        setPrevia(null);
        setCot("");
        cargar();
        toast.success(
          `${r.motivo}: ${r.aplicados} valores actualizados`,
          10000,
          r.lote
            ? {
                label: "Deshacer",
                onClick: () =>
                  api
                    .post(`/internal/precios/cambios/${r.lote}/deshacer`)
                    .then(() => toast.success("Cambio deshecho"))
                    .catch((e) => toast.fromError(e)),
              }
            : undefined,
        );
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setTrabajando(false));
  };

  if (falta) return <AvisoMigracion mensaje={falta} />;
  if (!datos) return <p className="text-sm text-slate-500">Cargando…</p>;
  const sube = previa && previa.anterior ? ((previa.cotizacion / previa.anterior - 1) * 100).toFixed(1) : null;
  return (
    <div className="grid lg:grid-cols-[20rem_1fr] gap-4 items-start">
      <div className="bg-white border border-slate-300 p-4 space-y-3 text-sm">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Dólar cargado</div>
          <div className="cifra text-2xl font-semibold">{datos.actual ? `$ ${importe(datos.actual.valor)}` : "Sin cargar"}</div>
          {datos.actual && <div className="text-xs text-slate-500">desde el {fechaHora(datos.actual.fecha)}</div>}
          <div className="text-xs text-slate-600 mt-1">
            {datos.articulos_en_dolares
              ? `${datos.articulos_en_dolares} ${datos.articulos_en_dolares === 1 ? "artículo tiene" : "artículos tienen"} costo en dólares.`
              : "Ningún artículo tiene costo en dólares todavía: cargalo en la ficha del artículo (Catálogo) o en la planilla (columna Costo_USD)."}
          </div>
        </div>
        <label className="block">
          <span className={etiqueta}>Cotización nueva (pesos por dólar)</span>
          <input className={`${campo} cifra`} type="number" min="0" step="0.01" value={cot} onChange={(e) => (setCot(e.target.value), setPrevia(null))} placeholder="Ej.: 1450" />
        </label>
        <div>
          <button type="button" className={btn.chico} onClick={traer} disabled={trayendo}>
            {trayendo ? "Trayendo…" : "Traer cotización de hoy"}
          </button>
          {refs && (
            <div className="mt-2 grid grid-cols-2 gap-1.5" role="group" aria-label="Cotizaciones de hoy (venta)">
              {refs.map((r) => (
                <button
                  key={r.casa}
                  type="button"
                  onClick={() => (setCot(String(r.venta)), setPrevia(null))}
                  className={`text-left border px-2 py-1.5 cursor-pointer ${Number(cot) === r.venta ? "border-indigo-600 bg-indigo-50" : "border-slate-300 hover:bg-slate-50"}`}
                >
                  <span className="block text-[11px] text-slate-500">{r.nombre}</span>
                  <span className="cifra font-semibold">$ {importe(r.venta)}</span>
                </button>
              ))}
              <span className="col-span-2 text-[11px] text-slate-500">Valores de venta, de dolarapi.com. Tocá uno para usarlo.</span>
            </div>
          )}
        </div>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5" checked={margen} onChange={(e) => (setMargen(e.target.checked), setPrevia(null))} />
          <span>Mover también los precios, manteniendo el margen de cada artículo</span>
        </label>
        {margen && (
          <label className="block">
            <span className={etiqueta}>Redondear precios</span>
            <select className={campo} value={redondeo} onChange={(e) => (setRedondeo(e.target.value), setPrevia(null))}>
              <option value={0}>Sin redondeo</option>
              <option value={1}>Al peso</option>
              <option value={10}>A $10</option>
              <option value={50}>A $50</option>
              <option value={100}>A $100</option>
            </select>
          </label>
        )}
        <button type="button" className={`${btn.primario} w-full justify-center`} disabled={trabajando || !(Number(cot) > 0)} onClick={() => enviar(false)}>
          Ver cómo quedan
        </button>
        <p className="text-xs text-slate-500">La cotización la cargás vos (por ejemplo la de tu proveedor) o la traés con "Traer cotización de hoy". Primero ves cómo queda; se aplica al confirmar y se puede deshacer.</p>
        <SeguirDolar onCambio={cargar} />
        {datos.historial.length > 0 && (
          <div className="pt-2 border-t border-slate-200">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Cotizaciones anteriores</div>
            <ul className="text-xs space-y-0.5">
              {datos.historial.map((h, i) => (
                <li key={i} className="flex justify-between gap-2">
                  <span className="text-slate-600">{fechaHora(h.fecha)}</span>
                  <span className="cifra">$ {importe(h.valor)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="min-w-0">
        {previa ? (
          <div className="bg-white border border-slate-300">
            <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b border-slate-300">
              <div className="flex-1 min-w-[12rem]">
                <div className="font-semibold text-slate-900">
                  Dólar a $ {importe(previa.cotizacion)}
                  {sube !== null && <span className={`ml-2 text-xs ${Number(sube) >= 0 ? "text-rose-700" : "text-emerald-700"}`}>({Number(sube) >= 0 ? "+" : ""}{sube.replace(".", ",")}% contra el anterior)</span>}
                </div>
                <div className="text-xs text-slate-600">
                  {previa.articulos.length} {previa.articulos.length === 1 ? "artículo" : "artículos"} · {previa.cambios} {previa.cambios === 1 ? "valor cambia" : "valores cambian"}
                </div>
              </div>
              <button type="button" className={btn.chico} onClick={() => setPrevia(null)}>
                Cancelar
              </button>
              <button type="button" className={btn.primario} disabled={trabajando} onClick={() => enviar(true)}>
                {trabajando ? "Aplicando…" : "Aplicar"}
              </button>
            </div>
            {previa.articulos.length === 0 ? (
              <p className="p-4 text-sm text-slate-600">No hay artículos con costo en dólares. Igual se guarda la cotización.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[640px]">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-300">
                      <th className="py-2 px-3">Artículo</th>
                      <th className="py-2 px-3 text-right">U$S</th>
                      <th className="py-2 px-3 text-right">Costo</th>
                      <th className="py-2 px-3 text-right">Mayorista</th>
                      <th className="py-2 px-3 text-right">Minorista</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previa.articulos.map((a) => (
                      <tr key={a.id} className="border-b border-slate-100">
                        <td className="py-1.5 px-3">
                          <div className="font-medium text-slate-900">{a.nombre}</div>
                          <div className="text-xs text-slate-500">
                            {a.sku}
                            {a.sin_margen && <span className="text-amber-800"> · sin costo anterior: solo cambia el costo</span>}
                          </div>
                        </td>
                        <td className="py-1.5 px-3 text-right cifra">{importe(a.costo_usd)}</td>
                        {[
                          [a.costo_actual, a.costo_nuevo],
                          [a.precio_mayorista.actual, a.precio_mayorista.nuevo],
                          [a.precio_minorista.actual, a.precio_minorista.nuevo],
                        ].map(([antes, despues], i) => (
                          <td key={i} className="py-1.5 px-3 text-right cifra whitespace-nowrap">
                            {antes === despues ? (
                              importe(despues)
                            ) : (
                              <>
                                <span className="text-slate-400 line-through mr-1.5">{importe(antes)}</span>
                                <span className="font-semibold">{importe(despues)}</span>
                              </>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-white border border-slate-300 p-5 text-sm text-slate-600">
            Cargá la cotización nueva y tocá "Ver cómo quedan" para ver el costo y los precios de cada artículo en dólares antes de aplicarlos. Los cambios
            aplicados aparecen en "Aumentos de precios" → últimos cambios, desde donde también se pueden deshacer.
          </div>
        )}
      </div>
    </div>
  );
}

/** Seguir el dólar solo (migración 022): una vez por día hábil, después del mediodía. */
function SeguirDolar({ onCambio }) {
  const toast = useToast();
  const [a, setA] = useState(null);
  const [falta, setFalta] = useState(false);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    api
      .get("/internal/dolar/automatico")
      .then(({ data }) => setA(data.data))
      .catch((err) => (esFaltaMigracion(err) ? setFalta(true) : null));
  }, []);
  if (falta) return <p className="pt-2 border-t border-slate-200 text-xs text-slate-500">Para que el dólar se actualice solo hay que aplicar la migración 022.</p>;
  if (!a) return null;
  const guardar = (cambios) => {
    const nuevo = { ...a, ...cambios };
    setA(nuevo);
    setGuardando(true);
    api
      .put("/internal/dolar/automatico", {
        activo: nuevo.activo,
        casa: nuevo.casa,
        mantener_margen: nuevo.mantener_margen,
        redondeo: Number(nuevo.redondeo),
        umbral_pct: Number(nuevo.umbral_pct),
      })
      .then(({ data }) => setA(data.data))
      .catch((err) => toast.fromError(err))
      .finally(() => setGuardando(false));
  };
  const deshacer = () =>
    api
      .post(`/internal/precios/cambios/${a.ultimo_lote}/deshacer`)
      .then(() => {
        toast.success("Se deshizo la última actualización automática");
        onCambio();
      })
      .catch((err) => toast.fromError(err));
  return (
    <div className="pt-3 border-t border-slate-200 space-y-2">
      <label className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-900">Seguir el dólar solo</span>
        <button
          type="button"
          role="switch"
          aria-checked={a.activo}
          disabled={guardando}
          onClick={() => guardar({ activo: !a.activo })}
          className={`relative w-11 h-6 rounded-full shrink-0 cursor-pointer ${a.activo ? "bg-emerald-600" : "bg-slate-300"}`}
        >
          <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${a.activo ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </label>
      <p className="text-xs text-slate-500">
        De lunes a viernes, después del mediodía, trae la cotización y actualiza costos{a.mantener_margen ? " y precios" : ""} si el dólar se movió lo suficiente. Queda en
        los avisos del día y se puede deshacer.
      </p>
      {a.activo && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <span className={etiqueta}>Qué dólar</span>
            <select className={campo} value={a.casa} onChange={(e) => guardar({ casa: e.target.value })}>
              <option value="oficial">Oficial</option>
              <option value="mayorista">Mayorista</option>
              <option value="blue">Blue</option>
              <option value="bolsa">MEP</option>
            </select>
          </label>
          <label>
            <span className={etiqueta}>Desde qué variación</span>
            <select className={campo} value={a.umbral_pct} onChange={(e) => guardar({ umbral_pct: Number(e.target.value) })}>
              {[0, 0.5, 1, 2, 3, 5].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? "Cualquiera" : `${String(n).replace(".", ",")}%`}
                </option>
              ))}
            </select>
          </label>
          <label className="col-span-2 flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={a.mantener_margen} onChange={(e) => guardar({ mantener_margen: e.target.checked })} />
            <span>Mover también los precios con el mismo margen (redondeo a ${a.redondeo || "centavos"})</span>
          </label>
        </div>
      )}
      {a.ultimo_resultado && (
        <div className="text-xs bg-slate-50 border border-slate-200 p-2">
          <div className="text-slate-500">Última revisión{a.ultima_ejecucion ? ` (${fechaDia(a.ultima_ejecucion)})` : ""}:</div>
          <div className="text-slate-800">{a.ultimo_resultado}</div>
          {a.ultimo_lote && a.ultimo_resultado.startsWith("Automático") && (
            <button type="button" className="mt-1 font-semibold text-indigo-700 hover:underline cursor-pointer" onClick={deshacer}>
              Deshacer esa actualización
            </button>
          )}
        </div>
      )}
    </div>
  );
}
