import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../config/api";
import { Encabezado } from "../../components/ui";
import { useToast } from "../../components/ToastProvider";
import { btn } from "../../utils/estilos";
import { fechaHora } from "../../utils/formato";

const campo = "h-9 border border-slate-300 rounded px-2 text-sm bg-white";

/** Quién hizo qué y cuándo. `central`: todas las distribuidoras, para la consola del SuperAdmin. */
export default function AuditoriaPage({ central = false }) {
  const toast = useToast();
  const [f, setF] = useState({ desde: "", hasta: "", buscar: "", distribuidora_id: "" });
  const [distribuidoras, setDistribuidoras] = useState([]);
  const [items, setItems] = useState(null);
  const [hayMas, setHayMas] = useState(false);

  const pedir = useCallback(
    (antesDe) =>
      api
        .get(`${central ? "/superadmin" : "/internal"}/auditoria`, { params: { ...f, antes_de: antesDe } })
        .then(({ data }) => {
          setItems((prev) => (antesDe ? [...prev, ...data.data.items] : data.data.items));
          setHayMas(data.data.hay_mas);
        })
        .catch((err) => toast.fromError(err, "No se pudo cargar el historial")),
    [central, f, toast],
  );
  useEffect(() => {
    const t = setTimeout(() => pedir(), 300); // espera a que termine de escribir
    return () => clearTimeout(t);
  }, [pedir]);
  useEffect(() => {
    if (!central) return;
    api.get("/superadmin/distribuidoras").then(({ data }) => setDistribuidoras(data.data || [])).catch(() => {}); // sin la lista, se ve todo junto
  }, [central]);

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const cuerpo = (
    <div className="space-y-4">
      <Encabezado titulo="Auditoría" bajada={central ? "Quién hizo qué y cuándo, en todas las distribuidoras." : "Quién hizo qué y cuándo. Solo lo ve Administración."} />
      <div className="flex flex-wrap items-end gap-3 text-xs font-medium text-slate-600">
        {central && (
          <label>
            Distribuidora
            <select className={`${campo} block mt-1`} value={f.distribuidora_id} onChange={set("distribuidora_id")}>
              <option value="">Todas</option>
              {distribuidoras.map((d) => <option key={d.id} value={d.id}>{d.nombre_fantasia}</option>)}
            </select>
          </label>
        )}
        <label>
          Buscar
          <input type="search" className={`${campo} block mt-1`} placeholder="Persona, pedido, artículo…" value={f.buscar} onChange={set("buscar")} />
        </label>
        <label>
          Desde
          <input type="date" className={`${campo} block mt-1`} value={f.desde} onChange={set("desde")} />
        </label>
        <label>
          Hasta
          <input type="date" className={`${campo} block mt-1`} value={f.hasta} onChange={set("hasta")} />
        </label>
      </div>
      {!items ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-300 p-5 text-sm text-slate-600">No hay movimientos con esos filtros.</div>
      ) : (
        <ul className="bg-white border border-slate-300 divide-y divide-slate-200">
          {items.map((a) => (
            <li key={a.id} className="px-4 py-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span className="w-36 shrink-0 text-xs text-slate-500">{fechaHora(a.created_at)}</span>
              <span className="flex-1 min-w-[14rem]">
                <strong>{a.usuario || "Sistema"}</strong>
                {a.rol === "SUPERADMIN" && <span className="text-xs text-slate-500"> (soporte)</span>}: {a.detalle}
              </span>
              {central && <span className="text-xs font-medium text-slate-600">{a.distribuidora}</span>}
            </li>
          ))}
        </ul>
      )}
      {hayMas && <button type="button" className={btn.suave} onClick={() => pedir(items[items.length - 1].id)}>Ver más</button>}
    </div>
  );
  if (!central) return cuerpo;
  return (
    <main className="tema-df min-h-screen p-4 max-w-5xl mx-auto space-y-4">
      <Link to="/superadmin" className={btn.suave}>Volver a la consola</Link>
      {cuerpo}
    </main>
  );
}
