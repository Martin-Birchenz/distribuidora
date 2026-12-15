import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../components/ToastProvider";
import { Encabezado } from "../../components/ui";
import { btn } from "../../utils/estilos";
import { importe } from "../../utils/formato";
import { esAdmin } from "../../utils/roles";

const PRIORIDAD = {
  urgente: { label: "Urgente", clase: "bg-amber-600 text-white" },
  pronto: { label: "Pronto", clase: "bg-slate-900 text-white" },
  minimo: { label: "Mínimo", clase: "bg-slate-200 text-slate-800" },
};

// Adónde lleva cada alerta para resolverla
const DESTINO = {
  cliente: () => "/app/cuentas-corrientes",
  pedido: () => "/app/pedidos",
  pedidos: () => "/app/pedidos",
  producto: () => "/app/catalogo",
};

function Variacion({ valor }) {
  if (valor === null || valor === undefined) return <span className="text-slate-400 text-xs">sin comparación</span>;
  const sube = valor > 0;
  const igual = valor === 0;
  return (
    <span className={`text-xs cifra ${igual ? "text-slate-500" : sube ? "text-indigo-700" : "text-amber-700"}`}>
      {igual ? "=" : sube ? "▲" : "▼"} {Math.abs(valor).toLocaleString("es-AR")}% vs. semana anterior
    </span>
  );
}

function Cifra({ titulo, valor, variacion, moneda = true }) {
  return (
    <div className="bg-white border border-slate-300 px-3 py-2.5 min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{titulo}</div>
      <div className="cifra text-xl font-semibold text-slate-900 truncate">
        {moneda ? `$ ${importe(valor).replace(/,00$/, "")}` : valor}
      </div>
      {variacion !== undefined && <Variacion valor={variacion} />}
    </div>
  );
}

function TablaTop({ titulo, filas, columnaCantidad }) {
  return (
    <div className="bg-white border border-slate-300">
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-3 pt-2.5">{titulo}</h3>
      {filas.length === 0 ? (
        <p className="text-sm text-slate-500 px-3 py-4">Sin ventas en la semana.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs">
              <th className="py-2 px-3">Nombre</th>
              <th className="py-2 px-3 text-right w-20">{columnaCantidad}</th>
              <th className="py-2 px-3 text-right w-32">Importe</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.nombre} className="border-b border-slate-200">
                <td className="py-1.5 px-3 truncate max-w-0">{f.nombre}</td>
                <td className="py-1.5 px-3 text-right cifra">{f.unidades ?? f.pedidos}</td>
                <td className="py-1.5 px-3 text-right cifra">{importe(f.importe)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function PestanaResumen() {
  const toast = useToast();
  const [r, setR] = useState(null);
  const [cargando, setCargando] = useState(false);

  const generar = () => {
    setCargando(true);
    api
      .post("/internal/inteligencia/resumen-semanal")
      .then(({ data }) => setR(data.data))
      .catch((err) => toast.fromError(err, "No se pudo generar el resumen"))
      .finally(() => setCargando(false));
  };

  const copiar = () => {
    navigator.clipboard
      ?.writeText(r.texto)
      .then(() => toast.success("Resumen copiado"))
      .catch(() => toast.error("No se pudo copiar"));
  };

  if (!r) {
    return (
      <div className="border border-dashed border-slate-300 bg-white p-6 text-center space-y-3">
        <p className="text-sm text-slate-700 max-w-xl mx-auto">
          Las cifras de los últimos 7 días contra la semana anterior, las alertas más importantes y lo que hay que reponer
          con urgencia, más un resumen escrito por la IA con qué hacer esta semana.
        </p>
        <button type="button" className={btn.primario} onClick={generar} disabled={cargando}>
          {cargando ? "Analizando la semana…" : "Generar resumen de la semana"}
        </button>
      </div>
    );
  }

  const d = r.datos;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <Cifra titulo="Ventas" valor={d.ventas} variacion={d.ventas_variacion} />
        <Cifra titulo="Pedidos" valor={d.pedidos} variacion={d.pedidos_variacion} moneda={false} />
        <Cifra titulo="Ticket promedio" valor={d.ticket_promedio} />
        <Cifra titulo="Cobrado" valor={d.cobrado} variacion={d.cobrado_variacion} />
        <Cifra titulo="En la calle" valor={d.en_la_calle} />
      </div>

      <section className="bg-white border border-slate-300 border-l-4 border-l-indigo-600 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Resumen de la semana</h3>
          <div className="flex gap-1.5">
            {r.texto && (
              <button type="button" className={btn.chico} onClick={copiar}>
                Copiar
              </button>
            )}
            <button type="button" className={btn.chico} onClick={generar} disabled={cargando}>
              {cargando ? "Generando…" : "Volver a generar"}
            </button>
          </div>
        </div>
        {r.texto ? (
          <>
            <div className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">{r.texto}</div>
            <p className="text-[11px] text-slate-500 mt-2">
              Redactado por IA a partir de las cifras de esta pantalla. Revisalo antes de reenviarlo.
            </p>
          </>
        ) : (
          <p className="text-sm text-amber-800">
            {r.motivo || "No se pudo redactar el resumen."} Las cifras de esta pantalla son igual de válidas.
          </p>
        )}
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        <TablaTop titulo="Más vendidos" filas={d.top_productos} columnaCantidad="Unid." />
        <TablaTop titulo="Mejores clientes" filas={d.top_clientes} columnaCantidad="Pedidos" />
      </div>
    </div>
  );
}

function PestanaAlertas({ alertas, cargando }) {
  if (cargando) return <p className="text-sm text-slate-500">Revisando…</p>;
  if (alertas.length === 0) {
    return (
      <div className="border border-slate-300 bg-white p-6 text-center text-sm text-slate-700">
        Sin alertas: clientes, cobranzas, precios y stock están dentro de lo normal.
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {alertas.map((a, i) => {
        const destino = DESTINO[a.entidad?.tipo]?.();
        return (
          <li
            key={`${a.tipo}-${a.entidad?.id ?? i}-${i}`}
            className={`bg-white border border-slate-300 border-l-4 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center gap-2 ${
              a.gravedad === "alta" ? "border-l-amber-600" : "border-l-slate-400"
            }`}
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 ${
                    a.gravedad === "alta" ? "bg-amber-600 text-white" : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {a.gravedad}
                </span>
                <span className="font-semibold text-slate-900 text-sm">{a.titulo}</span>
              </div>
              <p className="text-sm text-slate-600 mt-0.5">{a.detalle}</p>
            </div>
            {destino && (
              <Link to={destino} className={`${btn.chico} self-start sm:self-center`}>
                Ver
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function PestanaReposicion() {
  const toast = useToast();
  const navigate = useNavigate();
  const armarOrden = () =>
    navigate("/app/compras/nueva", {
      state: {
        items: r.sugerencias.map((s) => ({
          producto_id: s.producto_id,
          sku: s.sku,
          nombre: s.nombre,
          cantidad: s.sugerido,
          costo: s.sugerido > 0 && s.costo_estimado ? Math.round((s.costo_estimado / s.sugerido) * 100) / 100 : "",
        })),
      },
    });
  const [param, setParam] = useState({ dias: 28, demora: 7, cubrir: 14 });
  const [r, setR] = useState(null);
  const [cargando, setCargando] = useState(true);

  const pedir = (p) =>
    api
      .get("/internal/inteligencia/reposicion", { params: p })
      .then(({ data }) => setR(data.data))
      .catch((err) => toast.fromError(err, "No se pudo calcular la reposición"))
      .finally(() => setCargando(false));

  const cargar = () => {
    setCargando(true);
    pedir(param);
  };

  useEffect(() => {
    pedir({ dias: 28, demora: 7, cubrir: 14 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const campo = (clave, etiqueta, ayuda) => (
    <label className="text-xs text-slate-600">
      {etiqueta}
      <input
        type="number"
        min="1"
        value={param[clave]}
        onChange={(e) => setParam((p) => ({ ...p, [clave]: e.target.value }))}
        className="block w-24 h-9 px-2 mt-0.5 border border-slate-300 rounded bg-white text-sm cifra"
        title={ayuda}
      />
    </label>
  );

  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-3 print:hidden"
        onSubmit={(e) => {
          e.preventDefault();
          cargar();
        }}
      >
        {campo("dias", "Días analizados", "Ventas de cuántos días se toman como referencia")}
        {campo("demora", "Demora del proveedor", "Días que tarda en llegar la mercadería")}
        {campo("cubrir", "Días a cubrir", "Para cuántos días querés tener stock después de que llegue")}
        <button type="submit" className={btn.suave} disabled={cargando}>
          Recalcular
        </button>
        <button type="button" className={btn.suave} onClick={() => window.print()} disabled={!r?.sugerencias.length}>
          Imprimir lista
        </button>
        <button type="button" className={btn.primario} onClick={armarOrden} disabled={!r?.sugerencias.length}>
          Armar orden de compra
        </button>
      </form>

      {cargando && !r ? (
        <p className="text-sm text-slate-500">Calculando…</p>
      ) : r && r.sugerencias.length === 0 ? (
        <div className="border border-slate-300 bg-white p-6 text-center text-sm text-slate-700">
          Con estos parámetros no hace falta reponer nada.
        </div>
      ) : (
        r && (
          <div className="bg-white border border-slate-300 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs">
                  <th className="py-2 px-2 w-20 sm:w-24">Prioridad</th>
                  <th className="py-2 px-2">Artículo</th>
                  <th className="py-2 px-2 text-right w-20">Stock</th>
                  <th className="hidden sm:table-cell py-2 px-2 text-right w-24">Venta/día</th>
                  <th className="hidden sm:table-cell py-2 px-2 text-right w-24">Alcanza</th>
                  <th className="py-2 px-2 text-right w-20 sm:w-24">Pedir</th>
                  <th className="hidden sm:table-cell py-2 px-2 text-right w-32">Costo est.</th>
                </tr>
              </thead>
              <tbody>
                {r.sugerencias.map((s) => (
                  <tr key={s.producto_id} className="border-b border-slate-200">
                    <td className="py-1.5 px-2">
                      <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 ${PRIORIDAD[s.prioridad].clase}`}>
                        {PRIORIDAD[s.prioridad].label}
                      </span>
                    </td>
                    <td className="py-1.5 px-2">
                      <div>
                        <span className="cifra text-xs text-slate-500 mr-2 whitespace-nowrap">{s.sku}</span>
                        {s.nombre}
                      </div>
                      <div className="text-xs text-slate-500">{s.motivo}</div>
                    </td>
                    <td className={`py-1.5 px-2 text-right cifra ${s.stock <= 0 ? "text-amber-700 font-semibold" : ""}`}>{s.stock}</td>
                    <td className="hidden sm:table-cell py-1.5 px-2 text-right cifra">{s.venta_diaria.toLocaleString("es-AR")}</td>
                    <td className="hidden sm:table-cell py-1.5 px-2 text-right cifra">{s.cobertura_dias === null ? "—" : `${Math.floor(s.cobertura_dias)} d`}</td>
                    <td className="py-1.5 px-2 text-right cifra font-semibold">
                      {s.sugerido} <span className="block sm:inline text-xs font-normal text-slate-500">{s.unidad_venta}</span>
                    </td>
                    <td className="hidden sm:table-cell py-1.5 px-2 text-right cifra">{s.costo_estimado ? importe(s.costo_estimado) : "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="py-2 px-2" colSpan={6}>
                    <span className="sm:hidden cifra float-right">{importe(r.total_estimado)}</span>
                    {r.sugerencias.length} artículos a reponer
                    {r.sin_costo > 0 && (
                      <span className="text-xs font-normal text-slate-500"> · {r.sin_costo} sin costo cargado</span>
                    )}
                  </td>
                  <td className="hidden sm:table-cell py-2 px-2 text-right cifra">{importe(r.total_estimado)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="text-xs text-slate-500 px-2 py-2 border-t border-slate-200">
              Pedir = venta diaria × ({r.parametros.demora} días de demora + {r.parametros.cubrir} a cubrir) + stock mínimo −
              stock actual. Venta diaria de los últimos {r.parametros.dias} días.
            </p>
          </div>
        )
      )}

      {r?.quietos.length > 0 && (
        <details className="bg-white border border-slate-300 print:hidden">
          <summary className="px-3 py-2 text-sm cursor-pointer">
            Mercadería quieta: {r.quietos.length} artículos con stock y sin ventas en {r.parametros.dias} días
            <span className="cifra text-slate-500">
              {" "}
              · $ {importe(r.quietos.reduce((a, q) => a + q.inmovilizado, 0))} inmovilizados
            </span>
          </summary>
          <ul className="divide-y divide-slate-200 text-sm">
            {r.quietos.map((q) => (
              <li key={q.producto_id} className="flex gap-3 px-3 py-1.5">
                <span className="cifra text-xs text-slate-500 w-20">{q.sku}</span>
                <span className="flex-1">{q.nombre}</span>
                <span className="cifra w-16 text-right">{q.stock}</span>
                <span className="cifra w-28 text-right">{q.inmovilizado ? importe(q.inmovilizado) : "—"}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export default function InteligenciaPage() {
  const { user } = useAuth();
  const toast = useToast();
  const admin = esAdmin(user?.role);
  const [pestana, setPestana] = useState(admin ? "resumen" : "reposicion");
  const [alertas, setAlertas] = useState({ alertas: [], totales: { alta: 0, media: 0 } });
  const [cargandoAlertas, setCargandoAlertas] = useState(admin);

  useEffect(() => {
    if (!admin) return;
    api
      .get("/internal/inteligencia/alertas")
      .then(({ data }) => setAlertas(data.data))
      .catch((err) => toast.fromError(err, "No se pudieron revisar las alertas"))
      .finally(() => setCargandoAlertas(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin]);

  const pestanas = [
    admin && { id: "resumen", label: "Resumen semanal" },
    admin && { id: "alertas", label: "Alertas", n: alertas.alertas.length, grave: alertas.totales.alta > 0 },
    { id: "reposicion", label: "Reposición" },
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="print:hidden space-y-4">
        <Encabezado titulo="Inteligencia comercial" bajada="Qué reponer, qué revisar y cómo viene la semana" />
        <div role="tablist" className="flex border-b border-slate-300 overflow-x-auto">
          {pestanas.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={pestana === t.id}
              onClick={() => setPestana(t.id)}
              className={`px-3 h-10 text-sm font-medium border-b-2 -mb-px whitespace-nowrap cursor-pointer ${
                pestana === t.id ? "border-indigo-600 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              {t.label}
              {t.n > 0 && (
                <span
                  className={`ml-1.5 cifra text-[11px] px-1.5 py-0.5 ${t.grave ? "bg-amber-600 text-white" : "bg-slate-200 text-slate-700"}`}
                >
                  {t.n}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {pestana === "resumen" && <PestanaResumen />}
      {pestana === "alertas" && <PestanaAlertas alertas={alertas.alertas} cargando={cargandoAlertas} />}
      {pestana === "reposicion" && <PestanaReposicion />}
    </div>
  );
}
