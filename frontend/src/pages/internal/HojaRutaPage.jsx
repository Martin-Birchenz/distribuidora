import { useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { esAdmin } from "../../utils/roles";
import api from "../../config/api.js";
import CargaCheques from "../../components/CargaCheques";
import DevolucionEnvases from "../../components/DevolucionEnvases";
import { chequeVacio, chequesCompletos, chequesIncompletos, totalCheques } from "../../utils/cheques";
import { CONDICION_PAGO, cifraPesos } from "../../utils/formato";
import { useToast } from "../../components/ToastProvider";
import { Cargando } from "../../components/ui";

const fmt = (n) => `$${cifraPesos(Number(n || 0))}`;

export default function HojaRutaPage() {
  const toast = useToast();
  const [zonas, setZonas] = useState([]);
  const [loading, setLoading] = useState(true);

  const [cobroModal, setCobroModal] = useState(null);
  const [monto, setMonto] = useState("");
  const [metodoPago, setMetodoPago] = useState("EFECTIVO");
  const [cheques, setCheques] = useState(() => [chequeVacio()]);
  const conCheques = metodoPago === "CHEQUE" && chequesCompletos(cheques).length > 0;
  const [notas, setNotas] = useState("");
  const [guardando, setGuardando] = useState(false);

  // Modal Rendición / Cierre de Reparto
  const [rendicionModal, setRendicionModal] = useState(false);
  const [camionRendicion, setCamionRendicion] = useState("Sin camión asignado");
  const [efectivoRendido, setEfectivoRendido] = useState("0");
  const [transferenciaRendida, setTransferenciaRendida] = useState("0");
  const [chequesRendidos, setChequesRendidos] = useState("0");
  const [obsRendicion, setObsRendicion] = useState("");
  const [guardandoRendicion, setGuardandoRendicion] = useState(false);

  // Envases retornables (migración 008): lo que debe cada comercio y los tipos para registrar devoluciones
  const [envases, setEnvases] = useState(null);
  const [saldosEnvases, setSaldosEnvases] = useState(new Map());
  const [devolucion, setDevolucion] = useState(null);
  const cargarEnvases = () =>
    Promise.all([api.get("/internal/deposito/envases"), api.get("/internal/deposito/envases/saldos")])
      .then(([e, s]) => {
        const activos = e.data.data.filter((x) => x.activo);
        setEnvases(activos.length ? e.data.data : null);
        setSaldosEnvases(new Map(s.data.data.map((c) => [c.cliente_comercio_id, c])));
      })
      .catch(() => setEnvases(null));

  // Orden de reparto (migración 012)
  const { user } = useAuth();
  const [baseInfo, setBaseInfo] = useState(null);
  useEffect(() => {
    api
      .get("/internal/reparto/base")
      .then(({ data }) => setBaseInfo(data.data))
      .catch(() => {});
  }, []);
  const guardarBase = () => {
    if (!navigator.geolocation) return toast.error("Este dispositivo no permite tomar la ubicación");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const { data } = await api.put("/internal/reparto/base", { lat: pos.coords.latitude, lng: pos.coords.longitude });
          setBaseInfo({ habilitado: true, base: data.data });
          toast.success("Punto de salida guardado");
        } catch (err) {
          toast.fromError(err);
        }
      },
      () => toast.error("No se pudo leer la ubicación"),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  const [ordenando, setOrdenando] = useState(null);
  const ordenar = async (z) => {
    setOrdenando(z.zona);
    try {
      const { data } = await api.post("/internal/reparto/ordenar", { pedido_ids: z.paradas.map((p) => p.pedido_id), modo: "auto" });
      const r = data.data;
      toast.success(
        `Recorrido ordenado${r.km_aprox != null ? `: ≈ ${r.km_aprox.toLocaleString("es-AR")} km` : ""}${r.sin_ubicacion ? `. ${r.sin_ubicacion} sin ubicación quedaron al final` : ""}`,
      );
      await cargarHojaRuta();
    } catch (err) {
      toast.fromError(err, "No se pudo ordenar el recorrido");
    } finally {
      setOrdenando(null);
    }
  };
  const mover = async (z, i, delta) => {
    const ids = z.paradas.map((p) => p.pedido_id);
    [ids[i], ids[i + delta]] = [ids[i + delta], ids[i]];
    // Se ve el cambio enseguida y se guarda; además queda como recorrido habitual
    setZonas((zs) => zs.map((x) => (x.zona === z.zona ? { ...x, paradas: ids.map((id) => x.paradas.find((p) => p.pedido_id === id)) } : x)));
    try {
      await api.post("/internal/reparto/ordenar", { pedido_ids: ids, modo: "manual", recordar: true });
    } catch (err) {
      toast.fromError(err, "No se pudo guardar el orden");
      cargarHojaRuta();
    }
  };
  const guardarUbicacion = (p) => {
    if (!navigator.geolocation) return toast.error("Este dispositivo no permite tomar la ubicación");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await api.put(`/internal/clientes/${p.cliente_comercio_id}/ubicacion`, { lat: pos.coords.latitude, lng: pos.coords.longitude });
          toast.success(`Ubicación de ${p.comercio_nombre} guardada`);
          cargarHojaRuta();
        } catch (err) {
          toast.fromError(err, "No se pudo guardar la ubicación");
        }
      },
      () => toast.error("No se pudo leer la ubicación: revisá que el celular tenga el GPS prendido y el permiso dado"),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const cargarHojaRuta = () =>
    api
      .get("/internal/reparto/hoja-ruta")
      .then(({ data }) => setZonas(data.data || []))
      .catch((err) => toast.fromError(err, "Error al cargar la hoja de ruta"))
      .finally(() => setLoading(false));

  useEffect(() => {
    cargarHojaRuta();
    cargarEnvases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const marcarEntregado = async (pedidoId) => {
    try {
      await api.patch(`/internal/pedidos/${pedidoId}/estado`, {
        estado: "ENTREGADO",
      });
      toast.success("Entrega registrada");
      cargarHojaRuta();
      if (envases) cargarEnvases();
    } catch (err) {
      toast.fromError(err, "No se pudo actualizar el estado");
    }
  };

  const esCuentaCorriente = (parada) =>
    parada.condicion_pago === "CUENTA_CORRIENTE";

  const abrirModalCobro = (parada) => {
    setCobroModal(parada);
    // Pedido en cuenta corriente: sugerir el total del pedido; si no, la deuda vigente
    const sugerido = esCuentaCorriente(parada)
      ? Math.min(Number(parada.total || 0), Math.max(Number(parada.saldo_cuenta_corriente || 0), 0)) ||
        Number(parada.total || 0)
      : Math.max(Number(parada.saldo_cuenta_corriente || 0), 0);
    setMonto(sugerido ? String(sugerido) : "");
    setMetodoPago("EFECTIVO");
    setNotas("");
    setCheques([chequeVacio()]);
  };

  const handleRegistrarCobro = async (e) => {
    e.preventDefault();
    if (!cobroModal?.cliente_comercio_id) return;
    if (metodoPago === "CHEQUE" && chequesIncompletos(cheques).length) {
      toast.error("Hay un cheque a medio cargar: completá banco, número e importe, o quitalo.");
      return;
    }
    const montoFinal = conCheques ? totalCheques(cheques) : Number(monto);
    setGuardando(true);
    try {
      const { data } = await api.post("/internal/reparto/cobros", {
        cliente_comercio_id: cobroModal.cliente_comercio_id,
        // Solo se vincula el pedido si es de cuenta corriente; si no, es cobro de deuda previa
        pedido_id: esCuentaCorriente(cobroModal) ? cobroModal.pedido_id : null,
        monto: montoFinal,
        metodo_pago: metodoPago,
        notas: notas || null,
        ...(conCheques ? { cheques: chequesCompletos(cheques) } : {}),
      });
      toast.success(
        `Cobro de ${fmt(montoFinal)} registrado. Nuevo saldo de ${data.data.comercio_nombre}: ${fmt(data.data.nuevo_saldo)}`,
      );
      setCobroModal(null);
      cargarHojaRuta();
    } catch (err) {
      toast.fromError(err, "Error al registrar el cobro");
    } finally {
      setGuardando(false);
    }
  };

  const handleCerrarRendicion = async (e) => {
    e.preventDefault();
    setGuardandoRendicion(true);
    try {
      const { data } = await api.post("/internal/reparto/rendiciones", {
        camion_asignado: camionRendicion,
        efectivo_rendido: Number(efectivoRendido || 0),
        transferencia_rendida: Number(transferenciaRendida || 0),
        cheques_rendidos: Number(chequesRendidos || 0),
        observaciones: obsRendicion || null,
      });
      const res = data.data;
      const diferencia = Number(res.diferencia_caja);
      const texto = `Rendición de ${res.camion_asignado} cerrada. Esperado ${fmt(res.total_esperado)} · Rendido ${fmt(res.total_rendido)} · Diferencia ${fmt(diferencia)}`;
      if (Math.abs(diferencia) < 0.01) toast.success(texto, 10000);
      else toast.error(texto, 15000);
      setRendicionModal(false);
    } catch (err) {
      toast.fromError(err, "Error al cerrar la rendición");
    } finally {
      setGuardandoRendicion(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900">
            Hoja de Ruta y Rendición de Reparto
          </h1>
          <p className="text-xs text-slate-500">
            Paradas agrupadas por zona/camión, cobranza en calle y arqueo final
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setRendicionModal(true)}
            className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
          >
            Cerrar / Rendir Reparto
          </button>
          <button
            onClick={cargarHojaRuta}
            className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
          >
            Actualizar
          </button>
          {baseInfo?.habilitado && !baseInfo.base && esAdmin(user?.role) && (
            <button
              onClick={guardarBase}
              className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold cursor-pointer"
              title="Usalo parado en el depósito: el recorrido se ordena saliendo de ahí"
            >
              Estoy en el depósito: guardar punto de salida
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <Cargando texto="Cargando recorrido…" />
      ) : zonas.length === 0 ? (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 text-center text-xs text-slate-500">
          No hay pedidos pendientes de entrega en ruta.
        </div>
      ) : (
        zonas.map((z) => (
          <div
            key={z.zona}
            className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs"
          >
            <div className="bg-slate-900 text-white px-4 py-2.5 flex justify-between items-center">
              <span className="text-xs font-bold uppercase tracking-wide">
                {z.zona}
              </span>
              <span className="text-xs font-semibold text-amber-300">
                {z.cantidad_paradas} parada{z.cantidad_paradas === 1 ? "" : "s"} • $
                {cifraPesos(z.total_reparto_zona)}
              </span>
            </div>

            {"con_ubicacion" in z && (
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={ordenando === z.zona}
                  onClick={() => ordenar(z)}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-50"
                  title="Ordena las paradas por cercanía con las ubicaciones guardadas"
                >
                  {ordenando === z.zona ? "Ordenando…" : "Ordenar recorrido"}
                </button>
                {z.mapa && (
                  <a href={z.mapa} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-bold text-slate-800 hover:bg-slate-100">
                    Abrir en Google Maps
                  </a>
                )}
                <span className="text-slate-600">
                  {z.km_aprox != null && <>≈ {z.km_aprox.toLocaleString("es-AR")} km en línea recta · </>}
                  {z.cantidad_paradas - z.con_ubicacion > 0
                    ? `${z.cantidad_paradas - z.con_ubicacion} sin ubicación (se guarda parado en el comercio)`
                    : "todas con ubicación"}
                </span>
              </div>
            )}

            <div className="divide-y divide-slate-100">
              {z.paradas.map((p, i) => (
                <div
                  key={p.pedido_id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {"con_ubicacion" in z && (
                        <span className="inline-flex items-center gap-0.5">
                          <span className="w-6 h-6 inline-flex items-center justify-center rounded-full bg-slate-900 text-white text-[11px] font-bold cifra">{i + 1}</span>
                          <button
                            type="button"
                            aria-label={`Subir ${p.comercio_nombre}`}
                            disabled={i === 0}
                            onClick={() => mover(z, i, -1)}
                            className="w-6 h-6 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            aria-label={`Bajar ${p.comercio_nombre}`}
                            disabled={i === z.paradas.length - 1}
                            onClick={() => mover(z, i, 1)}
                            className="w-6 h-6 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                          >
                            ▼
                          </button>
                        </span>
                      )}
                      <span className="text-xs font-extrabold text-slate-900">
                        {p.comercio_nombre}
                      </span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                        {p.numero_pedido}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {p.direccion}
                      {"con_ubicacion" in z && p.cliente_comercio_id && p.lat == null && (
                        <button
                          type="button"
                          onClick={() => guardarUbicacion(p)}
                          className="ml-2 text-indigo-700 font-semibold underline cursor-pointer"
                          title="Usá este botón parado en la puerta del comercio"
                        >
                          Estoy acá: guardar ubicación
                        </button>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Pedido:{" "}
                      <strong>
                        ${cifraPesos(Number(p.total))}
                      </strong>{" "}
                      ({CONDICION_PAGO[p.condicion_pago] || p.condicion_pago})
                      {p.cliente_comercio_id && (
                        <>
                          {" "}
                          • Saldo Cta. Cte.:{" "}
                          <strong
                            className={
                              Number(p.saldo_cuenta_corriente) > 0
                                ? "text-slate-900 cifra"
                                : "text-emerald-700"
                            }
                          >
                            $
                            {Number(p.saldo_cuenta_corriente).toLocaleString(
                              "es-AR",
                            )}
                          </strong>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {envases && p.cliente_comercio_id && (
                      <button
                        onClick={() =>
                          setDevolucion(
                            saldosEnvases.get(p.cliente_comercio_id) || {
                              cliente_comercio_id: p.cliente_comercio_id,
                              nombre_fantasia: p.comercio_nombre,
                              envases: [],
                            },
                          )
                        }
                        className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer"
                        title="Registrar los envases vacíos que devolvió"
                      >
                        Envases
                        {saldosEnvases.get(p.cliente_comercio_id) && (
                          <span className="ml-1 text-orange-700">
                            (debe {saldosEnvases.get(p.cliente_comercio_id).envases.reduce((a, e) => a + e.saldo, 0)})
                          </span>
                        )}
                      </button>
                    )}
                    {p.cliente_comercio_id &&
                      (esCuentaCorriente(p) ||
                        Number(p.saldo_cuenta_corriente) > 0) && (
                      <button
                        onClick={() => abrirModalCobro(p)}
                        className="px-3 py-2 rounded-xl border border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold cursor-pointer"
                        title={
                          esCuentaCorriente(p)
                            ? "Registrar pago en la cuenta corriente"
                            : "El pedido es de contado (se rinde en la caja). Este botón cobra deuda anterior."
                        }
                      >
                        {esCuentaCorriente(p) ? "Registrar Cobro" : "Cobrar deuda"}
                      </button>
                    )}
                    <button
                      onClick={() => marcarEntregado(p.pedido_id)}
                      className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                    >
                      Entregado ✓
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))
      )}

      {devolucion && envases && (
        <DevolucionEnvases comercio={devolucion} envases={envases} onCerrar={() => setDevolucion(null)} onListo={cargarEnvases} />
      )}

      {/* Modal Cobro en Calle */}
      {cobroModal && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleRegistrarCobro}
            className={`bg-white rounded-2xl ${metodoPago === "CHEQUE" ? "max-w-2xl" : "max-w-sm"} w-full p-5 space-y-3 shadow-xl max-h-[92vh] overflow-y-auto`}
          >
            <h3 className="font-bold text-slate-900 text-sm">
              Cobro en Calle — {cobroModal.comercio_nombre}
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Monto recibido ($)
              </label>
              <input
                type="number"
                step="0.01"
                required={!conCheques}
                readOnly={conCheques}
                value={conCheques ? String(totalCheques(cheques)) : monto}
                onChange={(e) => setMonto(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Medio de pago
              </label>
              <select
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              >
                <option value="EFECTIVO">Efectivo</option>
                <option value="TRANSFERENCIA">Transferencia</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>
            {metodoPago === "CHEQUE" && <CargaCheques value={cheques} onChange={setCheques} />}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Observación (opcional)
              </label>
              <input
                type="text"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                placeholder="Ej: Recibo #104 / Transferencia MP"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCobroModal(null)}
                className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {guardando ? "Guardando..." : "Confirmar Cobro"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Rendición / Cierre de Reparto */}
      {rendicionModal && (
        <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleCerrarRendicion}
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3 shadow-xl"
          >
            <h3 className="font-bold text-slate-900 text-sm">
              Cierre y Rendición de Reparto
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Camión / Chofer
              </label>
              <input
                type="text"
                required
                value={camionRendicion}
                onChange={(e) => setCamionRendicion(e.target.value)}
                placeholder="Ej: Camión 1 - Juan o Sin camión asignado"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Efectivo ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={efectivoRendido}
                  onChange={(e) => setEfectivoRendido(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Transf. ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={transferenciaRendida}
                  onChange={(e) => setTransferenciaRendida(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Cheques ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={chequesRendidos}
                  onChange={(e) => setChequesRendidos(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Observaciones de caja / envases
              </label>
              <input
                type="text"
                value={obsRendicion}
                onChange={(e) => setObsRendicion(e.target.value)}
                placeholder="Ej: 12 cajones vacíos devueltos sin novedad"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRendicionModal(false)}
                className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardandoRendicion}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {guardandoRendicion ? "Cerrando..." : "Registrar Arqueo"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
