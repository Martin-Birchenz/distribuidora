const pool = require("../config/db");

/**
 * Inteligencia comercial: reposición, alertas y resumen semanal.
 *
 * Todo lo numérico sale de los datos reales con reglas explícitas (se puede
 * explicar cada sugerencia). La IA solo redacta el resumen a partir de esas cifras.
 */

// Ventas = pedidos que no están anulados ni esperando aprobación
const VENTA = "p.deleted_at IS NULL AND p.estado NOT IN ('CANCELADO', 'PENDIENTE_APROBACION')";
const DIA = 86_400_000;

const redondear = (n, d = 2) => Number(Number(n || 0).toFixed(d));
const diasEntre = (a, b) => Math.floor((new Date(b) - new Date(a)) / DIA);

class InteligenciaService {
  /**
   * Sugerencia de compra por artículo.
   * - venta diaria = unidades vendidas en `dias` / `dias`
   * - cobertura = stock / venta diaria
   * - sugerido = venta diaria × (demora del proveedor + días a cubrir) + stock mínimo − stock
   */
  async reposicion(distribuidoraId, { dias = 28, demora = 7, cubrir = 14 } = {}) {
    dias = Math.min(Math.max(Number.parseInt(dias, 10) || 28, 7), 180);
    demora = Math.min(Math.max(Number.parseInt(demora, 10) || 7, 0), 60);
    cubrir = Math.min(Math.max(Number.parseInt(cubrir, 10) || 14, 1), 90);

    const [rows] = await pool.query(
      `SELECT pr.id, pr.sku, pr.nombre, pr.unidad_venta, pr.stock_actual, pr.stock_minimo,
              pr.costo_reposicion, pr.precio_mayorista,
              COALESCE(v.vendidas, 0) AS vendidas, COALESCE(v.pedidos, 0) AS pedidos,
              COALESCE(v.clientes, 0) AS clientes, v.ultima_venta
       FROM productos pr
       LEFT JOIN (
         SELECT pi.producto_id, SUM(pi.cantidad) AS vendidas, COUNT(DISTINCT p.id) AS pedidos,
                COUNT(DISTINCT p.cliente_comercio_id) AS clientes, MAX(p.created_at) AS ultima_venta
         FROM pedido_items pi
         JOIN pedidos p ON p.id = pi.pedido_id
         WHERE p.distribuidora_id = ? AND ${VENTA} AND p.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
         GROUP BY pi.producto_id
       ) v ON v.producto_id = pr.id
       WHERE pr.distribuidora_id = ? AND pr.deleted_at IS NULL AND pr.is_active = 1`,
      [distribuidoraId, dias, distribuidoraId],
    );

    const sugerencias = [];
    for (const r of rows) {
      const stock = Number(r.stock_actual);
      const minimo = Number(r.stock_minimo || 0);
      const vendidas = Number(r.vendidas);
      const diaria = vendidas / dias;
      const cobertura = diaria > 0 ? stock / diaria : null;
      const necesario = diaria * (demora + cubrir) + minimo;
      const sugerido = Math.max(0, Math.ceil(necesario - stock));

      let prioridad = null;
      let motivo = "";
      if (stock <= 0 && vendidas > 0) {
        prioridad = "urgente";
        motivo = "Sin stock y con ventas recientes";
      } else if (cobertura !== null && cobertura < demora) {
        prioridad = "urgente";
        motivo = `Alcanza para ${Math.floor(cobertura)} días; el proveedor tarda ${demora}`;
      } else if (cobertura !== null && cobertura < demora + cubrir) {
        prioridad = "pronto";
        motivo = `Alcanza para ${Math.floor(cobertura)} días`;
      } else if (stock <= minimo && minimo > 0) {
        prioridad = "minimo";
        motivo = "Por debajo del stock mínimo";
      }
      if (!prioridad || sugerido <= 0) continue;

      sugerencias.push({
        producto_id: r.id,
        sku: r.sku,
        nombre: r.nombre,
        unidad_venta: r.unidad_venta,
        stock,
        stock_minimo: minimo,
        vendidas,
        venta_diaria: redondear(diaria, 2),
        cobertura_dias: cobertura === null ? null : redondear(cobertura, 1),
        sugerido,
        costo_estimado: redondear(sugerido * Number(r.costo_reposicion || 0)),
        prioridad,
        motivo,
      });
    }
    const orden = { urgente: 0, pronto: 1, minimo: 2 };
    sugerencias.sort((a, b) => orden[a.prioridad] - orden[b.prioridad] || (a.cobertura_dias ?? 0) - (b.cobertura_dias ?? 0));

    // Mercadería quieta: con stock y sin ventas en el período (plata inmovilizada)
    const quietos = rows
      .filter((r) => Number(r.stock_actual) > 0 && Number(r.vendidas) === 0)
      .map((r) => ({
        producto_id: r.id,
        sku: r.sku,
        nombre: r.nombre,
        stock: Number(r.stock_actual),
        inmovilizado: redondear(Number(r.stock_actual) * Number(r.costo_reposicion || 0)),
      }))
      .sort((a, b) => b.inmovilizado - a.inmovilizado)
      .slice(0, 30);

    return {
      parametros: { dias, demora, cubrir },
      sugerencias,
      total_estimado: redondear(sugerencias.reduce((a, s) => a + s.costo_estimado, 0)),
      sin_costo: sugerencias.filter((s) => s.costo_estimado === 0).length,
      quietos,
    };
  }

  /** Alertas sobre clientes, cobranzas, precios, stock y pedidos. */
  async alertas(distribuidoraId, ahora = new Date()) {
    const alertas = [];
    const agregar = (a) => alertas.push(a);

    // 1. Clientes habituales que dejaron de comprar
    const [frecuencia] = await pool.query(
      `SELECT p.cliente_comercio_id AS id, c.nombre_fantasia AS nombre,
              COUNT(*) AS pedidos, MIN(p.created_at) AS primero, MAX(p.created_at) AS ultimo
       FROM pedidos p JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       WHERE p.distribuidora_id = ? AND ${VENTA} AND c.deleted_at IS NULL AND c.is_active = 1
         AND p.created_at >= DATE_SUB(NOW(), INTERVAL 120 DAY)
       GROUP BY p.cliente_comercio_id, c.nombre_fantasia
       HAVING COUNT(*) >= 3`,
      [distribuidoraId],
    );
    const yaAvisados = new Set();
    for (const f of frecuencia) {
      const intervalo = diasEntre(f.primero, f.ultimo) / (Number(f.pedidos) - 1);
      const sinComprar = diasEntre(f.ultimo, ahora);
      const umbral = Math.max(14, Math.ceil(intervalo * 2));
      if (sinComprar > umbral) {
        yaAvisados.add(f.id);
        agregar({
          tipo: "cliente_inactivo",
          gravedad: sinComprar > umbral * 2 ? "alta" : "media",
          titulo: `${f.nombre} dejó de comprar`,
          detalle: `Compraba cada ${Math.max(1, Math.round(intervalo))} días y hace ${sinComprar} que no pide.`,
          entidad: { tipo: "cliente", id: f.id, nombre: f.nombre },
        });
      }
    }

    // 2. Caída fuerte de compras: últimos 30 días contra los 30 anteriores
    const [caidas] = await pool.query(
      `SELECT p.cliente_comercio_id AS id, c.nombre_fantasia AS nombre,
              SUM(CASE WHEN p.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN p.total ELSE 0 END) AS actual,
              SUM(CASE WHEN p.created_at < DATE_SUB(NOW(), INTERVAL 30 DAY) THEN p.total ELSE 0 END) AS anterior,
              COUNT(CASE WHEN p.created_at < DATE_SUB(NOW(), INTERVAL 30 DAY) THEN 1 END) AS pedidos_anteriores
       FROM pedidos p JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       WHERE p.distribuidora_id = ? AND ${VENTA} AND c.deleted_at IS NULL
         AND p.created_at >= DATE_SUB(NOW(), INTERVAL 60 DAY)
       GROUP BY p.cliente_comercio_id, c.nombre_fantasia`,
      [distribuidoraId],
    );
    for (const c of caidas) {
      const anterior = Number(c.anterior);
      const actual = Number(c.actual);
      if (yaAvisados.has(c.id) || Number(c.pedidos_anteriores) < 2 || anterior <= 0) continue;
      const variacion = (actual - anterior) / anterior;
      if (variacion <= -0.5) {
        agregar({
          tipo: "caida_compras",
          gravedad: variacion <= -0.8 ? "alta" : "media",
          titulo: `${c.nombre} compra mucho menos`,
          detalle: `Últimos 30 días: ${Math.round(-variacion * 100)}% menos que los 30 anteriores.`,
          entidad: { tipo: "cliente", id: c.id, nombre: c.nombre },
          cifras: { actual: redondear(actual), anterior: redondear(anterior) },
        });
      }
    }

    // 3. Pedidos fuera de lo normal para ese cliente (última semana)
    const [inusuales] = await pool.query(
      `SELECT p.id, p.numero_pedido, p.total, c.id AS cliente_id, c.nombre_fantasia AS nombre,
              (SELECT AVG(q.total) FROM pedidos q
                WHERE q.distribuidora_id = p.distribuidora_id AND q.cliente_comercio_id = p.cliente_comercio_id
                  AND q.id <> p.id AND q.deleted_at IS NULL AND q.estado NOT IN ('CANCELADO', 'PENDIENTE_APROBACION')
                  AND q.created_at < p.created_at AND q.created_at >= DATE_SUB(p.created_at, INTERVAL 180 DAY)) AS promedio,
              (SELECT COUNT(*) FROM pedidos q
                WHERE q.distribuidora_id = p.distribuidora_id AND q.cliente_comercio_id = p.cliente_comercio_id
                  AND q.id <> p.id AND q.deleted_at IS NULL AND q.estado NOT IN ('CANCELADO', 'PENDIENTE_APROBACION')
                  AND q.created_at < p.created_at AND q.created_at >= DATE_SUB(p.created_at, INTERVAL 180 DAY)) AS previos
       FROM pedidos p JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL AND p.estado <> 'CANCELADO'
         AND p.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)`,
      [distribuidoraId],
    );
    for (const p of inusuales) {
      const prom = Number(p.promedio);
      if (Number(p.previos) >= 3 && prom > 0 && Number(p.total) > prom * 3) {
        agregar({
          tipo: "pedido_inusual",
          gravedad: "media",
          titulo: `Pedido ${p.numero_pedido} muy por encima de lo habitual`,
          detalle: `${p.nombre} pidió ${(Number(p.total) / prom).toFixed(1).replace(".", ",")} veces su promedio. Conviene confirmarlo antes de despachar.`,
          entidad: { tipo: "pedido", id: p.id, nombre: p.numero_pedido },
          cifras: { total: redondear(p.total), promedio: redondear(prom) },
        });
      }
    }

    // 4. Cuentas: límite excedido y deuda sin pagos
    const [cuentas] = await pool.query(
      `SELECT c.id, c.nombre_fantasia AS nombre, c.current_balance AS saldo, c.credit_limit AS limite,
              (SELECT MAX(m.created_at) FROM cuenta_corriente_movimientos m
                WHERE m.distribuidora_id = c.distribuidora_id AND m.cliente_comercio_id = c.id AND m.tipo = 'CREDITO_PAGO') AS ultimo_pago,
              (SELECT MIN(m.created_at) FROM cuenta_corriente_movimientos m
                WHERE m.distribuidora_id = c.distribuidora_id AND m.cliente_comercio_id = c.id AND m.tipo = 'DEBITO_PEDIDO') AS primera_deuda
       FROM clientes_comercios c
       WHERE c.distribuidora_id = ? AND c.deleted_at IS NULL AND c.current_balance > 0`,
      [distribuidoraId],
    );
    for (const c of cuentas) {
      const saldo = Number(c.saldo);
      const limite = Number(c.limite);
      if (limite > 0 && saldo > limite) {
        agregar({
          tipo: "limite_excedido",
          gravedad: saldo > limite * 1.2 ? "alta" : "media",
          titulo: `${c.nombre} superó su límite de crédito`,
          detalle: `Debe ${Math.round((saldo / limite) * 100)}% de su límite.`,
          entidad: { tipo: "cliente", id: c.id, nombre: c.nombre },
          cifras: { saldo: redondear(saldo), limite: redondear(limite) },
        });
      }
      const desde = c.ultimo_pago || c.primera_deuda;
      const dias = desde ? diasEntre(desde, ahora) : null;
      if (dias !== null && dias > 45) {
        agregar({
          tipo: "sin_pagos",
          gravedad: dias > 90 ? "alta" : "media",
          titulo: `${c.nombre} no paga hace ${dias} días`,
          detalle: c.ultimo_pago ? "Tiene saldo y su último pago fue hace más de 45 días." : "Tiene saldo y nunca registró un pago.",
          entidad: { tipo: "cliente", id: c.id, nombre: c.nombre },
          cifras: { saldo: redondear(saldo) },
        });
      }
    }

    // 5. Precios por debajo del costo y stock negativo
    const [productos] = await pool.query(
      `SELECT id, sku, nombre, costo_reposicion, precio_mayorista, precio_especial, precio_minorista, stock_actual
       FROM productos
       WHERE distribuidora_id = ? AND deleted_at IS NULL AND is_active = 1
         AND ((costo_reposicion > 0 AND (precio_mayorista < costo_reposicion OR precio_especial < costo_reposicion
               OR precio_minorista < costo_reposicion))
              OR stock_actual < 0)`,
      [distribuidoraId],
    );
    for (const p of productos) {
      const costo = Number(p.costo_reposicion);
      const listas = [
        ["minorista", p.precio_minorista],
        ["mayorista", p.precio_mayorista],
        ["especial", p.precio_especial],
      ].filter(([, v]) => costo > 0 && Number(v) < costo);
      if (listas.length) {
        agregar({
          tipo: "precio_bajo_costo",
          gravedad: "alta",
          titulo: `${p.nombre} se vende por debajo del costo`,
          detalle: `Lista ${listas.map(([l]) => l).join(", ")} por debajo del costo de reposición.`,
          entidad: { tipo: "producto", id: p.id, nombre: p.nombre },
          cifras: { costo: redondear(costo), ...Object.fromEntries(listas.map(([l, v]) => [l, redondear(v)])) },
        });
      }
      if (Number(p.stock_actual) < 0) {
        agregar({
          tipo: "stock_negativo",
          gravedad: "media",
          titulo: `${p.nombre} tiene stock negativo`,
          detalle: `El sistema marca ${p.stock_actual}. Revisá el conteo o los ingresos de mercadería.`,
          entidad: { tipo: "producto", id: p.id, nombre: p.nombre },
        });
      }
    }

    // 6. Pedidos esperando aprobación hace más de 24 horas
    const [[pendientes]] = await pool.query(
      `SELECT COUNT(*) AS cantidad FROM pedidos p
       WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL AND p.estado = 'PENDIENTE_APROBACION'
         AND p.created_at < DATE_SUB(NOW(), INTERVAL 24 HOUR)`,
      [distribuidoraId],
    );
    if (Number(pendientes?.cantidad) > 0) {
      agregar({
        tipo: "aprobacion_demorada",
        gravedad: "media",
        titulo: `${pendientes.cantidad} pedido(s) esperan aprobación hace más de un día`,
        detalle: "El comercio no sabe si le llega la mercadería. Aprobalos o rechazalos desde Pedidos.",
        entidad: { tipo: "pedidos", id: null, nombre: "A aprobar" },
      });
    }

    const orden = { alta: 0, media: 1, baja: 2 };
    alertas.sort((a, b) => orden[a.gravedad] - orden[b.gravedad]);
    return {
      alertas,
      totales: {
        alta: alertas.filter((a) => a.gravedad === "alta").length,
        media: alertas.filter((a) => a.gravedad === "media").length,
      },
    };
  }

  /** Cifras de la semana (últimos 7 días) contra la semana anterior. */
  async cifrasSemana(distribuidoraId) {
    const [[v]] = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN p.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN p.total END), 0) AS ventas,
         COUNT(CASE WHEN p.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 END) AS pedidos,
         COUNT(DISTINCT CASE WHEN p.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN p.cliente_comercio_id END) AS comercios,
         COALESCE(SUM(CASE WHEN p.created_at < DATE_SUB(NOW(), INTERVAL 7 DAY) THEN p.total END), 0) AS ventas_ant,
         COUNT(CASE WHEN p.created_at < DATE_SUB(NOW(), INTERVAL 7 DAY) THEN 1 END) AS pedidos_ant
       FROM pedidos p
       WHERE p.distribuidora_id = ? AND ${VENTA} AND p.created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY)`,
      [distribuidoraId],
    );
    const [[cob]] = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) THEN monto END), 0) AS cobrado,
         COALESCE(SUM(CASE WHEN created_at < DATE_SUB(NOW(), INTERVAL 7 DAY) THEN monto END), 0) AS cobrado_ant
       FROM cuenta_corriente_movimientos
       WHERE distribuidora_id = ? AND tipo = 'CREDITO_PAGO' AND created_at >= DATE_SUB(NOW(), INTERVAL 14 DAY)`,
      [distribuidoraId],
    );
    const [[cartera]] = await pool.query(
      `SELECT COALESCE(SUM(CASE WHEN current_balance > 0 THEN current_balance END), 0) AS en_la_calle
       FROM clientes_comercios WHERE distribuidora_id = ? AND deleted_at IS NULL`,
      [distribuidoraId],
    );
    const [topProductos] = await pool.query(
      `SELECT pi.nombre_snapshot AS nombre, SUM(pi.cantidad) AS unidades, SUM(pi.subtotal) AS importe
       FROM pedido_items pi JOIN pedidos p ON p.id = pi.pedido_id
       WHERE p.distribuidora_id = ? AND ${VENTA} AND p.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       GROUP BY pi.producto_id, pi.nombre_snapshot ORDER BY importe DESC LIMIT 5`,
      [distribuidoraId],
    );
    const [topClientes] = await pool.query(
      `SELECT COALESCE(c.nombre_fantasia, p.guest_nombre, 'Mostrador') AS nombre, COUNT(*) AS pedidos, SUM(p.total) AS importe
       FROM pedidos p LEFT JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       WHERE p.distribuidora_id = ? AND ${VENTA} AND p.created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
       GROUP BY nombre ORDER BY importe DESC LIMIT 5`,
      [distribuidoraId],
    );

    const variacion = (a, b) => (Number(b) > 0 ? redondear(((Number(a) - Number(b)) / Number(b)) * 100, 1) : null);
    const ventas = Number(v.ventas);
    const pedidos = Number(v.pedidos);
    return {
      ventas: redondear(ventas),
      ventas_variacion: variacion(v.ventas, v.ventas_ant),
      pedidos,
      pedidos_variacion: variacion(v.pedidos, v.pedidos_ant),
      ticket_promedio: pedidos ? redondear(ventas / pedidos) : 0,
      comercios: Number(v.comercios),
      cobrado: redondear(cob.cobrado),
      cobrado_variacion: variacion(cob.cobrado, cob.cobrado_ant),
      en_la_calle: redondear(cartera.en_la_calle),
      top_productos: topProductos.map((t) => ({ nombre: t.nombre, unidades: Number(t.unidades), importe: redondear(t.importe) })),
      top_clientes: topClientes.map((t) => ({ nombre: t.nombre, pedidos: Number(t.pedidos), importe: redondear(t.importe) })),
    };
  }

  /**
   * Resumen semanal: cifras + alertas + reposición urgente, y un texto redactado por
   * la IA a partir de esas cifras. Si la IA no está disponible, se devuelven las
   * cifras igual y `texto` queda en null con el motivo.
   */
  async resumenSemanal(distribuidoraId, { redactor = null } = {}) {
    const [cifras, { alertas }, repo] = await Promise.all([
      this.cifrasSemana(distribuidoraId),
      this.alertas(distribuidoraId),
      this.reposicion(distribuidoraId),
    ]);
    const urgentes = repo.sugerencias.filter((s) => s.prioridad === "urgente");
    const datos = {
      ...cifras,
      alertas_principales: alertas.slice(0, 6).map((a) => ({ gravedad: a.gravedad, titulo: a.titulo, detalle: a.detalle })),
      reposicion_urgente: urgentes.slice(0, 6).map((s) => ({ nombre: s.nombre, stock: s.stock, cobertura_dias: s.cobertura_dias, sugerido: s.sugerido })),
    };

    let texto = null;
    let motivo = null;
    if (!redactor) {
      motivo = "La redacción con IA no está disponible.";
    } else {
      try {
        texto = await redactor(datos);
      } catch (err) {
        motivo = err.message;
      }
    }
    return { datos, texto, motivo, generado: new Date().toISOString() };
  }
}

module.exports = new InteligenciaService();
