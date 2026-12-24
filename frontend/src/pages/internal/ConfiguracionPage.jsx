import { useEffect, useMemo, useState } from "react";
import { Settings, Store, Palette, Landmark, Copy, ExternalLink, ShoppingCart } from "lucide-react";
import api from "../../config/api";
import { useToast } from "../../components/ToastProvider";
import { ConectarMercadoPago } from "../../components/MercadoPago";
import { PlanContratado } from "../../components/PrimerosPasos";

const CAMPOS = [
  "nombre_fantasia",
  "logo_url",
  "banner_url",
  "primary_color",
  "secondary_color",
  "accent_color",
  "whatsapp_pedidos",
  "bank_alias",
  "bank_cbu",
  "bank_titular",
  "min_order_web",
];

const HEX = /^#[0-9a-fA-F]{6}$/;

function Campo({ label, ayuda, children }) {
  return (
    <label className="block text-xs font-bold text-slate-700">
      {label}
      {children}
      {ayuda && <span className="block mt-1 font-normal text-slate-500">{ayuda}</span>}
    </label>
  );
}

const inputCls = "mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-normal";

function ColorInput({ label, value, onChange }) {
  const valido = HEX.test(value || "");
  return (
    <Campo label={label}>
      <div className="mt-1.5 flex items-center gap-2 min-w-0">
        <input
          type="color"
          value={valido ? value : "#000000"}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="h-9 w-10 shrink-0 rounded-lg border border-slate-300 cursor-pointer p-0.5"
          aria-label={`${label}: selector`}
        />
        <input
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
          className={`min-w-0 flex-1 px-2.5 py-2 rounded-xl border text-sm font-mono font-normal ${valido ? "border-slate-300" : "border-rose-400"}`}
          maxLength={7}
          aria-label={`${label}: código`}
        />
      </div>
    </Campo>
  );
}

export default function ConfiguracionPage() {
  const toast = useToast();
  const [original, setOriginal] = useState(null);
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    api
      .get("/internal/configuracion")
      .then(({ data }) => {
        const c = data.data;
        const base = Object.fromEntries(CAMPOS.map((k) => [k, c[k] ?? ""]));
        setOriginal({ ...c, ...base });
        setForm(base);
      })
      .catch((err) => toast.fromError(err, "No se pudo cargar la configuración"))
      .finally(() => setLoading(false));
  }, [toast]);

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  const cambios = useMemo(() => {
    if (!form || !original) return {};
    return Object.fromEntries(
      CAMPOS.filter((k) => String(form[k] ?? "") !== String(original[k] ?? "")).map((k) => [
        k,
        k === "min_order_web" ? Number(form[k] || 0) : form[k],
      ]),
    );
  }, [form, original]);
  const hayCambios = Object.keys(cambios).length > 0;

  const guardar = async (e) => {
    e.preventDefault();
    if (!hayCambios) return;
    setGuardando(true);
    try {
      const { data } = await api.put("/internal/configuracion", cambios);
      const c = data.data;
      const base = Object.fromEntries(CAMPOS.map((k) => [k, c[k] ?? ""]));
      setOriginal({ ...c, ...base });
      setForm(base);
      toast.success("Configuración guardada. El portal ya muestra los cambios.");
    } catch (err) {
      toast.fromError(err, "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  };

  if (loading || !form) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-900 border-t-transparent" role="status" aria-label="Cargando" />
      </div>
    );
  }

  const urlPortal = `${window.location.origin}/t/${original.slug}`;
  const primario = HEX.test(form.primary_color) ? form.primary_color : "#1E3A8A";
  const secundario = HEX.test(form.secondary_color) ? form.secondary_color : "#0F172A";
  const acento = HEX.test(form.accent_color) ? form.accent_color : "#F59E0B";

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(urlPortal);
      toast.success("Enlace copiado");
    } catch {
      toast.info(urlPortal);
    }
  };

  return (
    <form onSubmit={guardar} className="space-y-5 pb-20">
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200">
        <h1 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <Settings className="w-5 h-5 text-slate-500" />
          Configuración
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          {original.razon_social} · CUIT {original.cuit} · Plan {original.plan_type}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-3 space-y-5">
          <section className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <Store className="w-4 h-4 text-slate-500" /> Identidad
            </h2>
            <Campo label="Nombre comercial">
              <input required minLength={2} maxLength={150} value={form.nombre_fantasia} onChange={(e) => set("nombre_fantasia")(e.target.value)} className={inputCls} />
            </Campo>
            <Campo label="Logo (URL)" ayuda="Imagen cuadrada o horizontal, alojada en https://">
              <input type="url" placeholder="https://..." value={form.logo_url} onChange={(e) => set("logo_url")(e.target.value)} className={inputCls} />
            </Campo>
            <Campo label="WhatsApp para pedidos" ayuda="Aparece en la tienda para que los comercios te escriban.">
              <input placeholder="+54 9 343 123-4567" value={form.whatsapp_pedidos} onChange={(e) => set("whatsapp_pedidos")(e.target.value)} className={inputCls} />
            </Campo>
          </section>

          <section className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <Palette className="w-4 h-4 text-slate-500" /> Colores de la tienda
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 [&>*]:min-w-0">
              <ColorInput label="Principal" value={form.primary_color} onChange={set("primary_color")} />
              <ColorInput label="Secundario" value={form.secondary_color} onChange={set("secondary_color")} />
              <ColorInput label="Acento" value={form.accent_color} onChange={set("accent_color")} />
            </div>
          </section>

          <section className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2 text-sm">
              <Landmark className="w-4 h-4 text-slate-500" /> Cobros y pedidos web
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Campo label="Alias">
                <input maxLength={100} value={form.bank_alias} onChange={(e) => set("bank_alias")(e.target.value)} className={inputCls} />
              </Campo>
              <Campo label="CBU / CVU">
                <input inputMode="numeric" maxLength={26} value={form.bank_cbu} onChange={(e) => set("bank_cbu")(e.target.value)} className={`${inputCls} font-mono`} />
              </Campo>
            </div>
            <Campo label="Titular de la cuenta">
              <input maxLength={120} value={form.bank_titular} onChange={(e) => set("bank_titular")(e.target.value)} className={inputCls} />
            </Campo>
            <Campo label="Pedido mínimo en la tienda ($)" ayuda="0 = sin mínimo. Se exige al confirmar el pedido web.">
              <input type="number" min={0} step={100} value={form.min_order_web} onChange={(e) => set("min_order_web")(e.target.value)} className={inputCls} />
            </Campo>
          </section>
        </div>

        <aside className="lg:col-span-2 space-y-4 lg:sticky lg:top-4 self-start">
          <PlanContratado />
          <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 space-y-3">
            <p className="text-xs font-bold text-slate-700">Vista previa de la tienda</p>
            <div className="rounded-xl overflow-hidden border border-slate-200 text-[11px]">
              <div className="px-3 py-2.5 flex items-center gap-2 text-white" style={{ backgroundColor: secundario }}>
                {form.logo_url ? (
                  <img src={form.logo_url} alt="" className="h-6 w-6 rounded object-cover bg-white" />
                ) : (
                  <div className="h-6 w-6 rounded bg-white/20" />
                )}
                <span className="font-bold truncate">{form.nombre_fantasia || "Tu distribuidora"}</span>
              </div>
              <div className="p-3 bg-slate-50 grid grid-cols-2 gap-2">
                {["Yerba 1kg", "Aceite 1.5L"].map((p) => (
                  <div key={p} className="bg-white rounded-lg p-2 border border-slate-200">
                    <div className="h-8 rounded bg-slate-100 mb-1.5" />
                    <p className="font-semibold text-slate-800">{p}</p>
                    <p className="font-extrabold" style={{ color: primario }}>$ 12.345</p>
                    <button type="button" tabIndex={-1} className="mt-1.5 w-full py-1 rounded-md text-white font-bold" style={{ backgroundColor: primario }}>
                      Agregar
                    </button>
                  </div>
                ))}
              </div>
              <div className="px-3 py-2 flex items-center justify-between bg-white border-t border-slate-200">
                <span className="font-semibold text-slate-600 flex items-center gap-1">
                  <ShoppingCart className="w-3.5 h-3.5" /> 2 productos
                </span>
                <span className="px-2 py-0.5 rounded-md font-bold text-slate-900" style={{ backgroundColor: acento }}>
                  Confirmar
                </span>
              </div>
            </div>
          </div>

          <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-200 space-y-2 text-xs">
            <p className="font-bold text-slate-700">Enlace de tu tienda</p>
            {original.has_web_portal ? (
              <>
                <p className="font-mono text-slate-600 break-all">{urlPortal}</p>
                <div className="flex gap-2">
                  <button type="button" onClick={copiar} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold cursor-pointer">
                    <Copy className="w-3.5 h-3.5" /> Copiar
                  </button>
                  <a href={urlPortal} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold">
                    <ExternalLink className="w-3.5 h-3.5" /> Abrir
                  </a>
                </div>
              </>
            ) : (
              <p className="text-slate-500">El portal web está incluido en el plan FULL.</p>
            )}
          </div>
        </aside>
      </div>

      <ConectarMercadoPago />

      {hayCambios && (
        <div className="fixed bottom-4 left-4 right-4 lg:left-auto lg:w-[28rem] z-40 bg-slate-900 text-white rounded-2xl shadow-xl p-3 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold pl-1">
            {Object.keys(cambios).length} cambio{Object.keys(cambios).length === 1 ? "" : "s"} sin guardar
          </span>
          <div className="flex gap-2">
            <button type="button" onClick={() => setForm(Object.fromEntries(CAMPOS.map((k) => [k, original[k] ?? ""])))} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer">
              Descartar
            </button>
            <button type="submit" disabled={guardando} className="px-3.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-bold cursor-pointer disabled:opacity-50">
              {guardando ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
