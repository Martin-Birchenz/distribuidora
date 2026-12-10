const pool = require("../config/db");

const TENANT_COLUMNS = `id, nombre_fantasia, slug, plan_type, has_web_portal, has_ai_addon, max_preventistas, is_active`;

function toTenant(row) {
  return {
    id: row.id,
    nombreFantasia: row.nombre_fantasia,
    slug: row.slug,
    planType: row.plan_type,
    hasWebPortal: Boolean(row.has_web_portal),
    hasAiAddon: Boolean(row.has_ai_addon),
    maxPreventistas: row.max_preventistas,
  };
}

const requireInternalTenant = async (req, res, next) => {
  try {
    if (!req.user) {
      return res
        .status(401)
        .json({ success: false, message: "No autenticado" });
    }

    const esSuperAdmin = req.user.role === "SUPERADMIN";
    let distribuidoraId;

    // SuperAdmin puede auditar o configurar cualquier distribuidora vía header
    if (esSuperAdmin) {
      distribuidoraId = Number(req.headers["x-distribuidora-id"]);
      if (!Number.isInteger(distribuidoraId) || distribuidoraId <= 0) {
        return res.status(400).json({
          success: false,
          message: "SuperAdmin debe especificar el header x-distribuidora-id",
        });
      }
    } else {
      distribuidoraId = req.user.distribuidoraId;
      if (!distribuidoraId) {
        return res.status(403).json({
          success: false,
          message: "Usuario sin distribuidora asignada",
        });
      }
    }

    // Se valida también el usuario: desactivarlo o cambiarle el rol tiene efecto
    // inmediato, sin esperar a que venza su sesión.
    const [rows] = await pool.query(
      `SELECT d.${TENANT_COLUMNS.split(", ").join(", d.")},
              u.is_active AS usuario_activo, u.role AS usuario_rol
       FROM distribuidoras d
       LEFT JOIN users u ON u.id = ? AND u.deleted_at IS NULL
         AND (u.role = 'SUPERADMIN' OR u.distribuidora_id = d.id)
       WHERE d.id = ? AND d.deleted_at IS NULL
       LIMIT 1`,
      [req.user.userId, distribuidoraId],
    );

    if (rows.length === 0) {
      return res.status(esSuperAdmin ? 404 : 403).json({
        success: false,
        message: "Distribuidora no encontrada",
      });
    }

    if (!rows[0].usuario_activo) {
      return res.status(401).json({
        success: false,
        message: "Tu usuario fue desactivado. Pedile acceso al administrador.",
      });
    }
    if (rows[0].usuario_rol) req.user.role = rows[0].usuario_rol;

    // El SuperAdmin puede entrar en modo soporte aunque la cuenta esté suspendida
    if (!esSuperAdmin && !rows[0].is_active) {
      return res.status(403).json({
        success: false,
        message:
          "Acceso pausado: cuenta de distribuidora suspendida o inactiva",
      });
    }

    req.distribuidoraId = distribuidoraId;
    req.tenant = toTenant(rows[0]);
    next();
  } catch (error) {
    next(error);
  }
};

const resolvePublicTenant = async (req, res, next) => {
  try {
    const slug = String(req.params.slug || req.headers["x-tenant-slug"] || "")
      .toLowerCase()
      .trim();

    if (!slug) {
      return res.status(400).json({
        success: false,
        message: "Identificador de tienda (slug) requerido",
      });
    }

    const [rows] = await pool.query(
      `SELECT ${TENANT_COLUMNS}
       FROM distribuidoras
       WHERE slug = ? AND deleted_at IS NULL
       LIMIT 1`,
      [slug],
    );

    if (rows.length === 0 || !rows[0].is_active) {
      return res.status(404).json({
        success: false,
        message: "Tienda no encontrada o temporalmente inactiva",
      });
    }

    if (!rows[0].has_web_portal) {
      return res.status(403).json({
        success: false,
        message: "Esta distribuidora no tiene habilitado el portal web público",
      });
    }

    req.distribuidoraId = rows[0].id;
    req.distribuidora = rows[0];
    req.tenant = toTenant(rows[0]);
    next();
  } catch (error) {
    next(error);
  }
};

/** Bloquea funciones de pago (add-ons) que el plan de la distribuidora no incluye. */
const requireAddon = (flag, nombre) => (req, res, next) => {
  if (req.user?.role === "SUPERADMIN" || req.tenant?.[flag]) return next();
  return res.status(402).json({
    success: false,
    message: `${nombre} no está incluido en el plan de esta distribuidora. Contactá a soporte para activarlo.`,
  });
};

module.exports = { requireInternalTenant, resolvePublicTenant, requireAddon };
