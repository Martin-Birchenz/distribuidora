const bcrypt = require("bcryptjs");
const pool = require("../config/db");
const { COLUMNAS_PASOS, calcularPasos } = require("./onboarding.service");

class SuperAdminService {
  async listarDistribuidoras() {
    const [rows] = await pool.query(
      `SELECT d.id, d.razon_social, d.nombre_fantasia, d.cuit, d.slug, d.plan_type,
              d.has_web_portal, d.has_ai_addon, d.max_preventistas, d.is_active, d.created_at,
              (SELECT COUNT(*) FROM users u WHERE u.distribuidora_id = d.id AND u.role = 'PREVENTISTA' AND u.is_active = 1 AND u.deleted_at IS NULL) AS preventistas_activos,
              (SELECT COUNT(*) FROM pedidos p WHERE p.distribuidora_id = d.id AND p.deleted_at IS NULL) AS total_pedidos
       FROM distribuidoras d
       WHERE d.deleted_at IS NULL
       ORDER BY d.created_at DESC`,
    );
    return rows;
  }

  /**
   * Métricas de uso por distribuidora y totales de la plataforma.
   * Salud: "activa" si tomó pedidos en los últimos 7 días; "en riesgo" si el último
   * pedido fue hace 8 a 21 días, o si nunca tomó uno y se creó hace más de 14;
   * "inactiva" si pasaron más de 21 días; "nueva" si tiene menos de 14 días y aún no vendió.
   */
  async metricas(ahora = new Date()) {
    const VENTA = "p.deleted_at IS NULL AND p.estado NOT IN ('CANCELADO', 'PENDIENTE_APROBACION')";
    const [rows] = await pool.query(
      `SELECT d.id, d.razon_social, d.nombre_fantasia, d.cuit, d.slug, d.plan_type, d.has_ai_addon,
              d.max_preventistas, d.is_active, d.created_at,
              ${COLUMNAS_PASOS},
              (SELECT COUNT(*) FROM users u WHERE u.distribuidora_id = d.id AND u.is_active = 1 AND u.deleted_at IS NULL) AS usuarios,
              (SELECT COUNT(*) FROM users u WHERE u.distribuidora_id = d.id AND u.role = 'PREVENTISTA' AND u.is_active = 1 AND u.deleted_at IS NULL) AS preventistas_activos,
              (SELECT COUNT(*) FROM pedidos p WHERE p.distribuidora_id = d.id AND ${VENTA} AND p.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS pedidos_30d,
              (SELECT COUNT(*) FROM pedidos p WHERE p.distribuidora_id = d.id AND ${VENTA}
                 AND p.created_at < DATE_SUB(NOW(), INTERVAL 30 DAY) AND p.created_at >= DATE_SUB(NOW(), INTERVAL 60 DAY)) AS pedidos_30d_ant,
              (SELECT COALESCE(SUM(p.total), 0) FROM pedidos p WHERE p.distribuidora_id = d.id AND ${VENTA} AND p.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS ventas_30d,
              (SELECT MAX(p.created_at) FROM pedidos p WHERE p.distribuidora_id = d.id AND p.deleted_at IS NULL) AS ultimo_pedido,
              (SELECT MAX(a.created_at) FROM audit_logs a WHERE a.distribuidora_id = d.id) AS ultima_actividad,
              (SELECT COUNT(*) FROM audit_logs a WHERE a.distribuidora_id = d.id AND a.accion LIKE 'IA\\_%'
                 AND a.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)) AS uso_ia_30d
       FROM distribuidoras d
       LEFT JOIN distribuidora_settings s ON s.distribuidora_id = d.id
       WHERE d.deleted_at IS NULL
       ORDER BY d.created_at DESC`,
    );
    const [origenes] = await pool.query(
      `SELECT p.distribuidora_id, p.origen, COUNT(*) AS cantidad
       FROM pedidos p
       WHERE ${VENTA} AND p.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
       GROUP BY p.distribuidora_id, p.origen`,
    );

    const dias = (f) => (f ? Math.floor((ahora - new Date(f)) / 86_400_000) : null);
    const distribuidoras = rows.map((r) => {
      const desdeUltimo = dias(r.ultimo_pedido);
      const antiguedad = dias(r.created_at);
      let salud;
      if (!Number(r.is_active)) salud = "suspendida";
      else if (desdeUltimo === null) salud = antiguedad > 14 ? "en_riesgo" : "nueva";
      else if (desdeUltimo <= 7) salud = "activa";
      else if (desdeUltimo <= 21) salud = "en_riesgo";
      else salud = "inactiva";

      const onboarding = calcularPasos(r);
      return {
        id: r.id,
        razon_social: r.razon_social,
        nombre_fantasia: r.nombre_fantasia,
        cuit: r.cuit,
        slug: r.slug,
        plan_type: r.plan_type,
        has_web_portal: Boolean(Number(r.has_web_portal)),
        has_ai_addon: Boolean(Number(r.has_ai_addon)),
        max_preventistas: Number(r.max_preventistas),
        is_active: Boolean(Number(r.is_active)),
        created_at: r.created_at,
        salud,
        usuarios: Number(r.usuarios),
        preventistas_activos: Number(r.preventistas_activos),
        excede_cupo: Number(r.preventistas_activos) > Number(r.max_preventistas),
        comercios: Number(r.comercios),
        productos: Number(r.productos),
        pedidos_total: Number(r.pedidos_total),
        pedidos_30d: Number(r.pedidos_30d),
        pedidos_30d_ant: Number(r.pedidos_30d_ant),
        ventas_30d: Number(Number(r.ventas_30d).toFixed(2)),
        ultimo_pedido: r.ultimo_pedido,
        dias_sin_pedidos: desdeUltimo,
        ultima_actividad: r.ultima_actividad,
        uso_ia_30d: Number(r.uso_ia_30d),
        origenes_30d: Object.fromEntries(
          origenes.filter((o) => o.distribuidora_id === r.id).map((o) => [o.origen, Number(o.cantidad)]),
        ),
        onboarding: { hechos: onboarding.hechos, total: onboarding.total, porcentaje: onboarding.porcentaje, pendientes: onboarding.pasos.filter((p) => !p.hecho).map((p) => p.titulo) },
      };
    });

    const activas = distribuidoras.filter((d) => d.is_active);
    const resumen = {
      distribuidoras_activas: activas.length,
      suspendidas: distribuidoras.length - activas.length,
      nuevas_30d: distribuidoras.filter((d) => dias(d.created_at) <= 30).length,
      en_riesgo: activas.filter((d) => d.salud === "en_riesgo" || d.salud === "inactiva").length,
      pedidos_30d: distribuidoras.reduce((a, d) => a + d.pedidos_30d, 0),
      ventas_30d: Number(distribuidoras.reduce((a, d) => a + d.ventas_30d, 0).toFixed(2)),
      con_ia: activas.filter((d) => d.has_ai_addon).length,
      con_portal: activas.filter((d) => d.has_web_portal).length,
      onboarding_incompleto: activas.filter((d) => d.onboarding.porcentaje < 100).length,
    };
    return { resumen, distribuidoras };
  }

  async crearDistribuidoraConSeed(data) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const hasWebPortal =
        data.plan_type === "FULL" ? 1 : data.has_web_portal ? 1 : 0;

      const [distRes] = await connection.query(
        `INSERT INTO distribuidoras (
          razon_social, nombre_fantasia, cuit, slug, plan_type,
          has_web_portal, has_ai_addon, max_preventistas
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.razon_social,
          data.nombre_fantasia,
          data.cuit,
          data.slug,
          data.plan_type,
          hasWebPortal,
          data.has_ai_addon ? 1 : 0,
          data.max_preventistas,
        ],
      );

      const distribuidoraId = distRes.insertId;

      await connection.query(
        `INSERT INTO distribuidora_settings (
          distribuidora_id, primary_color, secondary_color, accent_color, whatsapp_pedidos
        ) VALUES (?, ?, ?, ?, ?)`,
        [
          distribuidoraId,
          data.primary_color,
          data.secondary_color,
          data.accent_color,
          data.whatsapp_pedidos || null,
        ],
      );

      await connection.query(
        `INSERT INTO categorias (distribuidora_id, nombre, orden) VALUES (?, 'General', 1)`,
        [distribuidoraId],
      );

      const passwordHash = await bcrypt.hash(data.admin_password, 10);
      await connection.query(
        `INSERT INTO users (distribuidora_id, full_name, email, password_hash, role)
         VALUES (?, ?, ?, ?, 'ADMIN')`,
        [distribuidoraId, data.admin_name, data.admin_email, passwordHash],
      );

      await connection.commit();

      return {
        id: distribuidoraId,
        nombre_fantasia: data.nombre_fantasia,
        slug: data.slug,
        plan_type: data.plan_type,
        admin_email: data.admin_email,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async actualizarDistribuidora(id, updates) {
    const fields = [];
    const values = [];

    if (updates.is_active !== undefined) {
      fields.push("is_active = ?");
      values.push(updates.is_active ? 1 : 0);
    }
    if (updates.plan_type !== undefined) {
      fields.push("plan_type = ?");
      values.push(updates.plan_type);
      if (
        updates.plan_type === "FULL" &&
        updates.has_web_portal === undefined
      ) {
        fields.push("has_web_portal = 1");
      }
    }
    if (updates.has_web_portal !== undefined) {
      fields.push("has_web_portal = ?");
      values.push(updates.has_web_portal ? 1 : 0);
    }
    if (updates.has_ai_addon !== undefined) {
      fields.push("has_ai_addon = ?");
      values.push(updates.has_ai_addon ? 1 : 0);
    }
    if (updates.max_preventistas !== undefined) {
      fields.push("max_preventistas = ?");
      values.push(updates.max_preventistas);
    }

    if (fields.length === 0) return { updated: false };

    values.push(id);
    await pool.query(
      `UPDATE distribuidoras SET ${fields.join(", ")} WHERE id = ? AND deleted_at IS NULL`,
      values,
    );

    return { updated: true };
  }
}

module.exports = new SuperAdminService();
