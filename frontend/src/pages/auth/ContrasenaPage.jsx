import { useState } from "react";
import { Link } from "react-router-dom";
import api from "../../config/api";
import { MarcaLogo } from "../../components/Marca";

const campo = "w-full h-11 px-3 rounded border border-slate-300 text-sm focus:outline-none focus:border-slate-900";
const etiqueta = "block text-xs font-semibold text-slate-700 mb-1.5";

/** Sin enlace pide el correo; con el enlace del correo (#token) pide la contraseña nueva. */
export default function ContrasenaPage({ conEnlace = false }) {
  const [token] = useState(() => window.location.hash.slice(1));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repetida, setRepetida] = useState("");
  const [error, setError] = useState(conEnlace && !token ? "El enlace está incompleto. Abrilo de nuevo desde el correo o pedí otro." : "");
  const [listo, setListo] = useState("");
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e) => {
    e.preventDefault();
    if (conEnlace && password !== repetida) return setError("Las contraseñas no coinciden.");
    setError("");
    setEnviando(true);
    try {
      const { data } = conEnlace ? await api.post("/auth/restablecer", { token, password }) : await api.post("/auth/olvide", { email: email.trim() });
      setListo(data.message);
    } catch (err) {
      setError(err.response?.data?.message || "No se pudo completar. Revisá la conexión y probá de nuevo.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="tema-df min-h-screen flex flex-col">
      <header className="bg-[#16191D] px-4 min-h-11 flex items-center">
        <Link to="/promo" aria-label="Ir a la página de GestorMayorista">
          <MarcaLogo />
        </Link>
      </header>
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded border border-slate-300">
          <h1 className="px-6 pt-6 pb-4 border-b-[3px] border-double border-slate-900 text-2xl font-bold text-slate-900">
            {conEnlace ? "Contraseña nueva" : "Olvidé mi contraseña"}
          </h1>
          <div className="p-6 space-y-4">
            {error && (
              <p role="alert" className="p-3 rounded bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                {error}
              </p>
            )}
            {listo ? (
              <p role="status" className="text-sm text-slate-700">
                {listo}
              </p>
            ) : (
              <form onSubmit={enviar} className="space-y-4">
                {conEnlace ? (
                  <>
                    <label className="block">
                      <span className={etiqueta}>Contraseña nueva (8 caracteres o más)</span>
                      <input type="password" required minLength={8} maxLength={72} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={campo} />
                    </label>
                    <label className="block">
                      <span className={etiqueta}>Repetila</span>
                      <input type="password" required maxLength={72} autoComplete="new-password" value={repetida} onChange={(e) => setRepetida(e.target.value)} className={campo} />
                    </label>
                  </>
                ) : (
                  <label className="block">
                    <span className={etiqueta}>Tu correo electrónico</span>
                    <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={campo} />
                  </label>
                )}
                <button
                  type="submit"
                  disabled={enviando || (conEnlace && !token)}
                  className="w-full h-11 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
                >
                  {enviando ? "Un momento…" : conEnlace ? "Guardar contraseña" : "Mandarme el enlace"}
                </button>
              </form>
            )}
            <div className="flex justify-between text-xs font-semibold text-indigo-700">
              <Link to="/login">Volver al ingreso</Link>
              {conEnlace && !listo && <Link to="/olvide">Pedir otro enlace</Link>}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
