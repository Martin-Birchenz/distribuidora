import api from "../config/api";

/**
 * Abre una pestaña en el mismo clic (si se abre después de esperar al servidor,
 * los navegadores del celular la bloquean como ventana emergente).
 */
function pestanaNueva() {
  const w = window.open("about:blank", "_blank");
  if (w) {
    try {
      w.document.title = "Cargando…";
      w.document.body.style.cssText = "font:14px system-ui;color:#5B6470;padding:24px";
      w.document.body.textContent = "Preparando el documento…";
    } catch {
      /* algunos navegadores no dejan escribir: no importa */
    }
  }
  return w;
}

function irA(w, url) {
  if (w && !w.closed) {
    w.location.href = url;
  } else {
    // Bloqueada: abrir con un enlace
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

/** Descarga un PDF interno (con el usuario logueado) y lo muestra en otra pestaña. */
export async function abrirPdf(ruta, params) {
  const w = pestanaNueva();
  try {
    const res = await api.get(ruta, { params, responseType: "blob" });
    const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
    irA(w, url);
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  } catch (err) {
    if (w && !w.closed) w.close();
    throw err;
  }
}

/**
 * Abre WhatsApp con el mensaje y el enlace al PDF (válido 30 días).
 * Si el teléfono del comercio no se puede interpretar, WhatsApp pide elegir el contacto.
 * Devuelve los datos del enlace (por ejemplo para avisar si faltó el número).
 */
export async function enviarPorWhatsApp(documento) {
  const w = pestanaNueva();
  try {
    const { data } = await api.post("/internal/documentos/enlace", documento);
    irA(w, data.data.whatsapp_url);
    return data.data;
  } catch (err) {
    if (w && !w.closed) w.close();
    throw err;
  }
}

/** Arma el recordatorio de deuda del comercio y abre WhatsApp con el mensaje. */
export async function enviarRecordatorio(comercioId) {
  const w = pestanaNueva();
  try {
    const { data } = await api.post(`/internal/cobranza/recordatorio/${comercioId}`);
    irA(w, data.data.whatsapp_url);
    return data.data;
  } catch (err) {
    if (w && !w.closed) w.close();
    throw err;
  }
}
