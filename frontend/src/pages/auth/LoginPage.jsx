import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Lock, Mail } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { rutaInicial } from "../../utils/roles";
import { MarcaLogo } from "../../components/Marca";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const { login, user, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  if (isAuthenticated) {
    return (
      <Navigate
        to={user?.role === "SUPERADMIN" ? "/superadmin" : rutaInicial(user?.role)}
        replace
      />
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const loggedUser = await login(email.trim(), password);
      if (loggedUser?.role === "SUPERADMIN") {
        navigate("/superadmin");
      } else {
        navigate(rutaInicial(loggedUser?.role));
      }
    } catch (err) {
      setError(err.response?.data?.message || "Email o contraseña incorrectos");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="tema-df min-h-screen flex flex-col">
      <header className="bg-[#16191D] px-4 min-h-11 flex items-center">
        <Link to="/" aria-label="Ir a la página de GestorMayorista">
          <MarcaLogo />
        </Link>
        <Link to="/" className="ml-auto text-xs text-white/70 hover:text-white">
          Conocer el sistema
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-white rounded border border-slate-300">
          <div className="px-6 pt-6 pb-4 border-b-[3px] border-double border-slate-900">
            <p className="text-xs text-slate-500">Sistema de gestión para distribuidoras</p>
            <h1 className="text-2xl font-bold text-slate-900 mt-1">Ingreso al sistema</h1>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
              <div
                role="alert"
                className="p-3 rounded bg-red-50 border border-red-200 text-red-800 text-xs font-semibold"
              >
                {error}
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="usuario@distribuidora.com"
                  className="w-full h-11 pl-9 pr-3 rounded border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Contraseña
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="login-pass"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-11 pl-9 pr-3 rounded border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
            >
              {loading ? "Ingresando..." : "Ingresar"}
            </button>
            <p className="text-center">
              <Link to="/olvide" className="text-xs font-semibold text-indigo-700 hover:underline">
                Olvidé mi contraseña
              </Link>
            </p>
            <p className="text-[11px] text-slate-500 text-center">
              Administración, preventa, depósito y reparto
              <br />
              <Link to="/terminos" className="underline">Términos</Link> · <Link to="/privacidad" className="underline">Privacidad</Link>
            </p>
          </form>
        </div>
      </main>
    </div>
  );
}
