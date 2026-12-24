/**
 * Correo saliente con Resend (HTTP: los planes gratis de Render bloquean SMTP).
 * Sin RESEND_API_KEY y CORREO_DESDE queda apagado.
 */
const disponible = () => Boolean(process.env.RESEND_API_KEY && process.env.CORREO_DESDE);

async function enviar({ para, asunto, texto }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.CORREO_DESDE, to: [para], subject: asunto, text: texto }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`El correo no salió (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
}

module.exports = { disponible, enviar };
