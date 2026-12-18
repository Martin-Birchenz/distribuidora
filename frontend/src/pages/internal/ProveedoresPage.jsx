import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Upload, Link2, RefreshCw, Wallet, ShoppingCart, MessageCircle } from "lucide-react";
import api from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../components/ToastProvider";
import { AvisoMigracion, Dialogo, Encabezado } from "../../components/ui";
import BuscarArticulo from "../../components/BuscarArticulo";
import { eliminarConDeshacer } from "../../utils/papelera";
import { btn, esFaltaMigracion } from "../../utils/estilos";
import { importe, fechaCorta, fechaDia } from "../../utils/formato";
import { esAdmin } from "../../utils/roles";
import { telefonoWa } from "../../utils/whatsapp";

const campo = "w-full h-10 px-3 border border-slate-300 rounded bg-white text-sm";
const etiqueta = "block text-xs font-semibold text-slate-600 mb-1";
const nombre = (p) => p?.nombre_fantasia || p?.razon_social || "";
const pct = (n) => (n === null || n === undefined ? "—" : `${n > 0 ? "+" : ""}${Number(n).toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`);

// Días en que pasa el proveedor (1 lunes … 7 domingo)
const DIAS_CORTOS = ["", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const hoyDia = () => new Date().getDay() || 7;
const diasDe = (v) => String(v || "").split(",").filter(Boolean).map(Number);
const pasaHoy = (p) => diasDe(p.dias_visita).includes(hoyDia());

// ───────────────────────── Alta / edición ─────────────────────────
function FormProveedor({ inicial, onGuardado, onCerrar }) {
  const toast = useToast();
  const [f, setF] = useState(
    inicial || { razon_social: "", nombre_fantasia: "", cuit: "", telefono: "", email: "", contacto: "", plazo_pago_dias: 30, demora_entrega_dias: 7, saldo_inicial: "" },
  );
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const guardar = (e) => {
    e.preventDefault();
    setGuardando(true);
    const cuerpo = {
      razon_social: f.razon_social,
      nombre_fantasia: f.nombre_fantasia || null,
      cuit: f.cuit || null,
      telefono: f.telefono || null,
      email: f.email || null,
      contacto: f.contacto || null,
      direccion: f.direccion || null,
      plazo_pago_dias: Number(f.plazo_pago_dias || 0),
      demora_entrega_dias: Number(f.demora_entrega_dias || 0),
      notas: f.notas || null,
      // Solo si cambió: necesita la migración 014
      ...((f.dias_visita || "") !== (inicial?.dias_visita || "") ? { dias_visita: f.dias_visita || null } : {}),
    };
    const req = inicial ? api.patch(`/internal/proveedores/${inicial.id}`, cuerpo) : api.post("/internal/proveedores", { ...cuerpo, saldo_inicial: f.saldo_inicial || 0 });
    req
      .then(({ data }) => {
        toast.success(inicial ? "Proveedor actualizado" : `${nombre(data.data)} cargado`);
        onGuardado(data.data);
      })
      .catch((err) => toast.fromError(err, "No se pudo guardar el proveedor"))
      .finally(() => setGuardando(false));
  };
  return (
    <Dialogo
      titulo={inicial ? "Editar proveedor" : "Nuevo proveedor"}
      onCerrar={onCerrar}
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="submit" form="form-proveedor" className={btn.primario} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      <form id="form-proveedor" onSubmit={guardar} className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className={etiqueta}>Razón social *</span>
          <input className={campo} value={f.razon_social} onChange={set("razon_social")} required autoFocus />
        </label>
        <label>
          <span className={etiqueta}>Nombre comercial</span>
          <input className={campo} value={f.nombre_fantasia || ""} onChange={set("nombre_fantasia")} />
        </label>
        <label>
          <span className={etiqueta}>CUIT</span>
          <input className={campo} value={f.cuit || ""} onChange={set("cuit")} placeholder="30-12345678-9" />
        </label>
        <label>
          <span className={etiqueta}>Teléfono / WhatsApp</span>
          <input className={campo} value={f.telefono || ""} onChange={set("telefono")} />
        </label>
        <label>
          <span className={etiqueta}>Vendedor o contacto</span>
          <input className={campo} value={f.contacto || ""} onChange={set("contacto")} />
        </label>
        <label>
          <span className={etiqueta}>Plazo de pago (días)</span>
          <input type="number" min="0" className={campo} value={f.plazo_pago_dias} onChange={set("plazo_pago_dias")} />
        </label>
        <label>
          <span className={etiqueta}>Demora de entrega (días)</span>
          <input type="number" min="0" className={campo} value={f.demora_entrega_dias} onChange={set("demora_entrega_dias")} />
        </label>
        <fieldset className="sm:col-span-2">
          <legend className={etiqueta}>¿Qué días pasa? (te avisamos ese día)</legend>
          <div className="flex flex-wrap gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const elegidos = diasDe(f.dias_visita);
              const on = elegidos.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setF((x) => ({
                      ...x,
                      dias_visita: (on ? elegidos.filter((e) => e !== d) : [...elegidos, d]).sort().join(","),
                    }))
                  }
                  className={`h-9 px-3 border text-sm cursor-pointer ${on ? "bg-[#16191D] text-white border-[#16191D]" : "bg-white border-slate-300 text-slate-700 hover:bg-slate-50"}`}
                >
                  {DIAS_CORTOS[d]}
                </button>
              );
            })}
          </div>
        </fieldset>
        {!inicial && (
          <label className="sm:col-span-2">
            <span className={etiqueta}>¿Le debés algo hoy? (saldo inicial)</span>
            <input type="number" step="0.01" className={campo} value={f.saldo_inicial} onChange={set("saldo_inicial")} placeholder="0,00" />
          </label>
        )}
      </form>
    </Dialogo>
  );
}

// ───────────────────────── Importar lista ─────────────────────────
function ImportarLista({ proveedor, onListo, onCerrar }) {
  const toast = useToast();
  const [archivo, setArchivo] = useState(null);
  const [iva, setIva] = useState("0");
  const [vista, setVista] = useState(null);
  const [trabajando, setTrabajando] = useState(false);

  const enviar = (confirmar) => {
    const fd = new FormData();
    fd.append("file", archivo);
    fd.append("iva_incluido_pct", iva);
    fd.append("confirmar", confirmar ? "1" : "0");
    setTrabajando(true);
    api
      .post(`/internal/proveedores/${proveedor.id}/lista/importar`, fd, { headers: { "Content-Type": "multipart/form-data" } })
      .then(({ data }) => {
        if (confirmar) {
          toast.success(`Lista de ${nombre(proveedor)} actualizada: ${data.data.filas} renglones`);
          onListo();
        } else setVista(data.data);
      })
      .catch((err) => toast.fromError(err, "No se pudo leer la lista"))
      .finally(() => setTrabajando(false));
  };

  return (
    <Dialogo
      titulo={`Lista de precios de ${nombre(proveedor)}`}
      onCerrar={onCerrar}
      ancho="max-w-2xl"
      pie={
        vista ? (
          <>
            <button type="button" className={btn.suave} onClick={() => setVista(null)}>
              Volver
            </button>
            <button type="button" className={btn.primario} onClick={() => enviar(true)} disabled={trabajando}>
              {trabajando ? "Guardando…" : "Guardar la lista"}
            </button>
          </>
        ) : (
          <button type="button" className={btn.primario} onClick={() => enviar(false)} disabled={!archivo || trabajando}>
            {trabajando ? "Leyendo…" : "Ver qué cambia"}
          </button>
        )
      }
    >
      {!vista ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">
            Subí el Excel o CSV tal como lo manda el proveedor. Hace falta que tenga una columna de <strong>código</strong> y una de{" "}
            <strong>precio</strong>; descripción y marca son opcionales. Antes de guardar vas a ver qué sube y qué baja.
          </p>
          <input type="file" accept=".xlsx,.csv" onChange={(e) => setArchivo(e.target.files?.[0] || null)} className="text-sm" />
          <label className="block">
            <span className={etiqueta}>Los precios de esta lista…</span>
            <select className={campo} value={iva} onChange={(e) => setIva(e.target.value)}>
              <option value="0">No incluyen IVA (son netos)</option>
              <option value="21">Incluyen IVA 21%</option>
              <option value="10.5">Incluyen IVA 10,5%</option>
            </select>
          </label>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              ["Renglones", vista.filas],
              ["Nuevos", vista.nuevos],
              ["Suben", vista.suben],
              ["Bajan", vista.bajan],
            ].map(([t, v]) => (
              <div key={t} className="border border-slate-300 px-3 py-2">
                <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">{t}</div>
                <div className="cifra text-xl font-semibold">{v}</div>
              </div>
            ))}
          </div>
          {vista.suben + vista.bajan > 0 && (
            <p className="text-sm">
              Variación promedio de lo que cambió: <strong className="cifra">{pct(vista.variacion_promedio_pct)}</strong>
            </p>
          )}
          {vista.cantidad_errores > 0 && (
            <p className="text-sm text-amber-800">
              {vista.cantidad_errores} fila(s) se van a saltear: {vista.errores.slice(0, 3).map((e) => `fila ${e.fila} (${e.error})`).join(", ")}
              {vista.cantidad_errores > 3 ? "…" : ""}
            </p>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs">
                <th className="py-1.5 px-2">Código</th>
                <th className="py-1.5 px-2">Descripción</th>
                <th className="py-1.5 px-2 text-right">Precio</th>
              </tr>
            </thead>
            <tbody>
              {vista.muestra.map((m) => (
                <tr key={m.codigo} className="border-b border-slate-200">
                  <td className="py-1 px-2 cifra text-xs">{m.codigo}</td>
                  <td className="py-1 px-2">{m.descripcion}</td>
                  <td className="py-1 px-2 text-right cifra">{importe(m.costo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-slate-500">Primeros renglones del archivo. Guardar la lista no cambia todavía tus costos ni tus precios.</p>
        </div>
      )}
    </Dialogo>
  );
}

// ───────────────────────── Actualizar costos ─────────────────────────
function ActualizarCostos({ proveedor, onListo, onCerrar }) {
  const toast = useToast();
  const [opc, setOpc] = useState({ mantener_margen: true, redondeo: 10 });
  const [vista, setVista] = useState(null);
  const [aplicando, setAplicando] = useState(false);

  useEffect(() => {
    let vigente = true;
    api
      .post(`/internal/proveedores/${proveedor.id}/costos/previsualizar`, opc)
      .then(({ data }) => vigente && setVista(data.data))
      .catch((err) => toast.fromError(err, "No se pudo calcular"));
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opc]);

  const aplicar = () => {
    setAplicando(true);
    api
      .post(`/internal/proveedores/${proveedor.id}/costos/aplicar`, opc)
      .then(({ data }) => {
        const lote = data.data.lote;
        toast.success(`${data.data.productos} artículos actualizados`, undefined, {
          label: "Deshacer",
          onClick: () =>
            api
              .post(`/internal/precios/cambios/${lote}/deshacer`)
              .then(({ data: d }) => toast.success(`Listo: se volvieron atrás ${d.data.revertidos} valores`))
              .catch((err) => toast.fromError(err, "No se pudo deshacer")),
        });
        onListo();
      })
      .catch((err) => toast.fromError(err, "No se pudieron actualizar los costos"))
      .finally(() => setAplicando(false));
  };

  return (
    <Dialogo
      titulo={`Actualizar costos con la lista de ${nombre(proveedor)}`}
      onCerrar={onCerrar}
      ancho="max-w-4xl"
      pie={
        <>
          <button type="button" className={btn.suave} onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className={btn.primario} onClick={aplicar} disabled={!vista?.filas.length || aplicando}>
            {aplicando ? "Aplicando…" : `Aplicar a ${vista?.filas.length || 0} artículos`}
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-4 mb-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={opc.mantener_margen} onChange={(e) => setOpc((o) => ({ ...o, mantener_margen: e.target.checked }))} />
          Subir también los precios de venta, manteniendo el margen
        </label>
        {opc.mantener_margen && (
          <label className="flex items-center gap-2">
            Redondear a
            <select className="h-8 px-2 border border-slate-300 rounded" value={opc.redondeo} onChange={(e) => setOpc((o) => ({ ...o, redondeo: Number(e.target.value) }))}>
              <option value={0}>centavos</option>
              <option value={1}>$ 1</option>
              <option value={10}>$ 10</option>
              <option value={50}>$ 50</option>
              <option value={100}>$ 100</option>
            </select>
          </label>
        )}
      </div>
      {!vista ? (
        <p className="text-sm text-slate-500">Calculando…</p>
      ) : vista.filas.length === 0 ? (
        <p className="text-sm text-slate-700">Los costos de los artículos vinculados ya están al día con esta lista.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-left text-xs">
                <th className="py-2 px-2">Artículo</th>
                <th className="py-2 px-2 text-right">Costo actual</th>
                <th className="py-2 px-2 text-right">Costo nuevo</th>
                <th className="py-2 px-2 text-right">Var.</th>
                <th className="py-2 px-2 text-right">Mayorista</th>
                <th className="py-2 px-2 text-right">Minorista</th>
              </tr>
            </thead>
            <tbody>
              {vista.filas.map((f) => (
                <tr key={f.producto_id} className="border-b border-slate-200">
                  <td className="py-1.5 px-2">
                    <span className="cifra text-xs text-slate-500 mr-2">{f.sku}</span>
                    {f.nombre}
                  </td>
                  <td className="py-1.5 px-2 text-right cifra">{importe(f.costo_actual)}</td>
                  <td className="py-1.5 px-2 text-right cifra font-semibold">{importe(f.costo_nuevo)}</td>
                  <td className={`py-1.5 px-2 text-right cifra ${f.variacion_pct > 0 ? "text-amber-700" : "text-indigo-700"}`}>{pct(f.variacion_pct)}</td>
                  <td className="py-1.5 px-2 text-right cifra">
                    {f.precios_nuevos ? (
                      <>
                        <span className="text-slate-400 line-through mr-1">{importe(f.precios_actuales.precio_mayorista)}</span>
                        {importe(f.precios_nuevos.precio_mayorista)}
                      </>
                    ) : (
                      <span className="text-slate-400">{f.margen_desconocido ? "sin costo previo" : "igual"}</span>
                    )}
                  </td>
                  <td className="py-1.5 px-2 text-right cifra">
                    {f.precios_nuevos ? importe(f.precios_nuevos.precio_minorista) : <span className="text-slate-400">igual</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-slate-500 mt-2">
            Costo = precio de la lista × unidades por bulto, sin IVA. Después de aplicar vas a poder deshacerlo.
          </p>
        </div>
      )}
    </Dialogo>
  );
}

// ───────────────────────── Vincular artículos ─────────────────────────
function VincularArticulos({ proveedor, onListo, onCerrar }) {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [hechos, setHechos] = useState(new Set());

  useEffect(() => {
    api
      .get(`/internal/proveedores/${proveedor.id}/vinculos/sugerencias`)
      .then(({ data }) => setDatos(data.data))
      .catch((err) => toast.fromError(err, "No se pudieron calcular las sugerencias"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const vincular = (s) =>
    api
      .post(`/internal/proveedores/${proveedor.id}/vinculos`, { producto_id: s.producto.id, lista_item_id: s.item.id, factor: 1 })
      .then(() => setHechos((h) => new Set(h).add(s.producto.id)));

  const vincularSeguros = async () => {
    const seguros = datos.sugerencias.filter((s) => s.puntaje >= 0.8 && !hechos.has(s.producto.id));
    for (const s of seguros) await vincular(s).catch(() => {});
    toast.success(`${seguros.length} artículos vinculados`);
  };

  return (
    <Dialogo
      titulo={`Vincular tus artículos con la lista de ${nombre(proveedor)}`}
      onCerrar={() => {
        if (hechos.size) onListo();
        onCerrar();
      }}
      ancho="max-w-4xl"
      pie={
        datos?.sugerencias.some((s) => s.puntaje >= 0.8) && (
          <button type="button" className={btn.primario} onClick={vincularSeguros}>
            Vincular todas las seguras
          </button>
        )
      }
    >
      {!datos ? (
        <p className="text-sm text-slate-500">Buscando coincidencias…</p>
      ) : datos.sugerencias.length === 0 ? (
        <p className="text-sm text-slate-700">
          No encontré coincidencias claras. Podés vincular a mano desde la lista: buscá el renglón y tocá “Vincular”.
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-600 mb-2">
            Cada artículo tuyo con el renglón de la lista que más se le parece. Revisá y vinculá: después los costos se actualizan solos con
            cada lista nueva.
          </p>
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {datos.sugerencias.map((s) => (
              <li key={s.producto.id} className="flex flex-col sm:flex-row sm:items-center gap-2 py-2">
                <div className="flex-1 min-w-0 text-sm">
                  <div className="truncate">
                    <span className="cifra text-xs text-slate-500 mr-2">{s.producto.sku}</span>
                    {s.producto.nombre}
                  </div>
                  <div className="truncate text-slate-600">
                    ↳ <span className="cifra text-xs mr-2">{s.item.codigo}</span>
                    {s.item.descripcion} · <span className="cifra">{importe(s.item.costo)}</span>
                  </div>
                </div>
                <span className={`text-[11px] ${s.puntaje >= 0.8 ? "text-indigo-700" : "text-slate-500"}`}>
                  {s.motivo} · {Math.round(s.puntaje * 100)}%
                </span>
                {hechos.has(s.producto.id) ? (
                  <span className="text-xs font-semibold text-indigo-700 w-24 text-center">Vinculado ✓</span>
                ) : (
                  <button type="button" className={`${btn.chico} w-24`} onClick={() => vincular(s).catch((err) => toast.fromError(err))}>
                    Vincular
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialogo>
  );
}

function VincularManual({ proveedor, item, onListo, onCerrar }) {
  const toast = useToast();
  const [producto, setProducto] = useState(null);
  const [factor, setFactor] = useState(1);
  const guardar = () =>
    api
      .post(`/internal/proveedores/${proveedor.id}/vinculos`, { producto_id: producto.id, lista_item_id: item.id, factor: Number(factor) })
      .then(() => {
        toast.success(`${producto.nombre} vinculado`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err, "No se pudo vincular"));
  return (
    <Dialogo
      titulo="Vincular con un artículo"
      onCerrar={onCerrar}
      pie={
        <button type="button" className={btn.primario} disabled={!producto} onClick={guardar}>
          Vincular
        </button>
      }
    >
      <p className="text-sm mb-3">
        Renglón del proveedor: <span className="cifra text-xs">{item.codigo}</span> {item.descripcion} · <span className="cifra">{importe(item.costo)}</span>
      </p>
      {producto ? (
        <p className="text-sm mb-3">
          Tu artículo: <strong>{producto.nombre}</strong>{" "}
          <button type="button" className="text-xs text-indigo-700 underline" onClick={() => setProducto(null)}>
            cambiar
          </button>
        </p>
      ) : (
        <div className="mb-3">
          <BuscarArticulo onElegir={setProducto} autoFocus />
        </div>
      )}
      <label className="block">
        <span className={etiqueta}>¿Cuántas unidades del proveedor forman tu unidad de venta?</span>
        <input type="number" min="0.001" step="any" className={`${campo} cifra w-32`} value={factor} onChange={(e) => setFactor(e.target.value)} />
        <span className="text-xs text-slate-500">Ej.: el proveedor cotiza por unidad y vos vendés el bulto x12 → 12. Si es igual, 1.</span>
      </label>
    </Dialogo>
  );
}

// ───────────────────────── Pago ─────────────────────────
function RegistrarPago({ proveedor, onListo, onCerrar }) {
  const toast = useToast();
  const [f, setF] = useState({ monto: proveedor.saldo > 0 ? String(proveedor.saldo) : "", metodo_pago: "TRANSFERENCIA", referencia: "" });
  const guardar = (e) => {
    e.preventDefault();
    api
      .post(`/internal/proveedores/${proveedor.id}/pagos`, { ...f, monto: Number(f.monto) })
      .then(({ data }) => {
        toast.success(`Pago registrado. Le debés $ ${importe(data.data.saldo_posterior)}`);
        onListo();
        onCerrar();
      })
      .catch((err) => toast.fromError(err, "No se pudo registrar el pago"));
  };
  return (
    <Dialogo
      titulo={`Pago a ${nombre(proveedor)}`}
      onCerrar={onCerrar}
      pie={
        <button type="submit" form="form-pago" className={btn.primario}>
          Registrar pago
        </button>
      }
    >
      <form id="form-pago" onSubmit={guardar} className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className={etiqueta}>Monto</span>
          <input type="number" step="0.01" min="0.01" required autoFocus className={`${campo} cifra`} value={f.monto} onChange={(e) => setF((x) => ({ ...x, monto: e.target.value }))} />
        </label>
        <label>
          <span className={etiqueta}>Forma de pago</span>
          <select className={campo} value={f.metodo_pago} onChange={(e) => setF((x) => ({ ...x, metodo_pago: e.target.value }))}>
            <option value="TRANSFERENCIA">Transferencia</option>
            <option value="EFECTIVO">Efectivo</option>
            <option value="CHEQUE">Cheque</option>
            <option value="OTRO">Otro</option>
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className={etiqueta}>Referencia (opcional)</span>
          <input className={campo} value={f.referencia} onChange={(e) => setF((x) => ({ ...x, referencia: e.target.value }))} placeholder="N° de operación o de cheque" />
        </label>
      </form>
    </Dialogo>
  );
}

// ───────────────────────── Ficha ─────────────────────────
function Ficha({ proveedor, onCambio, onEliminado }) {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const admin = esAdmin(user?.role);
  const [pestana, setPestana] = useState("lista");
  const [lista, setLista] = useState([]);
  const [q, setQ] = useState("");
  const [movs, setMovs] = useState([]);
  const [compras, setCompras] = useState([]);
  const [dialogo, setDialogo] = useState(null);

  const cargarLista = () =>
    api
      .get(`/internal/proveedores/${proveedor.id}/lista`, { params: { q: q.trim() || undefined } })
      .then(({ data }) => setLista(data.data))
      .catch((err) => toast.fromError(err));

  useEffect(() => {
    if (pestana !== "lista") return undefined;
    const t = setTimeout(cargarLista, q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proveedor.id, q, pestana]);

  useEffect(() => {
    if (pestana === "cuenta" && admin) {
      api.get(`/internal/proveedores/${proveedor.id}/movimientos`).then(({ data }) => setMovs(data.data)).catch((err) => toast.fromError(err));
    }
    if (pestana === "compras") {
      api.get("/internal/compras", { params: { proveedor_id: proveedor.id } }).then(({ data }) => setCompras(data.data)).catch((err) => toast.fromError(err));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proveedor.id, pestana, proveedor.saldo]);

  const vinculados = lista.filter((l) => l.producto_id).length;
  const wa = telefonoWa(proveedor.telefono);
  const refrescar = () => {
    onCambio();
    cargarLista();
  };

  return (
    <section className="bg-white border border-slate-300 min-w-0">
      <div className="p-4 border-b border-slate-300 flex flex-col md:flex-row md:items-start gap-3">
        <div className="flex-1 min-w-0">
          <h2 className="font-['Archivo_Narrow'] uppercase tracking-[0.03em] text-xl font-bold text-slate-900 truncate">{nombre(proveedor)}</h2>
          <div className="text-xs text-slate-500 flex flex-wrap gap-x-3">
            {proveedor.nombre_fantasia && <span>{proveedor.razon_social}</span>}
            {proveedor.cuit && <span className="cifra">CUIT {proveedor.cuit}</span>}
            {proveedor.contacto && <span>{proveedor.contacto}</span>}
            <span>Paga a {proveedor.plazo_pago_dias} días · entrega en {proveedor.demora_entrega_dias}</span>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Le debés</div>
          <div className={`cifra text-2xl font-semibold ${proveedor.saldo > 0 ? "text-slate-900" : "text-indigo-700"}`}>$ {importe(proveedor.saldo)}</div>
        </div>
      </div>
      <div className="px-4 py-2 border-b border-slate-200 flex flex-wrap gap-1.5">
        <button type="button" className={btn.primario} onClick={() => navigate(`/app/compras/nueva?proveedor=${proveedor.id}`)}>
          <ShoppingCart className="w-4 h-4" aria-hidden="true" /> Nueva compra
        </button>
        {admin && (
          <button type="button" className={btn.suave} onClick={() => setDialogo("pago")}>
            <Wallet className="w-4 h-4" aria-hidden="true" /> Registrar pago
          </button>
        )}
        {wa && (
          <a className={btn.suave} href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">
            <MessageCircle className="w-4 h-4" aria-hidden="true" /> WhatsApp
          </a>
        )}
        {admin && (
          <button type="button" className={btn.suave} onClick={() => setDialogo("editar")}>
            Editar datos
          </button>
        )}
        {admin && (
          <button
            type="button"
            className="ml-auto px-2 text-xs font-semibold text-rose-700 hover:underline cursor-pointer"
            onClick={async () => {
              if (await eliminarConDeshacer({ ruta: `/internal/proveedores/${proveedor.id}`, nombre: nombre(proveedor), toast, alDeshacer: onCambio })) {
                onEliminado?.();
              }
            }}
          >
            Eliminar proveedor
          </button>
        )}
      </div>

      <div role="tablist" className="flex border-b border-slate-300 px-2 overflow-x-auto">
        {[
          ["lista", `Lista de precios${proveedor.items_lista ? ` (${proveedor.items_lista})` : ""}`],
          ["compras", "Compras"],
          admin && ["cuenta", "Cuenta corriente"],
        ]
          .filter(Boolean)
          .map(([v, l]) => (
            <button
              key={v}
              role="tab"
              type="button"
              aria-selected={pestana === v}
              onClick={() => setPestana(v)}
              className={`px-3 h-10 text-sm font-medium border-b-2 -mb-px whitespace-nowrap cursor-pointer ${
                pestana === v ? "border-indigo-600 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-900"
              }`}
            >
              {l}
            </button>
          ))}
      </div>

      <div className="p-4">
        {pestana === "lista" && (
          <div className="space-y-3">
            {admin && (
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className={btn.suave} onClick={() => setDialogo("importar")}>
                  <Upload className="w-4 h-4" aria-hidden="true" /> {proveedor.items_lista ? "Actualizar lista (Excel)" : "Subir lista (Excel)"}
                </button>
                {proveedor.items_lista > 0 && (
                  <button type="button" className={btn.suave} onClick={() => setDialogo("vincular")}>
                    <Link2 className="w-4 h-4" aria-hidden="true" /> Vincular artículos
                  </button>
                )}
                {proveedor.articulos_vinculados > 0 && (
                  <button type="button" className={btn.senal} onClick={() => setDialogo("costos")}>
                    <RefreshCw className="w-4 h-4" aria-hidden="true" /> Actualizar costos y precios
                  </button>
                )}
              </div>
            )}
            {proveedor.items_lista === 0 ? (
              <p className="text-sm text-slate-600 py-6 text-center">
                Todavía no subiste la lista de este proveedor. Con la lista cargada, cada vez que te mande una nueva actualizás costos y precios
                en un paso.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en la lista" className="h-9 px-3 border border-slate-300 rounded text-sm w-full sm:w-72" />
                  <span className="text-xs text-slate-500">
                    {vinculados} de {lista.length} renglones vinculados a tus artículos
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[640px]">
                    <thead>
                      <tr className="text-left text-xs">
                        <th className="py-2 px-2 w-28">Código</th>
                        <th className="py-2 px-2">Descripción</th>
                        <th className="py-2 px-2 text-right w-28">Precio</th>
                        <th className="py-2 px-2 text-right w-20">Var.</th>
                        <th className="py-2 px-2 w-56">Tu artículo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lista.map((l) => {
                        const v = l.costo_anterior ? ((l.costo - l.costo_anterior) / l.costo_anterior) * 100 : null;
                        return (
                          <tr key={l.id} className="border-b border-slate-200">
                            <td className="py-1.5 px-2 cifra text-xs">{l.codigo}</td>
                            <td className="py-1.5 px-2">
                              {l.descripcion}
                              {l.marca && <span className="text-xs text-slate-500"> · {l.marca}</span>}
                            </td>
                            <td className="py-1.5 px-2 text-right cifra">{importe(l.costo)}</td>
                            <td className={`py-1.5 px-2 text-right cifra text-xs ${v > 0 ? "text-amber-700" : v < 0 ? "text-indigo-700" : "text-slate-400"}`}>{v === null ? "" : pct(v)}</td>
                            <td className="py-1.5 px-2 text-xs">
                              {l.producto_id ? (
                                <span className="truncate block" title={l.producto_nombre}>
                                  {l.producto_nombre}
                                  {l.factor !== 1 && <span className="text-slate-500"> ×{l.factor}</span>}
                                </span>
                              ) : admin ? (
                                <button type="button" className="text-indigo-700 hover:underline cursor-pointer" onClick={() => setDialogo({ vincularItem: l })}>
                                  Vincular…
                                </button>
                              ) : (
                                <span className="text-slate-400">sin vincular</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {pestana === "compras" &&
          (compras.length === 0 ? (
            <p className="text-sm text-slate-600 py-6 text-center">Sin compras a este proveedor todavía.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs">
                  <th className="py-2 px-2">Fecha</th>
                  <th className="py-2 px-2">Número</th>
                  <th className="py-2 px-2">Situación</th>
                  <th className="py-2 px-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {compras.map((c) => (
                  <tr key={c.id} className="border-b border-slate-200">
                    <td className="py-1.5 px-2 cifra">{fechaDia(c.fecha)}</td>
                    <td className="py-1.5 px-2">
                      <Link to={`/app/compras?compra=${c.id}`} className="cifra text-indigo-700 hover:underline">
                        {c.numero}
                      </Link>
                    </td>
                    <td className="py-1.5 px-2 text-xs">{c.estado === "PEDIDA" ? "Orden de compra" : c.estado === "RECIBIDA" ? "Recibida" : "Anulada"}</td>
                    <td className="py-1.5 px-2 text-right cifra">{importe(c.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}

        {pestana === "cuenta" &&
          (movs.length === 0 ? (
            <p className="text-sm text-slate-600 py-6 text-center">Sin movimientos.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[560px]">
                <thead>
                  <tr className="text-left text-xs">
                    <th className="py-2 px-2 w-24">Fecha</th>
                    <th className="py-2 px-2">Concepto</th>
                    <th className="py-2 px-2 text-right w-32">Compras</th>
                    <th className="py-2 px-2 text-right w-32">Pagos</th>
                    <th className="py-2 px-2 text-right w-32">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {movs.map((m) => {
                    const sube = m.saldo_posterior > m.saldo_anterior;
                    return (
                      <tr key={m.id} className="border-b border-slate-200">
                        <td className="py-1.5 px-2 cifra">{fechaCorta(m.created_at)}</td>
                        <td className="py-1.5 px-2">
                          {m.tipo === "COMPRA" ? `Compra ${m.compra_numero || ""}` : m.tipo === "PAGO" ? `Pago ${m.metodo_pago ? `· ${m.metodo_pago.toLowerCase()}` : ""}` : m.tipo === "NOTA_CREDITO" ? "Nota de crédito" : m.observaciones || "Ajuste"}
                          {m.referencia && <span className="text-xs text-slate-500"> · {m.referencia}</span>}
                        </td>
                        <td className="py-1.5 px-2 text-right cifra">{sube ? importe(m.monto) : ""}</td>
                        <td className="py-1.5 px-2 text-right cifra">{sube ? "" : importe(m.monto)}</td>
                        <td className="py-1.5 px-2 text-right cifra font-semibold">{importe(m.saldo_posterior)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
      </div>

      {dialogo === "importar" && <ImportarLista proveedor={proveedor} onListo={() => { setDialogo(null); refrescar(); }} onCerrar={() => setDialogo(null)} />}
      {dialogo === "costos" && <ActualizarCostos proveedor={proveedor} onListo={() => { setDialogo(null); refrescar(); }} onCerrar={() => setDialogo(null)} />}
      {dialogo === "vincular" && <VincularArticulos proveedor={proveedor} onListo={refrescar} onCerrar={() => setDialogo(null)} />}
      {dialogo?.vincularItem && <VincularManual proveedor={proveedor} item={dialogo.vincularItem} onListo={refrescar} onCerrar={() => setDialogo(null)} />}
      {dialogo === "pago" && <RegistrarPago proveedor={proveedor} onListo={onCambio} onCerrar={() => setDialogo(null)} />}
      {dialogo === "editar" && <FormProveedor inicial={proveedor} onGuardado={() => { setDialogo(null); onCambio(); }} onCerrar={() => setDialogo(null)} />}
    </section>
  );
}

export default function ProveedoresPage() {
  const toast = useToast();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [proveedores, setProveedores] = useState([]);
  const [q, setQ] = useState("");
  const [cargando, setCargando] = useState(true);
  const [faltaMigracion, setFaltaMigracion] = useState(null);
  const [nuevo, setNuevo] = useState(params.get("nuevo") === "1");
  const seleccionado = params.get("id");
  const lista = useRef(null);

  const cargar = () =>
    api
      .get("/internal/proveedores")
      .then(({ data }) => setProveedores(data.data))
      .catch((err) => (esFaltaMigracion(err) ? setFaltaMigracion(err.response.data.message) : toast.fromError(err, "No se pudieron cargar los proveedores")))
      .finally(() => setCargando(false));

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (faltaMigracion) return <AvisoMigracion mensaje={faltaMigracion} />;

  const filtrados = proveedores.filter((p) => !q || `${p.razon_social} ${p.nombre_fantasia || ""} ${p.cuit || ""}`.toLowerCase().includes(q.toLowerCase()));
  const actual = proveedores.find((p) => String(p.id) === String(seleccionado)) || (window.innerWidth >= 1024 ? filtrados[0] : null);
  const deuda = proveedores.reduce((a, p) => a + Math.max(0, p.saldo), 0);

  return (
    <div className="space-y-4">
      <Encabezado titulo="Proveedores" bajada={`Listas de precios, compras y lo que les debés${deuda > 0 ? ` · total $ ${importe(deuda)}` : ""}`}>
        {esAdmin(user?.role) && (
          <button type="button" className={btn.primario} onClick={() => setNuevo(true)}>
            <Plus className="w-4 h-4" aria-hidden="true" /> Nuevo proveedor
          </button>
        )}
      </Encabezado>

      {cargando ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : proveedores.length === 0 ? (
        <div className="border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
          <p className="text-sm text-slate-700">Cargá tus proveedores para registrar compras, subir sus listas de precios y saber cuánto les debés.</p>
          {esAdmin(user?.role) && (
            <button type="button" className={btn.primario} onClick={() => setNuevo(true)}>
              Cargar el primero
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-4 items-start">
          <div className={`bg-white border border-slate-300 ${actual && seleccionado ? "hidden lg:block" : ""}`} ref={lista}>
            <div className="p-2 border-b border-slate-200">
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar proveedor" className="w-full h-9 px-3 border border-slate-300 rounded text-sm" />
            </div>
            <ul className="max-h-[70vh] overflow-y-auto divide-y divide-slate-200">
              {filtrados.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setParams({ id: String(p.id) })}
                    className={`w-full text-left px-3 py-2.5 cursor-pointer ${actual?.id === p.id ? "bg-indigo-50 border-l-4 border-l-indigo-600" : "hover:bg-slate-50"}`}
                  >
                    <div className={`flex items-center gap-2 text-sm font-semibold ${p.is_active ? "text-slate-900" : "text-slate-400"}`}>
                      <span className="truncate">{nombre(p)}</span>
                      {pasaHoy(p) && <span className="shrink-0 text-[10.5px] font-bold uppercase tracking-wide bg-[#F97316] text-[#16191D] px-1.5">Hoy pasa</span>}
                    </div>
                    <div className="flex justify-between text-xs text-slate-500 mt-0.5">
                      <span>
                        {p.items_lista ? `${p.items_lista} en lista` : "sin lista"}
                        {p.ordenes_abiertas ? ` · ${p.ordenes_abiertas} ${p.ordenes_abiertas === 1 ? "orden" : "órdenes"}` : ""}
                        {p.dias_visita ? ` · pasa ${diasDe(p.dias_visita).map((d) => DIAS_CORTOS[d].toLowerCase()).join(", ")}` : ""}
                      </span>
                      {p.saldo > 0 && <span className="cifra text-slate-800">$ {importe(p.saldo)}</span>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {actual && (
            <div className="min-w-0 space-y-2">
              {seleccionado && (
                <button type="button" onClick={() => setParams({})} className="lg:hidden text-sm text-indigo-700">
                  ← Todos los proveedores
                </button>
              )}
              <Ficha
                key={actual.id}
                proveedor={actual}
                onCambio={cargar}
                onEliminado={() => {
                  setParams({});
                  cargar();
                }}
              />
            </div>
          )}
        </div>
      )}

      {nuevo && (
        <FormProveedor
          onGuardado={(p) => {
            setNuevo(false);
            cargar().then(() => setParams({ id: String(p.id) }));
          }}
          onCerrar={() => setNuevo(false)}
        />
      )}
    </div>
  );
}
