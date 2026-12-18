import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../config/api";

const CADA = 10 * 60 * 1000;

/**
 * Aviso del abono del sistema arriba de cada pantalla. Administración ve el vencimiento y
 * el botón para pagar; el resto del equipo solo se entera si el sistema quedó en solo lectura.
 */
export default function AvisoSuscripcion({ esAdmin }) {
  const [e, setE] = useState(null);
  useEffect(() => {
    const traer = () =>
      api
        .get("/internal/suscripcion/estado")
        .then(({ data }) => setE(data.data))
        .catch(() => {});
    traer();
    const t = setInterval(traer, CADA);
    return () => clearInterval(t);
  }, []);
  if (!e) return null;
  if (!esAdmin) {
    if (e.estado !== "SOLO_LECTURA") return null;
    return (
      <div role="status" className="mb-4 border border-slate-300 border-l-4 border-l-slate-700 bg-white px-4 py-2.5 text-sm text-slate-700">
        El sistema está en modo consulta: por ahora no se pueden cargar pedidos, presupuestos ni compras nuevos. Avisale a Administración.
      </div>
    );
  }
  if (!["POR_VENCER", "VENCIDO", "SOLO_LECTURA"].includes(e.estado)) return null;
  const fecha = e.vence_el?.split("-").reverse().join("/");
  const rojo = e.estado !== "POR_VENCER";
  const texto =
    e.estado === "POR_VENCER"
      ? `El abono del sistema vence ${e.dias === 0 ? "hoy" : e.dias === 1 ? "mañana" : `el ${fecha}`}.`
      : e.estado === "VENCIDO"
        ? `El abono del sistema venció el ${fecha}. En pocos días el sistema pasa a solo lectura.`
        : "El abono del sistema está vencido: el sistema está en solo lectura (no se cargan pedidos, presupuestos ni compras).";
  return (
    <div
      role={rojo ? "alert" : "status"}
      className={`mb-4 flex flex-wrap items-center gap-3 border px-4 py-2.5 text-sm ${rojo ? "border-rose-300 bg-rose-50 text-rose-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}
    >
      <span className="flex-1 min-w-[14rem]">{texto}</span>
      <Link to="/app/suscripcion" className={`px-3 py-1.5 text-xs font-semibold ${rojo ? "bg-rose-700 text-white" : "bg-[#16191D] text-white"}`}>
        Pagar ahora
      </Link>
    </div>
  );
}
