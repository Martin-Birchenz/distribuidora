const { z } = require("zod");

const loginSchema = z.object({
  email: z.string().email("Formato de email inválido").trim().toLowerCase(),
  password: z.string().min(4, "La contraseña es requerida"),
});

const olvideSchema = z.object({
  email: z.string().trim().toLowerCase().email("Formato de email inválido"),
});

const restablecerSchema = z.object({
  token: z.string().min(1).max(2000),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(72),
});

const portalComercioLoginSchema = z.object({
  identificador: z.string().min(3, "Ingresá tu CUIT o Email").trim(),
  pin: z.string().min(4, "Ingresá tu PIN o contraseña de acceso"),
});

module.exports = { loginSchema, olvideSchema, restablecerSchema, portalComercioLoginSchema };
