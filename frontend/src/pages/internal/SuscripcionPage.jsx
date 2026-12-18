import { useCallback, useEffect, useState } from "react";
import { Copy, MessageCircle } from "lucide-react";
import api from "../../config/api";
import { AvisoMigracion, Dialogo, Encabezado } from "../../components/ui";
import { useToast } from "../../components/ToastProvider";
import { useAuth } from "../../context/AuthContext";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { importe } from "../../utils/formato";

const ESTADO = {
  SIN_CONTROL: ["Activa", "border-l-slate-400", "Tu cuenta no tiene vencimiento cargado."],
  EN_PRUEBA: ["En prueba", "border-l-indigo-600", null],
  AL_DIA: ["Al día", "border-l-emerald-600", null],
  POR_VENCER: ["Por vencer", "border-l-amber-500", null],
  VENCIDO: ["Vencida", "border-l-rose-600", null],
  SOLO_LECTURA: ["Solo lectura", "border-l-rose-700", null],
};
const fechaDMA = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const hoyAR = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const PLANES = [
  ["CORE", "Core", "Pedidos, preventa, reparto, stock, cuentas corrientes y cobranza."],
  ["FULL", "Full", "Todo Core más compras y proveedores, finanzas, facturación ARCA y reportes."],
];

/** Lo que la distribuidora paga por el sistema y cómo pagarlo (solo Administración). */
export default function SuscripcionPage() {
  const toast = useToast();
  const { user } = useAuth();
  const [d, setD] = useState(null);
  const [falta, setFalta] = useState(null);
  const [informando, setInformando] = useState(false);
  const cargar = useCallback(
    () =>
      api
        .get("/internal/suscripcion")
        .then(({ data }) => setD(data.data))
        .catch((err) => (esFaltaMigracion(err) ? setFalta(err.response.data.message) : toast.fromError(err))),
    [toast],
  );
  useEffect(() => {
    const t = setTimeout(cargar, 0);
    return () => clearTimeout(t);
  }, [cargar]);

  const copiar = (texto, que) =>
    navigator.clipboard
      ?.writeText(texto)
      .then(() => toast.success(`${que} copiado`))
      .catch(() => toast.info(texto));

  if (falta)
    return (
      <div className="space-y-4">
        <Encabezado titulo="Mi suscripción" bajada="Tu plan del sistema y sus pagos" />
        <AvisoMigracion mensaje={falta} />
      </div>
    );
  if (!d) return <p className="text-sm text-slate-500">Cargando…</p>;
  const [etiq, borde, texto] = ESTADO[d.estado];
  const negocio = user?.distribuidoraNombre || "mi distribuidora";
  const mensajeWa = `Hola, soy de ${negocio}. Les escribo por el abono de GestorMayorista${d.vence_el ? ` que vence el ${fechaDMA(d.vence_el)}` : ""}.`;
  return (
    <div className="space-y-4">
      <Encabezado titulo="Mi suscripción" bajada="Tu plan del sistema, cuánto pagás y cómo pagarlo" />

      <section className={`bg-white border border-slate-300 border-l-4 ${borde} p-4 grid sm:grid-cols-[1fr_auto] gap-3`}>
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Estado</div>
          <div className="text-xl font-semibold text-slate-900">{etiq}</div>
          <p className="text-sm text-slate-600 mt-0.5">
            {texto ||
              (d.estado === "SOLO_LECTURA"
                ? `Venció el ${fechaDMA(d.vence_el)}. Podés entrar y consultar todo, pero no cargar pedidos, presupuestos ni compras hasta que se acredite el pago.`
                : d.estado === "VENCIDO"
                  ? `Venció el ${fechaDMA(d.vence_el)}. Tenés ${d.gracia_dias} días de gracia: pasado ese plazo el sistema queda en solo lectura.`
                  : d.estado === "EN_PRUEBA"
                    ? `Tu prueba termina el ${fechaDMA(d.vence_el)}.`
                    : `Próximo vencimiento: ${fechaDMA(d.vence_el)}${d.dias === 0 ? " (hoy)" : d.dias === 1 ? " (mañana)" : ` (en ${d.dias} días)`}.`)}
          </p>
        </div>
        <div className="sm:text-right">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Por mes</div>
          <div className="cifra text-2xl font-semibold">$ {importe(d.abono.total)}</div>
        </div>
      </section>

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <section className="bg-white border border-slate-300 p-4 text-sm space-y-2">
          <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900">Qué pagás</h2>
          <table className="w-full">
            <tbody>
              {d.abono.lineas.map((l) => (
                <tr key={l.concepto} className="border-b border-slate-100">
                  <td className="py-1.5">{l.concepto}</td>
                  <td className="py-1.5 text-right cifra">{d.abono.precio_especial !== null ? "" : `$ ${importe(l.monto)}`}</td>
                </tr>
              ))}
              {d.abono.precio_especial !== null && (
                <tr className="border-b border-slate-100">
                  <td className="py-1.5">Precio especial</td>
                  <td className="py-1.5 text-right cifra">$ {importe(d.abono.precio_especial)}</td>
                </tr>
              )}
              {d.abono.descuento > 0 && (
                <tr className="border-b border-slate-100 text-emerald-700">
                  <td className="py-1.5">Descuento {d.abono.descuento_pct}%</td>
                  <td className="py-1.5 text-right cifra">− $ {importe(d.abono.descuento)}</td>
                </tr>
              )}
              <tr>
                <td className="py-2 font-semibold">Total por mes</td>
                <td className="py-2 text-right cifra font-semibold">$ {importe(d.abono.total)}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="bg-white border border-slate-300 p-4 text-sm space-y-3">
          <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900">Cómo pagar</h2>
          {d.transferencia.alias || d.transferencia.cbu ? (
            <div className="space-y-1.5">
              {[
                ["Alias", d.transferencia.alias],
                ["CBU / CVU", d.transferencia.cbu],
                ["Titular", d.transferencia.titular],
              ]
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="flex items-center gap-2">
                    <span className="w-24 text-xs text-slate-500">{k}</span>
                    <span className="cifra font-semibold flex-1 break-all">{v}</span>
                    {k !== "Titular" && (
                      <button type="button" className={btn.chico} onClick={() => copiar(v, k)} aria-label={`Copiar ${k}`}>
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
            </div>
          ) : (
            <p className="text-slate-600">Pedinos los datos para transferir por WhatsApp.</p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" className={btn.primario} onClick={() => setInformando(true)}>
              Ya transferí: informar el pago
            </button>
            {d.whatsapp && (
              <a className={btn.chico} href={`https://wa.me/${d.whatsapp}?text=${encodeURIComponent(mensajeWa)}`} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="w-3.5 h-3.5" /> Escribirnos
              </a>
            )}
          </div>
          {d.avisos.some((a) => a.estado === "PENDIENTE") && (
            <p className="text-xs text-amber-800">Tenés un pago informado esperando que lo acreditemos.</p>
          )}
          <p className="text-xs text-slate-500">El pago con Mercado Pago desde acá todavía no está disponible.</p>
        </section>
      </div>

      <section className="bg-white border border-slate-300 p-4 text-sm space-y-2">
        <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900">Planes y módulos</h2>
        <div className="grid sm:grid-cols-2 gap-2">
          {PLANES.map(([k, n, desc]) => (
            <div key={k} className={`border p-3 ${d.plan === k ? "border-indigo-600 bg-indigo-50/40" : "border-slate-300"}`}>
              <div className="flex justify-between">
                <strong>
                  {n}
                  {d.plan === k ? " · tu plan" : ""}
                </strong>
                <span className="cifra">{d.precios[k] ? `$ ${importe(d.precios[k])}/mes` : "a consultar"}</span>
              </div>
              <p className="text-xs text-slate-600 mt-1">{desc}</p>
            </div>
          ))}
          {[
            ["portal", "Portal web de pedidos", "Tus comercios piden solos desde el celular."],
            ["ia", "Inteligencia artificial", "Pedidos desde mensajes de WhatsApp, sugerencias y reportes."],
          ].map(([k, n, desc]) => (
            <div key={k} className={`border p-3 ${d.modulos[k] ? "border-indigo-600 bg-indigo-50/40" : "border-slate-300"}`}>
              <div className="flex justify-between">
                <strong>
                  {n}
                  {d.modulos[k] ? " · activo" : ""}
                </strong>
                <span className="cifra">{d.precios[k] ? `$ ${importe(d.precios[k])}/mes` : "a consultar"}</span>
              </div>
              <p className="text-xs text-slate-600 mt-1">{desc}</p>
            </div>
          ))}
        </div>
        {d.whatsapp && (
          <a
            className="inline-block text-xs font-semibold text-indigo-700 hover:underline"
            href={`https://wa.me/${d.whatsapp}?text=${encodeURIComponent(`Hola, soy de ${negocio}. Quiero cambiar mi plan o sumar un módulo.`)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Quiero cambiar de plan o sumar un módulo
          </a>
        )}
      </section>

      <section className="bg-white border border-slate-300 p-4 text-sm">
        <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.04em] font-bold text-slate-900 mb-2">Pagos</h2>
        {d.pagos.length === 0 ? (
          <p className="text-slate-600">Todavía no hay pagos registrados.</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-300">
                <th className="py-1.5">Fecha</th>
                <th className="py-1.5">Cubre</th>
                <th className="py-1.5">Medio</th>
                <th className="py-1.5 text-right">Importe</th>
              </tr>
            </thead>
            <tbody>
              {d.pagos.map((p, i) => (
                <tr key={i} className="border-b border-slate-100">
                  <td className="py-1.5">{new Date(p.created_at).toLocaleDateString("es-AR")}</td>
                  <td className="py-1.5 text-xs">
                    {fechaDMA(p.cubre_desde)} al {fechaDMA(p.cubre_hasta)}
                  </td>
                  <td className="py-1.5 text-xs">{{ TRANSFERENCIA: "Transferencia", EFECTIVO: "Efectivo", MERCADO_PAGO: "Mercado Pago", OTRO: "Otro" }[p.medio]}</td>
                  <td className="py-1.5 text-right cifra">$ {importe(p.monto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {informando && <InformarPago sugerido={d.abono.total} onCerrar={() => setInformando(false)} onListo={() => (setInformando(false), cargar())} />}
    </div>
  );
}

function InformarPago({ sugerido, onCerrar, onListo }) {
  const toast = useToast();
  const [f, setF] = useState({ monto: sugerido || "", fecha: hoyAR(), referencia: "" });
  const [enviando, setEnviando] = useState(false);
  const enviar = () => {
    setEnviando(true);
    api
      .post("/internal/suscripcion/informar-pago", { ...f, monto: Number(f.monto) })
      .then(() => (toast.success("Listo: te avisamos cuando se acredite"), onListo()))
      .catch((err) => toast.fromError(err))
      .finally(() => setEnviando(false));
  };
  const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
  return (
    <Dialogo
      titulo="Informar una transferencia"
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.chico} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} onClick={enviar} disabled={enviando || !(Number(f.monto) > 0)}>
            {enviando ? "Enviando…" : "Informar"}
          </button>
        </>
      }
    >
      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        <label>
          <span className="block text-xs font-semibold text-slate-600 mb-1">Importe</span>
          <input className={`${campo} cifra`} type="number" min="0" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} />
        </label>
        <label>
          <span className="block text-xs font-semibold text-slate-600 mb-1">Fecha</span>
          <input className={`${campo} cifra`} type="date" value={f.fecha} onChange={(e) => setF({ ...f, fecha: e.target.value })} />
        </label>
        <label className="sm:col-span-2">
          <span className="block text-xs font-semibold text-slate-600 mb-1">N.º de operación o comentario (opcional)</span>
          <input className={campo} value={f.referencia} onChange={(e) => setF({ ...f, referencia: e.target.value })} maxLength={120} />
        </label>
      </div>
    </Dialogo>
  );
}
