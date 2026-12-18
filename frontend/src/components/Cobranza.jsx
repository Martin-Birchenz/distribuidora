import { useEffect, useMemo, useState } from "react";
import { MessageCircle, Pencil } from "lucide-react";
import api from "../config/api";
import { useToast } from "./ToastProvider";
import { Dialogo } from "./ui";
import { importe } from "../utils/formato";
import { enviarRecordatorio } from "../utils/documentos";
import { esFaltaMigracion } from "../utils/estilos";
import { useAuth } from "../context/AuthContext";

const TRAMOS = [
  { k: "d0_30", l: "Hasta 30 días", tono: "text-slate-900" },
  { k: "d31_60", l: "31 a 60", tono: "text-amber-700" },
  { k: "d61_90", l: "61 a 90", tono: "text-orange-700" },
  { k: "d90", l: "Más de 90", tono: "text-red-700" },
];

// "hoy" viene del servidor (fecha de Argentina), así no depende del reloj del equipo
const diasDesde = (iso, hoy) => Math.floor((new Date(`${hoy}T23:59:59-03:00`).getTime() - new Date(iso).getTime()) / 86400000);
const haceDias = (iso, hoy) => {
  if (!iso) return null;
  const d = diasDesde(iso, hoy);
  return d <= 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`;
};

const FILTROS = [
  ["todos", "Todos"],
  ["vencidos", "Con deuda de más de 30 días"],
  ["sin-aviso", "Sin aviso en la última semana"],
];

/** Deuda de cada comercio por antigüedad, con el recordatorio por WhatsApp a un toque. */
export default function CobranzaAntiguedad({ puedeEditarMensaje }) {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [filtro, setFiltro] = useState("todos");
  const [enviando, setEnviando] = useState(null);
  const [editando, setEditando] = useState(false);

  const cargar = () =>
    api
      .get("/internal/cobranza/antiguedad")
      .then(({ data }) => setDatos(data.data))
      .catch((err) => toast.fromError(err, "No se pudo cargar la deuda"));
  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filas = useMemo(() => {
    const todos = datos?.comercios || [];
    if (filtro === "vencidos") return todos.filter((c) => c.vencido > 0);
    if (filtro === "sin-aviso") return todos.filter((c) => !c.ultimo_recordatorio || diasDesde(c.ultimo_recordatorio, datos.hoy) >= 7);
    return todos;
  }, [datos, filtro]);

  const recordar = async (c) => {
    setEnviando(c.id);
    try {
      const r = await enviarRecordatorio(c.id);
      if (!r.telefono_whatsapp) toast.info(`${c.nombre_fantasia} no tiene un teléfono válido: elegí el contacto en WhatsApp.`);
      setDatos((d) => ({
        ...d,
        comercios: d.comercios.map((x) => (x.id === c.id ? { ...x, ultimo_recordatorio: new Date().toISOString(), recordatorios: x.recordatorios + 1 } : x)),
      }));
    } catch (err) {
      toast.fromError(err, "No se pudo armar el recordatorio");
    } finally {
      setEnviando(null);
    }
  };

  if (!datos) return <p className="text-sm text-slate-500">Cargando…</p>;
  const t = datos.totales;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-px bg-slate-300 border border-slate-300">
        <div className="bg-white p-3">
          <div className="text-[11px] font-semibold uppercase text-slate-500">Total a cobrar</div>
          <div className="cifra text-lg font-semibold text-slate-900">$ {importe(t.saldo)}</div>
        </div>
        {TRAMOS.map((x) => (
          <div key={x.k} className="bg-white p-3">
            <div className="text-[11px] font-semibold uppercase text-slate-500">{x.l}</div>
            <div className={`cifra text-lg font-semibold ${x.tono}`}>$ {importe(t[x.k])}</div>
            <div className="text-[11px] text-slate-500 cifra">{t.saldo ? Math.round((t[x.k] / t.saldo) * 100) : 0}%</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar">
          {FILTROS.map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filtro === k}
              onClick={() => setFiltro(k)}
              className={`h-8 px-3 text-xs border cursor-pointer ${filtro === k ? "bg-[#16191D] text-white border-[#16191D]" : "bg-white border-slate-300 text-slate-700"}`}
            >
              {l}
            </button>
          ))}
        </div>
        {puedeEditarMensaje && (
          <button type="button" onClick={() => setEditando(true)} className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:underline cursor-pointer">
            <Pencil className="w-3.5 h-3.5" /> Editar el mensaje
          </button>
        )}
      </div>

      {filas.length === 0 ? (
        <p className="bg-white border border-slate-300 p-4 text-sm text-slate-600">
          {datos.comercios.length ? "Ningún comercio en este filtro." : "Ningún comercio debe nada. ¡Todo cobrado!"}
        </p>
      ) : (
        <div className="bg-white border border-slate-300 overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b-2 border-double border-slate-400">
                <th className="py-2 px-3">Comercio</th>
                <th className="py-2 px-3 text-right">Saldo</th>
                {TRAMOS.map((x) => (
                  <th key={x.k} className="py-2 px-3 text-right">
                    {x.l}
                  </th>
                ))}
                <th className="py-2 px-3">Último aviso</th>
                <th className="py-2 px-3" aria-label="Acción" />
              </tr>
            </thead>
            <tbody>
              {filas.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 align-top">
                  <td className="py-2 px-3">
                    <div className="font-semibold text-slate-900">{c.nombre_fantasia}</div>
                    <div className="text-xs text-slate-500">
                      {c.zona_reparto || "Sin zona"} · debe desde hace {c.dias} {c.dias === 1 ? "día" : "días"}
                    </div>
                  </td>
                  <td className="py-2 px-3 text-right cifra font-semibold">{importe(c.saldo)}</td>
                  {TRAMOS.map((x) => (
                    <td key={x.k} className={`py-2 px-3 text-right cifra ${c[x.k] ? x.tono : "text-slate-300"}`}>
                      {c[x.k] ? importe(c[x.k]) : "—"}
                    </td>
                  ))}
                  <td className="py-2 px-3 text-xs text-slate-600 whitespace-nowrap">{haceDias(c.ultimo_recordatorio, datos.hoy) || "Nunca"}</td>
                  <td className="py-2 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => recordar(c)}
                      disabled={enviando === c.id}
                      className="inline-flex items-center gap-1.5 h-8 px-2.5 bg-[#16191D] text-white text-xs font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      title={c.tiene_whatsapp ? "Abrir WhatsApp con el recordatorio" : "No tiene teléfono válido: vas a elegir el contacto en WhatsApp"}
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {enviando === c.id ? "Armando…" : "Recordar"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-slate-500">
        Los pagos cancelan primero lo más viejo. El mensaje lleva un enlace al estado de cuenta en PDF, válido por 30 días.
      </p>

      {editando && <EditarMensaje ejemplo={datos.comercios[0]} onCerrar={() => setEditando(false)} />}
    </div>
  );
}

function EditarMensaje({ ejemplo, onCerrar }) {
  const toast = useToast();
  const { user } = useAuth();
  const [p, setP] = useState(null);
  const [texto, setTexto] = useState("");
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    api.get("/internal/cobranza/plantilla").then(({ data }) => {
      setP(data.data);
      setTexto(data.data.texto);
    });
  }, []);

  const guardar = (valor) => {
    setGuardando(true);
    api
      .put("/internal/cobranza/plantilla", { texto: valor })
      .then(({ data }) => {
        toast.success(data.data.propia ? "Mensaje guardado" : "Volvió el mensaje de fábrica");
        onCerrar();
      })
      .catch((err) => toast.fromError(err, esFaltaMigracion(err) ? "Falta aplicar la migración 015" : "No se pudo guardar"))
      .finally(() => setGuardando(false));
  };

  const vista = useMemo(() => {
    const datos = {
      comercio: ejemplo?.nombre_fantasia || "Almacén Don Pepe",
      distribuidora: user?.distribuidoraNombre || "tu distribuidora",
      saldo: `$${importe(ejemplo?.saldo || 25000)}`,
      vencido: ejemplo?.vencido ? `$${importe(ejemplo.vencido)}` : "",
      dias: String(ejemplo?.dias || ""),
      enlace: "https://…/estado-de-cuenta",
      alias: "tu.alias",
      cbu: "",
      titular: "",
    };
    return texto
      .split("\n")
      .filter((l) => !Object.keys(datos).some((k) => l.includes(`{${k}}`) && !datos[k]))
      .map((l) => l.replace(/\{(\w+)\}/g, (m, k) => (k in datos ? datos[k] : m)))
      .join("\n");
  }, [texto, ejemplo, user]);

  return (
    <Dialogo
      titulo="Mensaje de recordatorio"
      onCerrar={onCerrar}
      ancho="max-w-2xl"
      pie={
        <>
          {p?.propia && (
            <button type="button" className="mr-auto px-3 py-2 text-sm text-slate-600 hover:underline cursor-pointer" onClick={() => guardar(null)} disabled={guardando}>
              Volver al de fábrica
            </button>
          )}
          <button type="button" className="px-4 py-2 border border-slate-300 text-sm cursor-pointer" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className="px-4 py-2 bg-[#16191D] text-white text-sm font-semibold cursor-pointer disabled:opacity-60" onClick={() => guardar(texto)} disabled={guardando || !p}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      {!p ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 text-sm">
          <label className="block">
            <span className="block text-xs font-semibold text-slate-600 mb-1">Texto</span>
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={10} maxLength={1500} className="w-full p-2 border border-slate-300 font-mono text-[13px]" />
            <span className="block text-xs text-slate-500 mt-1">
              Datos que se completan solos:{" "}
              {p.datos.map((d) => (
                <button key={d} type="button" onClick={() => setTexto((t) => `${t}{${d}}`)} className="font-mono text-indigo-700 hover:underline mr-1.5 cursor-pointer">
                  {`{${d}}`}
                </button>
              ))}
              <br />
              Si un dato no está cargado (por ejemplo el CBU), la línea que lo usa no se manda.
            </span>
          </label>
          <div>
            <span className="block text-xs font-semibold text-slate-600 mb-1">Así le llega{ejemplo ? ` a ${ejemplo.nombre_fantasia}` : ""}</span>
            <div className="bg-[#E7F8E0] border border-[#C9E8BD] p-3 whitespace-pre-wrap text-[13px] text-slate-900 rounded">{vista}</div>
          </div>
        </div>
      )}
    </Dialogo>
  );
}
