import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { Cargando, AvisoMigracion, Dialogo, Encabezado, MenuMas } from "../../components/ui";
import CargaCheques from "../../components/CargaCheques";
import { chequeVacio, chequesCompletos, chequesIncompletos, totalCheques } from "../../utils/cheques";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { importe, pesos, fechaDia } from "../../utils/formato";

const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";

const VISTAS = [
  ["EN_CARTERA", "En cartera"],
  ["DEPOSITADO", "Depositados"],
  ["ENDOSADO", "Endosados"],
  ["ACREDITADO", "Acreditados"],
  ["RECHAZADO", "Rechazados"],
  ["", "Todos"],
];
const ESTADO = {
  EN_CARTERA: { label: "En cartera", punto: "#4F46E5" },
  DEPOSITADO: { label: "Depositado", punto: "#F97316" },
  ACREDITADO: { label: "Acreditado", punto: "#16A34A" },
  ENDOSADO: { label: "Endosado", punto: "#64748B" },
  RECHAZADO: { label: "Rechazado", punto: "#DC2626" },
};
const MOTIVOS = ["Sin fondos suficientes", "Firma no coincide", "Defectos formales", "Cuenta cerrada", "Orden de no pagar", "eCheq repudiado"];

function Kpi({ titulo, dato, nota, alerta }) {
  return (
    <div className={`bg-white border border-slate-300 px-4 py-3 ${alerta ? "border-l-4 border-l-orange-500" : ""}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{titulo}</div>
      <div className="cifra text-xl font-semibold text-slate-900 mt-0.5">{pesos(dato.total)}</div>
      <div className={`text-xs ${alerta ? "text-orange-700 font-semibold" : "text-slate-500"}`}>
        {dato.cantidad} cheque{dato.cantidad === 1 ? "" : "s"}
        {nota ? ` · ${nota}` : ""}
      </div>
    </div>
  );
}

/** Calendario: cuánto entra cada semana por cheques en cartera. */
function Calendario({ semanas }) {
  const max = Math.max(1, ...semanas.map((s) => s.total));
  return (
    <div className="bg-white border border-slate-300 p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">Cuándo se cobran los cheques en cartera</div>
      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
        {semanas.map((s, i) => (
          <div key={s.desde} className="flex flex-col">
            <div className="h-14 flex items-end bg-slate-50 border border-slate-200">
              <div
                className={i === 0 ? "w-full bg-orange-500" : "w-full bg-indigo-600"}
                style={{ height: `${s.total ? Math.max(6, (s.total / max) * 100) : 0}%` }}
                title={`${s.cantidad} cheque(s)`}
              />
            </div>
            <div className="text-[10px] text-slate-500 mt-1">{i === 0 ? "Esta semana" : `Desde ${fechaDia(s.desde).slice(0, 5)}`}</div>
            <div className="cifra text-xs font-semibold text-slate-900">{s.total ? pesos(s.total) : "—"}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Aviso({ c }) {
  if (c.estado === "EN_CARTERA") {
    if (c.vencido) return <span className="text-rose-700 font-semibold">Pasaron los 30 días: ya no se puede depositar</span>;
    if (!c.se_puede_depositar) return <span className="text-slate-500">Diferido: se deposita desde el {fechaDia(c.fecha_pago)}</span>;
    if (c.dias_para_vencer <= 7) return <span className="text-orange-700 font-semibold">Depositar ya: vence en {c.dias_para_vencer} día{c.dias_para_vencer === 1 ? "" : "s"}</span>;
    return <span className="text-emerald-700">Listo para depositar</span>;
  }
  if (c.estado === "ENDOSADO") return <span className="text-slate-600">A {c.proveedor || "proveedor"} el {fechaDia(c.fecha_estado)}</span>;
  if (c.estado === "RECHAZADO") return <span className="text-rose-700">{c.motivo_rechazo}</span>;
  if (c.fecha_estado) return <span className="text-slate-600">{ESTADO[c.estado].label} el {fechaDia(c.fecha_estado)}</span>;
  return null;
}

export default function ChequesPage() {
  const toast = useToast();
  const [vista, setVista] = useState("EN_CARTERA");
  const [q, setQ] = useState("");
  const [lista, setLista] = useState([]);
  const [resumen, setResumen] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [faltaMigracion, setFaltaMigracion] = useState(null);
  const [sel, setSel] = useState(new Set());
  const [dialogo, setDialogo] = useState(null); // { tipo: "cargar" | "endosar" | "rechazo", cheque? }

  const cargar = useCallback(() => {
    setCargando(true);
    return Promise.all([
      api.get("/internal/cheques", { params: { estado: vista || undefined, q: q || undefined } }),
      api.get("/internal/cheques/resumen"),
    ])
      .then(([l, r]) => {
        setLista(l.data.data);
        setResumen(r.data.data);
        setSel(new Set());
      })
      .catch((err) => (esFaltaMigracion(err) ? setFaltaMigracion(err.response.data.message) : toast.fromError(err, "No se pudieron cargar los cheques")))
      .finally(() => setCargando(false));
  }, [vista, q, toast]);

  useEffect(() => {
    const t = setTimeout(cargar, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [cargar, q]);

  const elegidos = useMemo(() => lista.filter((c) => sel.has(c.id)), [lista, sel]);
  const totalElegido = elegidos.reduce((a, c) => a + c.monto, 0);
  const seleccionables = lista.filter((c) => (vista === "EN_CARTERA" ? c.estado === "EN_CARTERA" : vista === "DEPOSITADO" && c.estado === "DEPOSITADO"));
  const conSeleccion = vista === "EN_CARTERA" || vista === "DEPOSITADO";

  const accion = (url, body, ok) =>
    api
      .post(url, body)
      .then(({ data }) => {
        ok(data.data);
        cargar();
      })
      .catch((err) => toast.fromError(err));

  const deshacer = (id) => accion(`/internal/cheques/${id}/deshacer`, {}, () => toast.success("Listo, se deshizo"));
  const depositar = () =>
    accion("/internal/cheques/depositar", { ids: [...sel] }, (r) =>
      toast.success(`${r.cantidad} cheque${r.cantidad === 1 ? "" : "s"} depositado${r.cantidad === 1 ? "" : "s"} por ${pesos(r.total)}`, undefined, {
        label: "Deshacer",
        onClick: () => Promise.all(elegidos.map((c) => api.post(`/internal/cheques/${c.id}/deshacer`))).then(cargar),
      }),
    );
  const acreditar = () =>
    accion("/internal/cheques/acreditar", { ids: [...sel] }, (r) => toast.success(`${r.cantidad} acreditado${r.cantidad === 1 ? "" : "s"} en el banco`));

  if (faltaMigracion) {
    return (
      <div className="space-y-5">
        <Encabezado titulo="Cheques" bajada="Cartera de cheques y eCheqs" />
        <AvisoMigracion mensaje={faltaMigracion} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Encabezado titulo="Cheques" bajada="Cartera de cheques y eCheqs: depositar, endosar a proveedores y rechazos">
        <button type="button" className={btn.suave} onClick={() => setDialogo({ tipo: "cargar" })}>
          <Plus size={15} /> Cargar cheques que ya tenés
        </button>
      </Encabezado>

      {resumen && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Kpi titulo="En cartera" dato={resumen.en_cartera} />
            <Kpi titulo="Para depositar hoy" dato={resumen.para_depositar} nota={resumen.por_vencer.cantidad ? `${resumen.por_vencer.cantidad} vence en 7 días` : null} alerta={resumen.por_vencer.cantidad > 0} />
            <Kpi titulo="Depositados sin acreditar" dato={resumen.depositados} />
            <Kpi titulo="Rechazados este mes" dato={resumen.rechazados_mes} alerta={resumen.rechazados_mes.cantidad > 0} />
          </div>
          {resumen.vencidos.cantidad > 0 && (
            <p className="text-sm border-l-4 border-rose-600 bg-rose-50 px-3 py-2">
              Hay <strong>{resumen.vencidos.cantidad}</strong> cheque{resumen.vencidos.cantidad === 1 ? "" : "s"} en cartera por{" "}
              <strong className="cifra">{pesos(resumen.vencidos.total)}</strong> que pasaron los 30 días desde su fecha de pago: el banco ya no los
              toma. Hay que pedirle al comercio que los reemplace y marcarlos como rechazados.
            </p>
          )}
          <Calendario semanas={resumen.semanas} />
        </>
      )}

      <div className="flex flex-wrap items-end gap-2 border-b border-slate-300">
        {VISTAS.map(([k, l]) => (
          <button
            key={k || "todos"}
            type="button"
            onClick={() => setVista(k)}
            className={`px-3 py-2 text-sm -mb-px border-b-2 cursor-pointer ${vista === k ? "border-indigo-600 text-slate-900 font-semibold" : "border-transparent text-slate-600 hover:text-slate-900"}`}
          >
            {l}
          </button>
        ))}
        <label className="relative ml-auto mb-1.5 w-full sm:w-64">
          <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
          <input className={`${campo} h-9 pl-8`} placeholder="Número, banco, comercio o CUIT" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>

      {conSeleccion && sel.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 bg-slate-900 text-white px-3 py-2">
          <span className="text-sm">
            {sel.size} elegido{sel.size === 1 ? "" : "s"} · <strong className="cifra">{pesos(totalElegido)}</strong>
          </span>
          <span className="ml-auto flex flex-wrap gap-2">
            {vista === "EN_CARTERA" && (
              <>
                <button type="button" className={btn.primario} onClick={depositar}>
                  Depositar
                </button>
                <button type="button" className={btn.suave} onClick={() => setDialogo({ tipo: "endosar" })}>
                  Endosar a un proveedor
                </button>
              </>
            )}
            {vista === "DEPOSITADO" && (
              <button type="button" className={btn.primario} onClick={acreditar}>
                Ya se acreditaron
              </button>
            )}
          </span>
        </div>
      )}

      <div className="bg-white border border-slate-300 overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <thead>
            <tr className="text-left text-xs">
              {conSeleccion && (
                <th className="py-2 px-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Elegir todos"
                    checked={seleccionables.length > 0 && sel.size === seleccionables.length}
                    onChange={(e) => setSel(e.target.checked ? new Set(seleccionables.map((c) => c.id)) : new Set())}
                  />
                </th>
              )}
              <th className="py-2 px-3 w-24">Pago</th>
              <th className="py-2 px-3">Cheque</th>
              <th className="py-2 px-3">De</th>
              <th className="py-2 px-3 text-right w-32">Importe</th>
              <th className="py-2 px-3">Estado</th>
              <th className="py-2 px-3 w-12" />
            </tr>
          </thead>
          <tbody>
            {cargando && lista.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-500">
                  <Cargando />
                </td>
              </tr>
            ) : lista.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-600">
                  {vista === "EN_CARTERA" ? (
                    <>
                      No hay cheques en cartera. Se cargan solos al registrar un cobro con cheque en{" "}
                      <Link to="/app/cuentas-corrientes" className="text-indigo-700 underline">
                        Cuentas y cobros
                      </Link>{" "}
                      o en el reparto.
                    </>
                  ) : (
                    "No hay cheques acá."
                  )}
                </td>
              </tr>
            ) : (
              lista.map((c) => (
                <tr key={c.id} className={`border-b border-slate-200 ${sel.has(c.id) ? "bg-indigo-50" : ""}`}>
                  {conSeleccion && (
                    <td className="py-2 px-3">
                      {seleccionables.includes(c) && (
                        <input
                          type="checkbox"
                          aria-label={`Elegir cheque ${c.numero}`}
                          checked={sel.has(c.id)}
                          onChange={(e) =>
                            setSel((s) => {
                              const n = new Set(s);
                              if (e.target.checked) n.add(c.id);
                              else n.delete(c.id);
                              return n;
                            })
                          }
                        />
                      )}
                    </td>
                  )}
                  <td className="py-2 px-3 cifra">{fechaDia(c.fecha_pago)}</td>
                  <td className="py-2 px-3">
                    <div className="flex items-center gap-1.5">
                      <span className="cifra font-medium">{c.numero}</span>
                      {c.es_echeq && <span className="text-[10px] font-semibold border border-indigo-300 text-indigo-700 px-1">eCheq</span>}
                    </div>
                    <div className="text-xs text-slate-500">{c.banco}</div>
                  </td>
                  <td className="py-2 px-3">
                    {c.comercio || <span className="text-slate-500">Sin comercio</span>}
                    {c.librador && <div className="text-xs text-slate-500">Librador: {c.librador}</div>}
                  </td>
                  <td className="py-2 px-3 text-right cifra font-medium">{importe(c.monto)}</td>
                  <td className="py-2 px-3 text-[13px]">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span aria-hidden="true" className="w-2 h-2" style={{ backgroundColor: ESTADO[c.estado].punto }} />
                      {ESTADO[c.estado].label}
                    </span>
                    <div className="text-xs">
                      <Aviso c={c} />
                    </div>
                  </td>
                  <td className="py-2 px-3 text-right">
                    {["EN_CARTERA", "DEPOSITADO", "ENDOSADO", "ACREDITADO"].includes(c.estado) && (
                      <MenuMas etiqueta={`Acciones del cheque ${c.numero}`}>
                        {["DEPOSITADO", "ACREDITADO", "ENDOSADO"].includes(c.estado) && (
                          <button type="button" className="block w-full text-left px-3 py-2 text-sm hover:bg-slate-100" onClick={() => deshacer(c.id)}>
                            {c.estado === "ENDOSADO" ? "Anular el endoso" : c.estado === "ACREDITADO" ? "Volver a depositado" : "Volver a cartera"}
                          </button>
                        )}
                        {c.estado !== "ACREDITADO" && (
                          <button
                            type="button"
                            className="block w-full text-left px-3 py-2 text-sm text-rose-700 hover:bg-rose-50"
                            onClick={() => setDialogo({ tipo: "rechazo", cheque: c })}
                          >
                            Lo rechazó el banco…
                          </button>
                        )}
                      </MenuMas>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {dialogo?.tipo === "cargar" && <CargarCheques onCerrar={() => setDialogo(null)} onListo={cargar} />}
      {dialogo?.tipo === "endosar" && <Endosar cheques={elegidos} onCerrar={() => setDialogo(null)} onListo={cargar} />}
      {dialogo?.tipo === "rechazo" && <Rechazo cheque={dialogo.cheque} onCerrar={() => setDialogo(null)} onListo={cargar} />}
    </div>
  );
}

function CargarCheques({ onCerrar, onListo }) {
  const toast = useToast();
  const [comercios, setComercios] = useState([]);
  const [cliente, setCliente] = useState("");
  const [cheques, setCheques] = useState(() => [chequeVacio()]);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    api.get("/internal/cuentas-corrientes/resumen").then(({ data }) => setComercios(data.data.detalle || [])).catch(() => {});
  }, []);
  const guardar = () => {
    if (chequesIncompletos(cheques).length) return toast.error("Hay un cheque a medio cargar: completalo o quitalo.");
    setGuardando(true);
    api
      .post("/internal/cheques", { cliente_comercio_id: cliente ? Number(cliente) : null, cheques: chequesCompletos(cheques) })
      .then(({ data }) => {
        toast.success(`${data.data.cantidad} cheque(s) cargados en cartera`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setGuardando(false));
  };
  return (
    <Dialogo
      titulo="Cargar cheques que ya tenés"
      onCerrar={onCerrar}
      ancho="max-w-3xl"
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={guardando || !chequesCompletos(cheques).length} onClick={guardar}>
            Cargar {pesos(totalCheques(cheques))}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">
          Para los cheques que ya estaban en la caja antes de usar el sistema. <strong>No mueven la cuenta corriente</strong> del comercio: los
          cobros nuevos con cheque se cargan desde Cuentas y cobros.
        </p>
        <label className="block">
          <span className={etiqueta}>De qué comercio (opcional; sirve si lo rechazan)</span>
          <select className={campo} value={cliente} onChange={(e) => setCliente(e.target.value)}>
            <option value="">Sin comercio</option>
            {comercios.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre_fantasia}
              </option>
            ))}
          </select>
        </label>
        <CargaCheques value={cheques} onChange={setCheques} />
      </div>
    </Dialogo>
  );
}

function Endosar({ cheques, onCerrar, onListo }) {
  const toast = useToast();
  const [proveedores, setProveedores] = useState(null);
  const [error, setError] = useState(null);
  const [prov, setProv] = useState("");
  const [guardando, setGuardando] = useState(false);
  const total = cheques.reduce((a, c) => a + c.monto, 0);
  useEffect(() => {
    api
      .get("/internal/proveedores", { params: { activos: "1" } })
      .then(({ data }) => setProveedores(data.data))
      .catch((err) => setError(esFaltaMigracion(err) ? "Para endosar hace falta la migración 004 (proveedores)." : "No se pudieron cargar los proveedores."));
  }, []);
  const elegido = proveedores?.find((p) => String(p.id) === prov);
  const endosar = () => {
    setGuardando(true);
    api
      .post("/internal/cheques/endosar", { ids: cheques.map((c) => c.id), proveedor_id: Number(prov) })
      .then(({ data }) => {
        toast.success(`Endosados a ${data.data.proveedor} por ${pesos(data.data.total)}. Ahora le debés ${pesos(data.data.saldo_proveedor)}.`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setGuardando(false));
  };
  return (
    <Dialogo
      titulo={`Endosar ${cheques.length} cheque${cheques.length === 1 ? "" : "s"}`}
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={!prov || guardando} onClick={endosar}>
            Endosar {pesos(total)}
          </button>
        </>
      }
    >
      {error ? (
        <p className="text-sm text-amber-800">{error}</p>
      ) : (
        <div className="space-y-3 text-sm">
          <label className="block">
            <span className={etiqueta}>A qué proveedor</span>
            <select className={campo} value={prov} onChange={(e) => setProv(e.target.value)} disabled={!proveedores}>
              <option value="">{proveedores ? "Elegí…" : "Cargando…"}</option>
              {(proveedores || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre_fantasia || p.razon_social} (le debés {pesos(p.saldo)})
                </option>
              ))}
            </select>
          </label>
          {elegido && (
            <p className="text-slate-600">
              Queda como pago con cheque en la cuenta de {elegido.nombre_fantasia || elegido.razon_social}: la deuda pasa de{" "}
              <span className="cifra">{pesos(elegido.saldo)}</span> a <strong className="cifra">{pesos(elegido.saldo - total)}</strong>.
            </p>
          )}
        </div>
      )}
    </Dialogo>
  );
}

function Rechazo({ cheque, onCerrar, onListo }) {
  const toast = useToast();
  const [motivo, setMotivo] = useState(MOTIVOS[0]);
  const [otro, setOtro] = useState("");
  const [gastos, setGastos] = useState("");
  const [guardando, setGuardando] = useState(false);
  const texto = motivo === "Otro" ? otro.trim() : motivo;
  const confirmar = () => {
    setGuardando(true);
    api
      .post(`/internal/cheques/${cheque.id}/rechazo`, { motivo: texto, gastos: Number(gastos || 0) })
      .then(({ data }) => {
        const r = data.data;
        toast.success(
          r.debitado_al_comercio
            ? `Se le debitaron ${pesos(r.debitado_al_comercio)} a ${cheque.comercio}.`
            : "Cheque marcado como rechazado.",
        );
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err))
      .finally(() => setGuardando(false));
  };
  return (
    <Dialogo
      titulo={`Cheque ${cheque.numero} rechazado`}
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} disabled={guardando || texto.length < 2} onClick={confirmar}>
            Registrar el rechazo
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p className="text-slate-700">
          {cheque.banco} · <span className="cifra">{pesos(cheque.monto)}</span>
          {cheque.comercio ? ` · de ${cheque.comercio}` : ""}
        </p>
        <label className="block">
          <span className={etiqueta}>Motivo</span>
          <select className={campo} value={motivo} onChange={(e) => setMotivo(e.target.value)}>
            {[...MOTIVOS, "Otro"].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        {motivo === "Otro" && <input className={campo} placeholder="Motivo" value={otro} onChange={(e) => setOtro(e.target.value)} />}
        {cheque.comercio && (
          <label className="block">
            <span className={etiqueta}>Gastos que cobró el banco (se le cargan al comercio)</span>
            <input className={`${campo} cifra`} type="number" min="0" step="0.01" placeholder="0" value={gastos} onChange={(e) => setGastos(e.target.value)} />
          </label>
        )}
        <ul className="text-slate-600 list-disc pl-5 space-y-0.5">
          {cheque.comercio ? (
            <li>
              A {cheque.comercio} se le vuelve a cargar <strong className="cifra">{pesos(cheque.monto + Number(gastos || 0))}</strong> en su cuenta.
            </li>
          ) : (
            <li>El cheque no tiene comercio: no se mueve ninguna cuenta.</li>
          )}
          {cheque.estado === "ENDOSADO" && <li>Se le vuelve a deber {pesos(cheque.monto)} a {cheque.proveedor}.</li>}
        </ul>
      </div>
    </Dialogo>
  );
}
