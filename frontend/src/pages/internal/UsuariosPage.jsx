import { useEffect, useState } from "react";
import { UserPlus, Users, KeyRound, Pencil, X, ShieldCheck } from "lucide-react";
import { Dialogo } from "../../components/ui";
import { esFaltaMigracion } from "../../utils/estilos";
import api from "../../config/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../components/ToastProvider";

const ROLES = {
  ADMIN: {
    label: "Administración",
    detalle: "Todo el panel, aprueba crédito y gestiona el equipo",
    color: "bg-indigo-100 text-indigo-800",
  },
  DEPOSITO: {
    label: "Depósito",
    detalle: "Pedidos, carga, hoja de ruta y stock",
    color: "bg-amber-100 text-amber-800",
  },
  PREVENTISTA: {
    label: "Preventa",
    detalle: "Toma pedidos con la lista del comercio y cobra",
    color: "bg-emerald-100 text-emerald-800",
  },
  REPARTIDOR: {
    label: "Reparto",
    detalle: "Hoja de ruta: marca entregas y cobra",
    color: "bg-sky-100 text-sky-800",
  },
};

const FORM_VACIO = { full_name: "", email: "", phone: "", role: "PREVENTISTA", password: "" };

function generarClave() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export default function UsuariosPage() {
  const [permisosDe, setPermisosDe] = useState(null);
  const { user } = useAuth();
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // { modo: "crear" | "editar", usuario? }
  const [form, setForm] = useState(FORM_VACIO);
  const [guardando, setGuardando] = useState(false);
  const [claveGenerada, setClaveGenerada] = useState(null);

  const cargar = () =>
    api
      .get("/internal/usuarios")
      .then(({ data }) => setDatos(data.data))
      .catch((err) => toast.fromError(err, "No se pudo cargar el equipo"))
      .finally(() => setLoading(false));

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const plan = datos?.plan;
  const cupoLleno = plan && plan.preventistas_activos >= plan.max_preventistas;
  const roles = datos?.roles_disponibles || ["ADMIN", "DEPOSITO", "PREVENTISTA"];

  const abrirCrear = () => {
    setForm({ ...FORM_VACIO, role: cupoLleno ? "DEPOSITO" : "PREVENTISTA", password: generarClave() });
    setModal({ modo: "crear" });
  };

  const abrirEditar = (u) => {
    setForm({ full_name: u.full_name, email: u.email, phone: u.phone || "", role: u.role, password: "" });
    setModal({ modo: "editar", usuario: u });
  };

  const guardar = async (e) => {
    e.preventDefault();
    setGuardando(true);
    try {
      if (modal.modo === "crear") {
        await api.post("/internal/usuarios", {
          full_name: form.full_name,
          email: form.email,
          phone: form.phone || null,
          role: form.role,
          password: form.password,
        });
        setClaveGenerada({ email: form.email.trim().toLowerCase(), password: form.password });
        toast.success(`Usuario ${form.full_name} creado`);
      } else {
        const original = modal.usuario;
        const cambios = {};
        if (form.full_name !== original.full_name) cambios.full_name = form.full_name;
        if ((form.phone || "") !== (original.phone || "")) cambios.phone = form.phone || null;
        if (form.role !== original.role) cambios.role = form.role;
        if (form.password) cambios.password = form.password;
        if (Object.keys(cambios).length === 0) {
          setModal(null);
          return;
        }
        await api.patch(`/internal/usuarios/${original.id}`, cambios);
        if (cambios.password) {
          setClaveGenerada({ email: original.email, password: form.password });
        }
        toast.success("Cambios guardados");
      }
      setModal(null);
      cargar();
    } catch (err) {
      toast.fromError(err, "No se pudo guardar el usuario");
    } finally {
      setGuardando(false);
    }
  };

  const cambiarActivo = async (u) => {
    try {
      await api.patch(`/internal/usuarios/${u.id}`, { is_active: !u.is_active });
      toast.success(u.is_active ? `${u.full_name} ya no puede ingresar` : `${u.full_name} reactivado`);
      cargar();
    } catch (err) {
      toast.fromError(err, "No se pudo cambiar el estado");
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-900 border-t-transparent" role="status" aria-label="Cargando" />
      </div>
    );
  }

  const usuarios = datos?.usuarios || [];

  return (
    <div className="space-y-5">
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="w-5 h-5 text-slate-500" />
            Equipo
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Quién puede entrar al sistema y qué puede hacer.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {plan && (
            <div className={`text-xs font-semibold px-3 py-2 rounded-xl border ${cupoLleno ? "bg-amber-50 border-amber-200 text-amber-900" : "bg-slate-50 border-slate-200 text-slate-700"}`}>
              Preventistas activos: <strong>{plan.preventistas_activos} de {plan.max_preventistas}</strong>
            </div>
          )}
          <button
            onClick={abrirCrear}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Agregar usuario
          </button>
        </div>
      </div>

      {claveGenerada && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="font-bold flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" /> Datos de ingreso (copialos ahora: la contraseña no se vuelve a mostrar)
            </p>
            <p>
              Email: <strong className="select-all">{claveGenerada.email}</strong> · Contraseña:{" "}
              <strong className="select-all font-mono">{claveGenerada.password}</strong>
            </p>
            <p className="text-emerald-800">Entra en {window.location.origin}/login</p>
          </div>
          <button onClick={() => setClaveGenerada(null)} className="p-1 rounded-md hover:bg-emerald-100 cursor-pointer" aria-label="Cerrar">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {usuarios.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Todavía no hay usuarios. Agregá a tus preventistas y al personal de depósito.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {usuarios.map((u) => {
              const rol = ROLES[u.role] || { label: u.role, color: "bg-slate-100 text-slate-700" };
              const soyYo = u.id === user?.id;
              return (
                <li key={u.id} className={`p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${u.is_active ? "" : "bg-slate-50 opacity-70"}`}>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {u.full_name} {soyYo && <span className="text-xs font-semibold text-slate-400">(vos)</span>}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {u.email}
                      {u.phone ? ` · ${u.phone}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${rol.color}`}>
                      {rol.label}
                    </span>
                    <span className={`text-[11px] font-bold ${u.is_active ? "text-emerald-700" : "text-slate-500"}`}>
                      {u.is_active ? "Activo" : "Inactivo"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => abrirEditar(u)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Editar
                    </button>
                    {!["ADMIN", "SUPERADMIN"].includes(u.role) && (
                      <button
                        onClick={() => setPermisosDe(u)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> Permisos
                      </button>
                    )}
                    {!soyYo && (
                      <button
                        onClick={() => cambiarActivo(u)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${u.is_active ? "bg-rose-50 text-rose-700 hover:bg-rose-100" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}`}
                      >
                        {u.is_active ? "Desactivar" : "Reactivar"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="titulo-usuario">
          <form onSubmit={guardar} className="w-full max-w-md bg-white rounded-2xl shadow-xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <h2 id="titulo-usuario" className="text-sm font-extrabold text-slate-900">
              {modal.modo === "crear" ? "Agregar usuario" : `Editar ${modal.usuario.full_name}`}
            </h2>

            <label className="block text-xs font-bold text-slate-700">
              Nombre y apellido
              <input required minLength={2} maxLength={120} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-normal" />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              Email (usuario de ingreso)
              <input required type="email" disabled={modal.modo === "editar"} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-normal disabled:bg-slate-100 disabled:text-slate-500" />
            </label>

            <label className="block text-xs font-bold text-slate-700">
              Teléfono (opcional)
              <input maxLength={30} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1.5 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-normal" />
            </label>

            <fieldset className="space-y-1.5">
              <legend className="text-xs font-bold text-slate-700 mb-1.5">Rol</legend>
              {roles.map((r) => {
                const bloqueado =
                  r === "PREVENTISTA" &&
                  cupoLleno &&
                  !(modal.modo === "editar" && modal.usuario.role === "PREVENTISTA" && modal.usuario.is_active);
                const esMiRol = modal.modo === "editar" && modal.usuario.id === user?.id;
                return (
                  <label key={r} className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-xs cursor-pointer ${form.role === r ? "border-slate-900 bg-slate-50" : "border-slate-200"} ${bloqueado || (esMiRol && r !== modal.usuario.role) ? "opacity-50 cursor-not-allowed" : ""}`}>
                    <input type="radio" name="rol" value={r} checked={form.role === r} disabled={bloqueado || (esMiRol && r !== modal.usuario.role)} onChange={() => setForm({ ...form, role: r })} className="mt-0.5" />
                    <span>
                      <strong className="block text-slate-900">{ROLES[r]?.label || r}</strong>
                      <span className="text-slate-500">
                        {bloqueado ? `Cupo del plan completo (${plan.max_preventistas} preventistas)` : ROLES[r]?.detalle}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>

            <label className="block text-xs font-bold text-slate-700">
              {modal.modo === "crear" ? "Contraseña inicial" : "Nueva contraseña (dejar vacío para no cambiarla)"}
              <div className="mt-1.5 flex gap-2">
                <input
                  required={modal.modo === "crear"}
                  minLength={8}
                  maxLength={72}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-normal"
                  autoComplete="new-password"
                />
                <button type="button" onClick={() => setForm({ ...form, password: generarClave() })} className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold cursor-pointer">
                  Generar
                </button>
              </div>
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setModal(null)} className="px-3.5 py-2 rounded-xl bg-slate-100 text-xs font-semibold cursor-pointer">
                Cancelar
              </button>
              <button type="submit" disabled={guardando} className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50">
                {guardando ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </form>
        </div>
      )}
      {permisosDe && <DialogoPermisos usuario={permisosDe} onCerrar={() => setPermisosDe(null)} />}
    </div>
  );
}

/** Permisos finos de un usuario: lo que trae su rol, con excepciones. */
function DialogoPermisos({ usuario, onCerrar }) {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [valores, setValores] = useState({});
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    api
      .get(`/internal/usuarios/${usuario.id}/permisos`)
      .then(({ data }) => {
        setDatos(data.data);
        setValores(Object.fromEntries(data.data.permisos.map((p) => [p.clave, p.valor])));
      })
      .catch((err) => {
        toast.fromError(err, "No se pudieron cargar los permisos");
        onCerrar();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario.id]);

  const guardar = () => {
    setGuardando(true);
    api
      .put(`/internal/usuarios/${usuario.id}/permisos`, { permisos: valores })
      .then(() => {
        toast.success(`Permisos de ${usuario.full_name} guardados`);
        onCerrar();
      })
      .catch((err) => toast.fromError(err, esFaltaMigracion(err) ? "Falta aplicar la migración 017" : "No se pudieron guardar"))
      .finally(() => setGuardando(false));
  };
  const deFabrica = () => datos && setValores(Object.fromEntries(datos.permisos.map((p) => [p.clave, p.de_fabrica])));

  return (
    <Dialogo
      titulo={`Permisos de ${usuario.full_name}`}
      onCerrar={onCerrar}
      ancho="max-w-xl"
      pie={
        <>
          <button type="button" onClick={deFabrica} className="mr-auto px-3 py-2 text-sm text-slate-600 hover:underline cursor-pointer">
            Volver a los de su rol
          </button>
          <button type="button" className="px-4 py-2 border border-slate-300 text-sm cursor-pointer" onClick={onCerrar}>
            Cancelar
          </button>
          <button type="button" className="px-4 py-2 bg-[#16191D] text-white text-sm font-semibold cursor-pointer disabled:opacity-60" onClick={guardar} disabled={guardando || !datos}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </>
      }
    >
      {!datos ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : (
        <div className="space-y-1 text-sm">
          {!datos.habilitado && (
            <p className="border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 mb-2">
              Para guardar cambios hay que aplicar la migración 017. Mientras tanto vale lo de su rol.
            </p>
          )}
          {datos.permisos.map((p) => {
            const v = valores[p.clave];
            const cambiado = v !== p.de_fabrica;
            return (
              <div key={p.clave} className="flex items-start gap-3 py-2.5 border-b border-slate-100">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-slate-900">
                    {p.titulo}
                    {cambiado && <span className="ml-2 text-[10.5px] font-bold uppercase text-indigo-700">cambiado</span>}
                  </div>
                  <div className="text-xs text-slate-500">{p.detalle}</div>
                </div>
                {p.tipo === "si_no" ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(v)}
                    aria-label={p.titulo}
                    onClick={() => setValores((x) => ({ ...x, [p.clave]: !v }))}
                    className={`relative w-11 h-6 rounded-full shrink-0 cursor-pointer transition-colors ${v ? "bg-emerald-600" : "bg-slate-300"}`}
                  >
                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${v ? "left-[22px]" : "left-0.5"}`} />
                  </button>
                ) : (
                  <label className="relative shrink-0">
                    <span className="sr-only">{p.titulo}</span>
                    <input
                      type="number"
                      min="0"
                      max={p.max}
                      value={v}
                      onChange={(e) => setValores((x) => ({ ...x, [p.clave]: Math.max(0, Math.min(p.max, Number(e.target.value) || 0)) }))}
                      className="w-20 h-9 pl-2 pr-6 border border-slate-300 text-right"
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-500">%</span>
                  </label>
                )}
              </div>
            );
          })}
          <p className="text-xs text-slate-500 pt-2">Los cambios valen desde su próxima acción (puede tardar hasta medio minuto).</p>
        </div>
      )}
    </Dialogo>
  );
}
