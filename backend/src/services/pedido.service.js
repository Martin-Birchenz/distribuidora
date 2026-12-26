const pool = require("../config/db");
const { enAR, deAR } = require("../utils/fechas");
const promocionesService = require("./promociones.service");
const depositoService = require("./deposito.service");
const depositosService = require("./depositos.service");
const { existenTablas } = require("../utils/esquema");
const { precioRenglon } = require("../utils/promos");
const { leerPaginacion, respuestaPaginada, patronLike, fechaValida } = require("../utils/paginacion");

const { netoDebitadoPedido } = require("./cuentaCorrienteHelpers");

const PRECIO_COL_MAP = {
  MINORISTA: "precio_minorista",
  MAYORISTA: "precio_mayorista",
  ESPECIAL: "precio_especial",
};

/**
 * Transiciones permitidas del ciclo de vida de un pedido.
 * ENTREGADO y CANCELADO son estados finales: las correcciones posteriores a
 * la entrega se hacen con devoluciones (notas de crédito), no reabriendo el pedido.
 */
const TRANSICIONES_PEDIDO = {
  PENDIENTE_APROBACION: ["CONFIRMADO", "CANCELADO"],
  // Entrega directa desde CONFIRMADO / EN_PREPARACION: distribuidoras chicas
  // que reparten sin registrar el despacho (botón "Entregado" de la hoja de ruta)
  CONFIRMADO: ["EN_PREPARACION", "DESPACHADO", "ENTREGADO", "CANCELADO"],
  EN_PREPARACION: ["DESPACHADO", "ENTREGADO", "CANCELADO"],
  // DESPACHADO → CONFIRMADO: no se pudo entregar, vuelve al depósito y se reprograma
  DESPACHADO: ["ENTREGADO", "CONFIRMADO", "CANCELADO"],
  ENTREGADO: [],
  CANCELADO: [],
};

// ¿La base tiene la columna pedidos.client_ref? (migrations/002). Se detecta una vez.
let soporteClientRef = null;
async function tieneClientRef() {
  if (soporteClientRef !== null) return soporteClientRef;
  try {
    const [rows] = await pool.query(`SHOW COLUMNS FROM pedidos LIKE 'client_ref'`);
    soporteClientRef = rows.length > 0;
  } catch {
    soporteClientRef = false;
  }
  return soporteClientRef;
}

async function buscarPorClientRef(conn, distribuidoraId, clientRef) {
  const [rows] = await conn.query(
    `SELECT id, numero_pedido, estado, total, lista_aplicada
     FROM pedidos WHERE distribuidora_id = ? AND client_ref = ? LIMIT 1`,
    [distribuidoraId, clientRef],
  );
  if (rows.length === 0) return null;
  const p = rows[0];
  return {
    pedidoId: p.id,
    numeroPedido: p.numero_pedido,
    estado: p.estado,
    total: Number(p.total),
    listaAplicada: p.lista_aplicada,
    requiereAprobacionCredito: p.estado === "PENDIENTE_APROBACION",
    duplicado: true,
  };
}

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

class PedidoService {
  /**
   * Numeración correlativa por distribuidora: P-000001, P-000002...
   * Bloquea la fila de la distribuidora durante la transacción para que dos
   * pedidos simultáneos no tomen el mismo número. Los números históricos
   * (PED-xxxxxxx) se conservan y no afectan la secuencia.
   */
  async siguienteNumeroPedido(connection, distribuidoraId) {
    await connection.query(
      `SELECT id FROM distribuidoras WHERE id = ? FOR UPDATE`,
      [distribuidoraId],
    );
    const [[row]] = await connection.query(
      `SELECT COALESCE(MAX(CAST(SUBSTRING(numero_pedido, 3) AS UNSIGNED)), 0) AS ultimo
       FROM pedidos
       WHERE distribuidora_id = ? AND numero_pedido REGEXP '^P-[0-9]+$'`,
      [distribuidoraId],
    );
    const siguiente = Number(row?.ultimo || 0) + 1;
    return `P-${String(siguiente).padStart(6, "0")}`;
  }

  /**
   * @param {object} opts
   * @param {boolean} [opts.usarListaDelCliente] Si es true, ignora la lista enviada
   *   y aplica la lista de precios asignada al comercio (preventistas y portal B2B).
   */
  async crearPedidoTransaccional({
    distribuidoraId,
    userId = null,
    payload,
    usarListaDelCliente = false,
    pedidoMinimo = 0,
    // El pedido queda "a aprobar" aunque no supere el crédito (por ejemplo, un número
    // de WhatsApp que no es de ningún comercio cargado)
    revisionObligatoria = false,
    // Presupuesto aceptado (migración 016): producto_id → { precio, texto } que se respetan
    // en lugar del precio de lista de hoy. Solo lo usa el paso de presupuesto a pedido.
    preciosPactados = null,
  }) {
    // Pedidos tomados sin conexión: si la referencia ya llegó, se devuelve el
    // mismo pedido en lugar de cargarlo dos veces (reintentos tras cortes de señal)
    const clientRef = payload.client_ref || null;
    const usarClientRef = Boolean(clientRef) && (await tieneClientRef());
    if (usarClientRef) {
      const existente = await buscarPorClientRef(pool, distribuidoraId, clientRef);
      if (existente) return existente;
    }

    const connection = await pool.getConnection();

    try {
      await connection.beginTransaction();

      let cliente = null;
      if (payload.cliente_comercio_id) {
        const [clienteRows] = await connection.query(
          `SELECT id, nombre_fantasia, credit_limit, current_balance, is_active, lista_precio_default
           FROM clientes_comercios
           WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL
           FOR UPDATE`,
          [payload.cliente_comercio_id, distribuidoraId],
        );

        if (clienteRows.length === 0 || !clienteRows[0].is_active) {
          const err = new Error(
            "El comercio cliente no existe o está inactivo",
          );
          err.statusCode = 404;
          throw err;
        }
        cliente = clienteRows[0];
      }

      const listaAplicada =
        usarListaDelCliente && cliente?.lista_precio_default
          ? cliente.lista_precio_default
          : payload.lista_aplicada;
      const precioCol = PRECIO_COL_MAP[listaAplicada];
      if (!precioCol) throw httpError(400, "Lista de precios inválida");

      // Unificar renglones repetidos del mismo producto y bloquear filas en orden fijo
      const cantidades = new Map();
      for (const it of payload.items) {
        cantidades.set(
          it.producto_id,
          (cantidades.get(it.producto_id) || 0) + it.cantidad,
        );
      }
      const itemsOrdenados = [...cantidades.entries()]
        .map(([producto_id, cantidad]) => ({ producto_id, cantidad }))
        .sort((a, b) => a.producto_id - b.producto_id);

      let totalPedido = 0;
      const itemsProcesados = [];
      // Promociones vigentes y bonificación del comercio (migración 007; si no está, precio de lista)
      const conPromos = await promocionesService.habilitadas();
      const promos = conPromos ? await promocionesService.vigentes(distribuidoraId, connection) : [];
      const bonificacion = conPromos && cliente ? await promocionesService.bonificacion(distribuidoraId, cliente.id, connection) : 0;
      // Costo de cada renglón al vender, para la rentabilidad (migración 009)
      const conCosto = await existenTablas(["gastos"]);
      // Depósito del que sale (migración 011): valida y descuenta del stock de ese depósito
      const conDepositos = await depositosService.habilitado();
      const deposito = conDepositos ? await depositosService.resolver(connection, distribuidoraId, payload.deposito_id) : null;

      for (const item of itemsOrdenados) {
        const [prodRows] = await connection.query(
          `SELECT id, sku, nombre, marca, categoria_id, unidad_venta, stock_actual, is_active, costo_reposicion, ${precioCol} AS precio_lista
           FROM productos
           WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL
           FOR UPDATE`,
          [item.producto_id, distribuidoraId],
        );

        if (prodRows.length === 0 || !prodRows[0].is_active) {
          const err = new Error(
            `Producto ID ${item.producto_id} no disponible`,
          );
          err.statusCode = 400;
          throw err;
        }

        const prod = prodRows[0];
        if (prod.stock_actual < item.cantidad) {
          const err = new Error(
            `Stock insuficiente para "${prod.nombre}". Disponible: ${prod.stock_actual}, solicitado: ${item.cantidad}`,
          );
          err.statusCode = 409;
          throw err;
        }
        if (conDepositos) await depositosService.exigir(connection, distribuidoraId, prod, deposito, item.cantidad);

        let calculo = precioRenglon({
          producto: prod,
          cantidad: item.cantidad,
          precio: Number(prod.precio_lista),
          lista: listaAplicada,
          promos,
          bonificacion,
        });
        const pactado = preciosPactados?.get(prod.id);
        if (pactado) {
          const sub = Number((pactado.precio * item.cantidad).toFixed(2));
          calculo = { ...calculo, precio_unitario: pactado.precio, subtotal: sub, promo: { texto: pactado.texto } };
        }
        const subtotal = calculo.subtotal;
        totalPedido = Number((totalPedido + subtotal).toFixed(2));

        itemsProcesados.push({
          producto_id: prod.id,
          sku_snapshot: prod.sku,
          nombre_snapshot: prod.nombre,
          unidad_snapshot: prod.unidad_venta,
          cantidad: item.cantidad,
          precio_unitario: calculo.precio_unitario,
          subtotal,
          precio_lista: calculo.precio_lista,
          promo_texto: calculo.promo ? calculo.promo.texto.slice(0, 120) : null,
          costo_unitario: Number(prod.costo_reposicion || 0),
        });
      }

      // Evaluar límite de crédito incluyendo pedidos ya pendientes de aprobación
      let estadoPedido = "CONFIRMADO";
      if (cliente && payload.condicion_pago === "CUENTA_CORRIENTE") {
        const [pendRows] = await connection.query(
          `SELECT COALESCE(SUM(total), 0) AS total_pendiente
           FROM pedidos
           WHERE distribuidora_id = ? AND cliente_comercio_id = ? AND estado = 'PENDIENTE_APROBACION' AND deleted_at IS NULL`,
          [distribuidoraId, cliente.id],
        );
        const deudaPendienteAprobacion = Number(
          pendRows[0].total_pendiente || 0,
        );
        const saldoProyectado =
          Number(cliente.current_balance) +
          deudaPendienteAprobacion +
          totalPedido;
        const limite = Number(cliente.credit_limit || 0);

        if (limite > 0 && saldoProyectado > limite) {
          // Si es preventista o portal web, queda retenido esperando autorización de Admin
          estadoPedido = "PENDIENTE_APROBACION";
        }
      }

      if (revisionObligatoria) estadoPedido = "PENDIENTE_APROBACION";

      if (pedidoMinimo > 0 && totalPedido < pedidoMinimo) {
        throw httpError(
          400,
          `El pedido mínimo es de $${pedidoMinimo.toLocaleString("es-AR")}. Tu pedido suma $${totalPedido.toLocaleString("es-AR")}.`,
        );
      }

      const numeroPedido = await this.siguienteNumeroPedido(
        connection,
        distribuidoraId,
      );

      const [pedResult] = await connection.query(
        `INSERT INTO pedidos (
          distribuidora_id, numero_pedido, ${usarClientRef ? "client_ref, " : ""}cliente_comercio_id, preventista_id,
          origen, lista_aplicada, estado, condicion_pago,
          guest_nombre, guest_telefono, guest_direccion, notas, fecha_entrega_estimada, total${conDepositos ? ", deposito_id" : ""}
        ) VALUES (?, ?, ${usarClientRef ? "?, " : ""}?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${conDepositos ? ", ?" : ""})`,
        [
          distribuidoraId,
          numeroPedido,
          ...(usarClientRef ? [clientRef] : []),
          payload.cliente_comercio_id || null,
          userId,
          payload.origen,
          listaAplicada,
          estadoPedido,
          payload.condicion_pago,
          payload.guest_nombre || null,
          payload.guest_telefono || null,
          payload.guest_direccion || null,
          payload.notas || null,
          payload.fecha_entrega_estimada || null,
          totalPedido,
          ...(conDepositos ? [deposito ? deposito.id : null] : []),
        ],
      );

      const pedidoId = pedResult.insertId;

      for (const it of itemsProcesados) {
        await connection.query(
          `INSERT INTO pedido_items (
            pedido_id, producto_id, sku_snapshot, nombre_snapshot,
            unidad_snapshot, cantidad, precio_unitario, subtotal${conPromos ? ", precio_lista, promo_texto" : ""}${conCosto ? ", costo_unitario" : ""}
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?${conPromos ? ", ?, ?" : ""}${conCosto ? ", ?" : ""})`,
          [
            pedidoId,
            it.producto_id,
            it.sku_snapshot,
            it.nombre_snapshot,
            it.unidad_snapshot,
            it.cantidad,
            it.precio_unitario,
            it.subtotal,
            ...(conPromos ? [it.precio_lista, it.promo_texto] : []),
            ...(conCosto ? [it.costo_unitario] : []),
          ],
        );

        if (estadoPedido === "CONFIRMADO") {
          await connection.query(
            `UPDATE productos SET stock_actual = stock_actual - ? WHERE id = ? AND distribuidora_id = ?`,
            [it.cantidad, it.producto_id, distribuidoraId],
          );
          await depositosService.mover(connection, distribuidoraId, it.producto_id, deposito, -it.cantidad);
        }
      }

      if (
        cliente &&
        payload.condicion_pago === "CUENTA_CORRIENTE" &&
        estadoPedido === "CONFIRMADO"
      ) {
        const saldoAnterior = Number(cliente.current_balance);
        const saldoPosterior = Number((saldoAnterior + totalPedido).toFixed(2));

        await connection.query(
          `UPDATE clientes_comercios SET current_balance = ? WHERE id = ? AND distribuidora_id = ?`,
          [saldoPosterior, cliente.id, distribuidoraId],
        );

        await connection.query(
          `INSERT INTO cuenta_corriente_movimientos (
            distribuidora_id, cliente_comercio_id, pedido_id, registrado_por_user_id,
            tipo, monto, saldo_anterior, saldo_posterior, observaciones
          ) VALUES (?, ?, ?, ?, 'DEBITO_PEDIDO', ?, ?, ?, ?)`,
          [
            distribuidoraId,
            cliente.id,
            pedidoId,
            userId,
            totalPedido,
            saldoAnterior,
            saldoPosterior,
            `Pedido ${numeroPedido}`,
          ],
        );
      }

      await connection.commit();

      return {
        pedidoId,
        numeroPedido,
        estado: estadoPedido,
        total: totalPedido,
        listaAplicada,
        requiereAprobacionCredito: estadoPedido === "PENDIENTE_APROBACION",
      };
    } catch (error) {
      await connection.rollback();
      // Dos reintentos simultáneos con la misma referencia: gana el primero
      if (usarClientRef && error.code === "ER_DUP_ENTRY") {
        const existente = await buscarPorClientRef(pool, distribuidoraId, clientRef);
        if (existente) return existente;
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  async listarPedidos(
    distribuidoraId,
    { estado = "", zona = "", fecha = "", q = "", desde = "", hasta = "", ...resto } = {},
  ) {
    const desde_ = fechaValida(desde) || fechaValida(fecha);
    const hasta_ = fechaValida(hasta) || fechaValida(fecha);

    let where = ` WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL`;
    const params = [distribuidoraId];

    if (estado) {
      where += ` AND p.estado = ?`;
      params.push(estado);
    }
    if (zona) {
      where += ` AND c.zona_reparto = ?`;
      params.push(zona);
    }
    // Rangos sobre created_at (no DATE(created_at)) para poder usar el índice
    if (desde_) {
      where += ` AND p.created_at >= ${deAR("?")}`;
      params.push(`${desde_} 00:00:00`);
    }
    if (hasta_) {
      where += ` AND p.created_at < ${deAR("DATE_ADD(?, INTERVAL 1 DAY)")}`;
      params.push(`${hasta_} 00:00:00`);
    }
    const texto = String(q || "").trim().slice(0, 80);
    if (texto) {
      const like = patronLike(texto);
      where += ` AND (p.numero_pedido LIKE ? OR c.nombre_fantasia LIKE ? OR c.razon_social LIKE ? OR p.guest_nombre LIKE ?)`;
      params.push(like, like, like, like);
    }

    const desdeTablas = `
      FROM pedidos p
      LEFT JOIN clientes_comercios c ON p.cliente_comercio_id = c.id
      LEFT JOIN users u ON p.preventista_id = u.id`;
    const columnas = `
      SELECT p.id, p.numero_pedido, p.cliente_comercio_id,
             COALESCE(c.nombre_fantasia, p.guest_nombre) AS cliente_nombre,
             COALESCE(c.direccion, p.guest_direccion) AS cliente_direccion,
             c.zona_reparto, c.credit_limit AS cliente_limite_credito,
             c.current_balance AS cliente_saldo_actual,
             u.full_name AS preventista_nombre,
             p.origen, p.lista_aplicada, p.estado, p.condicion_pago,
             p.total, p.notas, p.camion_asignado, p.created_at`;

    const pag = leerPaginacion(resto);
    if (!pag) {
      // Comportamiento anterior: los últimos 200, como array
      const [rows] = await pool.query(
        `${columnas} ${desdeTablas} ${where} ORDER BY p.created_at DESC, p.id DESC LIMIT 200`,
        params,
      );
      return rows;
    }

    const [[resumen]] = await pool.query(
      `SELECT COUNT(*) AS total,
              COUNT(DISTINCT COALESCE(CONCAT('c', p.cliente_comercio_id), CONCAT('g', p.guest_nombre))) AS comercios,
              COALESCE(SUM(CASE WHEN p.estado <> 'CANCELADO' THEN p.total ELSE 0 END), 0) AS importe_vigente
       ${desdeTablas} ${where}`,
      params,
    );
    const [rows] = await pool.query(
      `${columnas} ${desdeTablas} ${where} ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`,
      [...params, pag.porPagina, pag.offset],
    );
    return respuestaPaginada(rows, resumen?.total, pag, {
      resumen: {
        comercios: Number(resumen?.comercios || 0),
        importe_vigente: Number(resumen?.importe_vigente || 0),
      },
    });
  }

  async obtenerDetallePedido(distribuidoraId, pedidoId) {
    const [pedRows] = await pool.query(
      `SELECT p.*, COALESCE(c.nombre_fantasia, p.guest_nombre) AS cliente_nombre,
              COALESCE(c.direccion, p.guest_direccion) AS cliente_direccion,
              COALESCE(c.telefono, p.guest_telefono) AS cliente_telefono,
              c.zona_reparto, u.full_name AS preventista_nombre
       FROM pedidos p
       LEFT JOIN clientes_comercios c ON p.cliente_comercio_id = c.id
       LEFT JOIN users u ON p.preventista_id = u.id
       WHERE p.id = ? AND p.distribuidora_id = ? AND p.deleted_at IS NULL
       LIMIT 1`,
      [pedidoId, distribuidoraId],
    );

    if (pedRows.length === 0) {
      const err = new Error("Pedido no encontrado");
      err.statusCode = 404;
      throw err;
    }

    const conPromos = await promocionesService.habilitadas();
    const [items] = await pool.query(
      `SELECT id, producto_id, sku_snapshot, nombre_snapshot, unidad_snapshot,
              cantidad, precio_unitario, subtotal${conPromos ? ", precio_lista, promo_texto" : ""}
       FROM pedido_items
       WHERE pedido_id = ?`,
      [pedidoId],
    );

    return { ...pedRows[0], items };
  }

  async cambiarEstadoPedido(
    distribuidoraId,
    userId,
    userRole,
    pedidoId,
    nuevoEstado,
    // Permisos finos del usuario (aprobar y anular). Sin ellos, los de fábrica del rol.
    permisos = null,
  ) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [pedRows] = await connection.query(
        `SELECT * FROM pedidos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`,
        [pedidoId, distribuidoraId],
      );

      if (pedRows.length === 0) {
        const err = new Error("Pedido no encontrado");
        err.statusCode = 404;
        throw err;
      }

      const pedido = pedRows[0];
      if (pedido.estado === nuevoEstado) {
        await connection.commit();
        return { id: pedidoId, estado: nuevoEstado };
      }

      const permitidos = TRANSICIONES_PEDIDO[pedido.estado] || [];
      if (!permitidos.includes(nuevoEstado)) {
        if (
          pedido.estado === "PENDIENTE_APROBACION" &&
          ["DESPACHADO", "ENTREGADO", "EN_PREPARACION"].includes(nuevoEstado)
        ) {
          throw httpError(
            403,
            "Este pedido excede el límite de crédito y debe ser APROBADO por Administración antes de prepararlo o despacharlo",
          );
        }
        throw httpError(
          400,
          `No se puede pasar un pedido de ${pedido.estado} a ${nuevoEstado}`,
        );
      }

      const esAdmin = ["ADMIN", "SUPERADMIN"].includes(userRole);

      // El repartidor solo confirma entregas
      if (userRole === "REPARTIDOR" && nuevoEstado !== "ENTREGADO") {
        throw httpError(403, "El reparto solo puede marcar pedidos como entregados");
      }

      // Anular: Administración siempre; el resto según su permiso (depósito lo trae de fábrica)
      const puedeAnular = esAdmin || (permisos ? Boolean(permisos.anular_pedidos) : userRole === "DEPOSITO");
      if (nuevoEstado === "CANCELADO" && !puedeAnular) {
        throw httpError(403, "No tenés permiso para anular pedidos. Pedíselo a Administración.");
      }

      // Aprobar un pedido retenido por límite de crédito: Administración o quien tenga el permiso
      const puedeAprobar = esAdmin || Boolean(permisos?.aprobar_pedidos);
      if (
        pedido.estado === "PENDIENTE_APROBACION" &&
        nuevoEstado === "CONFIRMADO" &&
        !puedeAprobar
      ) {
        throw httpError(
          403,
          "Solo un Administrador puede autorizar pedidos que superan el límite de crédito",
        );
      }

      // Reprogramar un pedido que volvió sin entregar: depósito o Administración
      if (
        pedido.estado === "DESPACHADO" &&
        nuevoEstado === "CONFIRMADO" &&
        !["ADMIN", "SUPERADMIN", "DEPOSITO"].includes(userRole)
      ) {
        throw httpError(403, "Solo Depósito o Administración pueden reprogramar un pedido");
      }

      // Cancelar un pedido que ya salió del depósito revierte stock y deuda: solo Administración
      if (
        nuevoEstado === "CANCELADO" &&
        pedido.estado === "DESPACHADO" &&
        !esAdmin
      ) {
        throw httpError(
          403,
          "Solo un Administrador puede cancelar un pedido ya despachado",
        );
      }

      const [items] = await connection.query(
        `SELECT producto_id, cantidad, nombre_snapshot FROM pedido_items WHERE pedido_id = ? ORDER BY producto_id ASC`,
        [pedidoId],
      );

      // Caso 1: Aprobar pedido retenido -> Descuenta stock e impacta deuda en CC
      if (
        pedido.estado === "PENDIENTE_APROBACION" &&
        nuevoEstado === "CONFIRMADO"
      ) {
        const depositoPedido = await depositosService.resolver(connection, distribuidoraId, pedido.deposito_id);
        for (const it of items) {
          const [prodRows] = await connection.query(
            `SELECT stock_actual FROM productos WHERE id = ? AND distribuidora_id = ? FOR UPDATE`,
            [it.producto_id, distribuidoraId],
          );
          if (prodRows.length === 0 || prodRows[0].stock_actual < it.cantidad) {
            const err = new Error(
              `Stock insuficiente para aprobar "${it.nombre_snapshot}"`,
            );
            err.statusCode = 409;
            throw err;
          }
          if (await depositosService.habilitado()) {
            await depositosService.exigir(
              connection,
              distribuidoraId,
              { id: it.producto_id, nombre: it.nombre_snapshot, stock_actual: prodRows[0].stock_actual },
              depositoPedido,
              it.cantidad,
            );
          }
          await connection.query(
            `UPDATE productos SET stock_actual = stock_actual - ? WHERE id = ? AND distribuidora_id = ?`,
            [it.cantidad, it.producto_id, distribuidoraId],
          );
          await depositosService.mover(connection, distribuidoraId, it.producto_id, depositoPedido, -it.cantidad);
        }

        if (
          pedido.cliente_comercio_id &&
          pedido.condicion_pago === "CUENTA_CORRIENTE"
        ) {
          const [cliRows] = await connection.query(
            `SELECT current_balance FROM clientes_comercios WHERE id = ? AND distribuidora_id = ? FOR UPDATE`,
            [pedido.cliente_comercio_id, distribuidoraId],
          );
          const saldoAnterior = Number(cliRows[0].current_balance);
          const saldoPosterior = Number(
            (saldoAnterior + Number(pedido.total)).toFixed(2),
          );

          await connection.query(
            `UPDATE clientes_comercios SET current_balance = ? WHERE id = ? AND distribuidora_id = ?`,
            [saldoPosterior, pedido.cliente_comercio_id, distribuidoraId],
          );

          await connection.query(
            `INSERT INTO cuenta_corriente_movimientos (
              distribuidora_id, cliente_comercio_id, pedido_id, registrado_por_user_id,
              tipo, monto, saldo_anterior, saldo_posterior, observaciones
            ) VALUES (?, ?, ?, ?, 'DEBITO_PEDIDO', ?, ?, ?, ?)`,
            [
              distribuidoraId,
              pedido.cliente_comercio_id,
              pedidoId,
              userId,
              pedido.total,
              saldoAnterior,
              saldoPosterior,
              `Aprobación crédito Pedido ${pedido.numero_pedido}`,
            ],
          );
        }
      }

      // Caso 2: Cancelar pedido confirmado -> Repone stock y revierte deuda en CC
      if (
        nuevoEstado === "CANCELADO" &&
        pedido.estado !== "PENDIENTE_APROBACION"
      ) {
        const depositoPedido = await depositosService.resolver(connection, distribuidoraId, pedido.deposito_id);
        for (const it of items) {
          await connection.query(
            `UPDATE productos SET stock_actual = stock_actual + ? WHERE id = ? AND distribuidora_id = ?`,
            [it.cantidad, it.producto_id, distribuidoraId],
          );
          // Vuelve al depósito del que salió
          await depositosService.mover(connection, distribuidoraId, it.producto_id, depositoPedido, it.cantidad);
        }

        const montoARevertir =
          pedido.cliente_comercio_id &&
          pedido.condicion_pago === "CUENTA_CORRIENTE"
            ? Math.min(
                Number(pedido.total),
                await netoDebitadoPedido(connection, distribuidoraId, pedidoId),
              )
            : 0;

        if (montoARevertir > 0) {
          const [cliRows] = await connection.query(
            `SELECT current_balance FROM clientes_comercios WHERE id = ? AND distribuidora_id = ? FOR UPDATE`,
            [pedido.cliente_comercio_id, distribuidoraId],
          );
          const saldoAnterior = Number(cliRows[0].current_balance);
          const saldoPosterior = Number(
            (saldoAnterior - montoARevertir).toFixed(2),
          );

          await connection.query(
            `UPDATE clientes_comercios SET current_balance = ? WHERE id = ? AND distribuidora_id = ?`,
            [saldoPosterior, pedido.cliente_comercio_id, distribuidoraId],
          );

          await connection.query(
            `INSERT INTO cuenta_corriente_movimientos (
              distribuidora_id, cliente_comercio_id, pedido_id, registrado_por_user_id,
              tipo, monto, saldo_anterior, saldo_posterior, observaciones
            ) VALUES (?, ?, ?, ?, 'NOTA_CREDITO_DEVOLUCION', ?, ?, ?, ?)`,
            [
              distribuidoraId,
              pedido.cliente_comercio_id,
              pedidoId,
              userId,
              montoARevertir,
              saldoAnterior,
              saldoPosterior,
              `Cancelación Pedido ${pedido.numero_pedido}`,
            ],
          );
        }
      }

      await connection.query(
        `UPDATE pedidos SET estado = ? WHERE id = ? AND distribuidora_id = ?`,
        [nuevoEstado, pedidoId, distribuidoraId],
      );

      // Al entregar, el comercio queda debiendo los envases retornables (migración 008)
      if (nuevoEstado === "ENTREGADO" && (await depositoService.habilitado())) {
        await depositoService.registrarEntregaPedido(connection, {
          distribuidoraId,
          pedidoId,
          clienteId: pedido.cliente_comercio_id,
          userId,
        });
      }

      await connection.commit();
      return {
        id: pedidoId,
        numero_pedido: pedido.numero_pedido,
        estado_anterior: pedido.estado,
        estado: nuevoEstado,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async generarHojaCargaCamion(
    distribuidoraId,
    { zona = "", fecha = "", deposito = "" } = {},
  ) {
    let whereExtra = "";
    const params = [distribuidoraId];
    // Por depósito (migración 011): "principal" o el id de otro depósito
    if (deposito && (await depositosService.habilitado())) {
      if (deposito === "principal") whereExtra += ` AND (p.deposito_id IS NULL OR p.deposito_id IN (SELECT d.id FROM depositos d WHERE d.es_principal = 1 AND d.distribuidora_id = p.distribuidora_id))`;
      else {
        whereExtra += ` AND p.deposito_id = ?`;
        params.push(Number(deposito) || 0);
      }
    }

    if (zona) {
      whereExtra += ` AND c.zona_reparto = ?`;
      params.push(zona);
    }
    if (fecha) {
      whereExtra += ` AND DATE(${enAR("p.created_at")}) = ?`;
      params.push(fecha);
    }

    const [consolidado] = await pool.query(
      `SELECT pi.producto_id, pi.sku_snapshot AS sku, pi.nombre_snapshot AS nombre,
              pi.unidad_snapshot AS unidad_venta, SUM(pi.cantidad) AS total_bultos,
              COUNT(DISTINCT p.id) AS cantidad_pedidos
       FROM pedido_items pi
       INNER JOIN pedidos p ON pi.pedido_id = p.id
       LEFT JOIN clientes_comercios c ON p.cliente_comercio_id = c.id
       WHERE p.distribuidora_id = ?
         AND p.estado IN ('CONFIRMADO', 'EN_PREPARACION')
         AND p.deleted_at IS NULL
         ${whereExtra}
       GROUP BY pi.producto_id, pi.sku_snapshot, pi.nombre_snapshot, pi.unidad_snapshot
       ORDER BY pi.nombre_snapshot ASC`,
      params,
    );

    const [remitos] = await pool.query(
      `SELECT p.id, p.numero_pedido,
              COALESCE(c.nombre_fantasia, p.guest_nombre) AS comercio,
              COALESCE(c.direccion, p.guest_direccion) AS direccion,
              c.zona_reparto, p.condicion_pago, p.total
       FROM pedidos p
       LEFT JOIN clientes_comercios c ON p.cliente_comercio_id = c.id
       WHERE p.distribuidora_id = ?
         AND p.estado IN ('CONFIRMADO', 'EN_PREPARACION')
         AND p.deleted_at IS NULL
         ${whereExtra}
       ORDER BY c.zona_reparto ASC, comercio ASC`,
      params,
    );

    const totalCargaMonto = remitos.reduce(
      (acc, r) => acc + Number(r.total),
      0,
    );

    return {
      fecha_emision: new Date().toISOString(),
      filtros: { zona: zona || "TODAS", fecha: fecha || "TODOS_PENDIENTES" },
      resumen: {
        total_remitos: remitos.length,
        total_skus: consolidado.length,
        total_bultos_fisicos: consolidado.reduce(
          (acc, i) => acc + Number(i.total_bultos),
          0,
        ),
        monto_total_reparto: Number(totalCargaMonto.toFixed(2)),
      },
      consolidado_deposito: consolidado,
      remitos_reparto: remitos,
    };
  }
}

module.exports = new PedidoService();
module.exports.TRANSICIONES_PEDIDO = TRANSICIONES_PEDIDO;
