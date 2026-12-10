const { z } = require("zod");
const pool = require("../config/db");

const hex = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color inválido: usá formato #RRGGBB");

const urlOpcional = z
  .string()
  .trim()
  .max(255)
  .refine((v) => v === "" || /^https:\/\/\S+$/i.test(v), "La URL debe empezar con https://")
  .transform((v) => v || null)
  .optional()
  .nullable();

const textoOpcional = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .optional()
    .nullable();

const actualizarConfiguracionSchema = z.object({
  nombre_fantasia: z.string().trim().min(2).max(150).optional(),
  logo_url: urlOpcional,
  banner_url: urlOpcional,
  primary_color: hex.optional(),
  secondary_color: hex.optional(),
  accent_color: hex.optional(),
  whatsapp_pedidos: textoOpcional(30).refine(
    (v) => !v || /^[+\d\s()-]{6,30}$/.test(v),
    "Teléfono de WhatsApp inválido",
  ),
  bank_alias: textoOpcional(100),
  bank_cbu: textoOpcional(30).refine(
    (v) => !v || /^\d{22}$/.test(v.replace(/\s/g, "")),
    "El CBU/CVU debe tener 22 dígitos",
  ),
  bank_titular: textoOpcional(120),
  min_order_web: z.coerce.number().min(0).max(1e9).optional(),
});

const CAMPOS_SETTINGS = [
  "logo_url",
  "banner_url",
  "primary_color",
  "secondary_color",
  "accent_color",
  "whatsapp_pedidos",
  "bank_alias",
  "bank_cbu",
  "bank_titular",
  "min_order_web",
];

class ConfiguracionService {
  async obtener(distribuidoraId) {
    const [rows] = await pool.query(
      `SELECT d.id, d.razon_social, d.nombre_fantasia, d.cuit, d.slug, d.plan_type,
              d.has_web_portal, d.has_ai_addon, d.max_preventistas,
              s.logo_url, s.banner_url, s.primary_color, s.secondary_color, s.accent_color,
              s.whatsapp_pedidos, s.bank_alias, s.bank_cbu, s.bank_titular, s.min_order_web
       FROM distribuidoras d
       LEFT JOIN distribuidora_settings s ON s.distribuidora_id = d.id
       WHERE d.id = ? AND d.deleted_at IS NULL
       LIMIT 1`,
      [distribuidoraId],
    );
    if (rows.length === 0) {
      const err = new Error("Distribuidora no encontrada");
      err.statusCode = 404;
      throw err;
    }
    const r = rows[0];
    return {
      ...r,
      has_web_portal: Boolean(r.has_web_portal),
      has_ai_addon: Boolean(r.has_ai_addon),
      min_order_web: Number(r.min_order_web || 0),
    };
  }

  async actualizar(distribuidoraId, payload) {
    const data = actualizarConfiguracionSchema.parse(payload);
    if (data.bank_cbu) data.bank_cbu = data.bank_cbu.replace(/\s/g, "");

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      if (data.nombre_fantasia) {
        await connection.query(
          `UPDATE distribuidoras SET nombre_fantasia = ? WHERE id = ?`,
          [data.nombre_fantasia, distribuidoraId],
        );
      }

      const campos = CAMPOS_SETTINGS.filter((c) => data[c] !== undefined);
      if (campos.length > 0) {
        // La fila de settings se crea con el alta; si faltara, se crea acá
        await connection.query(
          `INSERT INTO distribuidora_settings (distribuidora_id, ${campos.join(", ")})
           VALUES (?, ${campos.map(() => "?").join(", ")})
           ON DUPLICATE KEY UPDATE ${campos.map((c) => `${c} = VALUES(${c})`).join(", ")}`,
          [distribuidoraId, ...campos.map((c) => data[c])],
        );
      }

      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    return {
      configuracion: await this.obtener(distribuidoraId),
      cambios: Object.keys(data),
    };
  }
}

module.exports = new ConfiguracionService();
