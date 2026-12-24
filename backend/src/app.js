const express = require("express");
const cors = require("cors");
const { errorHandler } = require("./middlewares/error.middleware");

const authRoutes = require("./routes/auth.routes");
const superadminRoutes = require("./routes/superadmin.routes");
const publicRoutes = require("./routes/public.routes");
const documentosRoutes = require("./routes/documentos.routes");
const botRoutes = require("./routes/bot.routes");
const internalRoutes = require("./routes/internal.routes");

const app = express();

app.disable("x-powered-by");

// Detrás de un proxy (Render, Railway, Fly, Nginx) para que req.ip sea la IP real.
// TRUST_PROXY=0 si el backend recibe conexiones directas.
const trustProxy = process.env.TRUST_PROXY ?? "1";
app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:3000",
  ...String(process.env.FRONTEND_URL || "").split(","),
]
  .map((u) => u.trim().replace(/\/$/, ""))
  .filter(Boolean);

// Previews de Vercel: si se define VERCEL_PREVIEW_PREFIX (ej. "distribuidora-")
// solo se aceptan https://<prefijo>*.vercel.app. Sin definir se mantiene el
// comportamiento anterior (cualquier *.vercel.app) para no cortar despliegues.
const vercelPrefix = (process.env.VERCEL_PREVIEW_PREFIX || "").trim();
const esPreviewVercel = (origin) => {
  if (!origin.endsWith(".vercel.app")) return false;
  if (!vercelPrefix) return true;
  return origin.startsWith(`https://${vercelPrefix}`);
};

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const isAllowed = allowedOrigins.includes(origin) || esPreviewVercel(origin);
      return callback(null, isAllowed);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "x-distribuidora-id",
      "x-tenant-slug",
    ],
  }),
);

// Cabeceras de seguridad básicas (API JSON, sin HTML propio)
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  if (req.secure) {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
  }
  next();
});

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

app.get("/api/v1/health", (req, res) => {
  res.status(200).json({
    success: true,
    service: "SaaS Distribuidoras B2B API",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/superadmin", superadminRoutes);
app.use("/api/v1/public/t/:slug", publicRoutes);
app.use("/api/v1/public/mercadopago", require("./routes/mercadopago.routes").publicas);
app.use("/api/v1/public/documentos", documentosRoutes);
// Bot de WhatsApp (servidor a servidor, con BOT_API_KEY)
app.use("/api/v1/bot/:distribuidoraId", botRoutes);
app.use("/api/v1/internal", internalRoutes);

app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    message: "Recurso no encontrado",
    timestamp: new Date().toISOString(),
  });
});

app.use(errorHandler);

module.exports = app;
