import { useState, useEffect, useRef } from "react";
import Miniatura from "../../components/Miniatura";
import { useSearchParams } from "react-router-dom";
import {
  Search,
  Plus,
  Minus,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  PackagePlus,
  X,
  TrendingUp,
  Barcode,
  Trash2,
} from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { tieneIA } from "../../utils/roles";
import { useAuth } from "../../context/AuthContext";
import { esAdmin } from "../../utils/roles";
import { Paginador, Dialogo } from "../../components/ui";
import EscanerCamara from "../../components/EscanerCamara";
import { codigoInterno } from "../../utils/barras";
import { abrirPdf } from "../../utils/documentos";
import { eliminarConDeshacer } from "../../utils/papelera";

const POR_PAGINA = 50;

const INITIAL_PRODUCTO = {
  sku: "",
  nombre: "",
  marca: "",
  categoria_id: "",
  unidad_venta: "Bulto x10",
  costo_reposicion: 0,
  precio_mayorista: 0,
  precio_minorista: 0,
  precio_especial: 0,
  stock_actual: 0,
  stock_minimo: 5,
  visible_en_web: true,
  codigo_barras: "",
  codigos: [],
  costo_usd: "",
};

// Códigos extra comparables (para mandarlos solo si cambiaron: necesitan la migración 013)
const normalizarCodigos = (lista) =>
  JSON.stringify(
    (lista || [])
      .filter((c) => String(c.codigo || "").trim())
      .map((c) => ({ codigo: String(c.codigo).trim(), cantidad: Number(c.cantidad) || 1, descripcion: String(c.descripcion || "").trim() || null })),
  );

export default function CatalogoPage() {
  const { user } = useAuth();
  const canEdit = ["SUPERADMIN", "ADMIN", "DEPOSITO"].includes(user?.role);
  const toast = useToast();
  const canPriceIA = ["SUPERADMIN", "ADMIN"].includes(user?.role) && tieneIA(user);

  const [productos, setProductos] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [params] = useSearchParams();
  const [q, setQ] = useState(() => params.get("q") || "");
  const [filtroStock, setFiltroStock] = useState(() => (["bajo", "sin"].includes(params.get("stock")) ? params.get("stock") : ""));
  const [pagina, setPagina] = useState(1);
  const [info, setInfo] = useState({ total: 0, paginas: 1, por_pagina: POR_PAGINA });
  const [loading, setLoading] = useState(true);
  const [importStatus, setImportStatus] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [modalNuevoOpen, setModalNuevoOpen] = useState(false);
  const [nuevoProd, setNuevoProd] = useState(INITIAL_PRODUCTO);
  const [guardandoProd, setGuardandoProd] = useState(false);
  // Si no es null, el formulario edita ese artículo en vez de dar uno de alta
  const [editandoId, setEditandoId] = useState(null);
  const [barrasOriginal, setBarrasOriginal] = useState("");
  const [codigosOriginal, setCodigosOriginal] = useState("[]");
  const [usdOriginal, setUsdOriginal] = useState("");
  const [dolarHoy, setDolarHoy] = useState(null);
  useEffect(() => {
    // Cotización para mostrar el costo en pesos de los artículos en dólares
    api
      .get("/internal/dolar/cotizacion")
      .then(({ data }) => setDolarHoy(data.data?.valor ?? null))
      .catch(() => {});
  }, []);
  const [etiquetasAbierto, setEtiquetasAbierto] = useState(false);
  const abrirEdicion = (p) => {
    setEditandoId(p.id);
    setBarrasOriginal(p.codigo_barras || "");
    setCodigosOriginal(normalizarCodigos(p.codigos));
    setUsdOriginal(p.costo_usd ? String(Number(p.costo_usd)) : "");
    setNuevoProd({
      ...INITIAL_PRODUCTO,
      ...p,
      marca: p.marca || "",
      categoria_id: p.categoria_id || "",
      codigo_barras: p.codigo_barras || "",
      costo_usd: p.costo_usd ? String(Number(p.costo_usd)) : "",
      codigos: (p.codigos || []).map((c) => ({ ...c, descripcion: c.descripcion || "" })),
      visible_en_web: Boolean(p.visible_en_web),
    });
    setModalNuevoOpen(true);
  };
  const cerrarFormulario = () => {
    setModalNuevoOpen(false);
    setEditandoId(null);
    setNuevoProd(INITIAL_PRODUCTO);
  };

  // Modal Sugerencia de Precios IA desde lista de proveedor
  const [modalPreciosIAOpen, setModalPreciosIAOpen] = useState(false);
  const [listaProveedorTexto, setListaProveedorTexto] = useState("");
  const [margenPct, setMargenPct] = useState(20);
  const [analizandoPrecios, setAnalizandoPrecios] = useState(false);
  const [sugerenciasPrecios, setSugerenciasPrecios] = useState([]);
  const [noEncontradosIA, setNoEncontradosIA] = useState([]);
  const [aplicandoPrecios, setAplicandoPrecios] = useState(false);

  const fileInputRef = useRef(null);

  const fetchProductos = () =>
    Promise.all([
      api.get("/internal/productos", {
        params: { q: q.trim() || undefined, stock: filtroStock || undefined, pagina, por_pagina: POR_PAGINA },
      }),
      api.get("/internal/categorias"),
    ])
      .then(([resProd, resCat]) => {
        const d = resProd.data.data || {};
        setProductos(d.items || []);
        setInfo({ total: d.total || 0, paginas: d.paginas || 1, por_pagina: d.por_pagina || POR_PAGINA });
        setCategorias(resCat.data.data || []);
      })
      .catch((err) => toast.fromError(err, "No se pudo cargar el catálogo"))
      .finally(() => setLoading(false));

  useEffect(() => {
    const t = setTimeout(fetchProductos, q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filtroStock, pagina]);

  const handleAjustarStock = async (id, cantidad) => {
    try {
      const { data } = await api.post(`/internal/productos/${id}/stock`, {
        cantidad,
      });
      const nuevoStock = data?.data?.stock_actual;
      setProductos((prev) =>
        prev.map((prod) =>
          prod.id === id
            ? {
                ...prod,
                stock_actual:
                  nuevoStock !== undefined
                    ? nuevoStock
                    : prod.stock_actual + cantidad,
              }
            : prod,
        ),
      );
    } catch (err) {
      toast.fromError(err, "No se pudo ajustar stock");
    }
  };

  const handleCrearProductoManual = async (e) => {
    e.preventDefault();
    setGuardandoProd(true);
    try {
      const cuerpo = {
        sku: nuevoProd.sku,
        nombre: nuevoProd.nombre,
        marca: nuevoProd.marca || null,
        unidad_venta: nuevoProd.unidad_venta,
        visible_en_web: nuevoProd.visible_en_web,
        // El código de barras se manda solo si cambió (necesita la migración 009)
        ...((nuevoProd.codigo_barras || "").trim() !== (editandoId ? barrasOriginal : "")
          ? { codigo_barras: (nuevoProd.codigo_barras || "").trim() || null }
          : {}),
        ...(normalizarCodigos(nuevoProd.codigos) !== (editandoId ? codigosOriginal : "[]")
          ? { codigos: JSON.parse(normalizarCodigos(nuevoProd.codigos)) }
          : {}),
        categoria_id: nuevoProd.categoria_id
          ? Number(nuevoProd.categoria_id)
          : null,
        costo_reposicion: Number(nuevoProd.costo_reposicion || 0),
        // Costo en dólares: solo si cambió (necesita la migración 019)
        ...(String(nuevoProd.costo_usd || "") !== (editandoId ? usdOriginal : "") ? { costo_usd: nuevoProd.costo_usd ? Number(nuevoProd.costo_usd) : null } : {}),
        precio_mayorista: Number(nuevoProd.precio_mayorista),
        precio_minorista: Number(
          nuevoProd.precio_minorista || nuevoProd.precio_mayorista,
        ),
        precio_especial: Number(
          nuevoProd.precio_especial || nuevoProd.precio_mayorista,
        ),
        stock_minimo: Number(nuevoProd.stock_minimo || 5),
      };
      if (editandoId) {
        // El stock no se edita acá: se cambia con un ajuste (queda registrado el motivo)
        await api.patch(`/internal/productos/${editandoId}`, cuerpo);
        toast.success("Artículo guardado");
      } else {
        await api.post("/internal/productos", { ...cuerpo, stock_actual: Number(nuevoProd.stock_actual || 0) });
      }
      cerrarFormulario();
      fetchProductos();
    } catch (err) {
      toast.fromError(err, editandoId ? "No se pudo guardar el artículo" : "Error al crear producto");
    } finally {
      setGuardandoProd(false);
    }
  };

  const handleExcelUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);

    setUploading(true);
    setImportStatus(null);
    try {
      const { data } = await api.post(
        "/internal/productos/import-excel",
        formData,
        {
          headers: { "Content-Type": "multipart/form-data" },
        },
      );
      setImportStatus({ ok: true, message: data.message });
      fetchProductos();
    } catch (err) {
      setImportStatus({
        ok: false,
        message: err.response?.data?.message || "Error al importar Excel",
        errors: err.response?.data?.errors || [],
      });
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleSugerirPreciosIA = async () => {
    if (!listaProveedorTexto.trim()) return;
    setAnalizandoPrecios(true);
    setSugerenciasPrecios([]);
    setNoEncontradosIA([]);
    try {
      const { data } = await api.post(
        "/internal/productos/sugerir-precios-ia",
        {
          lista_texto: listaProveedorTexto,
          margen_porcentaje: Number(margenPct || 20),
        },
      );
      const listaSug = (data.data?.sugerencias || []).map((s) => ({
        ...s,
        seleccionado: true,
      }));
      setSugerenciasPrecios(listaSug);
      setNoEncontradosIA(data.data?.no_encontrados || []);
    } catch (err) {
      toast.fromError(err, "No pudimos analizar la lista del proveedor.");
    } finally {
      setAnalizandoPrecios(false);
    }
  };

  const handleAplicarPreciosIA = async () => {
    const elegidos = sugerenciasPrecios.filter((s) => s.seleccionado);
    if (elegidos.length === 0) return;
    setAplicandoPrecios(true);
    try {
      const { data } = await api.post(
        "/internal/productos/aplicar-precios-ia",
        {
          items: elegidos,
        },
      );
      setImportStatus({
        ok: true,
        message:
          data.message ||
          `${elegidos.length} productos actualizados correctamente.`,
      });
      setModalPreciosIAOpen(false);
      setListaProveedorTexto("");
      setSugerenciasPrecios([]);
      setNoEncontradosIA([]);
      fetchProductos();
    } catch (err) {
      toast.fromError(err, "No se pudieron aplicar los nuevos precios.");
    } finally {
      setAplicandoPrecios(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Catálogo y Control de Stock
          </h1>
          <p className="text-xs text-slate-500">
            Carga manual, importación de Excel, ajuste de precios por lista e
            inventario
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setModalNuevoOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
            >
              <PackagePlus className="w-4 h-4" />
              Nuevo Producto
            </button>

            {canPriceIA && (
              <button
                type="button"
                onClick={() => setModalPreciosIAOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold cursor-pointer"
              >
                <TrendingUp className="w-4 h-4" />
                Sugerir Precios IA
              </button>
            )}

            <button
              type="button"
              onClick={() => setEtiquetasAbierto(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold cursor-pointer"
            >
              <Barcode className="w-4 h-4" />
              Etiquetas
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {uploading ? "Importando..." : "Importar Excel"}
            </button>
          </div>
        )}
      </div>

      {etiquetasAbierto && (
        <DialogoEtiquetas
          productos={productos}
          categorias={categorias}
          onCerrar={() => setEtiquetasAbierto(false)}
          onCodigosGenerados={fetchProductos}
        />
      )}

      {importStatus && (
        <div
          className={`p-3.5 rounded-xl border text-xs space-y-1 ${
            importStatus.ok
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-bold">
            <div className="flex items-center gap-2">
              {importStatus.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-600" />
              )}
              <span>{importStatus.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setImportStatus(null)}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {importStatus.errors?.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5">
              {importStatus.errors.slice(0, 15).map((er, idx) => (
                <li key={idx}>
                  Fila {er.fila}: {er.error}
                </li>
              ))}
              {importStatus.errors.length > 15 && (
                <li>…y {importStatus.errors.length - 15} errores más.</li>
              )}
            </ul>
          )}
        </div>
      )}

      <div className="flex gap-2">
      <div className="relative flex-1">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={q}
          onChange={(e) => {
            setPagina(1);
            setQ(e.target.value);
          }}
          placeholder="Buscar por nombre, SKU, marca o código de barras..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-300 text-sm"
        />
      </div>
      <EscanerCamara
        onLeer={(c) => {
          setPagina(1);
          setQ(c);
        }}
      />
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por stock">
        {[
          { val: "", label: "Todos" },
          { val: "bajo", label: "Stock bajo" },
          { val: "sin", label: "Sin stock" },
        ].map((f) => (
          <button
            key={f.val}
            type="button"
            aria-pressed={filtroStock === f.val}
            onClick={() => {
              setPagina(1);
              setFiltroStock(f.val);
            }}
            className={`h-8 px-3 rounded text-xs font-medium cursor-pointer ${
              filtroStock === f.val
                ? "bg-slate-900 text-white"
                : "bg-white border border-slate-300 text-slate-800 hover:bg-slate-100"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-3 px-4">SKU / Producto</th>
                <th className="py-3 px-4">Mayorista</th>
                <th className="py-3 px-4">Minorista</th>
                <th className="py-3 px-4">Especial</th>
                <th className="py-3 px-4">Stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="5" className="py-8 text-center text-slate-400">
                    Cargando productos...
                  </td>
                </tr>
              ) : productos.length === 0 ? (
                <tr>
                  <td colSpan="5" className="py-8 text-center text-slate-400">
                    {q || filtroStock
                      ? "Ningún artículo coincide con el filtro."
                      : 'Sin productos cargados. Usá "Nuevo Producto" o subí tu Excel (.xlsx / .csv).'}
                  </td>
                </tr>
              ) : (
                productos.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                     <div className="flex items-center gap-3">
                      <Miniatura src={p.image_url} />
                      <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {canEdit ? (
                          <button type="button" className="text-left hover:underline cursor-pointer" onClick={() => abrirEdicion(p)}>
                            {p.nombre}
                          </button>
                        ) : (
                          p.nombre
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        <span className="font-mono">{p.sku}</span>
                        {p.codigo_barras ? <span className="font-mono"> · {p.codigo_barras}</span> : null}
                        {p.codigos?.length ? <span> · +{p.codigos.length} {p.codigos.length === 1 ? "código de caja" : "códigos de caja"}</span> : null} •{" "}
                        {p.unidad_venta}
                        {p.categoria_nombre ? ` • ${p.categoria_nombre}` : ""}
                      </div>
                      </div>
                     </div>
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      ${Number(p.precio_mayorista).toLocaleString("es-AR")}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      ${Number(p.precio_minorista).toLocaleString("es-AR")}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      ${Number(p.precio_especial).toLocaleString("es-AR")}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleAjustarStock(p.id, -1)}
                            className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <span
                          className={`font-bold px-2 py-0.5 rounded text-xs ${
                            p.stock_actual <= 0
                              ? "bg-red-100 text-red-700"
                              : p.stock_actual <= p.stock_minimo
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {p.stock_actual}
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleAjustarStock(p.id, 1)}
                            className="w-7 h-7 rounded-lg border border-slate-200 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Paginador
          pagina={pagina}
          paginas={info.paginas}
          total={info.total}
          porPagina={info.por_pagina}
          cargando={loading}
          onCambiar={setPagina}
        />
      </div>

      {/* Modal Sugerencia de Precios IA */}
      {modalPreciosIAOpen && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-4 shadow-2xl my-8">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 text-base">
                  Sugerir Precios desde Lista de Proveedor (IA)
                </h3>
                <p className="text-xs text-slate-500">
                  Pegá la lista del proveedor, revisá la sugerencia y aplicá los
                  cambios que apruebes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalPreciosIAOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <label className="font-bold text-slate-700">
                  Margen sugerido sobre costo (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="500"
                  value={margenPct}
                  onChange={(e) => setMargenPct(e.target.value)}
                  className="w-24 px-3 py-1.5 rounded-xl border border-slate-300 font-bold text-right"
                />
              </div>

              <textarea
                rows={5}
                value={listaProveedorTexto}
                onChange={(e) => setListaProveedorTexto(e.target.value)}
                placeholder="Pegá acá el texto o filas de la lista de precios del proveedor..."
                className="w-full p-3 rounded-xl border border-slate-300 text-xs"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSugerirPreciosIA}
                  disabled={analizandoPrecios || !listaProveedorTexto.trim()}
                  className="px-4 py-2 rounded-xl bg-indigo-900 hover:bg-indigo-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {analizandoPrecios ? "Analizando lista..." : "Analizar Lista"}
                </button>
              </div>
            </div>

            {sugerenciasPrecios.length > 0 && (
              <div className="space-y-2 border-t pt-3">
                <div className="text-xs font-bold text-slate-800">
                  Sugerencias detectadas ({sugerenciasPrecios.length})
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 border rounded-xl">
                  {sugerenciasPrecios.map((s, idx) => (
                    <div
                      key={s.producto_id}
                      className="p-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={s.seleccionado}
                          onChange={(e) => {
                            const copia = [...sugerenciasPrecios];
                            copia[idx] = {
                              ...copia[idx],
                              seleccionado: e.target.checked,
                            };
                            setSugerenciasPrecios(copia);
                          }}
                        />
                        <div>
                          <div className="font-bold text-slate-900">
                            {s.nombre}{" "}
                            <span className="font-mono text-slate-400">
                              ({s.sku})
                            </span>
                          </div>
                          <div className="text-slate-500">
                            Costo: ${s.costo_actual.toLocaleString("es-AR")} →{" "}
                            <strong className="text-slate-800">
                              ${s.nuevo_costo.toLocaleString("es-AR")}
                            </strong>{" "}
                            | Mayorista: $
                            {s.precio_mayorista_actual.toLocaleString("es-AR")}{" "}
                            →{" "}
                            <strong className="text-emerald-700">
                              $
                              {s.nuevo_precio_mayorista.toLocaleString("es-AR")}
                            </strong>{" "}
                            ({s.variacion_pct >= 0 ? "+" : ""}
                            {s.variacion_pct}%)
                          </div>
                        </div>
                      </label>
                    </div>
                  ))}
                </div>

                {noEncontradosIA.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-amber-50 text-amber-900 text-xs">
                    <strong>No encontrados en catálogo:</strong>{" "}
                    {noEncontradosIA.join(" • ")}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleAplicarPreciosIA}
                    disabled={aplicandoPrecios}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {aplicandoPrecios
                      ? "Aplicando..."
                      : "Aplicar Precios Seleccionados"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Alta Manual de Producto */}
      {modalNuevoOpen && (
        <div className="fixed inset-0 bg-slate-950/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCrearProductoManual}
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-8"
          >
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-extrabold text-slate-900 text-base">
                {editandoId ? "Editar artículo" : "Alta Manual de Producto"}
              </h3>
              <button
                type="button"
                onClick={cerrarFormulario}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Código / SKU *
                </label>
                <input
                  required
                  value={nuevoProd.sku}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, sku: e.target.value })
                  }
                  placeholder="Ej: BEB-010"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Presentación *
                </label>
                <input
                  required
                  value={nuevoProd.unidad_venta}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, unidad_venta: e.target.value })
                  }
                  placeholder="Ej: Pack x6 / Bulto x10"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div className="sm:col-span-2">
                <CamposCodigos prod={nuevoProd} setProd={setNuevoProd} productoId={editandoId} />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  Nombre del Producto *
                </label>
                <input
                  required
                  value={nuevoProd.nombre}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, nombre: e.target.value })
                  }
                  placeholder="Ej: Gaseosa Cola 2.25L"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Marca
                </label>
                <input
                  value={nuevoProd.marca}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, marca: e.target.value })
                  }
                  placeholder="Ej: Coca-Cola"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Categoría
                </label>
                <select
                  value={nuevoProd.categoria_id}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, categoria_id: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white"
                >
                  <option value="">General</option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t text-xs">
              <div className="col-span-2 sm:col-span-4 flex flex-wrap items-end gap-2.5">
                <label className="block">
                  <span className="block font-bold text-slate-700 mb-1">Costo en dólares (opcional)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.0001"
                    value={nuevoProd.costo_usd}
                    onChange={(e) => {
                      const usd = e.target.value;
                      setNuevoProd((x) => ({
                        ...x,
                        costo_usd: usd,
                        ...(dolarHoy && Number(usd) > 0 ? { costo_reposicion: String(Math.round(Number(usd) * dolarHoy * 100) / 100) } : {}),
                      }));
                    }}
                    placeholder="U$S"
                    className="w-36 px-2.5 py-2 rounded-xl border border-slate-300"
                  />
                </label>
                <p className="text-[11px] text-slate-500 pb-2">
                  {Number(nuevoProd.costo_usd) > 0
                    ? dolarHoy
                      ? `Costo en pesos con el dólar a $ ${dolarHoy.toLocaleString("es-AR")}. Se actualiza al cargar una cotización nueva en Precios y promos → Dólar.`
                      : "Cargá la cotización en Precios y promos → Dólar para calcular el costo en pesos."
                    : "Si lo comprás en dólares, cargalo acá y el costo en pesos sigue al dólar."}
                </p>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Costo ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={nuevoProd.costo_reposicion}
                  onChange={(e) =>
                    setNuevoProd({
                      ...nuevoProd,
                      costo_reposicion: e.target.value,
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Mayorista ($) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={nuevoProd.precio_mayorista}
                  onChange={(e) =>
                    setNuevoProd({
                      ...nuevoProd,
                      precio_mayorista: e.target.value,
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Minorista ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={nuevoProd.precio_minorista}
                  onChange={(e) =>
                    setNuevoProd({
                      ...nuevoProd,
                      precio_minorista: e.target.value,
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Especial ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={nuevoProd.precio_especial}
                  onChange={(e) =>
                    setNuevoProd({
                      ...nuevoProd,
                      precio_especial: e.target.value,
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {editandoId ? "Stock (se ajusta aparte)" : "Stock Inicial"}
                </label>
                <input
                  type="number"
                  min="0"
                  disabled={Boolean(editandoId)}
                  title={editandoId ? "El stock se cambia con los botones + y − o desde Control de stock" : undefined}
                  value={nuevoProd.stock_actual}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, stock_actual: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Alerta Stock Mínimo
                </label>
                <input
                  type="number"
                  min="0"
                  value={nuevoProd.stock_minimo}
                  onChange={(e) =>
                    setNuevoProd({ ...nuevoProd, stock_minimo: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={nuevoProd.visible_en_web}
                onChange={(e) =>
                  setNuevoProd({
                    ...nuevoProd,
                    visible_en_web: e.target.checked,
                  })
                }
              />
              Visible en el Portal Web de pedidos
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t">
              {editandoId && esAdmin(user?.role) && (
                <button
                  type="button"
                  onClick={async () => {
                    if (await eliminarConDeshacer({ ruta: `/internal/productos/${editandoId}`, nombre: nuevoProd.nombre, toast, alDeshacer: fetchProductos })) {
                      cerrarFormulario();
                      fetchProductos();
                    }
                  }}
                  className="mr-auto px-3 py-2 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  Eliminar artículo
                </button>
              )}
              <button
                type="button"
                onClick={cerrarFormulario}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoProd}
                className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {guardandoProd ? "Guardando..." : "Guardar Producto"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

const campoChico = "w-full px-3 py-2 rounded-xl border border-slate-300";

/**
 * Código de barras principal (el de la unidad que se vende) y códigos extra de caja,
 * bulto o display, cada uno con cuántas unidades suma al escanearlo.
 */
function CamposCodigos({ prod, setProd, productoId }) {
  const codigos = prod.codigos || [];
  const cambiarExtra = (i, k, v) => setProd({ ...prod, codigos: codigos.map((c, j) => (j === i ? { ...c, [k]: v } : c)) });
  return (
    <div className="space-y-2">
      <label className="block font-bold text-slate-700" htmlFor="codigo-principal">
        Código de barras (opcional)
      </label>
      <div className="flex gap-2">
        <input
          id="codigo-principal"
          value={prod.codigo_barras || ""}
          onChange={(e) => setProd({ ...prod, codigo_barras: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          inputMode="numeric"
          placeholder="Escanealo o escribilo (EAN)"
          className={`${campoChico} font-mono flex-1 min-w-0`}
        />
        <EscanerCamara onLeer={(c) => setProd((p) => ({ ...p, codigo_barras: c }))} />
      </div>
      {!String(prod.codigo_barras || "").trim() && productoId && (
        <button
          type="button"
          onClick={() => setProd({ ...prod, codigo_barras: codigoInterno(productoId) })}
          className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
        >
          No tiene código de fábrica: usar un código interno ({codigoInterno(productoId)})
        </button>
      )}

      {codigos.length > 0 && (
        <div className="space-y-2 pt-1">
          <p className="text-xs text-slate-500">Códigos de caja o bulto: cada lectura suma las unidades que pongas.</p>
          <div className="grid grid-cols-[1fr_4.5rem_auto] sm:grid-cols-[1fr_5rem_9rem_auto] gap-2 text-[11px] font-semibold text-slate-500" aria-hidden="true">
            <span>Código</span>
            <span className="text-right">Suma</span>
            <span className="hidden sm:block">Descripción</span>
            <span className="w-8" />
          </div>
          {codigos.map((c, i) => (
            <div key={i} className="grid grid-cols-[1fr_4.5rem_auto] sm:grid-cols-[1fr_5rem_9rem_auto] gap-2 items-center">
              <input
                aria-label={`Código extra ${i + 1}`}
                value={c.codigo}
                onChange={(e) => cambiarExtra(i, "codigo", e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                placeholder="Código de la caja"
                className={`${campoChico} font-mono min-w-0`}
              />
              <input
                aria-label="Unidades que suma"
                type="number"
                min="1"
                value={c.cantidad}
                onChange={(e) => cambiarExtra(i, "cantidad", e.target.value)}
                className={`${campoChico} text-right`}
                title="Unidades que suma cada lectura"
              />
              <input
                aria-label="Descripción"
                value={c.descripcion || ""}
                onChange={(e) => cambiarExtra(i, "descripcion", e.target.value)}
                placeholder="Caja x 12"
                maxLength={40}
                className={`${campoChico} hidden sm:block`}
              />
              <button
                type="button"
                onClick={() => setProd({ ...prod, codigos: codigos.filter((_, j) => j !== i) })}
                className="p-2 text-slate-500 hover:text-red-600 cursor-pointer"
                aria-label="Quitar código"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
      {codigos.length < 10 && (
        <button
          type="button"
          onClick={() => setProd({ ...prod, codigos: [...codigos, { codigo: "", cantidad: 12, descripcion: "" }] })}
          className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
        >
          + Agregar código de caja o bulto
        </button>
      )}
    </div>
  );
}

/** Imprimir etiquetas con código de barras (A4) y dar código interno a los que no tienen. */
function DialogoEtiquetas({ productos, categorias, onCerrar, onCodigosGenerados }) {
  const toast = useToast();
  const [que, setQue] = useState(productos.length ? "pagina" : "todo");
  const [categoria, setCategoria] = useState("");
  const [precio, setPrecio] = useState("");
  const [tam, setTam] = useState("chica");
  const [copias, setCopias] = useState(1);
  const [trabajando, setTrabajando] = useState(false);
  const sinCodigo = productos.filter((p) => !String(p.codigo_barras || "").trim()).length;

  const imprimir = async () => {
    if (que === "categoria" && !categoria) return toast.error("Elegí la categoría");
    setTrabajando(true);
    try {
      await abrirPdf("/internal/productos/etiquetas", {
        precio,
        tam,
        copias,
        ...(que === "pagina" ? { ids: productos.map((p) => p.id).join(",") } : {}),
        ...(que === "categoria" ? { categoria_id: categoria } : {}),
      });
    } catch (err) {
      toast.fromError(err, "No se pudieron armar las etiquetas");
    } finally {
      setTrabajando(false);
    }
  };

  const darCodigos = async () => {
    setTrabajando(true);
    try {
      const { data } = await api.post("/internal/productos/codigos-internos", {});
      const r = data.data;
      toast.success(r.generados ? `${r.generados} artículos tienen ahora código interno` : "Todos los artículos ya tenían código");
      onCodigosGenerados();
    } catch (err) {
      toast.fromError(err, "No se pudieron generar los códigos");
    } finally {
      setTrabajando(false);
    }
  };

  return (
    <Dialogo
      titulo="Etiquetas con código de barras"
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" onClick={onCerrar} className="px-4 py-2 border border-slate-300 text-sm cursor-pointer">
            Cerrar
          </button>
          <button
            type="button"
            onClick={imprimir}
            disabled={trabajando}
            className="px-4 py-2 bg-[#16191D] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            {trabajando ? "Armando…" : "Ver e imprimir"}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <label className="block">
          <span className="block text-xs font-semibold text-slate-600 mb-1">Qué artículos</span>
          <select className={campoChico} value={que} onChange={(e) => setQue(e.target.value)}>
            {productos.length > 0 && (
              <option value="pagina">{productos.length === 1 ? "El artículo que estás viendo en la lista" : `Los ${productos.length} que estás viendo en la lista`}</option>
            )}
            <option value="categoria">Una categoría</option>
            <option value="todo">Todo el catálogo (activos)</option>
          </select>
        </label>
        {que === "categoria" && (
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Categoría</span>
            <select className={campoChico} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Elegí…</option>
              {categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="grid grid-cols-3 gap-2">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Precio</span>
            <select className={campoChico} value={precio} onChange={(e) => setPrecio(e.target.value)}>
              <option value="">Sin precio</option>
              <option value="MAYORISTA">Mayorista</option>
              <option value="MINORISTA">Minorista</option>
              <option value="ESPECIAL">Especial</option>
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Tamaño</span>
            <select className={campoChico} value={tam} onChange={(e) => setTam(e.target.value)}>
              <option value="chica">24 por hoja</option>
              <option value="grande">10 por hoja</option>
            </select>
          </label>
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Copias</span>
            <input type="number" min="1" max="50" className={campoChico} value={copias} onChange={(e) => setCopias(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
          </label>
        </div>
        <p className="text-xs text-slate-500">
          Se imprimen en hoja A4 común, con líneas de corte. Si un artículo no tiene código de barras, se imprime su SKU, que el lector también encuentra.
        </p>
        {sinCodigo > 0 && (
          <div className="border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
            <p>
              {sinCodigo === 1 ? "1 artículo de la lista no tiene" : `${sinCodigo} artículos de la lista no tienen`} código de barras. Podés darle un código
              interno a todos los que no tienen (empieza con 20, no se confunde con productos del mercado).
            </p>
            <button type="button" onClick={darCodigos} disabled={trabajando} className="font-semibold text-indigo-700 hover:underline cursor-pointer disabled:opacity-60">
              Dar código interno a los artículos sin código
            </button>
          </div>
        )}
      </div>
    </Dialogo>
  );
}
