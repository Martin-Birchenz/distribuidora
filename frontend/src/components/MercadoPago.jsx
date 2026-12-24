import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import api from "../config/api";
import { btn, esFaltaMigracion } from "../utils/estilos";
import { importe } from "../utils/formato";
import { telefonoWa } from "../utils/whatsapp";
import { useToast } from "./ToastProvider";
import { AvisoMigracion } from "./ui";

/** Configuración: la distribuidora autoriza en la página de Mercado Pago y vuelve acá. */
export function ConectarMercadoPago() {
  const toast = useToast();
  const { hash, search } = useLocation();
  const fallo = new URLSearchParams(search).get("mp") === "error";
  const [estado, setEstado] = useState(null);
  const [falta, setFalta] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const seccion = useRef(null);

  useEffect(() => {
    api
      .get("/internal/mercadopago")
      .then(({ data }) => setEstado(data.data))
      .catch((err) => esFaltaMigracion(err) && setFalta(err.response.data.message)); // otro error: la sección no se muestra
  }, []);
  const visible = Boolean(estado?.disponible);
  useEffect(() => {
    if (visible && hash === "#mercadopago") seccion.current?.scrollIntoView();
  }, [visible, hash]);

  if (falta) return <AvisoMigracion mensaje={falta} />;
  if (!visible) return null;

  const pedir = async (fn) => {
    setOcupado(true);
    try {
      await fn();
    } catch (err) {
      toast.fromError(err, "No se pudo completar");
    } finally {
      setOcupado(false);
    }
  };
  const conectar = () =>
    pedir(async () => {
      const { data } = await api.post("/internal/mercadopago/conectar");
      window.location.assign(data.data.url);
    });
  const desconectar = () => {
    if (!window.confirm("Los links que ya mandaste siguen funcionando, pero esos cobros no se van a anotar solos. ¿Desconectar?")) return;
    pedir(async () => {
      await api.delete("/internal/mercadopago");
      setEstado((e) => ({ ...e, conectado: false }));
    });
  };

  return (
    <section ref={seccion} className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 space-y-3 scroll-mt-16">
      <h2 className="font-bold text-slate-900 text-sm">Mercado Pago</h2>
      {fallo && !estado.conectado && <p role="alert" className="text-sm font-medium text-red-700">No se pudo conectar. Probá de nuevo.</p>}
      <p className="text-sm text-slate-600">
        {estado.conectado
          ? "Conectado. En Cuentas y cobros, elegí un comercio y mandale el link de pago."
          : "Mandale a cada comercio un link para pagar lo que debe. La plata entra directo a tu cuenta y el cobro se anota solo. Mercado Pago cobra su comisión de siempre."}
      </p>
      <button type="button" disabled={ocupado} onClick={estado.conectado ? desconectar : conectar} className={estado.conectado ? btn.suave : btn.primario}>
        {estado.conectado ? "Desconectar" : ocupado ? "Abriendo…" : "Conectar mi Mercado Pago"}
      </button>
    </section>
  );
}

/** Cuentas y cobros: link de pago para el comercio elegido. */
export function CobrarConMercadoPago({ comercio, puedeConectar, onAcreditado }) {
  const toast = useToast();
  const [estado, setEstado] = useState(null);
  const [monto, setMonto] = useState(String(comercio.current_balance));
  const [ocupado, setOcupado] = useState(false);
  const ruta = `/internal/cuentas-corrientes/${comercio.id}/mercadopago`;

  // Al elegir el comercio también se pregunta si el link que tenía ya se pagó.
  useEffect(() => {
    let vivo = true;
    api
      .get(ruta)
      .then(({ data }) => {
        if (!vivo) return;
        setEstado(data.data);
        if (data.data.acreditado) onAcreditado();
      })
      .catch((err) => vivo && err.response?.status === 409 && setEstado({ disponible: true, conectado: false })); // es un extra: si falla, se cobra igual
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al elegir el comercio
  }, [ruta]);

  if (!estado?.disponible || (!estado.conectado && !puedeConectar)) return null;

  const pedir = async (fn) => {
    setOcupado(true);
    try {
      await fn();
    } catch (err) {
      toast.fromError(err, "No se pudo completar");
    } finally {
      setOcupado(false);
    }
  };
  const crear = (e) => {
    e.preventDefault();
    pedir(async () => {
      const { data } = await api.post(ruta, { monto: Number(monto) });
      setEstado((x) => ({ ...x, link: data.data }));
    });
  };
  const verificar = () =>
    pedir(async () => {
      const { data } = await api.get(ruta);
      setEstado(data.data);
      if (data.data.acreditado) onAcreditado();
      else toast.info("Todavía no figura el pago.");
    });
  const copiar = () =>
    pedir(async () => {
      await navigator.clipboard.writeText(estado.link.url);
      toast.success("Link copiado");
    });
  const mensaje = estado.link && `Hola ${comercio.nombre_fantasia}, te paso el link para pagar $${importe(estado.link.monto)} de tu cuenta: ${estado.link.url}`;

  return (
    <section className="border border-slate-300 p-3 space-y-2 text-sm">
      <h3 className="font-semibold">Cobrar con Mercado Pago</h3>
      {!estado.conectado ? (
        <p>
          <Link to="/app/configuracion#mercadopago" className="font-semibold underline">
            Conectá tu Mercado Pago
          </Link>{" "}
          y mandale al comercio un link para pagar.
        </p>
      ) : estado.link ? (
        <>
          <p className="text-slate-600">Link por $ {importe(estado.link.monto)}, vale 7 días. Cuando pague, el cobro se anota solo.</p>
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/${telefonoWa(comercio.telefono) || ""}?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noreferrer" className={btn.primario}>
              Enviar por WhatsApp
            </a>
            <button type="button" onClick={copiar} className={btn.suave}>
              Copiar link
            </button>
            <button type="button" disabled={ocupado} onClick={verificar} className={btn.suave}>
              ¿Ya pagó?
            </button>
            <button type="button" onClick={() => setEstado((x) => ({ ...x, link: null }))} className={btn.suave}>
              Otro monto
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={crear} className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-600">
            Monto del link ($)
            <input
              type="number"
              step="0.01"
              min="1"
              max={comercio.current_balance}
              required
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              className="block mt-1 h-9 w-40 px-2 border border-slate-300 rounded text-sm"
            />
          </label>
          <button type="submit" disabled={ocupado} className={btn.linea}>
            {ocupado ? "Creando…" : "Crear link de pago"}
          </button>
        </form>
      )}
    </section>
  );
}
