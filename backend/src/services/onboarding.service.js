const pool = require("../config/db");

/**
 * Primeros pasos de una distribuidora nueva y su plan.
 * Los pasos se calculan con los datos reales (no hay que "marcarlos"), así el
 * administrador y el SuperAdmin ven el mismo avance.
 */

/** Columnas (subconsultas) que necesita calcularPasos; `d` es la tabla distribuidoras. */
const COLUMNAS_PASOS = `
  d.has_web_portal,
  (SELECT COUNT(*) FROM productos x WHERE x.distribuidora_id = d.id AND x.deleted_at IS NULL) AS productos,
  (SELECT COUNT(*) FROM clientes_comercios x WHERE x.distribuidora_id = d.id AND x.deleted_at IS NULL) AS comercios,
  (SELECT COUNT(*) FROM clientes_comercios x WHERE x.distribuidora_id = d.id AND x.deleted_at IS NULL AND x.web_access_enabled = 1) AS comercios_web,
  (SELECT COUNT(*) FROM users x WHERE x.distribuidora_id = d.id AND x.deleted_at IS NULL AND x.is_active = 1 AND x.role <> 'ADMIN') AS equipo,
  (SELECT COUNT(*) FROM pedidos x WHERE x.distribuidora_id = d.id AND x.deleted_at IS NULL) AS pedidos_total,
  s.whatsapp_pedidos, s.bank_alias, s.bank_cbu`;

const lleno = (v) => v !== null && v !== undefined && String(v).trim() !== "";

function calcularPasos(row) {
  const pasos = [
    {
      id: "datos",
      titulo: "Completá los datos de la distribuidora",
      detalle: "WhatsApp de pedidos y alias o CBU: salen en los comprobantes y en el portal.",
      hecho: lleno(row.whatsapp_pedidos) && (lleno(row.bank_alias) || lleno(row.bank_cbu)),
      ruta: "/app/configuracion",
    },
    {
      id: "articulos",
      titulo: "Cargá tus artículos",
      detalle: "Lo más rápido es subir tu lista de precios en Excel desde Artículos.",
      hecho: Number(row.productos) > 0,
      ruta: "/app/catalogo",
    },
    {
      id: "comercios",
      titulo: "Cargá tus comercios",
      detalle: "Desde Preventa, con el botón Nuevo comercio. Podés poner el saldo que ya te deben.",
      hecho: Number(row.comercios) > 0,
      ruta: "/app/preventa",
    },
    {
      id: "equipo",
      titulo: "Sumá a tu equipo",
      detalle: "Preventistas, depósito y reparto, cada uno con su usuario.",
      hecho: Number(row.equipo) > 0,
      ruta: "/app/usuarios",
    },
    {
      id: "pedido",
      titulo: "Tomá el primer pedido",
      detalle: "Desde Preventa (también funciona sin señal).",
      hecho: Number(row.pedidos_total) > 0,
      ruta: "/app/preventa",
    },
  ];
  if (Number(row.has_web_portal)) {
    pasos.push({
      id: "portal",
      titulo: "Habilitá el portal para un comercio",
      detalle: "Activale el acceso web con un PIN para que te pida solo, desde el celular.",
      hecho: Number(row.comercios_web) > 0,
      ruta: "/app/preventa",
    });
  }
  const hechos = pasos.filter((p) => p.hecho).length;
  return { pasos, hechos, total: pasos.length, porcentaje: Math.round((hechos / pasos.length) * 100) };
}

class OnboardingService {
  async estado(distribuidoraId) {
    const [[row]] = await pool.query(
      `SELECT ${COLUMNAS_PASOS}
       FROM distribuidoras d LEFT JOIN distribuidora_settings s ON s.distribuidora_id = d.id
       WHERE d.id = ? LIMIT 1`,
      [distribuidoraId],
    );
    if (!row) {
      const err = new Error("Distribuidora no encontrada");
      err.statusCode = 404;
      throw err;
    }
    return calcularPasos(row);
  }

  /** Qué incluye el plan contratado y cuánto se está usando. */
  async plan(distribuidoraId) {
    const [[row]] = await pool.query(
      `SELECT d.plan_type, d.has_web_portal, d.has_ai_addon, d.max_preventistas,
              (SELECT COUNT(*) FROM users u WHERE u.distribuidora_id = d.id AND u.role = 'PREVENTISTA'
                 AND u.is_active = 1 AND u.deleted_at IS NULL) AS preventistas_activos
       FROM distribuidoras d WHERE d.id = ? LIMIT 1`,
      [distribuidoraId],
    );
    if (!row) {
      const err = new Error("Distribuidora no encontrada");
      err.statusCode = 404;
      throw err;
    }
    return {
      plan_type: row.plan_type,
      portal_web: Boolean(row.has_web_portal),
      inteligencia_artificial: Boolean(row.has_ai_addon),
      max_preventistas: Number(row.max_preventistas),
      preventistas_activos: Number(row.preventistas_activos),
    };
  }
}

module.exports = new OnboardingService();
module.exports.COLUMNAS_PASOS = COLUMNAS_PASOS;
module.exports.calcularPasos = calcularPasos;
