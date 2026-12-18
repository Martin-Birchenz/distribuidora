const pool = require("../config/db");
const { existenTablas, existeColumna } = require("../utils/esquema");
const promocionesService = require("./promociones.service");
const { leerPlanilla } = require("../utils/planilla");
const codigosService = require("./codigos.service");
const { variantes, codigoInterno } = require("../utils/barras");
const { leerPaginacion, respuestaPaginada, patronLike } = require("../utils/paginacion");
const {
  excelProductoRowSchema,
  pickCol,
  ALIAS_EXCEL,
} = require("../schemas/catalogo.schema");

const MAX_FILAS_EXCEL = 5000;

function esFilaVaciaOTotal(row) {
  const sku = String(pickCol(row, ALIAS_EXCEL.sku) ?? "").trim().toUpperCase();
  const nombre = String(pickCol(row, ALIAS_EXCEL.nombre) ?? "")
    .trim()
    .toUpperCase();
  if (!sku && !nombre) return true;
  return ["TOTAL", "TOTALES"].includes(sku) || ["TOTAL", "TOTALES"].includes(nombre);
}

class CatalogoService {
  async listarCategorias(distribuidoraId) {
    const [rows] = await pool.query(
      `SELECT id, nombre, orden
       FROM categorias
       WHERE distribuidora_id = ? AND is_active = 1 AND deleted_at IS NULL
       ORDER BY orden ASC, nombre ASC`,
      [distribuidoraId],
    );
    return rows;
  }

  async crearCategoria(distribuidoraId, { nombre, orden }) {
    const [res] = await pool.query(
      `INSERT INTO categorias (distribuidora_id, nombre, orden) VALUES (?, ?, ?)`,
      [distribuidoraId, nombre, orden],
    );
    return { id: res.insertId, nombre, orden };
  }

  async listarProductosInterno(
    distribuidoraId,
    { q = "", categoria_id = null, solo_con_stock = false, stock = "", activo = "", deposito_id = null, ...resto } = {},
  ) {
    // Con un depósito elegido (migración 011), stock_actual es lo que hay en ese depósito
    const depositos = require("./depositos.service");
    const dep = deposito_id && (await depositos.habilitado()) ? await depositos.resolver(pool, distribuidoraId, Number(deposito_id)) : null;
    const porDeposito = Boolean(deposito_id) && (await depositos.habilitado());
    let where = ` WHERE p.distribuidora_id = ? AND p.deleted_at IS NULL`;
    const params = [distribuidoraId];

    const conBarras = await existenTablas(["gastos"]);
    const texto = String(q || "").trim().slice(0, 80);
    if (texto) {
      const like = patronLike(texto);
      if (conBarras) {
        // Un código leído puede venir con o sin el 0 inicial (UPC-A / EAN-13)
        const v = variantes(texto);
        const conExtras = await codigosService.habilitado();
        where += ` AND (p.nombre LIKE ? OR p.sku LIKE ? OR p.marca LIKE ? OR p.codigo_barras IN (?)${
          conExtras ? " OR EXISTS (SELECT 1 FROM producto_codigos pc WHERE pc.producto_id = p.id AND pc.codigo IN (?))" : ""
        })`;
        params.push(like, like, like, v);
        if (conExtras) params.push(v);
      } else {
        where += ` AND (p.nombre LIKE ? OR p.sku LIKE ? OR p.marca LIKE ?)`;
        params.push(like, like, like);
      }
    }

    if (categoria_id) {
      where += ` AND p.categoria_id = ?`;
      params.push(Number(categoria_id));
    }

    const stockExpr = !porDeposito
      ? "p.stock_actual"
      : dep
        ? `COALESCE((SELECT sd.cantidad FROM stock_deposito sd WHERE sd.deposito_id = ${Number(dep.id)} AND sd.producto_id = p.id), 0)`
        : `(p.stock_actual - COALESCE((SELECT SUM(sd.cantidad) FROM stock_deposito sd JOIN depositos d ON d.id = sd.deposito_id AND d.es_principal = 0 WHERE sd.producto_id = p.id), 0))`;
    if (solo_con_stock === "true" || solo_con_stock === true) {
      where += ` AND ${stockExpr} > 0 AND p.is_active = 1`;
    }
    if (stock === "bajo") where += ` AND p.stock_actual <= p.stock_minimo`;
    if (stock === "sin") where += ` AND p.stock_actual <= 0`;
    if (activo === "1" || activo === "0") {
      where += ` AND p.is_active = ?`;
      params.push(Number(activo));
    }

    const consulta = `
      SELECT p.id, p.categoria_id, c.nombre AS categoria_nombre, p.sku, p.nombre, p.marca,
             p.unidad_venta, p.image_url, p.precio_minorista, p.precio_mayorista, p.precio_especial,
             p.costo_reposicion, ${stockExpr} AS stock_actual, p.stock_minimo, p.visible_en_web, p.is_active${conBarras ? ", p.codigo_barras" : ""}${(await existeColumna("productos", "costo_usd")) ? ", p.costo_usd" : ""}${porDeposito ? ", p.stock_actual AS stock_total" : ""}
      FROM productos p
      LEFT JOIN categorias c ON p.categoria_id = c.id
      ${where}
      ORDER BY p.nombre ASC, p.id ASC`;

    const pag = leerPaginacion(resto);
    if (!pag) {
      const [rows] = await pool.query(consulta, params);
      return codigosService.adjuntar(distribuidoraId, rows);
    }
    const [[{ total }]] = await pool.query(
      `SELECT COUNT(*) AS total FROM productos p ${where}`,
      params,
    );
    const [rows] = await pool.query(`${consulta} LIMIT ? OFFSET ?`, [
      ...params,
      pag.porPagina,
      pag.offset,
    ]);
    await codigosService.adjuntar(distribuidoraId, rows);
    return respuestaPaginada(rows, total, pag);
  }

  /**
   * Catálogo del portal público. Cada visitante ve un único precio:
   * invitados el minorista; comercios logueados el de su lista asignada.
   * Nunca se exponen las otras listas ni el costo.
   */
  async listarCatalogoPublico(
    distribuidoraId,
    { q = "", categoria_id = null } = {},
    comercioId = null,
  ) {
    let lista = "MINORISTA";
    if (comercioId) {
      const [cliRows] = await pool.query(
        `SELECT lista_precio_default FROM clientes_comercios
         WHERE id = ? AND distribuidora_id = ? AND is_active = 1 AND deleted_at IS NULL
         LIMIT 1`,
        [comercioId, distribuidoraId],
      );
      if (cliRows[0]?.lista_precio_default) {
        lista = cliRows[0].lista_precio_default;
      }
    }
    const precioCol = {
      MINORISTA: "precio_minorista",
      MAYORISTA: "precio_mayorista",
      ESPECIAL: "precio_especial",
    }[lista];

    let sql = `
      SELECT p.id, p.categoria_id, c.nombre AS categoria_nombre, p.sku, p.nombre, p.marca,
             p.unidad_venta, p.image_url, p.${precioCol} AS precio,
             GREATEST(p.stock_actual, 0) AS stock_actual
      FROM productos p
      LEFT JOIN categorias c ON p.categoria_id = c.id
      WHERE p.distribuidora_id = ?
        AND p.is_active = 1
        AND p.visible_en_web = 1
        AND p.deleted_at IS NULL
    `;
    const params = [distribuidoraId];

    if (q) {
      sql += ` AND (p.nombre LIKE ? OR p.marca LIKE ? OR p.sku LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like);
    }

    if (categoria_id) {
      sql += ` AND p.categoria_id = ?`;
      params.push(Number(categoria_id));
    }

    sql += ` ORDER BY c.orden ASC, p.nombre ASC`;

    const [rows] = await pool.query(sql, params);
    // Promociones de hoy para esta lista (y bonificación del comercio logueado), para que el
    // carrito muestre el mismo precio que se va a cobrar
    const promos = await promocionesService.vigentes(distribuidoraId);
    const deLista = promos.filter((p) => !p.listas || !p.listas.length || p.listas.includes(lista));
    const bonificacion = comercioId ? await promocionesService.bonificacion(distribuidoraId, comercioId) : 0;
    return { lista_aplicada: lista, productos: rows, promociones: deLista, bonificacion };
  }

  async crearProducto(distribuidoraId, data) {
    if (data.codigo_barras && !(await existenTablas(["gastos"]))) {
      const e = new Error("Para guardar códigos de barras hay que aplicar la migración 009");
      e.statusCode = 503;
      e.codigo = "FALTA_MIGRACION";
      throw e;
    }
    // SKU repetido: decir de qué artículo es (y si está en la papelera, cómo recuperarlo)
    const [[mismoSku]] = await pool.query(`SELECT nombre, deleted_at FROM productos WHERE distribuidora_id = ? AND sku = ? LIMIT 1`, [distribuidoraId, data.sku]);
    if (mismoSku) {
      const e = new Error(
        mismoSku.deleted_at
          ? `El SKU ${data.sku} es de «${mismoSku.nombre}», que está en la papelera. Restauralo desde Papelera o usá otro SKU.`
          : `El SKU ${data.sku} ya es de «${mismoSku.nombre}».`,
      );
      e.statusCode = 409;
      throw e;
    }
    // Los códigos se validan antes de crear: si no, el artículo quedaba creado sin código y con error
    const codigosNuevos = [data.codigo_barras, ...(data.codigos || []).map((c) => c.codigo)].filter(Boolean);
    if (new Set(codigosNuevos).size !== codigosNuevos.length) {
      const e = new Error("Hay un código de barras repetido entre el principal y los extra");
      e.statusCode = 400;
      throw e;
    }
    if (codigosNuevos.length) {
      const otro = await codigosService.enUso(pool, distribuidoraId, codigosNuevos, 0);
      if (otro) {
        const e = new Error(`El código ${otro.codigo} ya es de «${otro.nombre}»`);
        e.statusCode = 409;
        throw e;
      }
    }
    const [res] = await pool.query(
      `INSERT INTO productos (
        distribuidora_id, categoria_id, sku, nombre, marca, unidad_venta, image_url,
        precio_minorista, precio_mayorista, precio_especial, costo_reposicion,
        stock_actual, stock_minimo, visible_en_web
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        distribuidoraId,
        data.categoria_id || null,
        data.sku,
        data.nombre,
        data.marca || null,
        data.unidad_venta,
        data.image_url || null,
        data.precio_minorista,
        data.precio_mayorista,
        data.precio_especial,
        data.costo_reposicion ?? 0,
        data.stock_actual ?? 0,
        data.stock_minimo ?? 5,
        data.visible_en_web ? 1 : 0,
      ],
    );
    if (data.codigos?.length) await codigosService.guardar(distribuidoraId, res.insertId, data.codigos, data.codigo_barras || null);
    if (data.costo_usd !== undefined && data.costo_usd !== null) await this._guardarCostoUsd(distribuidoraId, res.insertId, data.costo_usd);
    if (data.codigo_barras) await this._guardarBarras(distribuidoraId, res.insertId, data.codigo_barras);
    return { id: res.insertId, ...data };
  }

  /** Código de barras (migración 009): no puede repetirse en otro artículo. */
  async _guardarBarras(distribuidoraId, productoId, codigo, db = pool) {
    if (!(await existenTablas(["gastos"]))) {
      const e = new Error("Para guardar códigos de barras hay que aplicar la migración 009");
      e.statusCode = 503;
      e.codigo = "FALTA_MIGRACION";
      throw e;
    }
    const valor = codigo ? String(codigo).trim() : null;
    if (valor) {
      // No puede repetirse en otro artículo, ni como principal ni como código de caja (migración 013)
      const otro = await codigosService.enUso(db, distribuidoraId, [valor], productoId);
      if (otro) {
        const e = new Error(`Ese código de barras ya es de «${otro.nombre}»`);
        e.statusCode = 409;
        throw e;
      }
      if (await codigosService.habilitado()) {
        const [[propio]] = await db.query(
          `SELECT descripcion FROM producto_codigos WHERE distribuidora_id = ? AND producto_id = ? AND codigo IN (?) LIMIT 1`,
          [distribuidoraId, productoId, variantes(valor)],
        );
        if (propio) {
          const e = new Error("Ese código ya está cargado como código extra de este artículo");
          e.statusCode = 400;
          throw e;
        }
      }
    }
    await db.query(`UPDATE productos SET codigo_barras = ? WHERE id = ? AND distribuidora_id = ?`, [valor, productoId, distribuidoraId]);
  }

  /**
   * Da un código interno (prefijo 20, de uso interno) a los artículos que no tienen código
   * de barras, para poder imprimirles etiqueta y escanearlos. Sin ids: a todos los que faltan.
   */
  async generarCodigosInternos(distribuidoraId, ids = null) {
    if (!(await existenTablas(["gastos"]))) {
      const e = new Error("Para guardar códigos de barras hay que aplicar la migración 009");
      e.statusCode = 503;
      e.codigo = "FALTA_MIGRACION";
      throw e;
    }
    let sql = `SELECT id FROM productos WHERE distribuidora_id = ? AND deleted_at IS NULL AND (codigo_barras IS NULL OR codigo_barras = '')`;
    const params = [distribuidoraId];
    if (ids?.length) {
      sql += ` AND id IN (?)`;
      params.push(ids);
    }
    const [rows] = await pool.query(`${sql} LIMIT 5000`, params);
    let generados = 0;
    const omitidos = [];
    for (const { id } of rows) {
      try {
        await this._guardarBarras(distribuidoraId, id, codigoInterno(id));
        generados++;
      } catch (e) {
        if (e.statusCode !== 409 && e.statusCode !== 400) throw e;
        omitidos.push(id);
      }
    }
    return { generados, omitidos };
  }

  /**
   * Costo en dólares (migración 019): si hay cotización cargada, el costo en pesos se
   * recalcula con ella. Vacío o 0 = el artículo vuelve a costearse en pesos.
   */
  async _guardarCostoUsd(distribuidoraId, productoId, costoUsd) {
    const dolar = require("./dolar.service");
    if (!(await existeColumna("productos", "costo_usd"))) {
      const e = new Error("Para cargar costos en dólares hay que aplicar la migración 019");
      e.statusCode = 503;
      e.codigo = "FALTA_MIGRACION";
      throw e;
    }
    const usd = costoUsd === null || Number(costoUsd) <= 0 ? null : Number(costoUsd);
    const enPesos = usd === null ? null : await dolar.costoEnPesos(distribuidoraId, usd);
    await pool.query(
      `UPDATE productos SET costo_usd = ?${enPesos !== null ? ", costo_reposicion = ?" : ""} WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
      [usd, ...(enPesos !== null ? [enPesos] : []), productoId, distribuidoraId],
    );
  }

  async actualizarProducto(distribuidoraId, productoId, updates) {
    const fields = [];
    const values = [];

    const allowed = [
      "categoria_id",
      "sku",
      "nombre",
      "marca",
      "unidad_venta",
      "image_url",
      "precio_minorista",
      "precio_mayorista",
      "precio_especial",
      "costo_reposicion",
      "stock_actual",
      "stock_minimo",
    ];

    for (const key of allowed) {
      if (updates[key] !== undefined) {
        fields.push(`${key} = ?`);
        values.push(updates[key]);
      }
    }

    if (updates.visible_en_web !== undefined) {
      fields.push("visible_en_web = ?");
      values.push(updates.visible_en_web ? 1 : 0);
    }
    if (updates.is_active !== undefined) {
      fields.push("is_active = ?");
      values.push(updates.is_active ? 1 : 0);
    }

    if (updates.codigos !== undefined) {
      await codigosService.guardar(distribuidoraId, productoId, updates.codigos, updates.codigo_barras);
    }
    if (updates.codigo_barras !== undefined) {
      await this._guardarBarras(distribuidoraId, productoId, updates.codigo_barras);
    }
    // El costo en dólares va después del resto: si hay cotización, el costo en pesos sale de ahí
    if ((updates.codigos !== undefined || updates.codigo_barras !== undefined || updates.costo_usd !== undefined) && fields.length === 0) {
      if (updates.costo_usd !== undefined) await this._guardarCostoUsd(distribuidoraId, productoId, updates.costo_usd);
      return { updated: true };
    }

    if (fields.length === 0) return { updated: false };

    values.push(productoId, distribuidoraId);
    const [res] = await pool.query(
      `UPDATE productos SET ${fields.join(", ")} WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
      values,
    );

    if (res.affectedRows === 0) {
      const err = new Error("Producto no encontrado");
      err.statusCode = 404;
      throw err;
    }
    if (updates.costo_usd !== undefined) await this._guardarCostoUsd(distribuidoraId, productoId, updates.costo_usd);

    return { updated: true };
  }

  /** Aplica costo y precio mayorista sugeridos (lista de proveedor) en una sola transacción. */
  async actualizarPreciosLote(distribuidoraId, items) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      let actualizados = 0;
      for (const item of items) {
        const [res] = await connection.query(
          `UPDATE productos SET costo_reposicion = ?, precio_mayorista = ?
           WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL`,
          [
            item.nuevo_costo,
            item.nuevo_precio_mayorista,
            item.producto_id,
            distribuidoraId,
          ],
        );
        actualizados += res.affectedRows;
      }
      await connection.commit();
      return { actualizados };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async ajustarStock(distribuidoraId, productoId, cantidad) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT id, nombre, stock_actual FROM productos WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL FOR UPDATE`,
        [productoId, distribuidoraId],
      );

      if (rows.length === 0) {
        const err = new Error("Producto no encontrado");
        err.statusCode = 404;
        throw err;
      }

      const nuevoStock = rows[0].stock_actual + cantidad;
      if (nuevoStock < 0) {
        const err = new Error(
          `El stock resultante no puede ser negativo (actual: ${rows[0].stock_actual})`,
        );
        err.statusCode = 400;
        throw err;
      }

      await connection.query(
        `UPDATE productos SET stock_actual = ? WHERE id = ? AND distribuidora_id = ?`,
        [nuevoStock, productoId, distribuidoraId],
      );

      await connection.commit();
      return {
        id: productoId,
        nombre: rows[0].nombre,
        stock_anterior: rows[0].stock_actual,
        stock_actual: nuevoStock,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  /**
   * Importa o actualiza productos desde Excel.
   * - Productos nuevos: requieren nombre y al menos un precio.
   * - Productos existentes (mismo SKU): solo se actualizan las columnas presentes
   *   en la planilla. Una lista de precios sin columna de stock NO toca el stock.
   */
  async importarDesdeExcel(distribuidoraId, fileBuffer, nombreArchivo = "") {
    const hojas = await leerPlanilla(fileBuffer, nombreArchivo);

    // Primera hoja con filas de productos
    let rawRows = [];
    for (const { filas } of hojas) {
      const conDatos = filas.filter((r) => !esFilaVaciaOTotal(r));
      if (conDatos.length > 0) {
        rawRows = conDatos;
        break;
      }
    }

    if (rawRows.length === 0) {
      const err = new Error(
        "No se encontraron filas con datos. Verificá que la planilla tenga columnas SKU y Nombre.",
      );
      err.statusCode = 400;
      throw err;
    }
    if (rawRows.length > MAX_FILAS_EXCEL) {
      const err = new Error(
        `La planilla tiene ${rawRows.length} filas. El máximo por importación es ${MAX_FILAS_EXCEL}; dividila en partes.`,
      );
      err.statusCode = 400;
      throw err;
    }

    const filasValidas = [];
    const errores = [];
    const skusVistos = new Set();

    rawRows.forEach((row, index) => {
      const numeroFila = (row.__rowNum__ ?? index + 1) + 1;
      const parsed = excelProductoRowSchema.safeParse(row);

      if (!parsed.success) {
        errores.push({
          fila: numeroFila,
          error: parsed.error.issues
            .map((i) => `${i.path.join(".") || "fila"}: ${i.message}`)
            .join(" | "),
        });
        return;
      }

      const item = parsed.data;
      const skuKey = item.SKU.toUpperCase();
      if (skusVistos.has(skuKey)) {
        errores.push({
          fila: numeroFila,
          error: `SKU duplicado dentro del archivo: ${item.SKU}`,
        });
        return;
      }
      skusVistos.add(skuKey);
      filasValidas.push({ ...item, fila: numeroFila });
    });

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      const [existentes] = await connection.query(
        `SELECT id, sku FROM productos WHERE distribuidora_id = ?`,
        [distribuidoraId],
      );
      const prodPorSku = new Map(
        existentes.map((p) => [String(p.sku).toUpperCase(), p.id]),
      );

      // Validaciones que dependen de si el producto ya existe
      for (const item of filasValidas) {
        if (prodPorSku.has(item.SKU.toUpperCase())) continue;
        const precioBase = item.Precio_Mayorista ?? item.Precio_Minorista;
        if (!item.Nombre) {
          errores.push({ fila: item.fila, error: `Producto nuevo ${item.SKU} sin nombre` });
        } else if (precioBase === undefined || precioBase <= 0) {
          errores.push({
            fila: item.fila,
            error: `Producto nuevo ${item.SKU} sin precio mayorista ni minorista`,
          });
        }
      }

      if (errores.length > 0) {
        errores.sort((a, b) => a.fila - b.fila);
        const err = new Error(
          `Se encontraron ${errores.length} errores en el Excel. Corregilos antes de importar; no se guardó ningún cambio.`,
        );
        err.statusCode = 400;
        err.validationErrors = errores;
        throw err;
      }

      const [catsExistentes] = await connection.query(
        `SELECT id, LOWER(nombre) AS nombre_lower FROM categorias WHERE distribuidora_id = ? AND deleted_at IS NULL`,
        [distribuidoraId],
      );
      const catMap = new Map(catsExistentes.map((c) => [c.nombre_lower, c.id]));

      const obtenerCategoriaId = async (nombre) => {
        const key = nombre.toLowerCase();
        if (catMap.has(key)) return catMap.get(key);
        const [catRes] = await connection.query(
          `INSERT INTO categorias (distribuidora_id, nombre, orden) VALUES (?, ?, 99)`,
          [distribuidoraId, nombre],
        );
        catMap.set(key, catRes.insertId);
        return catRes.insertId;
      };

      let creados = 0;
      let actualizados = 0;
      let cajasOmitidas = 0;
      const conBarras = await existenTablas(["gastos"]);
      const conCajas = await codigosService.habilitado();
      // Código de la caja (migración 013): se agrega o actualiza; si ya es de otro artículo, se saltea
      // Costo en dólares (migración 019): con cotización cargada, el costo en pesos sale de ahí
      const conUsd = await existeColumna("productos", "costo_usd");
      const cotizacion = conUsd ? await require("./dolar.service").actual(distribuidoraId, connection) : null;
      const guardarUsd = async (productoId, item) => {
        if (!conUsd || item.Costo_USD === undefined) return;
        const usd = item.Costo_USD > 0 ? item.Costo_USD : null;
        const pesos = usd && cotizacion ? Math.round(usd * cotizacion.valor * 100) / 100 : null;
        await connection.query(`UPDATE productos SET costo_usd = ?${pesos !== null ? ", costo_reposicion = ?" : ""} WHERE id = ? AND distribuidora_id = ?`, [
          usd,
          ...(pesos !== null ? [pesos] : []),
          productoId,
          distribuidoraId,
        ]);
      };
      const guardarCaja = async (productoId, item) => {
        if (!conCajas || !item.Codigo_Caja) return;
        const otro = await codigosService.enUso(connection, distribuidoraId, [item.Codigo_Caja], productoId);
        if (otro || item.Codigo_Caja === item.Codigo_Barras) {
          cajasOmitidas++;
          return;
        }
        await connection.query(
          `INSERT INTO producto_codigos (distribuidora_id, producto_id, codigo, cantidad, descripcion) VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE cantidad = VALUES(cantidad), descripcion = VALUES(descripcion)`,
          [distribuidoraId, productoId, item.Codigo_Caja, item.Unidades_Caja || 1, item.Unidades_Caja ? `Caja x ${item.Unidades_Caja}` : "Caja"],
        );
      };

      for (const item of filasValidas) {
        const existenteId = prodPorSku.get(item.SKU.toUpperCase());

        if (!existenteId) {
          const mayorista = item.Precio_Mayorista ?? item.Precio_Minorista;
          const categoriaId = await obtenerCategoriaId(item.Categoria || "General");
          await connection.query(
            `INSERT INTO productos (
              distribuidora_id, categoria_id, sku, nombre, marca, unidad_venta,
              precio_minorista, precio_mayorista, precio_especial, costo_reposicion, stock_actual
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              distribuidoraId,
              categoriaId,
              item.SKU,
              item.Nombre,
              item.Marca || null,
              item.Unidad_Venta || "Bulto",
              item.Precio_Minorista ?? mayorista,
              mayorista,
              item.Precio_Especial ?? mayorista,
              item.Costo_Reposicion ?? 0,
              item.Stock ?? 0,
            ],
          );
          creados++;
          if ((item.Codigo_Barras && conBarras) || item.Codigo_Caja || item.Costo_USD !== undefined) {
            const [[nuevo]] = await connection.query(`SELECT id FROM productos WHERE distribuidora_id = ? AND sku = ? ORDER BY id DESC LIMIT 1`, [distribuidoraId, item.SKU]);
            if (nuevo && item.Codigo_Barras && conBarras) await connection.query(`UPDATE productos SET codigo_barras = ? WHERE id = ?`, [item.Codigo_Barras, nuevo.id]);
            if (nuevo) await guardarCaja(nuevo.id, item);
            if (nuevo) await guardarUsd(nuevo.id, item);
          }
          continue;
        }

        const sets = ["is_active = 1", "deleted_at = NULL"];
        const values = [];
        const set = (col, val) => {
          if (val === undefined) return;
          sets.push(`${col} = ?`);
          values.push(val);
        };
        if (item.Categoria) set("categoria_id", await obtenerCategoriaId(item.Categoria));
        set("nombre", item.Nombre);
        set("marca", item.Marca);
        set("unidad_venta", item.Unidad_Venta);
        set("precio_minorista", item.Precio_Minorista);
        set("precio_mayorista", item.Precio_Mayorista);
        set("precio_especial", item.Precio_Especial);
        set("costo_reposicion", item.Costo_Reposicion);
        set("stock_actual", item.Stock);
        if (conBarras) set("codigo_barras", item.Codigo_Barras);

        values.push(existenteId, distribuidoraId);
        await connection.query(
          `UPDATE productos SET ${sets.join(", ")} WHERE id = ? AND distribuidora_id = ?`,
          values,
        );
        await guardarCaja(existenteId, item);
        await guardarUsd(existenteId, item);
        actualizados++;
      }

      await connection.commit();
      return {
        procesados: creados + actualizados,
        creados,
        actualizados,
        cajas_omitidas: cajasOmitidas,
        mensaje: `${creados} productos nuevos y ${actualizados} actualizados. Las columnas que no venían en la planilla no se modificaron.${
          cajasOmitidas === 1
            ? " 1 código de caja no se cargó porque ya era de otro artículo."
            : cajasOmitidas
              ? ` ${cajasOmitidas} códigos de caja no se cargaron porque ya eran de otro artículo.`
              : ""
        }`,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = new CatalogoService();
