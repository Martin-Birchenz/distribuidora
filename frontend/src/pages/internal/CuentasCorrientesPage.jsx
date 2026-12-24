import { useState, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Wallet, DollarSign, CheckCircle2, Pencil, X } from "lucide-react";
import api from "../../config/api";
import { abrirPdf, enviarPorWhatsApp } from "../../utils/documentos";
import { btn } from "../../utils/estilos";
import { importe, fechaCorta, cifraPesos } from "../../utils/formato";

const TIPO_MOVIMIENTO = {
  DEBITO_PEDIDO: "Pedido",
  CREDITO_PAGO: "Cobranza",
  NOTA_CREDITO_DEVOLUCION: "Nota de crédito",
  AJUSTE_MANUAL: "Ajuste",
};
import { Cargando } from "../../components/ui";
import { useToast } from "../../components/ToastProvider";
import { CobrarConMercadoPago } from "../../components/MercadoPago";
import ConsultaBcra from "../../components/ConsultaBcra";
import CargaCheques from "../../components/CargaCheques";
import { chequeVacio, chequesCompletos, chequesIncompletos, totalCheques } from "../../utils/cheques";
import { useAuth } from "../../context/AuthContext";
import { esAdmin } from "../../utils/roles";
import CobranzaAntiguedad from "../../components/Cobranza";
import { eliminarConDeshacer } from "../../utils/papelera";

const VISTAS = [
  ["cobros", "Cobros y saldos"],
  ["antiguedad", "Deuda por antigüedad"],
];

export default function CuentasCorrientesPage() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const vista = params.get("p") === "antiguedad" ? "antiguedad" : "cobros";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1 border-b border-slate-300" role="tablist">
        {VISTAS.map(([k, l]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={vista === k}
            onClick={() => setParams(k === "cobros" ? {} : { p: k }, { replace: true })}
            className={`px-3 py-2 text-sm -mb-px border-b-2 cursor-pointer ${vista === k ? "border-indigo-600 text-slate-900 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {l}
          </button>
        ))}
      </div>
      {vista === "cobros" ? <CobrosYSaldos /> : <CobranzaAntiguedad puedeEditarMensaje={esAdmin(user?.role)} />}
    </div>
  );
}

function CobrosYSaldos() {
  const toast = useToast();
  const { user } = useAuth();
  const puedeEditarTope = esAdmin(user?.role);
  const [resumen, setResumen] = useState({ total_a_cobrar: 0, detalle: [] });
  const [cargando, setCargando] = useState(true);
  const [params] = useSearchParams();
  const [clienteId, setClienteId] = useState(() => params.get("cliente") || "");
  const [metodoPago, setMetodoPago] = useState("EFECTIVO");
  const [monto, setMonto] = useState("");
  const [referencia, setReferencia] = useState("");
  const [cheques, setCheques] = useState(() => [chequeVacio()]);
  const conCheques = metodoPago === "CHEQUE" && chequesCompletos(cheques).length > 0;
  const [recibo, setRecibo] = useState(null);
  const [movimientos, setMovimientos] = useState(() => (clienteId ? null : [])); // null = cargando

  // Estado modal editar tope
  const [editandoCliente, setEditandoCliente] = useState(null);
  const [nuevoTope, setNuevoTope] = useState(0);
  const [guardandoTope, setGuardandoTope] = useState(false);

  const cargarResumen = () =>
    api
      .get("/internal/cuentas-corrientes/resumen")
      .then(({ data }) => setResumen(data.data))
      .catch((err) => toast.fromError(err, "No se pudo cargar el resumen de cuentas"))
      .finally(() => setCargando(false));

  useEffect(() => {
    cargarResumen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seleccionarComercio = async (id) => {
    setClienteId(id);
    setRecibo(null);
    if (id) setMovimientos(null);
    return recargarMovimientos(id);
  };

  // Recarga sin borrar el aviso del recibo recién emitido
  const recargarMovimientos = async (id) => {
    if (!id) {
      setMovimientos([]);
      return;
    }
    try {
      const { data } = await api.get(`/internal/cuentas-corrientes/${id}`);
      setMovimientos(data.data.movimientos || []);
    } catch (err) {
      setMovimientos((m) => m ?? []);
      toast.fromError(err, "No se pudieron cargar los movimientos");
    }
  };
  // Llegó con ?cliente= (desde el buscador o el Tablero): abrir sus movimientos
  useEffect(() => {
    if (clienteId) recargarMovimientos(clienteId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  const verRecibo = (id) =>
    abrirPdf(`/internal/cuentas-corrientes/recibos/${id}/pdf`).catch((err) =>
      toast.fromError(err, "No se pudo generar el recibo"),
    );
  const verEstado = (id) =>
    abrirPdf(`/internal/cuentas-corrientes/${id}/estado-pdf`).catch((err) =>
      toast.fromError(err, "No se pudo generar el estado de cuenta"),
    );
  const whatsapp = (documento, comercio) =>
    enviarPorWhatsApp(documento)
      .then((d) => {
        if (!d.telefono_whatsapp) {
          toast.info(`${comercio || "El comercio"} no tiene un celular cargado: elegí el contacto en WhatsApp.`);
        }
      })
      .catch((err) => toast.fromError(err, "No se pudo preparar el envío por WhatsApp"));

  const comercioSeleccionado = resumen.detalle?.find((c) => String(c.id) === String(clienteId));

  const registrarPago = async (e) => {
    e.preventDefault();
    if (metodoPago === "CHEQUE" && chequesIncompletos(cheques).length) {
      toast.error("Hay un cheque a medio cargar: completá banco, número e importe, o quitalo.");
      return;
    }
    try {
      const { data } = await api.post(
        "/internal/cuentas-corrientes/cobranzas",
        {
          cliente_comercio_id: Number(clienteId),
          metodo_pago: metodoPago,
          monto: conCheques ? totalCheques(cheques) : Number(monto),
          referencia_comprobante: referencia || null,
          ...(conCheques ? { cheques: chequesCompletos(cheques) } : {}),
        },
      );
      setRecibo(data.data);
      setMonto("");
      setReferencia("");
      setCheques([chequeVacio()]);
      cargarResumen();
      recargarMovimientos(clienteId);
    } catch (err) {
      toast.fromError(err, "Error al registrar cobranza");
    }
  };

  const abrirEditorTope = (e, comercio) => {
    e.stopPropagation();
    setEditandoCliente(comercio);
    setNuevoTope(Number(comercio.credit_limit || 0));
  };

  const guardarNuevoTope = async (e) => {
    e.preventDefault();
    if (!editandoCliente) return;
    setGuardandoTope(true);
    try {
      await api.patch(`/internal/clientes/${editandoCliente.id}`, {
        credit_limit: Number(nuevoTope),
      });
      setEditandoCliente(null);
      toast.success("Límite de crédito actualizado");
      cargarResumen();
    } catch (err) {
      toast.fromError(err, "No se pudo actualizar el límite");
    } finally {
      setGuardandoTope(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 flex items-center justify-between">
        <div>
          <p className="text-xs uppercase font-bold text-slate-500">
            Total en Calle a Cobrar
          </p>
          <p className="text-3xl font-semibold text-slate-900 mt-1 cifra">
            {cargando ? "…" : importe(resumen.total_a_cobrar)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {resumen.comercios_con_saldo ?? 0} comercio{resumen.comercios_con_saldo === 1 ? "" : "s"} con saldo deudor
          </p>
        </div>
        <div className="p-3.5 rounded bg-slate-100 text-slate-700">
          <Wallet className="w-7 h-7" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Formulario Cobranza en Calle / Mostrador */}
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 space-y-4">
          <h2 className="font-bold text-slate-900 flex items-center gap-2 text-base">
            <DollarSign className="w-5 h-5 text-slate-700" aria-hidden="true" />
            Registrar Cobranza
          </h2>

          {recibo && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>
                  Recibo R-{String(recibo.recibo_id).padStart(6, "0")} emitido para {recibo.comercio}
                </span>
              </div>
              <p>
                Abonado:{" "}
                <strong>
                  $ {importe(recibo.monto_abonado)}
                </strong>{" "}
                • Nuevo saldo:{" "}
                <strong>
                  $ {importe(recibo.saldo_actual)}
                </strong>
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1.5">
                <button type="button" className={btn.chico} onClick={() => verRecibo(recibo.recibo_id)}>
                  Ver recibo PDF
                </button>
                <button
                  type="button"
                  className={btn.chico}
                  onClick={() => whatsapp({ tipo: "recibo", id: recibo.recibo_id }, recibo.comercio)}
                >
                  Enviar por WhatsApp
                </button>
              </div>
            </div>
          )}

          <form onSubmit={registrarPago} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Comercio Cliente
              </label>
              <select
                required
                value={clienteId}
                onChange={(e) => seleccionarComercio(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
              >
                <option value="">-- Seleccionar comercio --</option>
                {resumen.detalle.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre_fantasia} (Debe: $
                    {cifraPesos(Number(c.current_balance))})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Medio de Pago
                </label>
                <select
                  value={metodoPago}
                  onChange={(e) => setMetodoPago(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                >
                  <option value="EFECTIVO">Efectivo</option>
                  <option value="TRANSFERENCIA">Transferencia</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Monto Cobrado ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required={!conCheques}
                  readOnly={conCheques}
                  title={conCheques ? "Es la suma de los cheques" : undefined}
                  value={conCheques ? String(totalCheques(cheques)) : monto}
                  onChange={(e) => setMonto(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
                />
              </div>
            </div>

            {metodoPago === "CHEQUE" && (
              <div>
                <p className="text-xs text-slate-600 mb-1">
                  Datos de los cheques (quedan en la cartera para depositar o endosar). El importe del cobro es la suma.
                </p>
                <CargaCheques value={cheques} onChange={setCheques} />
              </div>
            )}

            <input
              type="text"
              value={referencia}
              onChange={(e) => setReferencia(e.target.value)}
              placeholder="N° de transferencia / cheque / observación (opcional)"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
            />

            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm cursor-pointer"
            >
              Imputar Pago en Cuenta Corriente
            </button>
          </form>
          {Number(comercioSeleccionado?.current_balance) > 0 && (
            <CobrarConMercadoPago
              key={`${comercioSeleccionado.id}-${comercioSeleccionado.current_balance}`}
              comercio={comercioSeleccionado}
              puedeConectar={puedeEditarTope}
              onAcreditado={() => {
                toast.success("Entró el pago de Mercado Pago y ya quedó anotado");
                cargarResumen();
                recargarMovimientos(clienteId);
              }}
            />
          )}
        </div>

        {/* Saldos Deudores e Historial */}
        <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-900 text-base">
              {clienteId
                ? "Últimos Movimientos del Comercio"
                : "Estado de Cuentas por Comercio"}
            </h2>
            {clienteId && (
              <button
                onClick={() => seleccionarComercio("")}
                className="text-xs text-blue-700 hover:underline cursor-pointer"
              >
                Ver todos
              </button>
            )}
          </div>
          {clienteId && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500 mr-1">Estado de cuenta (últimos 90 días):</span>
              <button type="button" className={btn.chico} onClick={() => verEstado(clienteId)}>
                Ver PDF
              </button>
              <button
                type="button"
                className={btn.chico}
                onClick={() => whatsapp({ tipo: "estado", id: Number(clienteId) }, comercioSeleccionado?.nombre_fantasia)}
              >
                Enviar por WhatsApp
              </button>
            </div>
          )}

          {(clienteId ? !movimientos : cargando) ? (
            <Cargando className="py-6 w-full justify-center" />
          ) : !clienteId ? (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {resumen.detalle.map((c) => {
                const deuda = Number(c.current_balance || 0);
                const tope = Number(c.credit_limit || 0);
                const retenido = Number(c.pendiente_aprobacion || 0);
                const excedido = tope > 0 && deuda > tope;

                return (
                  <div
                    key={c.id}
                    onClick={() => seleccionarComercio(String(c.id))}
                    className="w-full py-3 flex items-center justify-between text-left hover:bg-slate-50 px-2 rounded-lg cursor-pointer"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-semibold text-sm text-slate-900">
                          {c.nombre_fantasia}
                        </p>
                        {excedido && (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-bold">
                            EXCEDIDO DE TOPE
                          </span>
                        )}
                        {retenido > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            +${cifraPesos(retenido)} pend.
                            aprobación
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {c.zona_reparto || "Sin zona"} • Tope:{" "}
                        <strong>
                          {tope > 0
                            ? `$${cifraPesos(tope)}`
                            : "Sin tope"}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`cifra text-sm ${
                          excedido
                            ? "text-red-700 font-bold"
                            : deuda > 0
                              ? "text-slate-900 font-semibold"
                              : "text-emerald-700"
                        }`}
                      >
                        {deuda > 0 ? importe(deuda) : deuda < 0 ? `a favor ${importe(-deuda)}` : "al día"}
                      </span>
                      {puedeEditarTope && (
                      <button
                        type="button"
                        onClick={(e) => abrirEditorTope(e, c)}
                        title="Modificar límite de crédito"
                        aria-label={`Modificar límite de crédito de ${c.nombre_fantasia}`}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-200 text-slate-600 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="max-h-96 overflow-auto">
              {movimientos.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Este comercio no tiene movimientos registrados.
                </p>
              ) : (
                <table className="w-full text-left text-xs border-separate border-spacing-0">
                  <thead>
                    <tr>
                      <th scope="col" className="py-2 px-2" style={{ width: "13%" }}>Fecha</th>
                      <th scope="col" className="py-2 px-2" style={{ width: "36%" }}>Concepto</th>
                      <th scope="col" className="py-2 px-2 text-right" style={{ width: "17%" }}>Debe</th>
                      <th scope="col" className="py-2 px-2 text-right" style={{ width: "17%" }}>Haber</th>
                      <th scope="col" className="py-2 px-2 text-right" style={{ width: "17%" }}>Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movimientos.map((m) => {
                      const haber = Number(m.saldo_posterior) < Number(m.saldo_anterior);
                      return (
                        <tr key={m.id}>
                          <td className="py-2 px-2 border-b border-slate-200 cifra whitespace-nowrap">
                            {fechaCorta(m.created_at)}
                          </td>
                          <td className="py-2 px-2 border-b border-slate-200">
                            <div className="font-medium text-slate-900">
                              {m.observaciones || TIPO_MOVIMIENTO[m.tipo] || m.tipo}
                            </div>
                            {m.metodo_pago && (
                              <div className="text-[11px] text-slate-500">{m.metodo_pago}</div>
                            )}
                            {m.tipo === "CREDITO_PAGO" && (
                              <div className="flex gap-2 mt-0.5 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => verRecibo(m.id)}
                                  className="text-indigo-700 hover:underline cursor-pointer"
                                >
                                  Recibo
                                </button>
                                <button
                                  type="button"
                                  onClick={() => whatsapp({ tipo: "recibo", id: m.id }, comercioSeleccionado?.nombre_fantasia)}
                                  className="text-indigo-700 hover:underline cursor-pointer"
                                >
                                  WhatsApp
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 border-b border-slate-200 text-right cifra whitespace-nowrap">
                            {haber ? "" : importe(m.monto)}
                          </td>
                          <td className="py-2 px-2 border-b border-slate-200 text-right cifra whitespace-nowrap">
                            {haber ? importe(m.monto) : ""}
                          </td>
                          <td className="py-2 px-2 border-b border-slate-200 text-right cifra whitespace-nowrap font-semibold">
                            {importe(m.saldo_posterior)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal Editar Límite de Crédito */}
      {editandoCliente && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full max-h-[90vh] overflow-y-auto p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm">
                Tope de Crédito — {editandoCliente.nombre_fantasia}
              </h3>
              <button
                onClick={() => setEditandoCliente(null)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={guardarNuevoTope} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Límite máximo permitido ($ ARS — 0 = Sin tope)
                </label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  required
                  value={nuevoTope}
                  onChange={(e) => setNuevoTope(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
                />
              </div>
              <button
                type="submit"
                disabled={guardandoTope}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
              >
                {guardandoTope ? "Guardando..." : "Guardar Límite"}
              </button>
              {esAdmin(user?.role) && (
                <button
                  type="button"
                  onClick={async () => {
                    const c = editandoCliente;
                    if (await eliminarConDeshacer({ ruta: `/internal/clientes/${c.id}`, nombre: c.nombre_fantasia, toast, alDeshacer: cargarResumen })) {
                      setEditandoCliente(null);
                      if (String(clienteId) === String(c.id)) seleccionarComercio("");
                      cargarResumen();
                    }
                  }}
                  className="w-full py-1.5 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  Eliminar comercio (solo sin saldo ni pedidos pendientes)
                </button>
              )}
            </form>
            <ConsultaBcra comercio={editandoCliente} />
          </div>
        </div>
      )}
    </div>
  );
}
