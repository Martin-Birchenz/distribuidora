import { useEffect, useState } from "react";
import { Outlet, useParams } from "react-router-dom";
import api from "../config/api";

const HEX = /^#[0-9a-f]{6}$/i;

/** Adapta el bootstrap público (campos planos del backend) al formato que usa el portal. */
function mapearBootstrap(raw) {
  return {
    distribuidora: {
      id: raw.id,
      nombreFantasia: raw.nombre_fantasia,
      slug: raw.slug,
      whatsapp: raw.whatsapp_pedidos || null,
    },
    theme: {
      primaryColor: HEX.test(raw.primary_color || "") ? raw.primary_color : null,
      secondaryColor: HEX.test(raw.secondary_color || "")
        ? raw.secondary_color
        : null,
      accentColor: HEX.test(raw.accent_color || "") ? raw.accent_color : null,
      logoUrl: raw.logo_url || null,
      bannerUrl: raw.banner_url || null,
    },
    pagos: {
      alias: raw.bank_alias || null,
      cbu: raw.bank_cbu || null,
      titular: raw.bank_titular || null,
    },
    pedidoMinimo: Number(raw.min_order_web || 0),
  };
}

export default function PublicB2BLayout() {
  const { slug } = useParams();
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!slug) return;
    let active = true;

    api
      .get(`/public/t/${slug}/bootstrap`)
      .then(({ data }) => {
        if (!active) return;
        const payload = mapearBootstrap(data.data || {});
        setConfig(payload);

        const root = document.documentElement;
        const { primaryColor, secondaryColor, accentColor } = payload.theme;
        if (primaryColor) root.style.setProperty("--color-primary", primaryColor);
        if (secondaryColor)
          root.style.setProperty("--color-secondary", secondaryColor);
        if (accentColor) root.style.setProperty("--color-accent", accentColor);
        document.title = `${payload.distribuidora.nombreFantasia || "Tienda"} | Pedidos Online`;
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.message || "Portal no disponible");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div
          className="h-9 w-9 animate-spin rounded-full border-4 border-slate-900 border-t-transparent"
          role="status"
          aria-label="Cargando tienda"
        />
      </div>
    );
  }

  if (error || !config) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-slate-50">
        <h1 className="text-xl font-extrabold text-slate-900 mb-1">
          Portal no disponible
        </h1>
        <p className="text-xs text-slate-500">
          {error || "La distribuidora solicitada no existe."}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Outlet context={{ bootstrap: config }} />
    </div>
  );
}
