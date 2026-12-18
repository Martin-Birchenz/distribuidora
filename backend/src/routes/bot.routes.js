const express = require("express");
const { z } = require("zod");
const pool = require("../config/db");
const promocionesService = require("../services/promociones.service");
const { promosDe } = require("../utils/promos");
const pedidoService = require("../services/pedido.service");
const { botAuth } = require("../middlewares/botAuth.middleware");
const { rateLimit } = require("../middlewares/rateLimit.middleware");
const { registrarAuditoria } = require("../services/audit.service");
const { telefonoWhatsApp } = require("../utils/enlaceDocumento");

/**
 * API para el bot de WhatsApp (motor de chatbots de MB Software).
 *
 * El bot ya no escribe en la base: pide el contexto, el catálogo y carga el pedido
 * por acá, así cada pedido de WhatsApp pasa por las mismas reglas que uno de la app:
 * lista de precios del comercio, límite de crédito, débito en cuenta corriente,
 * numeración P-000001, stock y auditoría.
 */
const router = express.Router({ mergeParams: true });
router.use(rateLimit({ windowMs: 60_000, max: 240, message: "Demasiados pedidos del bot por minuto" }));
router.use(botAuth);

const LISTAS = { MINORISTA: "precio_minorista", MAYORISTA: "precio_mayorista", ESPECIAL: "precio_especial" };
const digitos = (t) => String(t || "").replace(/\D/g, "");

/** Busca el comercio por teléfono comparando números normalizados (acepta 0, 15, +54 9). */
async function comercioPorTelefono(distribuidoraId, telefono) {
  const buscado = telefonoWhatsApp(telefono) || digitos(telefono);
  const ultimos8 = digitos(telefono).slice(-8);
  if (ultimos8.length < 6) return null;
  const [rows] = await pool.query(
    `SELECT id, nombre_fantasia, telefono, lista_precio_default, credit_limit, current_balance, is_active
     FROM clientes_comercios
     WHERE distribuidora_id = ? AND deleted_at IS NULL AND telefono IS NOT NULL AND telefono <> ''`,
    [distribuidoraId],
  );
  const exactos = rows.filter((c) => (telefonoWhatsApp(c.telefono) || digitos(c.telefono)) === buscado);
  const candidatos = exactos.length ? exactos : rows.filter((c) => digitos(c.telefono).endsWith(ultimos8));
  // Dos comercios con el mismo número: no se adivina, se trata como desconocido
  return candidatos.length === 1 ? candidatos[0] : null;
}

function contextoDe(dist, cliente) {
  return {
    valida: true,
    distribuidora: { id: dist.id, nombre_fantasia: dist.nombre_fantasia },
    cliente: cliente
      ? {
          id: cliente.id,
          nombreFantasia: cliente.nombre_fantasia,
          telefono: cliente.telefono,
          listaPrecioDefault: cliente.lista_precio_default,
          limiteCredito: Number(cliente.credit_limit || 0),
          saldoActual: Number(cliente.current_balance || 0),
          activo: Boolean(Number(cliente.is_active)),
        }
      : null,
    listaPrecios: (cliente && LISTAS[cliente.lista_precio_default] && cliente.lista_precio_default) || "MINORISTA",
  };
}

// Quién escribe: comercio identificado por teléfono y su lista de precios
router.get("/contexto", async (req, res, next) => {
  try {
    const cliente = await comercioPorTelefono(req.distribuidoraId, req.query.telefono);
    return res.json({ success: true, data: contextoDe(req.distribuidora, cliente && Number(cliente.is_active) ? cliente : null) });
  } catch (error) {
    next(error);
  }
});

// Catálogo con el precio de la lista que le corresponde a ese teléfono
router.get("/productos", async (req, res, next) => {
  try {
    // Con teléfono, la lista del comercio; sin teléfono, la lista pedida (o minorista)
    let lista;
    if (req.query.telefono) {
      const cliente = await comercioPorTelefono(req.distribuidoraId, req.query.telefono);
      lista = contextoDe(req.distribuidora, cliente).listaPrecios;
    } else {
      lista = LISTAS[req.query.lista] ? req.query.lista : "MINORISTA";
    }
    const [rows] = await pool.query(
      `SELECT id, sku, nombre, marca, categoria_id, unidad_venta, stock_actual, ${LISTAS[lista]} AS precio
       FROM productos
       WHERE distribuidora_id = ? AND is_active = 1 AND deleted_at IS NULL
       ORDER BY nombre ASC`,
      [req.distribuidoraId],
    );
    const promos = await promocionesService.vigentes(req.distribuidoraId);
    return res.json({
      success: true,
      data: {
        lista,
        productos: rows.map((r) => {
          // Etiqueta de promo para que el bot la muestre (ej. "10% desde 12 u.")
          const promo = promosDe(r, promos, lista).map((p) => p.texto).join(" · ") || null;
          return { id: r.id, sku: r.sku, nombre: r.nombre, unidad_venta: r.unidad_venta, stock_actual: Number(r.stock_actual), precio: Number(r.precio), promo };
        }),
      },
    });
  } catch (error) {
    next(error);
  }
});

const pedidoBotSchema = z.object({
  telefono: z.string().trim().min(6).max(40),
  items: z
    .array(
      z.object({
        producto_id: z.coerce.number().int().positive(),
        cantidad: z.coerce.number().int().positive().max(100000),
      }),
    )
    .min(1, "El pedido no tiene artículos")
    .max(200),
  referencia: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,40}$/)
    .optional(),
  nombre: z.string().trim().max(120).optional(),
});

// Cargar el pedido con las reglas del sistema
router.post("/pedidos", require("../middlewares/suscripcion.middleware").bloqueaSiVencida("publico"), async (req, res, next) => {
  try {
    const data = pedidoBotSchema.parse(req.body);
    const encontrado = await comercioPorTelefono(req.distribuidoraId, data.telefono);
    const cliente = encontrado && Number(encontrado.is_active) ? encontrado : null;

    // Unificar renglones repetidos del mismo artículo
    const items = Object.values(
      data.items.reduce((acc, it) => {
        acc[it.producto_id] = { producto_id: it.producto_id, cantidad: (acc[it.producto_id]?.cantidad || 0) + it.cantidad };
        return acc;
      }, {}),
    );

    const payload = cliente
      ? {
          cliente_comercio_id: cliente.id,
          condicion_pago: "CUENTA_CORRIENTE",
          items,
          origen: "WHATSAPP_IA",
          notas: `Pedido por WhatsApp (${data.telefono})`,
        }
      : {
          condicion_pago: "CONTADO_ENTREGA",
          lista_aplicada: "MINORISTA",
          guest_nombre: (data.nombre || `WhatsApp ${data.telefono}`).slice(0, 120),
          guest_telefono: data.telefono,
          items,
          origen: "WHATSAPP_IA",
          notas: "Número de WhatsApp que no es de ningún comercio cargado: revisar antes de confirmar.",
        };
    if (data.referencia) payload.client_ref = `wa-${data.referencia}`.slice(0, 40);

    let r;
    try {
      r = await pedidoService.crearPedidoTransaccional({
        distribuidoraId: req.distribuidoraId,
        userId: null,
        payload,
        usarListaDelCliente: Boolean(cliente),
        revisionObligatoria: !cliente,
      });
    } catch (err) {
      // Stock, artículo dado de baja, etc.: el bot se lo explica al comercio
      if (err.statusCode && err.statusCode < 500) {
        return res.status(200).json({ success: true, data: { ok: false, motivo: err.message } });
      }
      throw err;
    }

    if (!r.duplicado) {
      registrarAuditoria({
        distribuidoraId: req.distribuidoraId,
        usuarioId: null,
        accion: "PEDIDO_CREADO",
        entidad: "pedido",
        entidadId: r.pedidoId,
        detalle: `Pedido ${r.numeroPedido} por WhatsApp${cliente ? ` de ${cliente.nombre_fantasia}` : ` (número nuevo ${data.telefono})`} por $${r.total} (${r.estado})`,
      });
    }

    return res.status(r.duplicado ? 200 : 201).json({
      success: true,
      data: {
        ok: true,
        pedidoId: r.pedidoId,
        numeroPedido: r.numeroPedido,
        estado: r.estado,
        superaCredito: Boolean(cliente) && r.estado === "PENDIENTE_APROBACION",
        clienteNuevo: !cliente,
        total: Number(r.total),
        duplicado: Boolean(r.duplicado),
      },
    });
  } catch (error) {
    next(error);
  }
});

// Últimos pedidos de ese teléfono, para "¿cómo viene mi pedido?"
router.get("/pedidos", async (req, res, next) => {
  try {
    const cliente = await comercioPorTelefono(req.distribuidoraId, req.query.telefono);
    const tel = digitos(req.query.telefono);
    if (!cliente && tel.length < 6) return res.json({ success: true, data: [] });
    const [rows] = await pool.query(
      cliente
        ? `SELECT numero_pedido, estado, total, created_at FROM pedidos
           WHERE distribuidora_id = ? AND cliente_comercio_id = ? AND deleted_at IS NULL
           ORDER BY created_at DESC LIMIT 3`
        : `SELECT numero_pedido, estado, total, created_at FROM pedidos
           WHERE distribuidora_id = ? AND cliente_comercio_id IS NULL AND guest_telefono = ? AND deleted_at IS NULL
           ORDER BY created_at DESC LIMIT 3`,
      cliente ? [req.distribuidoraId, cliente.id] : [req.distribuidoraId, req.query.telefono],
    );
    return res.json({ success: true, data: rows.map((r) => ({ ...r, total: Number(r.total) })) });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
