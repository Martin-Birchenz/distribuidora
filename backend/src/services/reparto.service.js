const { z } = require("zod");
const { hoyAR, enAR } = require("../utils/fechas");
const pool = require("../config/db");
const ruta = require("../utils/ruta");
const { existenTablas } = require("../utils/esquema");
const chequesModulo = require("./cheques.service");

const registrarCobroSchema = z.object({
  cliente_comercio_id: z.coerce.number().int().positive(),
  pedido_id: z.coerce.number().int().positive().optional().nullable(),
  monto: z.coerce.number().positive("El monto cobrado debe ser mayor a 0"),
  metodo_pago: z
    .enum(["EFECTIVO", "TRANSFERENCIA", "CHEQUE"])
    .default("EFECTIVO"),
  notas: z.string().trim().max(150).optional().nullable(),
  cheques: z.array(z.record(z.string(), z.any())).max(20).optional(),
});

const asignarCamionSchema = z.object({
  pedido_ids: z.array(z.coerce.number().int().positive()).min(1).max(500),
  camion_asignado: z.string().trim().min(2, "Indicá el camión o chofer").max(80),
});

const cerrarRendicionSchema = z.object({
  camion_asignado: z.string().min(1),
  fecha_reparto: z.string().optional(),
  efectivo_rendido: z.coerce.number().min(0),
  transferencia_rendida: z.coerce.number().min(0),
  cheques_rendidos: z.coerce.number().min(0),
  observaciones: z.string().max(255).optional().nullable(),
});

class RepartoService {
  /** ¿Está la migración 012 (orden de reparto)? */
  conOrden() {
    return existenTablas(["reparto_base"]);
  }

  async base(distribuidoraId) {
    if (!(await this.conOrden())) return null;
    const [[b]] = await pool.query(`SELECT lat, lng FROM reparto_base WHERE distribuidora_id = ?`, [distribuidoraId]);
    return b ? { lat: Number(b.lat), lng: Number(b.lng) } : null;
  }

  async obtenerHojaDeRuta(distribuidoraId, fecha = null) {
    const filtroFecha = fecha ? `AND DATE(${enAR("p.created_at")}) = ?` : "";
    const params = fecha ? [distribuidoraId, fecha] : [distribuidoraId];
    const conOrden = await this.conOrden();

    const [rows] = await pool.query(
      `SELECT p.id AS pedido_id,
              p.numero_pedido,
              p.estado,
              p.condicion_pago,
              p.total,
              p.notas,
              p.camion_asignado,
              p.created_at,
              p.cliente_comercio_id,
              COALESCE(c.nombre_fantasia, p.guest_nombre, 'Cliente Mostrador') AS comercio_nombre,
              COALESCE(c.direccion, p.guest_direccion, 'Sin dirección') AS direccion,
              COALESCE(c.telefono, p.guest_telefono, '') AS telefono,
              COALESCE(NULLIF(TRIM(c.zona_reparto), ''), 'General') AS zona_reparto,
              COALESCE(c.current_balance, 0) AS saldo_cuenta_corriente
              ${conOrden ? ", c.lat, c.lng, c.orden_ruta, p.orden_reparto" : ""}
       FROM pedidos p
       LEFT JOIN clientes_comercios c ON p.cliente_comercio_id = c.id
       WHERE p.distribuidora_id = ?
         AND p.deleted_at IS NULL
         AND p.estado IN ('CONFIRMADO', 'EN_PREPARACION', 'DESPACHADO')
         ${filtroFecha}
       ORDER BY p.id DESC`,
      params,
    );

    const zonasMap = new Map();

    for (const row of rows) {
      const camionLabel = row.camion_asignado
        ? ` [${row.camion_asignado}]`
        : "";
      const claveGrupo = `${row.zona_reparto || "General"}${camionLabel}`;

      if (!zonasMap.has(claveGrupo)) {
        zonasMap.set(claveGrupo, {
          zona: claveGrupo,
          zona_base: row.zona_reparto || "General",
          camion_asignado: row.camion_asignado || "Sin camión asignado",
          cantidad_paradas: 0,
          total_reparto_zona: 0,
          paradas: [],
        });
      }

      const parada = {
        ...row,
        total: Number(row.total || 0),
        saldo_cuenta_corriente: Number(row.saldo_cuenta_corriente || 0),
      };

      const grupo = zonasMap.get(claveGrupo);
      grupo.cantidad_paradas += 1;
      grupo.total_reparto_zona += parada.total;
      grupo.paradas.push(parada);
    }

    const grupos = Array.from(zonasMap.values()).sort((a, b) => a.zona.localeCompare(b.zona));
    if (conOrden) {
      // Orden de las paradas: el elegido para el pedido, si no el recorrido habitual del comercio
      const base = await this.base(distribuidoraId);
      const clave = (p) => [p.orden_reparto ?? 1e9, p.orden_ruta ?? 1e9, p.pedido_id];
      for (const g of grupos) {
        g.paradas.sort((a, b) => {
          const x = clave(a);
          const y = clave(b);
          return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
        });
        for (const p of g.paradas) {
          p.lat = p.lat != null ? Number(p.lat) : null;
          p.lng = p.lng != null ? Number(p.lng) : null;
        }
        const conUbicacion = g.paradas.filter((p) => p.lat != null && p.lng != null);
        g.con_ubicacion = conUbicacion.length;
        g.km_aprox = conUbicacion.length ? Math.round(ruta.largo(base, conUbicacion) * 10) / 10 : null;
        g.mapa = ruta.enlaceMaps(base, conUbicacion);
      }
    }
    return grupos;
  }

  /**
   * Ordena las paradas de un camión. "auto": por cercanía con las ubicaciones guardadas
   * (las que no tienen ubicación quedan al final, en su recorrido habitual). "manual": en
   * el orden recibido. Con `recordar`, queda como recorrido habitual de esos comercios.
   */
  async ordenarParadas(distribuidoraId, body) {
    const { pedido_ids, modo, recordar } = z
      .object({
        pedido_ids: z.array(z.coerce.number().int().positive()).min(1).max(300),
        modo: z.enum(["auto", "manual"]).default("auto"),
        recordar: z.boolean().default(false),
      })
      .parse(body);
    if (!(await this.conOrden())) {
      const e = new Error("Para ordenar el reparto hay que aplicar la migración 012");
      e.statusCode = 503;
      e.codigo = "FALTA_MIGRACION";
      throw e;
    }
    const [rows] = await pool.query(
      `SELECT p.id, p.cliente_comercio_id, c.lat, c.lng, c.orden_ruta
       FROM pedidos p LEFT JOIN clientes_comercios c ON c.id = p.cliente_comercio_id
       WHERE p.distribuidora_id = ? AND p.id IN (?) AND p.deleted_at IS NULL`,
      [distribuidoraId, pedido_ids],
    );
    if (rows.length !== new Set(pedido_ids).size) {
      const e = new Error("Algún pedido no existe");
      e.statusCode = 404;
      throw e;
    }
    let orden;
    if (modo === "manual") {
      orden = pedido_ids.map((id) => rows.find((r) => r.id === id));
    } else {
      const base = await this.base(distribuidoraId);
      const con = rows.filter((r) => r.lat != null && r.lng != null).map((r) => ({ ...r, lat: Number(r.lat), lng: Number(r.lng) }));
      const sin = rows
        .filter((r) => r.lat == null || r.lng == null)
        .sort((a, b) => (a.orden_ruta ?? 1e9) - (b.orden_ruta ?? 1e9) || pedido_ids.indexOf(a.id) - pedido_ids.indexOf(b.id));
      orden = [...ruta.ordenar(base, con), ...sin];
    }
    for (let i = 0; i < orden.length; i++) {
      await pool.query(`UPDATE pedidos SET orden_reparto = ? WHERE id = ? AND distribuidora_id = ?`, [i + 1, orden[i].id, distribuidoraId]);
      if (recordar && orden[i].cliente_comercio_id) {
        await pool.query(`UPDATE clientes_comercios SET orden_ruta = ? WHERE id = ? AND distribuidora_id = ?`, [(i + 1) * 10, orden[i].cliente_comercio_id, distribuidoraId]);
      }
    }
    const conCoord = orden.filter((r) => r.lat != null && r.lng != null).map((r) => ({ lat: Number(r.lat), lng: Number(r.lng) }));
    return {
      orden: orden.map((r) => r.id),
      sin_ubicacion: orden.filter((r) => r.lat == null || r.lng == null).length,
      km_aprox: conCoord.length ? Math.round(ruta.largo(await this.base(distribuidoraId), conCoord) * 10) / 10 : null,
    };
  }

  /** Guarda la ubicación de un comercio (la toma el celular parado en el lugar). */
  async guardarUbicacion(distribuidoraId, clienteId, body) {
    const { lat, lng } = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).parse(body);
    if (!(await this.conOrden())) {
      const e = new Error("Para guardar ubicaciones hay que aplicar la migración 012");
      e.statusCode = 503;
      e.codigo = "FALTA_MIGRACION";
      throw e;
    }
    const [res] = await pool.query(`UPDATE clientes_comercios SET lat = ?, lng = ? WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [
      lat,
      lng,
      clienteId,
      distribuidoraId,
    ]);
    if (!res.affectedRows) {
      const e = new Error("Comercio no encontrado");
      e.statusCode = 404;
      throw e;
    }
    return { id: clienteId, lat, lng };
  }

  async guardarBase(distribuidoraId, body) {
    const { lat, lng } = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).parse(body);
    await pool.query(
      `INSERT INTO reparto_base (distribuidora_id, lat, lng) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE lat = VALUES(lat), lng = VALUES(lng)`,
      [distribuidoraId, lat, lng],
    );
    return { lat, lng };
  }

  async asignarCamionLote(distribuidoraId, payload) {
    const data = asignarCamionSchema.parse(payload);
    const [res] = await pool.query(
      `UPDATE pedidos
       SET camion_asignado = ?
       WHERE distribuidora_id = ? AND id IN (?) AND deleted_at IS NULL
         AND estado NOT IN ('ENTREGADO', 'CANCELADO')`,
      [data.camion_asignado, distribuidoraId, data.pedido_ids],
    );
    return {
      actualizados: res.affectedRows,
      camion_asignado: data.camion_asignado,
    };
  }

  async registrarCobroEnCalle(distribuidoraId, usuarioId, payload) {
    const data = registrarCobroSchema.parse(payload);
    const cheques = data.cheques?.length ? data.cheques : null;
    if (cheques) {
      if (data.metodo_pago !== "CHEQUE") {
        const err = new Error("Los datos de cheques van solo con el medio de pago Cheque");
        err.statusCode = 400;
        throw err;
      }
      await chequesModulo.exigirTabla();
      chequesModulo.controlarSuma(cheques, data.monto);
    }
    const connection = await pool.getConnection();

    try {
      await connection.beginTransaction();

      const [cliRows] = await connection.query(
        `SELECT id, nombre_fantasia, current_balance
         FROM clientes_comercios
         WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL
         FOR UPDATE`,
        [data.cliente_comercio_id, distribuidoraId],
      );

      if (cliRows.length === 0) {
        const err = new Error("Comercio cliente no encontrado");
        err.statusCode = 404;
        throw err;
      }

      const comercio = cliRows[0];

      if (data.pedido_id) {
        const [pedRows] = await connection.query(
          `SELECT id, condicion_pago, cliente_comercio_id FROM pedidos
           WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL LIMIT 1`,
          [data.pedido_id, distribuidoraId],
        );
        const ped = pedRows[0];
        if (!ped || ped.cliente_comercio_id !== comercio.id) {
          const err = new Error("El pedido no corresponde a este comercio");
          err.statusCode = 400;
          throw err;
        }
        if (ped.condicion_pago !== "CUENTA_CORRIENTE") {
          const err = new Error(
            "Este pedido es de contado: el cobro se rinde en el cierre de caja del camión, no en la cuenta corriente.",
          );
          err.statusCode = 400;
          throw err;
        }
      }

      const saldoAnterior = Number(comercio.current_balance);
      const nuevoSaldo = Number((saldoAnterior - data.monto).toFixed(2));

      await connection.query(
        `UPDATE clientes_comercios SET current_balance = ? WHERE id = ? AND distribuidora_id = ?`,
        [nuevoSaldo, comercio.id, distribuidoraId],
      );

      const [movRes] = await connection.query(
        `INSERT INTO cuenta_corriente_movimientos (
          distribuidora_id, cliente_comercio_id, pedido_id, registrado_por_user_id,
          tipo, metodo_pago, monto, saldo_anterior, saldo_posterior, observaciones
        ) VALUES (?, ?, ?, ?, 'CREDITO_PAGO', ?, ?, ?, ?, ?)`,
        [
          distribuidoraId,
          comercio.id,
          data.pedido_id || null,
          usuarioId,
          data.metodo_pago,
          data.monto,
          saldoAnterior,
          nuevoSaldo,
          `Cobro en calle (${data.metodo_pago})${data.notas ? ` - ${data.notas}` : ""}`,
        ],
      );

      let chequeIds;
      if (cheques) {
        chequeIds = await chequesModulo.guardarCheques(connection, {
          distribuidoraId,
          clienteId: comercio.id,
          movimientoId: movRes.insertId,
          userId: usuarioId,
          cheques,
        });
      }

      await connection.commit();

      return {
        recibo_id: movRes.insertId,
        cheques: chequeIds,
        comercio_id: comercio.id,
        comercio_nombre: comercio.nombre_fantasia,
        monto_cobrado: data.monto,
        saldo_anterior: saldoAnterior,
        nuevo_saldo: nuevoSaldo,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async cerrarRendicionReparto(distribuidoraId, usuarioId, payload) {
    const data = cerrarRendicionSchema.parse(payload);
    const fecha = data.fecha_reparto || hoyAR();

    // Calcular total esperado de pedidos entregados contra entrega o cobrados hoy para ese camión
    const [[esperadoRow]] = await pool.query(
      `SELECT COALESCE(SUM(total), 0) AS total_contado
       FROM pedidos
       WHERE distribuidora_id = ?
         AND deleted_at IS NULL
         AND estado = 'ENTREGADO'
         AND condicion_pago IN ('CONTADO_ENTREGA', 'TRANSFERENCIA')
         AND COALESCE(camion_asignado, 'Sin camión asignado') = ?
         AND DATE(${enAR("updated_at")}) = ?`,
      [distribuidoraId, data.camion_asignado, fecha],
    );

    // Cobros de cuenta corriente hechos en la calle sobre pedidos de ese camión
    const [[cobrosRow]] = await pool.query(
      `SELECT COALESCE(SUM(m.monto), 0) AS total_cobros
       FROM cuenta_corriente_movimientos m
       INNER JOIN pedidos p ON p.id = m.pedido_id AND p.distribuidora_id = m.distribuidora_id
       WHERE m.distribuidora_id = ?
         AND m.tipo = 'CREDITO_PAGO'
         AND m.observaciones LIKE 'Cobro en calle%'
         AND COALESCE(p.camion_asignado, 'Sin camión asignado') = ?
         AND DATE(${enAR("m.created_at")}) = ?`,
      [distribuidoraId, data.camion_asignado, fecha],
    );

    const totalContado = Number(esperadoRow.total_contado || 0);
    const totalCobrosCC = Number(cobrosRow.total_cobros || 0);
    const totalEsperado = Number((totalContado + totalCobrosCC).toFixed(2));
    const totalRendido =
      data.efectivo_rendido +
      data.transferencia_rendida +
      data.cheques_rendidos;
    const diferenciaCaja = Number((totalRendido - totalEsperado).toFixed(2));

    const [insertRes] = await pool.query(
      `INSERT INTO reparto_rendiciones
       (distribuidora_id, usuario_id, camion_asignado, fecha_reparto, total_esperado,
        efectivo_rendido, transferencia_rendida, cheques_rendidos, diferencia_caja, observaciones)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        distribuidoraId,
        usuarioId,
        data.camion_asignado,
        fecha,
        totalEsperado,
        data.efectivo_rendido,
        data.transferencia_rendida,
        data.cheques_rendidos,
        diferenciaCaja,
        data.observaciones || null,
      ],
    );

    return {
      rendicion_id: insertRes.insertId,
      camion_asignado: data.camion_asignado,
      fecha_reparto: fecha,
      total_esperado: totalEsperado,
      detalle_esperado: { pedidos_contado: totalContado, cobros_cuenta_corriente: totalCobrosCC },
      total_rendido: totalRendido,
      diferencia_caja: diferenciaCaja,
    };
  }
}

module.exports = new RepartoService();
