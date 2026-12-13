import { useEffect, useMemo, useState } from "react";
import api from "../../config/api.js";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../components/ToastProvider";
import { Encabezado, EstadoPedido } from "../../components/ui";
import { btn } from "../../utils/estilos";
import { importe, CONDICION_PAGO } from "../../utils/formato";
import { esAdmin } from "../../utils/roles";

const ACCIONES = [
  { id: "ENTREGADO", label: "Entregado" },
  { id: "REPROGRAMAR", label: "Reprogramar" },
  { id: "ANULAR", label: "Anular", soloAdmin: true },
];

/** Suma por producto los ítems de una lista de pedidos. */
function consolidar(pedidos) {
  const mapa = new Map();
  for (const p of pedidos) {
    for (const it of p.items || []) {
      const prev = mapa.get(it.producto_id) || { ...it, cantidad: 0 };
      prev.cantidad += Number(it.cantidad);
      mapa.set(it.producto_id, prev);
    }
  }
  return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

function TablaCarga({ items, vacio }) {
  if (items.length === 0) {
    return <p className="text-sm text-slate-500 py-6 text-center">{vacio}</p>;
  }
  const total = items.reduce((acc, i) => acc + i.cantidad, 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[480px]">
        <thead>
          <tr className="text-left text-xs">
            <th className="py-2 px-2 w-28">Código</th>
            <th className="py-2 px-2">Artículo</th>
            <th className="py-2 px-2 w-24">Unidad</th>
            <th className="py-2 px-2 w-24 text-right">Cantidad</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.producto_id} className="border-b border-slate-200">
              <td className="py-1.5 px-2 cifra text-xs text-slate-600">
                {i.sku}
              </td>
              <td className="py-1.5 px-2">{i.nombre}</td>
              <td className="py-1.5 px-2 text-slate-600">{i.unidad_venta}</td>
              <td className="py-1.5 px-2 text-right cifra font-semibold">
                {i.cantidad}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="py-1.5 px-2" colSpan={3}>
              Total a cargar
            </td>
            <td className="py-1.5 px-2 text-right cifra">{total}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function PestanaCarga({ camion, onDespachado }) {
  const toast = useToast();
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const porCargar = camion.pedidos.filter((p) => p.estado !== "DESPACHADO");

  const despachar = async () => {
    setEnviando(true);
    try {
      const { data } = await api.post("/internal/reparto/camiones/despachar", {
        camion: camion.camion,
      });
      const r = data.data;
      toast.success(
        `${r.despachados.length} pedidos despachados en ${r.camion}`,
      );
      if (r.errores.length > 0) {
        toast.error(
          `No se pudieron despachar: ${r.errores.map((e) => `${e.numero_pedido} (${e.error})`).join("; ")}`,
        );
      }
      setConfirmar(false);
      onDespachado();
    } catch (err) {
      toast.fromError(err, "No se pudo despachar el camión");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <p className="text-sm text-slate-600">
          {porCargar.length === 0
            ? "No queda nada por cargar en este camión."
            : `${porCargar.length} pedido(s) listos para subir al camión.`}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btn.suave}
            onClick={() => window.print()}
            disabled={porCargar.length === 0}
          >
            Imprimir hoja de carga
          </button>
          {porCargar.length > 0 &&
            (confirmar ? (
              <>
                <button
                  type="button"
                  className={btn.suave}
                  onClick={() => setConfirmar(false)}
                  disabled={enviando}
                >
                  Volver
                </button>
                <button
                  type="button"
                  className={btn.senal}
                  onClick={despachar}
                  disabled={enviando}
                >
                  {enviando
                    ? "Despachando…"
                    : `Confirmar: despachar ${porCargar.length}`}
                </button>
              </>
            ) : (
              <button
                type="button"
                className={btn.primario}
                onClick={() => setConfirmar(true)}
              >
                Despachar camión
              </button>
            ))}
        </div>
      </div>

      <div className="hidden print:block mb-2">
        <h2 className="text-xl font-bold">Hoja de carga · {camion.camion}</h2>
        <p className="text-xs">{new Date().toLocaleString("es-AR")}</p>
      </div>

      <TablaCarga
        items={camion.carga_pendiente}
        vacio="Sin mercadería pendiente de carga."
      />

      {porCargar.length > 0 && (
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Remitos
          </h3>
          <ul className="divide-y divide-slate-200 border-y border-slate-200 text-sm">
            {porCargar.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 px-1"
              >
                <span className="cifra text-xs w-20">{p.numero_pedido}</span>
                <span className="flex-1 min-w-40">{p.comercio}</span>
                <span className="text-xs text-slate-500">{p.zona_reparto}</span>
                <span className="cifra w-28 text-right">
                  {importe(p.total)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function PestanaCierre({ camion, onCerrado }) {
  const toast = useToast();
  const { user } = useAuth();
  const admin = esAdmin(user?.role);
  const enCalle = camion.pedidos.filter((p) => p.estado === "DESPACHADO");

  const [resoluciones, setResoluciones] = useState({});
  const [conteo, setConteo] = useState({});
  const [observaciones, setObservaciones] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState(null);

  const vuelven = useMemo(
    () =>
      consolidar(
        enCalle.filter(
          (p) => resoluciones[p.id] && resoluciones[p.id] !== "ENTREGADO",
        ),
      ),
    [enCalle, resoluciones],
  );
  const pendientes = enCalle.filter((p) => !resoluciones[p.id]).length;

  if (resultado) {
    const m = resultado.mercaderia;
    return (
      <div className="space-y-3">
        <div className="border border-slate-300 bg-white p-4">
          <h3 className="font-bold text-slate-900">Cierre registrado</h3>
          <p className="text-sm text-slate-700 mt-1 cifra">
            {resultado.entregados.length} entregados ·{" "}
            {resultado.reprogramados.length} reprogramados ·{" "}
            {resultado.anulados.length} anulados
          </p>
          {resultado.errores.length > 0 && (
            <p className="text-sm text-amber-700 mt-2">
              Con error:{" "}
              {resultado.errores
                .map((e) => `${e.numero_pedido} (${e.error})`)
                .join("; ")}
            </p>
          )}
          <p
            className={`text-sm mt-2 ${m.diferencias.length ? "text-amber-700 font-semibold" : "text-slate-700"}`}
          >
            {m.diferencias.length === 0
              ? "La mercadería que volvió coincide con lo esperado."
              : `${m.faltantes.length} faltante(s) y ${m.sobrantes.length} sobrante(s) quedaron registrados.`}
            {m.sin_contar > 0 && ` ${m.sin_contar} artículo(s) sin contar.`}
          </p>
          {m.diferencias.length > 0 && (
            <ul className="mt-2 text-sm cifra">
              {m.diferencias.map((d) => (
                <li key={d.producto_id}>
                  {d.sku} {d.nombre}: esperado {d.esperado}, contado {d.contado}{" "}
                  ({d.diferencia > 0 ? "+" : ""}
                  {d.diferencia})
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          className={btn.suave}
          onClick={() => {
            setResultado(null);
            onCerrado();
          }}
        >
          Listo
        </button>
      </div>
    );
  }

  if (enCalle.length === 0) {
    return (
      <p className="text-sm text-slate-500 py-6 text-center">
        Este camión no tiene pedidos en la calle. Despachalo desde la pestaña
        Carga.
      </p>
    );
  }

  const resolverTodos = (accion) =>
    setResoluciones(Object.fromEntries(enCalle.map((p) => [p.id, accion])));

  const todoCoincide = () =>
    setConteo(
      Object.fromEntries(
        vuelven.map((v) => [v.producto_id, String(v.cantidad)]),
      ),
    );

  const cerrar = async () => {
    setEnviando(true);
    try {
      const { data } = await api.post("/internal/reparto/camiones/cerrar", {
        camion: camion.camion,
        resoluciones: enCalle.map((p) => ({
          pedido_id: p.id,
          accion: resoluciones[p.id],
        })),
        conteo: vuelven
          .filter(
            (v) =>
              conteo[v.producto_id] !== undefined &&
              conteo[v.producto_id] !== "",
          )
          .map((v) => ({
            producto_id: v.producto_id,
            contado: Number(conteo[v.producto_id]),
          })),
        observaciones: observaciones || null,
      });
      setResultado(data.data);
      toast.success(`Cierre de ${camion.camion} registrado`);
    } catch (err) {
      toast.fromError(err, "No se pudo cerrar el camión");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="space-y-5">
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            1 · Qué pasó con cada pedido
          </h3>
          <button
            type="button"
            className={btn.chico}
            onClick={() => resolverTodos("ENTREGADO")}
          >
            Marcar todos entregados
          </button>
        </div>
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {enCalle.map((p) => (
            <li
              key={p.id}
              className="flex flex-col md:flex-row md:items-center gap-2 py-2 px-1"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-sm">
                  <span className="cifra text-xs">{p.numero_pedido}</span>
                  <span className="font-medium truncate">{p.comercio}</span>
                </div>
                <div className="text-xs text-slate-500">
                  {p.zona_reparto} ·{" "}
                  {CONDICION_PAGO[p.condicion_pago] || p.condicion_pago} ·{" "}
                  <span className="cifra">{importe(p.total)}</span>
                </div>
              </div>
              <div
                role="radiogroup"
                aria-label={`Resultado de ${p.numero_pedido}`}
                className="flex gap-1"
              >
                {ACCIONES.filter((a) => !a.soloAdmin || admin).map((a) => {
                  const activo = resoluciones[p.id] === a.id;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      role="radio"
                      aria-checked={activo}
                      onClick={() =>
                        setResoluciones((r) => ({ ...r, [p.id]: a.id }))
                      }
                      className={`h-8 px-2.5 rounded border text-xs font-medium cursor-pointer ${
                        activo
                          ? a.id === "ENTREGADO"
                            ? "bg-indigo-600 border-indigo-600 text-white"
                            : "bg-amber-600 border-amber-600 text-white"
                          : "bg-white border-slate-300 text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
        {!admin && (
          <p className="text-xs text-slate-500 mt-1">
            Para anular un pedido que ya salió hace falta Administración.
            Reprogramado vuelve a quedar confirmado y sin camión.
          </p>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            2 · Mercadería que tiene que volver
          </h3>
          {vuelven.length > 0 && (
            <button type="button" className={btn.chico} onClick={todoCoincide}>
              Todo coincide
            </button>
          )}
        </div>
        {vuelven.length === 0 ? (
          <p className="text-sm text-slate-500 py-3">
            {pendientes > 0
              ? "Resolvé los pedidos para saber qué tiene que volver."
              : "Se entregó todo: no tiene que volver mercadería."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs">
                  <th className="py-2 px-2">Artículo</th>
                  <th className="py-2 px-2 w-16 sm:w-24 text-right">Esp.</th>
                  <th className="py-2 px-2 w-20 sm:w-28 text-right">Contado</th>
                  <th className="py-2 px-2 w-12 sm:w-24 text-right">Dif.</th>
                </tr>
              </thead>
              <tbody>
                {vuelven.map((v) => {
                  const valor = conteo[v.producto_id] ?? "";
                  const dif = valor === "" ? null : Number(valor) - v.cantidad;
                  return (
                    <tr
                      key={v.producto_id}
                      className="border-b border-slate-200"
                    >
                      <td className="py-1.5 px-2">
                        <span className="cifra text-xs text-slate-500 mr-2">
                          {v.sku}
                        </span>
                        {v.nombre}
                      </td>
                      <td className="py-1.5 px-2 text-right cifra">
                        {v.cantidad}
                      </td>
                      <td className="py-1 px-2 text-right">
                        <input
                          type="number"
                          min="0"
                          inputMode="numeric"
                          aria-label={`Contado de ${v.nombre}`}
                          value={valor}
                          onChange={(e) =>
                            setConteo((c) => ({
                              ...c,
                              [v.producto_id]: e.target.value,
                            }))
                          }
                          className="w-16 sm:w-20 h-8 px-2 text-right cifra border border-slate-300 rounded bg-white"
                        />
                      </td>
                      <td
                        className={`py-1.5 px-2 text-right cifra font-semibold ${
                          dif === null
                            ? "text-slate-400"
                            : dif === 0
                              ? "text-slate-700"
                              : "text-amber-700"
                        }`}
                      >
                        {dif === null ? "—" : dif > 0 ? `+${dif}` : dif}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <label className="block">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Observaciones
          </span>
          <input
            type="text"
            maxLength={200}
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder="Ej.: el kiosco estaba cerrado"
            className="mt-1 w-full h-9 px-3 border border-slate-300 rounded bg-white text-sm"
          />
        </label>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {pendientes > 0 && (
            <span className="text-xs text-amber-700">
              Faltan resolver {pendientes} pedido(s)
            </span>
          )}
          <button
            type="button"
            className={btn.primario}
            onClick={cerrar}
            disabled={pendientes > 0 || enviando}
          >
            {enviando ? "Cerrando…" : "Confirmar cierre"}
          </button>
        </div>
      </section>
    </div>
  );
}

export default function CamionesPage() {
  const toast = useToast();
  const [datos, setDatos] = useState({ camiones: [], pedidos_sin_camion: 0 });
  const [cargando, setCargando] = useState(true);
  const [seleccion, setSeleccion] = useState(null);
  const [pestanaElegida, setPestana] = useState(null);

  const cargar = () =>
    api
      .get("/internal/reparto/camiones")
      .then(({ data }) => setDatos(data.data))
      .catch((err) =>
        toast.fromError(err, "No se pudieron cargar los camiones"),
      )
      .finally(() => setCargando(false));

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const camion =
    datos.camiones.find((c) => c.camion === seleccion) ||
    datos.camiones[0] ||
    null;

  // Por defecto se abre en lo que toca hacer: cargar, o cerrar si ya está todo en la calle
  const pestanaSugerida = (c) => (c && c.por_cargar === 0 && c.en_calle > 0 ? "cierre" : "carga");
  const pestana = pestanaElegida || pestanaSugerida(camion);

  const elegir = (c) => {
    setSeleccion(c.camion);
    setPestana(pestanaSugerida(c));
  };

  return (
    <div className="space-y-4">
      <div className="print:hidden space-y-4">
        <Encabezado
          titulo="Camiones"
          bajada="Carga, salida y cierre de cada camión con control de la mercadería que vuelve"
        >
          <button type="button" className={btn.suave} onClick={cargar}>
            Actualizar
          </button>
        </Encabezado>

        {datos.pedidos_sin_camion > 0 && (
          <p className="text-sm border-l-4 border-amber-600 bg-white px-3 py-2">
            Hay <strong className="cifra">{datos.pedidos_sin_camion}</strong>{" "}
            pedido(s) confirmados sin camión. Asignalos desde Pedidos.
          </p>
        )}
      </div>

      {cargando ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : datos.camiones.length === 0 ? (
        <div className="border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
          No hay camiones con pedidos abiertos. Asigná camión a los pedidos
          confirmados desde Pedidos.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)] items-start">
          <ul className="min-w-0 print:hidden flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible pb-1">
            {datos.camiones.map((c) => {
              const activo = camion?.camion === c.camion;
              return (
                <li key={c.camion} className="shrink-0 w-60 lg:w-auto">
                  <button
                    type="button"
                    onClick={() => elegir(c)}
                    aria-pressed={activo}
                    className={`w-full text-left border bg-white px-3 py-2.5 cursor-pointer ${
                      activo
                        ? "border-slate-900 border-l-4 border-l-indigo-600"
                        : "border-slate-300 hover:border-slate-500"
                    }`}
                  >
                    <div className="font-bold text-slate-900">{c.camion}</div>
                    <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
                      <span>
                        <span className="cifra font-semibold text-slate-900">
                          {c.por_cargar}
                        </span>{" "}
                        por cargar
                      </span>
                      <span>
                        <span
                          className={`cifra font-semibold ${c.en_calle ? "text-amber-700" : "text-slate-900"}`}
                        >
                          {c.en_calle}
                        </span>{" "}
                        en la calle
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500 cifra">
                      {c.total_bultos} u. · {importe(c.total_importe)}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>

          {camion && (
            <section className="min-w-0 border border-slate-300 bg-white">
              <div className="flex items-center justify-between gap-2 border-b border-slate-300 px-3 print:hidden">
                <h2 className="text-lg font-bold py-2">{camion.camion}</h2>
                <div role="tablist" className="flex self-stretch">
                  {[
                    { id: "carga", label: "Carga", n: camion.por_cargar },
                    { id: "cierre", label: "Cierre", n: camion.en_calle },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={pestana === t.id}
                      onClick={() => setPestana(t.id)}
                      className={`px-3 text-sm font-medium border-b-2 -mb-px cursor-pointer ${
                        pestana === t.id
                          ? "border-indigo-600 text-slate-900"
                          : "border-transparent text-slate-500 hover:text-slate-900"
                      }`}
                    >
                      {t.label} <span className="cifra text-xs">({t.n})</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="p-3 sm:p-4">
                {pestana === "carga" ? (
                  <PestanaCarga
                    key={camion.camion}
                    camion={camion}
                    onDespachado={cargar}
                  />
                ) : (
                  <PestanaCierre
                    key={camion.camion}
                    camion={camion}
                    onCerrado={cargar}
                  />
                )}
              </div>
              <div className="print:hidden border-t border-slate-200 px-3 py-2">
                <details>
                  <summary className="text-xs text-slate-500 cursor-pointer">
                    Pedidos del camión ({camion.pedidos.length})
                  </summary>
                  <ul className="mt-1 text-sm divide-y divide-slate-100">
                    {camion.pedidos.map((p) => (
                      <li
                        key={p.id}
                        className="flex flex-wrap items-center gap-x-3 py-1"
                      >
                        <span className="cifra text-xs w-20">
                          {p.numero_pedido}
                        </span>
                        <span className="flex-1 min-w-32">{p.comercio}</span>
                        <EstadoPedido estado={p.estado} />
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
