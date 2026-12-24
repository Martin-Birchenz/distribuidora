import { useState } from "react";
import api from "../config/api";
import { btn } from "../utils/estilos";
import { LISTA_PRECIO } from "../utils/formato";
import { useAuth } from "../context/AuthContext";
import { useToast } from "./ToastProvider";
import { Dialogo } from "./ui";

const VACIO = {
  nombre_fantasia: "", direccion: "", telefono: "", zona_reparto: "", cuit: "", razon_social: "", codigo_interno: "",
  lista_precio_default: "MAYORISTA", credit_limit: 0, saldo_inicial: 0, web_access_enabled: false, web_pin: "", is_active: true,
};
const NUMEROS = ["credit_limit", "saldo_inicial"];
const input = "mt-1 w-full h-9 px-2 border border-slate-300 rounded text-sm bg-white";

/** Alta y edición de un comercio. Sin `comercio`, es un alta. El saldo solo se carga al crear: después se mueve con cobros y pedidos. */
export default function FormularioComercio({ comercio, completo, onGuardado, onCerrar }) {
  const toast = useToast();
  const { user } = useAuth();
  // El portal depende del plan; si ya lo tenía activado se muestra igual, para poder sacárselo.
  const conPortal = user?.role === "SUPERADMIN" || user?.hasWebPortal || Boolean(comercio?.web_access_enabled);
  const [inicial] = useState(() =>
    comercio
      ? { ...Object.fromEntries(Object.keys(VACIO).map((k) => [k, comercio[k] ?? VACIO[k]])), web_access_enabled: Boolean(comercio.web_access_enabled), is_active: Boolean(comercio.is_active) }
      : VACIO,
  );
  const [f, setF] = useState(inicial);
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const guardar = async (e) => {
    e.preventDefault();
    setError(null);
    if (f.cuit && f.cuit.replace(/\D/g, "").length !== 11) return setError("El CUIT tiene que tener 11 números. Si no lo sabés, dejalo vacío.");
    if (f.web_access_enabled && !f.cuit && !f.codigo_interno) return setError("Para entrar al portal, el comercio necesita un CUIT o un código.");
    if (f.web_access_enabled && !f.web_pin && !comercio?.tiene_pin) return setError("Poné un PIN para que pueda entrar al portal.");
    const valor = (k) => (NUMEROS.includes(k) ? Number(f[k] || 0) : typeof f[k] === "string" ? f[k].trim() || null : f[k]);
    const claves = Object.keys(VACIO).filter((k) => (comercio ? k !== "saldo_inicial" && f[k] !== inicial[k] : k !== "is_active"));
    if (!claves.length) return onCerrar();
    const cuerpo = Object.fromEntries(claves.map((k) => [k, valor(k)]));
    setGuardando(true);
    try {
      const { data } = comercio ? await api.patch(`/internal/clientes/${comercio.id}`, cuerpo) : await api.post("/internal/clientes", cuerpo);
      toast.success(comercio ? "Comercio guardado" : "Comercio creado");
      onGuardado(comercio ? comercio.id : data.data.id, f);
    } catch (err) {
      setError(err.response?.data?.message || "No se pudo guardar. Revisá la conexión y probá de nuevo.");
      setGuardando(false);
    }
    return undefined;
  };

  const campo = (k, etiqueta, props = {}, ancho = "") => (
    <label className={`block text-xs font-medium text-slate-700 ${ancho}`}>
      {etiqueta}
      <input value={f[k]} onChange={set(k)} className={input} {...props} />
    </label>
  );
  return (
    <Dialogo titulo={comercio ? comercio.nombre_fantasia : "Nuevo comercio"} onCerrar={onCerrar}>
      <form onSubmit={guardar} className="grid gap-3 sm:grid-cols-2">
        {campo("nombre_fantasia", "Nombre del comercio *", { required: true, minLength: 2, maxLength: 150, autoFocus: true }, "sm:col-span-2")}
        {campo("direccion", "Dirección *", { required: true, minLength: 3, maxLength: 255 }, "sm:col-span-2")}
        {campo("telefono", "Teléfono (WhatsApp)", { type: "tel", maxLength: 40, placeholder: "3434123456" })}
        {campo("zona_reparto", "Zona de reparto", { maxLength: 80 })}
        {campo("cuit", "CUIT", { inputMode: "numeric", maxLength: 13, placeholder: "30-71234567-8" })}
        {campo("razon_social", "Razón social", { maxLength: 150 })}
        <label className="block text-xs font-medium text-slate-700">
          Lista de precios
          <select value={f.lista_precio_default} onChange={set("lista_precio_default")} className={input}>
            {["MINORISTA", "MAYORISTA", "ESPECIAL"].map((l) => (
              <option key={l} value={l}>{LISTA_PRECIO[l] || l}</option>
            ))}
          </select>
        </label>
        {campo("credit_limit", "Tope de crédito ($, 0 = sin tope)", { type: "number", min: 0, step: "0.01" })}
        {campo("codigo_interno", "Código (opcional)", { maxLength: 40 })}
        {completo && !comercio && campo("saldo_inicial", "Lo que ya te debe ($)", { type: "number", step: "0.01" })}
        {completo && (conPortal || comercio) && (
          <fieldset className="sm:col-span-2 border-t border-slate-200 pt-3 grid gap-3 sm:grid-cols-2">
            {conPortal && (
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" checked={f.web_access_enabled} onChange={set("web_access_enabled")} />
                Puede pedir solo desde el portal web
              </label>
            )}
            {f.web_access_enabled &&
              campo("web_pin", comercio?.tiene_pin ? "PIN nuevo (vacío = sigue el mismo)" : "PIN para entrar (4 números o más)", { minLength: 4, maxLength: 20, autoComplete: "off" })}
            {f.web_access_enabled && <p className="text-xs text-slate-500 self-end">Entra con su CUIT o código y este PIN.</p>}
            {comercio && (
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" checked={f.is_active} onChange={set("is_active")} />
                Activo (si lo desmarcás, no puede entrar al portal)
              </label>
            )}
          </fieldset>
        )}
        {error && <p role="alert" className="sm:col-span-2 text-sm font-medium text-red-700">{error}</p>}
        <div className="sm:col-span-2 flex justify-end gap-2">
          <button type="button" onClick={onCerrar} className={btn.suave}>Cancelar</button>
          <button type="submit" disabled={guardando} className={btn.primario}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </Dialogo>
  );
}
