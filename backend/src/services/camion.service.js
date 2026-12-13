const { z } = require("zod");
const pool = require("../config/db");
const pedidoService = require("./pedido.service");

/**
 * Control de camiones: carga consolidada por camión, despacho en bloque y
 * cierre del día con resolución de pedidos y control de la mercadería que vuelve.
 *
 * Todas las transiciones pasan por pedidoService.cambiarEstadoPedido, así se
 * respetan las mismas reglas de stock, cuenta corriente y permisos.
 */

const ESTADOS_ABIERTOS = ["CONFIRMADO", "EN_PREPARACION", "DESPACHADO"];

const camionSchema = z.string().trim().min(2, "Indicá el camión").max(80);

const cerrarCamionSchema = z.object({
  camion: camionSchema,
  resoluciones: z
    .array(
      z.object({
        pedido_id: z.coerce.number().int().positive(),
        accion: z.enum(["ENTREGADO", "REPROGRAMAR", "ANULAR"]),
      }),
    )
    .max(500)
    .default([]),
  conteo: z
    .array(
      z.object({
        producto_id: z.coerce.number().int().positive(),
        contado: z.coerce.number().int().min(0, "El conteo no puede ser negativo"),
      }),
    )
    .max(2000)
    .default([]),
  observaciones: z.string().trim().max(200).optional().nullable(),
});

const ACCION_A_ESTADO = {
  ENTREGADO: "ENTREGADO",
  REPROGRAMAR: "CONFIRMADO",
  ANULAR: "CANCELADO",
};

function httpError(statusCode, message, extra) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (extra) Object.assign(err, extra);
  return err;
}

function consolidar(items) {
  const mapa = new Map();
  for (const it of items) {
    const prev = mapa.get(it.producto_id) || {
      producto_id: it.producto_id,
      sku: it.sku_snapshot,
      nombre: it.nombre_snapshot,
      unidad_venta: it.unidad_snapshot,
      cantidad: 0,
    };
    prev.cantidad += Number(it.cantidad);
    mapa.set(it.producto_id, prev);
  }
  return [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

class CamionService {
  async pedidosAbiertos(distribuidoraId, camion = null) {
    const params = [distribuidoraId];
    let filtro = "";
    if (camion) {
      filtro = "AND p.camion_asignado = ?";
      params.push(camion);
    }
    const [pedidos] = await pool.query(
      `SELECT p.id, p.numero_pedido, p.estado, p.condicion_pago, p.total, p.camion_asignado,
              COALESCE(c.nombre_fantasia, p.guest_nombre, 'Cliente mostrador') AS comercio,
              COALESCE(c.direccion, p.guest_direccion, '') AS direccion,
              COALESCE(NULLIF(TRIM(c.zona_reparto), ''), 'General') AS zona_reparto
       FROM pedidos p
       LEFT JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL
         AND p.camion_asignado IS NOT NULL AND TRIM(p.camion_asignado) <> ''
         AND p.estado IN ('CONFIRMADO', 'EN_PREPARACION', 'DESPACHADO')
         ${filtro}
       ORDER BY zona_reparto ASC, comercio ASC`,
      params,
    );
    if (pedidos.length === 0) return { pedidos: [], items: [] };
    const [items] = await pool.query(
      `SELECT pi.pedido_id, pi.producto_id, pi.sku_snapshot, pi.nombre_snapshot,
              pi.unidad_snapshot, pi.cantidad
       FROM pedido_items pi
       WHERE pi.pedido_id IN (?)`,
      [pedidos.map((p) => p.id)],
    );
    return { pedidos, items };
  }

  /** Camiones con pedidos abiertos: qué cargar, qué está en la calle y totales. */
  async listarCamiones(distribuidoraId) {
    const { pedidos, items } = await this.pedidosAbiertos(distribuidoraId);

    const [[sinCamion]] = await pool.query(
      `SELECT COUNT(*) AS cantidad
       FROM pedidos
       WHERE distribuidora_id = ? AND deleted_at IS NULL
         AND estado IN ('CONFIRMADO', 'EN_PREPARACION')
         AND (camion_asignado IS NULL OR TRIM(camion_asignado) = '')`,
      [distribuidoraId],
    );

    const porCamion = new Map();
    for (const p of pedidos) {
      if (!porCamion.has(p.camion_asignado)) {
        porCamion.set(p.camion_asignado, { camion: p.camion_asignado, pedidos: [] });
      }
      porCamion.get(p.camion_asignado).pedidos.push({
        ...p,
        total: Number(p.total),
        items: items
          .filter((i) => i.pedido_id === p.id)
          .map((i) => ({
            producto_id: i.producto_id,
            sku: i.sku_snapshot,
            nombre: i.nombre_snapshot,
            unidad_venta: i.unidad_snapshot,
            cantidad: Number(i.cantidad),
          })),
      });
    }

    const camiones = [...porCamion.values()].map((c) => {
      const ids = new Set(c.pedidos.map((p) => p.id));
      const idsPorCargar = new Set(
        c.pedidos.filter((p) => p.estado !== "DESPACHADO").map((p) => p.id),
      );
      const carga = consolidar(items.filter((i) => ids.has(i.pedido_id)));
      return {
        camion: c.camion,
        pedidos: c.pedidos,
        por_cargar: idsPorCargar.size,
        en_calle: c.pedidos.length - idsPorCargar.size,
        carga,
        carga_pendiente: consolidar(items.filter((i) => idsPorCargar.has(i.pedido_id))),
        total_bultos: carga.reduce((acc, i) => acc + i.cantidad, 0),
        total_importe: Number(c.pedidos.reduce((acc, p) => acc + p.total, 0).toFixed(2)),
      };
    });

    camiones.sort((a, b) => a.camion.localeCompare(b.camion));
    return {
      camiones,
      pedidos_sin_camion: Number(sinCamion?.cantidad || 0),
    };
  }

  /** Despacha juntos todos los pedidos del camión que estén listos para cargar. */
  async despacharCamion(distribuidoraId, userId, userRole, camionRaw) {
    const camion = camionSchema.parse(camionRaw);
    const { pedidos } = await this.pedidosAbiertos(distribuidoraId, camion);
    const aDespachar = pedidos.filter((p) => p.estado !== "DESPACHADO");
    if (aDespachar.length === 0) {
      throw httpError(400, `${camion} no tiene pedidos para despachar`);
    }

    const despachados = [];
    const errores = [];
    for (const p of aDespachar) {
      try {
        await pedidoService.cambiarEstadoPedido(distribuidoraId, userId, userRole, p.id, "DESPACHADO");
        despachados.push(p.numero_pedido);
      } catch (err) {
        errores.push({ numero_pedido: p.numero_pedido, error: err.message });
      }
    }
    return { camion, despachados, errores };
  }

  /**
   * Cierre del camión: resuelve cada pedido que quedó en la calle y compara la
   * mercadería que debería volver con la que contó el depósito.
   */
  async cerrarCamion(distribuidoraId, userId, userRole, payload) {
    const data = cerrarCamionSchema.parse(payload);
    const { pedidos, items } = await this.pedidosAbiertos(distribuidoraId, data.camion);
    const enCalle = pedidos.filter((p) => p.estado === "DESPACHADO");
    if (enCalle.length === 0) {
      throw httpError(400, `${data.camion} no tiene pedidos en la calle para cerrar`);
    }

    const resoluciones = new Map(data.resoluciones.map((r) => [r.pedido_id, r.accion]));
    const ajenos = [...resoluciones.keys()].filter((id) => !enCalle.some((p) => p.id === id));
    if (ajenos.length > 0) {
      throw httpError(400, "Hay pedidos que no están en la calle con este camión");
    }
    const sinResolver = enCalle.filter((p) => !resoluciones.has(p.id));
    if (sinResolver.length > 0) {
      throw httpError(
        400,
        `Falta indicar qué pasó con ${sinResolver.length} pedido(s): ${sinResolver
          .map((p) => p.numero_pedido)
          .join(", ")}`,
      );
    }
    if (
      [...resoluciones.values()].includes("ANULAR") &&
      !["ADMIN", "SUPERADMIN"].includes(userRole)
    ) {
      throw httpError(403, "Solo Administración puede anular pedidos ya despachados");
    }

    // Mercadería que tiene que volver: lo que no se entregó
    const vuelven = new Set(
      enCalle.filter((p) => resoluciones.get(p.id) !== "ENTREGADO").map((p) => p.id),
    );
    const esperado = consolidar(items.filter((i) => vuelven.has(i.pedido_id)));

    const resultado = { entregados: [], reprogramados: [], anulados: [], errores: [] };
    for (const p of enCalle) {
      const accion = resoluciones.get(p.id);
      try {
        await pedidoService.cambiarEstadoPedido(
          distribuidoraId,
          userId,
          userRole,
          p.id,
          ACCION_A_ESTADO[accion],
        );
        if (accion === "REPROGRAMAR") {
          // Vuelve al depósito sin camión: se reasigna al armar el próximo reparto
          await pool.query(
            `UPDATE pedidos SET camion_asignado = NULL WHERE id = ? AND distribuidora_id = ?`,
            [p.id, distribuidoraId],
          );
          resultado.reprogramados.push(p.numero_pedido);
        } else if (accion === "ANULAR") {
          resultado.anulados.push(p.numero_pedido);
        } else {
          resultado.entregados.push(p.numero_pedido);
        }
      } catch (err) {
        resultado.errores.push({ numero_pedido: p.numero_pedido, error: err.message });
      }
    }

    // Control de mercadería: contado - esperado por producto
    const contado = new Map(data.conteo.map((c) => [c.producto_id, c.contado]));
    const productos = new Map(esperado.map((e) => [e.producto_id, e]));
    for (const c of data.conteo) {
      if (!productos.has(c.producto_id)) {
        const it = items.find((i) => i.producto_id === c.producto_id);
        productos.set(c.producto_id, {
          producto_id: c.producto_id,
          sku: it?.sku_snapshot || "",
          nombre: it?.nombre_snapshot || `Producto #${c.producto_id}`,
          unidad_venta: it?.unidad_snapshot || "",
          cantidad: 0,
        });
      }
    }
    const control = [...productos.values()].map((p) => {
      const cont = contado.has(p.producto_id) ? contado.get(p.producto_id) : null;
      return {
        ...p,
        esperado: p.cantidad,
        contado: cont,
        diferencia: cont === null ? null : cont - p.cantidad,
      };
    });
    const diferencias = control.filter((c) => c.diferencia !== null && c.diferencia !== 0);
    const sinContar = control.filter((c) => c.contado === null && c.esperado > 0);

    return {
      camion: data.camion,
      ...resultado,
      mercaderia: {
        control,
        diferencias,
        sin_contar: sinContar.length,
        faltantes: diferencias.filter((d) => d.diferencia < 0),
        sobrantes: diferencias.filter((d) => d.diferencia > 0),
      },
      observaciones: data.observaciones || null,
    };
  }
}

module.exports = new CamionService();
