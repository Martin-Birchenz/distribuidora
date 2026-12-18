const { z } = require("zod");

const createClienteSchema = z.object({
  codigo_interno: z.string().max(40).trim().nullable().optional(),
  nombre_fantasia: z
    .string()
    .min(2, "Nombre del comercio requerido")
    .max(150)
    .trim(),
  razon_social: z.string().max(150).trim().nullable().optional(),
  cuit: z.string().max(20).trim().nullable().optional(),
  telefono: z.string().max(40).trim().nullable().optional(),
  direccion: z.string().min(3, "Dirección requerida").max(255).trim(),
  zona_reparto: z.string().max(80).trim().nullable().optional(),
  lista_precio_default: z
    .enum(["MINORISTA", "MAYORISTA", "ESPECIAL"])
    .default("MAYORISTA"),
  credit_limit: z.coerce.number().nonnegative().default(0),
  saldo_inicial: z.coerce.number().default(0),
  web_access_enabled: z.boolean().default(false),
  web_pin: z.string().min(4).max(20).optional().nullable(),
});

// Edición: solo los campos que vienen. Sin valores por defecto: con .partial() zod
// completaba lista MAYORISTA, límite de crédito 0 y portal desactivado en cada edición.
const updateClienteSchema = z.object({
  codigo_interno: z.string().max(40).trim().nullable().optional(),
  nombre_fantasia: z.string().min(2, "Nombre del comercio requerido").max(150).trim().optional(),
  razon_social: z.string().max(150).trim().nullable().optional(),
  cuit: z.string().max(20).trim().nullable().optional(),
  telefono: z.string().max(40).trim().nullable().optional(),
  direccion: z.string().min(3, "Dirección requerida").max(255).trim().optional(),
  zona_reparto: z.string().max(80).trim().nullable().optional(),
  lista_precio_default: z.enum(["MINORISTA", "MAYORISTA", "ESPECIAL"]).optional(),
  credit_limit: z.coerce.number().nonnegative().optional(),
  web_access_enabled: z.boolean().optional(),
  web_pin: z.string().min(4).max(20).optional().nullable(),
  is_active: z.boolean().optional(),
});

module.exports = { createClienteSchema, updateClienteSchema };
