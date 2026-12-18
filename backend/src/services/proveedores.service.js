const { z } = require("zod");
const pool = require("../config/db");
const { leerPlanilla } = require("../utils/planilla");
const { pickCol, parseNumeroFlexible } = require("../schemas/catalogo.schema");
const { patronLike } = require("../utils/paginacion");
const { existeColumna } = require("../utils/esquema");
const precios = require("./precios.service");

/**
 * Proveedores: ficha, lista de precios del proveedor (importada de Excel), vínculo con
 * los artículos propios, actualización de costos (y precios manteniendo el margen),
 * cuenta corriente con el proveedor y vencimientos.
 */

function httpError(status, message, extra = {}) {
  const e = new Error(message);
  e.statusCode = status;
  Object.assign(e, extra);
  return e;
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

const proveedorSchema = z.object({
  razon_social: z.string().trim().min(2, "Indicá la razón social").max(180),
  nombre_fantasia: z.string().trim().max(180).optional().nullable(),
  cuit: z.string().trim().max(20).optional().nullable(),
  condicion_iva: z.string().trim().max(40).optional().nullable(),
  telefono: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email("Email inválido").max(120).optional().nullable().or(z.literal("")),
  direccion: z.string().trim().max(255).optional().nullable(),
  contacto: z.string().trim().max(120).optional().nullable(),
  plazo_pago_dias: z.coerce.number().int().min(0).max(365).optional(),
  demora_entrega_dias: z.coerce.number().int().min(0).max(120).optional(),
  notas: z.string().trim().max(500).optional().nullable(),
  is_active: z.boolean().optional(),
  // Días en que pasa (migración 014): "1,4" = lunes y jueves
  dias_visita: z
    .string()
    .trim()
    .regex(/^([1-7](,[1-7])*)?$/, "Días de visita inválidos")
    .optional()
    .nullable(),
});

const pagoSchema = z.object({
  monto: z.coerce.number().positive("El monto tiene que ser mayor a 0").max(999999999),
  metodo_pago: z.enum(["EFECTIVO", "TRANSFERENCIA", "CHEQUE", "OTRO"]).default("TRANSFERENCIA"),
  referencia: z.string().trim().max(80).optional().nullable(),
  observaciones: z.string().trim().max(255).optional().nullable(),
});

const CAMPOS_EDITABLES = Object.keys(proveedorSchema.shape).filter((c) => c !== "dias_visita");

/** Ordena y limpia los días ("4,1,1" → "1,4"); vacío → null. */
const normalizarDias = (v) => {
  if (!v) return null;
  const dias = [...new Set(String(v).split(",").map(Number))].filter((n) => n >= 1 && n <= 7).sort();
  return dias.length ? dias.join(",") : null;
};

// Columnas que se reconocen en la lista del proveedor
const ALIAS = {
  codigo: ["codigo", "código", "cod", "cod.", "sku", "articulo", "artículo", "art", "cod articulo", "codigo articulo", "id"],
  descripcion: ["descripcion", "descripción", "detalle", "producto", "nombre", "articulo descripcion", "desc"],
  costo: ["precio", "costo", "precio lista", "p lista", "precio unitario", "importe", "neto", "precio neto", "precio costo", "valor"],
  marca: ["marca", "fabricante"],
  presentacion: ["presentacion", "presentación", "unidad", "envase", "contenido", "pack"],
};

async function siguienteMovimiento(conn, distribuidoraId, proveedorId) {
  const [[p]] = await conn.query(
    `SELECT id, saldo FROM proveedores WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`,
    [proveedorId, distribuidoraId],
  );
  if (!p) throw httpError(404, "Proveedor no encontrado");
  return Number(p.saldo);
}

/** Registra un movimiento en la cuenta del proveedor (dentro de una transacción). */
async function moverCuenta(conn, { distribuidoraId, proveedorId, tipo, monto, compraId = null, metodo = null, referencia = null, observaciones = null, userId = null }) {
  const anterior = await siguienteMovimiento(conn, distribuidoraId, proveedorId);
  // COMPRA y AJUSTE positivo suben la deuda; PAGO y NOTA_CREDITO la bajan
  const signo = tipo === "COMPRA" || (tipo === "AJUSTE" && monto > 0) ? 1 : -1;
  const importe = Math.abs(r2(monto));
  const posterior = r2(anterior + signo * importe);
  await conn.query(`UPDATE proveedores SET saldo = ? WHERE id = ? AND distribuidora_id = ?`, [posterior, proveedorId, distribuidoraId]);
  const [res] = await conn.query(
    `INSERT INTO proveedor_movimientos
       (distribuidora_id, proveedor_id, tipo, compra_id, monto, saldo_anterior, saldo_posterior, metodo_pago, referencia, observaciones, registrado_por)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [distribuidoraId, proveedorId, tipo, compraId, importe, anterior, posterior, metodo, referencia, observaciones, userId],
  );
  return { id: res.insertId, saldo_anterior: anterior, saldo_posterior: posterior };
}

/** Palabras significativas de un nombre, para comparar artículos con la lista del proveedor. */
function palabras(texto) {
  return new Set(
    String(texto || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/(\d)[,.](\d)/g, "$1$2")
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2 && !["de", "la", "el", "x", "en", "con", "por", "un", "una"].includes(w)),
  );
}
function parecido(a, b) {
  const A = palabras(a);
  const B = palabras(b);
  if (!A.size || !B.size) return 0;
  let comunes = 0;
  for (const w of A) if (B.has(w)) comunes++;
  return comunes / (A.size + B.size - comunes);
}

class ProveedoresService {
  async listar(distribuidoraId, { q = "", activos = "" } = {}) {
    let where = "WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL";
    const params = [distribuidoraId];
    if (q) {
      where += " AND (p.razon_social LIKE ? OR p.nombre_fantasia LIKE ? OR p.cuit LIKE ?)";
      const like = patronLike(String(q).trim().slice(0, 80));
      params.push(like, like, like);
    }
    if (activos === "1") where += " AND p.is_active = 1";
    const [rows] = await pool.query(
      `SELECT p.*,
              (SELECT COUNT(*) FROM proveedor_lista_precios l WHERE l.proveedor_id = p.id) AS items_lista,
              (SELECT MAX(l.actualizado_en) FROM proveedor_lista_precios l WHERE l.proveedor_id = p.id) AS lista_actualizada,
              (SELECT COUNT(*) FROM producto_proveedor pp WHERE pp.proveedor_id = p.id) AS articulos_vinculados,
              (SELECT COUNT(*) FROM compras c WHERE c.proveedor_id = p.id AND c.estado = 'PEDIDA') AS ordenes_abiertas
       FROM proveedores p ${where}
       ORDER BY p.is_active DESC, COALESCE(p.nombre_fantasia, p.razon_social) ASC`,
      params,
    );
    return rows.map((r) => ({
      ...r,
      saldo: Number(r.saldo),
      is_active: Boolean(Number(r.is_active)),
      items_lista: Number(r.items_lista),
      articulos_vinculados: Number(r.articulos_vinculados),
      ordenes_abiertas: Number(r.ordenes_abiertas),
    }));
  }

  async obtener(distribuidoraId, id) {
    const [[p]] = await pool.query(`SELECT * FROM proveedores WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [id, distribuidoraId]);
    if (!p) throw httpError(404, "Proveedor no encontrado");
    return { ...p, saldo: Number(p.saldo), is_active: Boolean(Number(p.is_active)) };
  }

  async crear(distribuidoraId, userId, body) {
    const data = proveedorSchema.parse(body);
    const saldoInicial = r2(parseNumeroFlexible(body?.saldo_inicial, 0));
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [res] = await conn.query(
        `INSERT INTO proveedores (distribuidora_id, razon_social, nombre_fantasia, cuit, condicion_iva, telefono, email,
                                  direccion, contacto, plazo_pago_dias, demora_entrega_dias, notas)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          distribuidoraId,
          data.razon_social,
          data.nombre_fantasia || null,
          data.cuit || null,
          data.condicion_iva || null,
          data.telefono || null,
          data.email || null,
          data.direccion || null,
          data.contacto || null,
          data.plazo_pago_dias ?? 0,
          data.demora_entrega_dias ?? 7,
          data.notas || null,
        ],
      );
      if (saldoInicial !== 0) {
        await moverCuenta(conn, {
          distribuidoraId,
          proveedorId: res.insertId,
          tipo: "AJUSTE",
          monto: saldoInicial,
          observaciones: "Saldo inicial",
          userId,
        });
      }
      if (data.dias_visita && (await existeColumna("proveedores", "dias_visita"))) {
        await conn.query(`UPDATE proveedores SET dias_visita = ? WHERE id = ?`, [normalizarDias(data.dias_visita), res.insertId]);
      }
      await conn.commit();
      return this.obtener(distribuidoraId, res.insertId);
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async actualizar(distribuidoraId, id, body) {
    const data = proveedorSchema.partial().parse(body);
    const campos = CAMPOS_EDITABLES.filter((c) => data[c] !== undefined);
    if (data.dias_visita !== undefined) {
      if (!(await existeColumna("proveedores", "dias_visita"))) {
        throw httpError(503, "Para guardar los días de visita hay que aplicar la migración 014", { codigo: "FALTA_MIGRACION" });
      }
      const [r] = await pool.query(`UPDATE proveedores SET dias_visita = ? WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [
        normalizarDias(data.dias_visita),
        id,
        distribuidoraId,
      ]);
      if (r.affectedRows === 0) throw httpError(404, "Proveedor no encontrado");
    }
    if (campos.length === 0) return this.obtener(distribuidoraId, id);
    const [res] = await pool.query(
      `UPDATE proveedores SET ${campos.map((c) => `${c} = ?`).join(", ")} WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
      [...campos.map((c) => (c === "is_active" ? (data[c] ? 1 : 0) : data[c] === "" ? null : data[c])), id, distribuidoraId],
    );
    if (res.affectedRows === 0) throw httpError(404, "Proveedor no encontrado");
    return this.obtener(distribuidoraId, id);
  }

  async movimientos(distribuidoraId, id) {
    await this.obtener(distribuidoraId, id);
    const [rows] = await pool.query(
      `SELECT m.*, c.numero AS compra_numero, c.numero_comprobante, u.full_name AS registrado_por_nombre
       FROM proveedor_movimientos m
       LEFT JOIN compras c ON c.id = m.compra_id
       LEFT JOIN users u ON u.id = m.registrado_por
       WHERE m.distribuidora_id = ? AND m.proveedor_id = ?
       ORDER BY m.created_at DESC, m.id DESC LIMIT 300`,
      [distribuidoraId, id],
    );
    return rows.map((m) => ({ ...m, monto: Number(m.monto), saldo_anterior: Number(m.saldo_anterior), saldo_posterior: Number(m.saldo_posterior) }));
  }

  async registrarPago(distribuidoraId, userId, id, body) {
    const data = pagoSchema.parse(body);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const mov = await moverCuenta(conn, {
        distribuidoraId,
        proveedorId: id,
        tipo: "PAGO",
        monto: data.monto,
        metodo: data.metodo_pago,
        referencia: data.referencia || null,
        observaciones: data.observaciones || null,
        userId,
      });
      await conn.commit();
      return { movimiento_id: mov.id, monto: r2(data.monto), ...mov };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // ─────────────── Lista de precios del proveedor ───────────────

  async lista(distribuidoraId, id, { q = "" } = {}) {
    await this.obtener(distribuidoraId, id);
    const params = [distribuidoraId, id];
    let filtro = "";
    if (q) {
      const like = patronLike(String(q).trim().slice(0, 80));
      filtro = " AND (l.codigo LIKE ? OR l.descripcion LIKE ? OR l.marca LIKE ?)";
      params.push(like, like, like);
    }
    const [rows] = await pool.query(
      `SELECT l.*, pp.producto_id, pp.factor, pr.sku AS producto_sku, pr.nombre AS producto_nombre,
              pr.costo_reposicion AS producto_costo
       FROM proveedor_lista_precios l
       LEFT JOIN producto_proveedor pp ON pp.lista_item_id = l.id AND pp.proveedor_id = l.proveedor_id
       LEFT JOIN productos pr ON pr.id = pp.producto_id
       WHERE l.distribuidora_id = ? AND l.proveedor_id = ? ${filtro}
       ORDER BY l.descripcion ASC LIMIT 1000`,
      params,
    );
    return rows.map((r) => ({
      ...r,
      costo: Number(r.costo),
      costo_anterior: r.costo_anterior === null ? null : Number(r.costo_anterior),
      iva_incluido_pct: Number(r.iva_incluido_pct),
      factor: r.factor === null ? null : Number(r.factor),
    }));
  }

  /**
   * Importa la lista del proveedor. Con confirmar=false solo muestra qué cambiaría.
   * Reconoce columnas por nombre (código, descripción, precio/costo, marca, presentación).
   */
  async importarLista(distribuidoraId, id, buffer, nombreArchivo, { confirmar = false, iva_incluido_pct = 0 } = {}) {
    const proveedor = await this.obtener(distribuidoraId, id);
    const iva = [0, 10.5, 21, 27].includes(Number(iva_incluido_pct)) ? Number(iva_incluido_pct) : 0;
    const hojas = await leerPlanilla(buffer, nombreArchivo);
    const hoja = hojas.find((h) => h.filas.length > 0);
    if (!hoja) throw httpError(400, "El archivo no tiene filas con datos");

    const titulos = Object.keys(hoja.filas[0]);
    const filas = [];
    const errores = [];
    for (const row of hoja.filas) {
      const numero = row.__rowNum__ + 1;
      const codigo = String(pickCol(row, ALIAS.codigo) ?? "").trim();
      const descripcion = String(pickCol(row, ALIAS.descripcion) ?? "").trim();
      const costo = r2(parseNumeroFlexible(pickCol(row, ALIAS.costo), NaN));
      if (!codigo && !descripcion) continue;
      if (/^total/i.test(descripcion) || /^total/i.test(codigo)) continue;
      if (!codigo) {
        errores.push({ fila: numero, error: "Falta el código" });
        continue;
      }
      if (!Number.isFinite(costo) || costo <= 0) {
        errores.push({ fila: numero, error: `Precio inválido para ${codigo}` });
        continue;
      }
      filas.push({
        codigo: codigo.slice(0, 80),
        descripcion: (descripcion || codigo).slice(0, 255),
        costo,
        marca: String(pickCol(row, ALIAS.marca) ?? "").trim().slice(0, 100) || null,
        presentacion: String(pickCol(row, ALIAS.presentacion) ?? "").trim().slice(0, 60) || null,
      });
    }
    if (filas.length === 0) {
      throw httpError(
        400,
        `No encontré las columnas de código y precio. Columnas del archivo: ${titulos.join(", ")}. Usá títulos como "Código", "Descripción" y "Precio".`,
      );
    }

    // Comparar con la lista actual
    const [actuales] = await pool.query(
      `SELECT id, codigo, costo FROM proveedor_lista_precios WHERE distribuidora_id = ? AND proveedor_id = ?`,
      [distribuidoraId, id],
    );
    const porCodigo = new Map(actuales.map((a) => [a.codigo.toLowerCase(), a]));
    const vistos = new Set();
    let nuevos = 0;
    let suben = 0;
    let bajan = 0;
    let iguales = 0;
    const variaciones = [];
    const unicas = [];
    for (const f of filas) {
      const k = f.codigo.toLowerCase();
      if (vistos.has(k)) continue; // si el código se repite, vale el primero
      vistos.add(k);
      unicas.push(f);
      const a = porCodigo.get(k);
      if (!a) nuevos++;
      else if (Number(a.costo) === f.costo) iguales++;
      else {
        const v = (f.costo - Number(a.costo)) / Number(a.costo);
        variaciones.push(v);
        if (v > 0) suben++;
        else bajan++;
      }
    }
    const promedio = variaciones.length ? r2((variaciones.reduce((x, y) => x + y, 0) / variaciones.length) * 100) : 0;
    const resumen = {
      proveedor: proveedor.nombre_fantasia || proveedor.razon_social,
      filas: unicas.length,
      nuevos,
      suben,
      bajan,
      iguales,
      variacion_promedio_pct: promedio,
      iva_incluido_pct: iva,
      errores: errores.slice(0, 50),
      cantidad_errores: errores.length,
      muestra: unicas.slice(0, 8),
    };
    if (!confirmar) return { ...resumen, confirmado: false };

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      for (let i = 0; i < unicas.length; i += 200) {
        const lote = unicas.slice(i, i + 200);
        await conn.query(
          `INSERT INTO proveedor_lista_precios
             (distribuidora_id, proveedor_id, codigo, descripcion, marca, presentacion, costo, iva_incluido_pct)
           VALUES ?
           ON DUPLICATE KEY UPDATE
             costo_anterior = IF(costo <> VALUES(costo), costo, costo_anterior),
             descripcion = VALUES(descripcion), marca = VALUES(marca), presentacion = VALUES(presentacion),
             iva_incluido_pct = VALUES(iva_incluido_pct), costo = VALUES(costo)`,
          [lote.map((f) => [distribuidoraId, id, f.codigo, f.descripcion, f.marca, f.presentacion, f.costo, iva])],
        );
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    return { ...resumen, confirmado: true };
  }

  /** Artículos propios sin vincular con este proveedor y el renglón de la lista que más se parece. */
  async sugerenciasVinculo(distribuidoraId, id) {
    await this.obtener(distribuidoraId, id);
    const [lista] = await pool.query(
      `SELECT l.id, l.codigo, l.descripcion, l.marca, l.costo FROM proveedor_lista_precios l
       WHERE l.distribuidora_id = ? AND l.proveedor_id = ?
         AND NOT EXISTS (SELECT 1 FROM producto_proveedor pp WHERE pp.lista_item_id = l.id)`,
      [distribuidoraId, id],
    );
    const [productos] = await pool.query(
      `SELECT pr.id, pr.sku, pr.nombre, pr.marca, pr.costo_reposicion FROM productos pr
       WHERE pr.distribuidora_id = ? AND pr.deleted_at IS NULL AND pr.is_active = 1
         AND NOT EXISTS (SELECT 1 FROM producto_proveedor pp WHERE pp.producto_id = pr.id AND pp.proveedor_id = ?)`,
      [distribuidoraId, id],
    );
    const porCodigo = new Map(lista.map((l) => [l.codigo.toLowerCase(), l]));
    const sugerencias = [];
    for (const p of productos) {
      let mejor = porCodigo.get(String(p.sku).toLowerCase());
      let puntaje = mejor ? 1 : 0;
      let motivo = mejor ? "Mismo código" : "";
      if (!mejor) {
        for (const l of lista) {
          const s = parecido(`${p.nombre} ${p.marca || ""}`, `${l.descripcion} ${l.marca || ""}`);
          if (s > puntaje) {
            puntaje = s;
            mejor = l;
          }
        }
        motivo = "Nombre parecido";
      }
      if (mejor && puntaje >= 0.45) {
        sugerencias.push({
          producto: { id: p.id, sku: p.sku, nombre: p.nombre, costo: Number(p.costo_reposicion) },
          item: { id: mejor.id, codigo: mejor.codigo, descripcion: mejor.descripcion, costo: Number(mejor.costo) },
          puntaje: r2(puntaje),
          motivo,
        });
      }
    }
    sugerencias.sort((a, b) => b.puntaje - a.puntaje);
    return { sugerencias: sugerencias.slice(0, 200), sin_vincular: productos.length };
  }

  async vincular(distribuidoraId, id, body) {
    const data = z
      .object({
        producto_id: z.coerce.number().int().positive(),
        lista_item_id: z.coerce.number().int().positive().nullable().optional(),
        factor: z.coerce.number().positive().max(100000).default(1),
        es_principal: z.boolean().default(true),
      })
      .parse(body);
    await this.obtener(distribuidoraId, id);
    const [[prod]] = await pool.query(`SELECT id FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`, [
      data.producto_id,
      distribuidoraId,
    ]);
    if (!prod) throw httpError(404, "Artículo no encontrado");
    if (data.lista_item_id) {
      const [[item]] = await pool.query(`SELECT id FROM proveedor_lista_precios WHERE id = ? AND proveedor_id = ? AND distribuidora_id = ?`, [
        data.lista_item_id,
        id,
        distribuidoraId,
      ]);
      if (!item) throw httpError(404, "Ese renglón no es de la lista de este proveedor");
    }
    if (data.es_principal) {
      await pool.query(`UPDATE producto_proveedor SET es_principal = 0 WHERE producto_id = ? AND distribuidora_id = ?`, [data.producto_id, distribuidoraId]);
    }
    await pool.query(
      `INSERT INTO producto_proveedor (producto_id, proveedor_id, distribuidora_id, lista_item_id, factor, es_principal)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE lista_item_id = VALUES(lista_item_id), factor = VALUES(factor), es_principal = VALUES(es_principal)`,
      [data.producto_id, id, distribuidoraId, data.lista_item_id || null, data.factor, data.es_principal ? 1 : 0],
    );
    return { ok: true };
  }

  async desvincular(distribuidoraId, id, productoId) {
    await pool.query(`DELETE FROM producto_proveedor WHERE proveedor_id = ? AND producto_id = ? AND distribuidora_id = ?`, [
      id,
      productoId,
      distribuidoraId,
    ]);
    return { ok: true };
  }

  /**
   * Cómo quedarían los costos (y precios, si se mantiene el margen) de los artículos
   * vinculados según la lista del proveedor. Costo neto = precio de lista × factor ÷ (1 + IVA incluido).
   */
  async previsualizarCostos(distribuidoraId, id, { mantener_margen = true, redondeo = 0 } = {}) {
    await this.obtener(distribuidoraId, id);
    const red = [0, 1, 10, 50, 100].includes(Number(redondeo)) ? Number(redondeo) : 0;
    const [rows] = await pool.query(
      `SELECT pr.id, pr.sku, pr.nombre, pr.costo_reposicion, pr.precio_minorista, pr.precio_mayorista, pr.precio_especial,
              l.costo AS costo_lista, l.iva_incluido_pct, pp.factor, l.codigo
       FROM producto_proveedor pp
       JOIN productos pr ON pr.id = pp.producto_id AND pr.deleted_at IS NULL
       JOIN proveedor_lista_precios l ON l.id = pp.lista_item_id
       WHERE pp.distribuidora_id = ? AND pp.proveedor_id = ?`,
      [distribuidoraId, id],
    );
    const filas = [];
    for (const r of rows) {
      const costoNuevo = r2((Number(r.costo_lista) * Number(r.factor)) / (1 + Number(r.iva_incluido_pct) / 100));
      const costoActual = Number(r.costo_reposicion || 0);
      if (costoNuevo === costoActual) continue;
      const nuevosPrecios = mantener_margen ? precios.preciosConMismoMargen(r, costoNuevo, red) : null;
      filas.push({
        producto_id: r.id,
        sku: r.sku,
        nombre: r.nombre,
        codigo_proveedor: r.codigo,
        costo_actual: costoActual,
        costo_nuevo: costoNuevo,
        variacion_pct: costoActual > 0 ? r2(((costoNuevo - costoActual) / costoActual) * 100) : null,
        precios_actuales: {
          precio_minorista: Number(r.precio_minorista),
          precio_mayorista: Number(r.precio_mayorista),
          precio_especial: Number(r.precio_especial),
        },
        precios_nuevos: nuevosPrecios,
        margen_desconocido: mantener_margen && !nuevosPrecios,
      });
    }
    filas.sort((a, b) => Math.abs(b.variacion_pct ?? 0) - Math.abs(a.variacion_pct ?? 0));
    return { filas, mantener_margen: Boolean(mantener_margen), redondeo: red };
  }

  async aplicarCostos(distribuidoraId, userId, id, opciones = {}) {
    const proveedor = await this.obtener(distribuidoraId, id);
    const { filas } = await this.previsualizarCostos(distribuidoraId, id, opciones);
    const elegidos = Array.isArray(opciones.productos) ? new Set(opciones.productos.map(Number)) : null;
    const cambios = [];
    for (const f of filas) {
      if (elegidos && !elegidos.has(f.producto_id)) continue;
      cambios.push({ producto_id: f.producto_id, campo: "costo_reposicion", nuevo: f.costo_nuevo });
      if (f.precios_nuevos) {
        for (const [campo, nuevo] of Object.entries(f.precios_nuevos)) cambios.push({ producto_id: f.producto_id, campo, nuevo });
      }
    }
    if (cambios.length === 0) throw httpError(400, "No hay costos para actualizar");
    const r = await precios.aplicarCambios(
      distribuidoraId,
      userId,
      `Lista de ${proveedor.nombre_fantasia || proveedor.razon_social}${opciones.mantener_margen === false ? "" : " (manteniendo margen)"}`,
      cambios,
    );
    return { ...r, productos: new Set(cambios.map((c) => c.producto_id)).size };
  }

  /**
   * Vencimientos de compras a cuenta corriente. Los pagos se aplican a las compras más
   * viejas primero; lo que queda sin cubrir es lo pendiente de cada compra.
   */
  async vencimientos(distribuidoraId, { dias = 7 } = {}) {
    const [compras] = await pool.query(
      `SELECT c.id, c.numero, c.numero_comprobante, c.fecha, c.fecha_vencimiento, c.total, c.proveedor_id,
              COALESCE(p.nombre_fantasia, p.razon_social) AS proveedor, p.saldo
       FROM compras c JOIN proveedores p ON p.id = c.proveedor_id
       WHERE c.distribuidora_id = ? AND c.estado = 'RECIBIDA' AND c.condicion = 'CUENTA_CORRIENTE' AND p.saldo > 0
       ORDER BY c.proveedor_id, c.fecha DESC, c.id DESC`,
      [distribuidoraId],
    );
    // El saldo de cada proveedor cubre sus compras más nuevas: esas son las impagas
    const pendientes = [];
    const restante = new Map();
    for (const c of compras) {
      if (!restante.has(c.proveedor_id)) restante.set(c.proveedor_id, Number(c.saldo));
      const queda = restante.get(c.proveedor_id);
      if (queda <= 0) continue;
      const pendiente = r2(Math.min(queda, Number(c.total)));
      restante.set(c.proveedor_id, r2(queda - pendiente));
      pendientes.push({ ...c, total: Number(c.total), saldo: Number(c.saldo), pendiente });
    }
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const limite = new Date(hoy.getTime() + Number(dias) * 86400000);
    const conFecha = pendientes.map((c) => {
      const venc = c.fecha_vencimiento ? new Date(c.fecha_vencimiento) : null;
      return { ...c, vencida: Boolean(venc && venc < hoy), proxima: Boolean(venc && venc >= hoy && venc <= limite) };
    });
    conFecha.sort((a, b) => (a.fecha_vencimiento ? new Date(a.fecha_vencimiento) : Infinity) - (b.fecha_vencimiento ? new Date(b.fecha_vencimiento) : Infinity));
    return {
      vencidas: conFecha.filter((c) => c.vencida),
      proximas: conFecha.filter((c) => c.proxima),
      sin_fecha: conFecha.filter((c) => !c.fecha_vencimiento),
      total_vencido: r2(conFecha.filter((c) => c.vencida).reduce((a, c) => a + c.pendiente, 0)),
      total_proximo: r2(conFecha.filter((c) => c.proxima).reduce((a, c) => a + c.pendiente, 0)),
    };
  }
}

module.exports = new ProveedoresService();
module.exports.moverCuenta = moverCuenta;
module.exports.parecido = parecido;
