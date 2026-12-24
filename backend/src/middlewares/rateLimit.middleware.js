/**
 * Limitador de intentos en memoria (ventana fija).
 *
 * Suficiente para una sola instancia del backend. Si se escala a varias
 * instancias, reemplazar el Map por Redis manteniendo la misma interfaz.
 */
function rateLimit({ windowMs, max, keyGenerator, message }) {
  const hits = new Map();

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, Math.min(windowMs, 60_000));
  timer.unref();

  const middleware = (req, res, next) => {
    const key = keyGenerator ? keyGenerator(req) : req.ip;
    const now = Date.now();
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({
        success: false,
        message:
          message ||
          "Demasiados intentos. Esperá unos minutos y volvé a probar.",
        timestamp: new Date().toISOString(),
      });
    }

    next();
  };

  middleware.reset = () => hits.clear();
  return middleware;
}

const normalizar = (v) => String(v || "").trim().toLowerCase();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `login:${req.ip}:${normalizar(req.body?.email)}`,
  message:
    "Demasiados intentos de inicio de sesión. Esperá 15 minutos y volvé a probar.",
});

const olvideLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  keyGenerator: (req) => `olvide:${req.ip}:${normalizar(req.body?.email)}`,
  message: "Ya pediste varios enlaces. Revisá tu correo o probá de nuevo en una hora.",
});

const restablecerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `restablecer:${req.ip}`,
});

const pinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyGenerator: (req) =>
    `pin:${req.params.slug}:${req.ip}:${normalizar(req.body?.identificador)}`,
  message:
    "Demasiados intentos con PIN incorrecto. Esperá 15 minutos o pedile un PIN nuevo a tu distribuidora.",
});

const publicOrderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => `pedido-web:${req.params.slug}:${req.ip}`,
  message:
    "Recibimos demasiados pedidos desde esta conexión. Comunicate con la distribuidora.",
});

const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  keyGenerator: (req) => `ia:${req.distribuidoraId}`,
  message:
    "Se alcanzó el límite horario de consultas de inteligencia artificial de tu cuenta. Probá de nuevo en un rato.",
});

module.exports = {
  rateLimit,
  loginLimiter,
  olvideLimiter,
  restablecerLimiter,
  pinLimiter,
  publicOrderLimiter,
  aiLimiter,
};
