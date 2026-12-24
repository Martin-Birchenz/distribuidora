import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Plus, Upload } from "lucide-react";
import api from "../../config/api";
import FormularioComercio from "../../components/FormularioComercio";
import { useToast } from "../../components/ToastProvider";
import { Dialogo, Encabezado } from "../../components/ui";
import { btn } from "../../utils/estilos";
import { LISTA_PRECIO, importe } from "../../utils/formato";

const campo = "h-9 border border-slate-300 rounded px-2 text-sm bg-white";
const POR_VEZ = 100;

function ImportarComercios({ onListo, onCerrar }) {
  const toast = useToast();
  const [subiendo, setSubiendo] = useState(false);
  const [resultado, setResultado] = useState(null);
  const archivo = useRef(null);

  const plantilla = () =>
    api
      .get("/internal/clientes/plantilla-excel", { responseType: "blob" })
      .then(({ data }) => {
        const url = URL.createObjectURL(data);
        const a = document.createElement("a");
        a.href = url;
        a.download = "plantilla_comercios.xlsx";
        a.click();
        URL.revokeObjectURL(url);
      })
      .catch(() => toast.error("No se pudo bajar la plantilla. Probá de nuevo."));
  const subir = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    setSubiendo(true);
    setResultado(null);
    try {
      const { data } = await api.post("/internal/clientes/importar", fd, { headers: { "Content-Type": "multipart/form-data" } });
      setResultado({ ok: true, ...data.data });
      onListo();
    } catch (err) {
      setResultado({ mensaje: err.response?.data?.message || "No se pudo subir el archivo.", errores: err.response?.data?.errors || [] });
    } finally {
      setSubiendo(false);
      archivo.current.value = "";
    }
  };

  return (
    <Dialogo titulo="Cargar comercios desde Excel" onCerrar={onCerrar}>
      <div className="space-y-4 text-sm">
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            <button type="button" onClick={plantilla} className="font-semibold underline cursor-pointer">Bajá la plantilla</button> y borrá la fila de ejemplo. También sirve tu propia planilla si tiene las columnas <strong>Nombre</strong> y <strong>Dirección</strong>.
          </li>
          <li>Completá un comercio por fila. En <strong>Saldo</strong> poné lo que ya te debe.</li>
          <li>Subila. Los comercios que ya están cargados no se tocan ni se repiten.</li>
        </ol>
        <label className={`${btn.primario} ${subiendo ? "opacity-50" : ""}`}>
          <Upload className="w-4 h-4" aria-hidden="true" /> {subiendo ? "Cargando…" : "Elegir archivo"}
          <input ref={archivo} type="file" accept=".xlsx,.csv" disabled={subiendo} onChange={subir} className="sr-only" />
        </label>
        {resultado?.ok && (
          <div role="status" className="border-l-4 border-green-600 bg-slate-50 p-3 space-y-1">
            <p className="font-semibold">Se cargaron {resultado.creados} comercios.</p>
            {resultado.ya_estaban > 0 && <p>{resultado.ya_estaban} ya estaban y no se tocaron.</p>}
            {resultado.sin_cuit.length > 0 && <p>El CUIT no era válido y quedó vacío en las filas {resultado.sin_cuit.join(", ")}.</p>}
          </div>
        )}
        {resultado && !resultado.ok && (
          <div role="alert" className="border-l-4 border-red-600 bg-slate-50 p-3 space-y-1">
            <p className="font-semibold">{resultado.mensaje}</p>
            <ul className="max-h-48 overflow-y-auto">
              {resultado.errores.map((e) => <li key={e.fila}>Fila {e.fila}: {e.error}</li>)}
            </ul>
          </div>
        )}
      </div>
    </Dialogo>
  );
}

/** Todos los comercios: datos de contacto, lista de precios, tope y acceso al portal. */
export default function ComerciosPage() {
  const toast = useToast();
  const [items, setItems] = useState(null);
  const [buscar, setBuscar] = useState("");
  const [zona, setZona] = useState("");
  const [cuantos, setCuantos] = useState(POR_VEZ);
  const [dialogo, setDialogo] = useState(null); // "nuevo" | "importar" | comercio

  const cargar = useCallback(
    () => api.get("/internal/clientes").then(({ data }) => setItems(data.data)).catch((err) => toast.fromError(err, "No se pudieron cargar los comercios")),
    [toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const zonas = [...new Set((items || []).map((c) => c.zona_reparto).filter(Boolean))].sort();
  const t = buscar.trim().toLowerCase();
  const lista = (items || []).filter(
    (c) => (!zona || c.zona_reparto === zona) && (!t || [c.nombre_fantasia, c.razon_social, c.cuit, c.telefono, c.direccion, c.codigo_interno].some((v) => String(v || "").toLowerCase().includes(t))),
  );
  const guardado = () => {
    setDialogo(null);
    cargar();
  };

  return (
    <div className="space-y-4">
      <Encabezado titulo="Comercios" bajada="Tus clientes: datos, lista de precios, tope de crédito y acceso al portal.">
        <button type="button" onClick={() => setDialogo("importar")} className={btn.suave}><Upload className="w-4 h-4" aria-hidden="true" /> Cargar desde Excel</button>
        <button type="button" onClick={() => setDialogo("nuevo")} className={btn.primario}><Plus className="w-4 h-4" aria-hidden="true" /> Nuevo comercio</button>
      </Encabezado>
      <div className="flex flex-wrap gap-2">
        <input type="search" aria-label="Buscar comercio" placeholder="Nombre, CUIT, teléfono o dirección" value={buscar} onChange={(e) => setBuscar(e.target.value)} className={`${campo} flex-1 min-w-[14rem] max-w-md`} />
        {zonas.length > 0 && (
          <select aria-label="Zona" value={zona} onChange={(e) => setZona(e.target.value)} className={campo}>
            <option value="">Todas las zonas</option>
            {zonas.map((z) => <option key={z}>{z}</option>)}
          </select>
        )}
      </div>
      {!items ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : lista.length === 0 ? (
        <p className="bg-white border border-slate-300 p-5 text-sm text-slate-600">
          {items.length ? "No hay comercios con esa búsqueda." : "Todavía no cargaste comercios. Subí tu Excel o creá el primero."}
        </p>
      ) : (
        <ul className="bg-white border border-slate-300 divide-y divide-slate-200">
          {lista.slice(0, cuantos).map((c) => (
            <li key={c.id} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <div className="flex-1 min-w-[14rem]">
                <p className="font-semibold text-slate-900">
                  {c.nombre_fantasia}
                  {!c.is_active && <span className="ml-2 text-xs font-medium text-red-700">Inactivo</span>}
                  {Boolean(c.web_access_enabled) && <span className="ml-2 text-xs font-medium text-green-700">Con portal</span>}
                </p>
                <p className="text-xs text-slate-600">{[c.direccion, c.zona_reparto, c.telefono].filter(Boolean).join(" · ")}</p>
                <p className="text-xs text-slate-500">
                  {c.cuit ? `CUIT ${c.cuit}` : "Sin CUIT"} · Lista {(LISTA_PRECIO[c.lista_precio_default] || c.lista_precio_default).toLowerCase()} · {Number(c.credit_limit) > 0 ? `Tope $ ${importe(c.credit_limit)}` : "Sin tope"}
                </p>
              </div>
              <Link to={`/app/cuentas-corrientes?cliente=${c.id}`} className="cifra underline decoration-slate-300 hover:decoration-slate-900">
                {Number(c.current_balance) > 0 ? `Debe $ ${importe(c.current_balance)}` : Number(c.current_balance) < 0 ? `A favor $ ${importe(-c.current_balance)}` : "Al día"}
              </Link>
              <button type="button" onClick={() => setDialogo(c)} aria-label={`Editar ${c.nombre_fantasia}`} className={btn.chico}><Pencil className="w-3.5 h-3.5" aria-hidden="true" /> Editar</button>
            </li>
          ))}
        </ul>
      )}
      {lista.length > cuantos && <button type="button" onClick={() => setCuantos((n) => n + POR_VEZ)} className={btn.suave}>Ver más ({lista.length - cuantos})</button>}
      {dialogo === "importar" && <ImportarComercios onListo={cargar} onCerrar={() => setDialogo(null)} />}
      {dialogo && dialogo !== "importar" && (
        <FormularioComercio completo comercio={dialogo === "nuevo" ? null : dialogo} onGuardado={guardado} onCerrar={() => setDialogo(null)} />
      )}
    </div>
  );
}
