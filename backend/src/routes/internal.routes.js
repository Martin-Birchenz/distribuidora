const { Router } = require("express");
const multer = require("multer");
const catalogoController = require("../controllers/catalogo.controller");
const clienteController = require("../controllers/cliente.controller");
const pedidoController = require("../controllers/pedido.controller");
const { z } = require("zod");
const { authenticate, requireRole } = require("../middlewares/auth.middleware");
const {
  requireInternalTenant,
  requireAddon,
} = require("../middlewares/tenant.middleware");
const { aiLimiter } = require("../middlewares/rateLimit.middleware");
const { auditar } = require("../services/audit.service");
const { validate } = require("../middlewares/validate.middleware");
const { sendSuccess } = require("../middlewares/response.middleware");
const { bloqueaSiVencida } = require("../middlewares/suscripcion.middleware");
const {
  createCategoriaSchema,
  createProductoSchema,
  updateProductoSchema,
  ajusteStockSchema,
} = require("../schemas/catalogo.schema");
const {
  createClienteSchema,
  updateClienteSchema,
} = require("../schemas/cliente.schema");
const {
  crearPedidoInternoSchema,
  cambiarEstadoPedidoSchema,
} = require("../schemas/pedido.schema");
const {
  registrarCobranzaSchema,
} = require("../schemas/cuentaCorriente.schema");
const catalogoService = require("../services/catalogo.service");
const usuarioService = require("../services/usuario.service");
const configuracionService = require("../services/configuracion.service");
const camionService = require("../services/camion.service");
const inteligenciaService = require("../services/inteligencia.service");
const onboardingService = require("../services/onboarding.service");
const documentosPdfService = require("../services/documentosPdf.service");
const { numeroRecibo } = require("../services/documentosPdf.service");
const pool = require("../config/db");
const { firmarEnlace, telefonoWhatsApp, DIAS_VALIDEZ } = require("../utils/enlaceDocumento");
const { importe: importePdf } = require("../utils/pdf");
const { fechaValida } = require("../utils/paginacion");
const aiParserService = require("../services/aiParser.service");
const devolucionService = require("../services/devolucion.service");
const repartoService = require("../services/reparto.service");
const { requiereMigracion } = require("../utils/esquema");
const dashboardService = require("../services/dashboard.service");

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = /\.(xlsx|xls|csv)$/i.test(file.originalname || ""); // .xls se rechaza después con instrucciones para convertirlo
    if (ok) return cb(null, true);
    const err = new Error("Formato no soportado. Subí un archivo .xlsx, .xls o .csv");
    err.statusCode = 400;
    return cb(err);
  },
});

const requireIA = [
  requireAddon("hasAiAddon", "El asistente de inteligencia artificial"),
  aiLimiter,
];

const aplicarPreciosSchema = z.object({
  items: z
    .array(
      z.object({
        producto_id: z.coerce.number().int().positive(),
        nuevo_costo: z.coerce.number().nonnegative().finite(),
        nuevo_precio_mayorista: z.coerce.number().positive().finite(),
      }),
    )
    .min(1, "Seleccioná al menos un producto")
    .max(2000),
});

router.use(authenticate, requireInternalTenant);

// Proveedores, compras y cambios de precios (migración 004)
router.use(require("./compras.routes")(upload));
// Facturación electrónica ARCA (migración 005)
router.use(require("./facturacion.routes")());
// Varios depósitos y traspasos (migración 011)
router.use(require("./depositos.routes")());
// Mercado Pago de la distribuidora (migración 024)
router.use(require("./mercadopago.routes").internas());
// Comisiones de vendedores (migración 010)
router.use(require("./comisiones.routes")());
// Caja diaria, gastos y rentabilidad (migración 009)
router.use(require("./finanzas.routes")());
// Depósito: vencimientos, ajustes, conteos y envases (migración 008)
router.use(require("./deposito.routes")());
// Promociones y bonificaciones (migración 007)
router.use(require("./promociones.routes")());
// Cheques y conciliación bancaria (migración 006)
router.use(require("./cobros.routes")(upload));

// Categorías y Productos
router.get("/categorias", catalogoController.getCategorias);
router.post(
  "/categorias",
  requireRole("SUPERADMIN", "ADMIN"),
  validate(createCategoriaSchema),
  catalogoController.postCategoria,
);

router.get("/productos", catalogoController.getProductosInterno);
// Códigos de barras: buscar lo que leyó el lector, imprimir etiquetas y dar códigos internos
router.get("/productos/por-codigo/:codigo", async (req, res, next) => {
  try {
    const r = await require("../services/codigos.service").buscar(req.distribuidoraId, req.params.codigo);
    if (!r) return res.status(404).json({ success: false, message: `No hay ningún artículo con el código ${String(req.params.codigo).slice(0, 32)}` });
    if (!(await require("../services/permisos.service").deReq(req)).ver_costos) delete r.producto.costo_reposicion;
    return res.json({ success: true, data: r });
  } catch (error) {
    return next(error);
  }
});
router.get("/productos/etiquetas", requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"), async (req, res, next) => {
  try {
    const { buffer } = await require("../services/etiquetasPdf.service").generar(req.distribuidoraId, req.query);
    return enviarPdf(res, buffer, "etiquetas.pdf");
  } catch (error) {
    return next(error);
  }
});
router.post("/productos/codigos-internos", requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"), async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0) : null;
    const r = await catalogoService.generarCodigosInternos(req.distribuidoraId, ids);
    if (r.generados) {
      auditar(req, "CODIGOS_INTERNOS", "producto", null, `${r.generados} artículos con código interno nuevo`);
    }
    return res.json({ success: true, data: r });
  } catch (error) {
    return next(error);
  }
});
router.get(
  "/productos/plantilla-excel",
  catalogoController.descargarPlantillaExcel,
);
router.post(
  "/productos",
  requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"),
  validate(createProductoSchema),
  catalogoController.postProducto,
);
router.patch(
  "/productos/:id",
  requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"),
  validate(updateProductoSchema),
  catalogoController.patchProducto,
);
router.post(
  "/productos/:id/stock",
  requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"),
  validate(ajusteStockSchema),
  catalogoController.postAjusteStock,
);
router.post(
  "/productos/import-excel",
  requireRole("SUPERADMIN", "ADMIN"),
  upload.single("file"),
  catalogoController.importExcel,
);
router.post(
  "/productos/sugerir-precios-ia",
  requireRole("SUPERADMIN", "ADMIN"),
  ...requireIA,
  async (req, res, next) => {
    try {
      const { lista_texto = "", margen_porcentaje = 20 } = req.body || {};
      const data = await aiParserService.sugerirActualizacionListaProveedor(
        req.distribuidoraId,
        lista_texto,
        margen_porcentaje,
      );
      auditar(req, "IA_SUGERIR_PRECIOS", "producto", null, "Sugerencia de precios con IA");
      return sendSuccess(res, data, "Sugerencias de precios generadas");
    } catch (error) {
      next(error);
    }
  },
);
router.post(
  "/productos/aplicar-precios-ia",
  requireRole("SUPERADMIN", "ADMIN"),
  validate(aplicarPreciosSchema),
  async (req, res, next) => {
    try {
      const { actualizados } = await catalogoService.actualizarPreciosLote(
        req.distribuidoraId,
        req.body.items,
      );
      auditar(
        req,
        "PRECIOS_ACTUALIZADOS",
        "producto",
        null,
        `${actualizados} productos con costo y precio mayorista actualizados desde lista de proveedor`,
      );
      return sendSuccess(
        res,
        { actualizados },
        `${actualizados} productos actualizados`,
      );
    } catch (error) {
      next(error);
    }
  },
);

// Comercios Clientes
router.get("/clientes", clienteController.listar);
router.get("/clientes/plantilla-excel", requireRole("SUPERADMIN", "ADMIN"), clienteController.plantillaExcel);
router.post("/clientes/importar", requireRole("SUPERADMIN", "ADMIN"), upload.single("file"), clienteController.importarExcel);
router.post(
  "/clientes",
  requireRole("SUPERADMIN", "ADMIN", "PREVENTISTA"),
  validate(createClienteSchema),
  clienteController.crear,
);
router.patch(
  "/clientes/:id",
  requireRole("SUPERADMIN", "ADMIN"),
  validate(updateClienteSchema),
  clienteController.actualizar,
);

// Pedidos, Comanda Consolidada, Remito PDF, IA WhatsApp, Devoluciones y Facturación Masiva ARCA
router.get("/pedidos", pedidoController.listar);
router.get("/pedidos/hoja-carga", pedidoController.hojaCarga);
router.get("/pedidos/:id", pedidoController.detalle);
router.get("/pedidos/:id/remito-pdf", pedidoController.descargarRemitoPdf);
router.post(
  "/pedidos",
  bloqueaSiVencida(),
  validate(crearPedidoInternoSchema),
  pedidoController.crearInterno,
);
router.post("/pedidos/parse-whatsapp", ...requireIA, async (req, res, next) => {
  try {
    const texto = String(req.body?.texto || "");
    if (!texto.trim()) {
      const err = new Error(
        "Pegá un mensaje de texto de WhatsApp para analizar.",
      );
      err.statusCode = 400;
      throw err;
    }
    if (texto.length > 4000) {
      const err = new Error(
        "El mensaje es demasiado largo (máximo 4000 caracteres). Pegalo en partes.",
      );
      err.statusCode = 400;
      throw err;
    }
    const data = await aiParserService.parsearPedidoTextoWhatsApp(
      req.distribuidoraId,
      texto,
    );
    auditar(req, "IA_PEDIDO_WHATSAPP", "pedido", null, "Mensaje de WhatsApp interpretado con IA");
    return sendSuccess(res, data, "Pedido procesado por IA");
  } catch (error) {
    next(error);
  }
});
router.patch(
  "/pedidos/:id/estado",
  requireRole("SUPERADMIN", "ADMIN", "DEPOSITO", "REPARTIDOR"),
  validate(cambiarEstadoPedidoSchema),
  pedidoController.cambiarEstado,
);
router.post(
  "/pedidos/:id/devoluciones",
  requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"),
  async (req, res, next) => {
    try {
      const result = await devolucionService.procesarDevolucion(
        req.distribuidoraId,
        Number(req.params.id),
        req.user.userId,
        req.body,
      );
      auditar(
        req,
        "DEVOLUCION",
        "pedido",
        result.pedido_id,
        `Devolución en ${result.numero_pedido}: crédito $${result.monto_acreditado}`,
      );
      return sendSuccess(
        res,
        result,
        "Devolución registrada y stock/saldo actualizados",
      );
    } catch (error) {
      next(error);
    }
  },
);
// Cuentas Corrientes y Cobranzas
router.get("/cuentas-corrientes/resumen", pedidoController.getResumenDeudores);
router.get(
  "/cuentas-corrientes/:clienteId",
  pedidoController.getCuentaCorrienteCliente,
);
router.post(
  "/cuentas-corrientes/cobranzas",
  validate(registrarCobranzaSchema),
  pedidoController.postCobranza,
);

// Primeros pasos y plan contratado (Administración)
router.get("/onboarding", requireRole("SUPERADMIN", "ADMIN"), async (req, res, next) => {
  try {
    return sendSuccess(res, await onboardingService.estado(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});

router.get("/plan", requireRole("SUPERADMIN", "ADMIN"), async (req, res, next) => {
  try {
    return sendSuccess(res, await onboardingService.plan(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});

// Inteligencia comercial (add-on de IA): reposición, alertas y resumen semanal
const conIA = requireAddon("hasAiAddon", "La inteligencia comercial");

router.get("/inteligencia/reposicion", requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"), conIA, async (req, res, next) => {
  try {
    return sendSuccess(res, await inteligenciaService.reposicion(req.distribuidoraId, req.query));
  } catch (error) {
    next(error);
  }
});

router.get("/inteligencia/alertas", requireRole("SUPERADMIN", "ADMIN"), conIA, async (req, res, next) => {
  try {
    return sendSuccess(res, await inteligenciaService.alertas(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});

router.post("/inteligencia/asistente", requireRole("SUPERADMIN", "ADMIN"), ...requireIA, async (req, res, next) => {
  try {
    const r = await require("../services/asistente.service").responder({
      mensaje: req.body?.mensaje,
      historial: req.body?.historial,
      distribuidoraId: req.distribuidoraId,
      nombre: req.tenant.nombreFantasia,
    });
    auditar(req, "IA_ASISTENTE", "distribuidora", req.distribuidoraId, "Consulta al asistente");
    return sendSuccess(res, r);
  } catch (error) {
    next(error);
  }
});

router.post("/inteligencia/resumen-semanal", requireRole("SUPERADMIN", "ADMIN"), ...requireIA, async (req, res, next) => {
  try {
    const dist = await documentosPdfService.distribuidora(req.distribuidoraId);
    const r = await inteligenciaService.resumenSemanal(req.distribuidoraId, {
      redactor: aiParserService.ai ? (datos) => aiParserService.redactarResumenSemanal(datos, dist.nombre_fantasia) : null,
    });
    if (!aiParserService.ai) r.motivo = "Falta configurar la clave de inteligencia artificial en el servidor.";
    if (r.texto) auditar(req, "IA_RESUMEN_SEMANAL", "distribuidora", req.distribuidoraId, "Resumen semanal redactado con IA");
    return sendSuccess(res, r);
  } catch (error) {
    next(error);
  }
});

// Documentos PDF: recibo de cobro, estado de cuenta y enlaces para WhatsApp
const conCuentas = requireRole("SUPERADMIN", "ADMIN", "PREVENTISTA", "REPARTIDOR");

function enviarPdf(res, buffer, nombre) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${nombre}"`);
  res.setHeader("Cache-Control", "private, no-store");
  return res.send(buffer);
}

router.get("/cuentas-corrientes/recibos/:id/pdf", conCuentas, async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const buffer = await documentosPdfService.recibo(req.distribuidoraId, id);
    return enviarPdf(res, buffer, `recibo-${numeroRecibo(id)}.pdf`);
  } catch (error) {
    next(error);
  }
});

router.get("/cuentas-corrientes/:clienteId/estado-pdf", conCuentas, async (req, res, next) => {
  try {
    const r = await documentosPdfService.estadoCuenta(req.distribuidoraId, Number.parseInt(req.params.clienteId, 10), {
      desde: req.query.desde,
      hasta: req.query.hasta,
    });
    return enviarPdf(res, r.buffer, `estado-de-cuenta-${r.hasta}.pdf`);
  } catch (error) {
    next(error);
  }
});

/**
 * Enlace firmado (30 días) para mandar un documento por WhatsApp, con el texto del
 * mensaje y el número del comercio en formato wa.me cuando se puede interpretar.
 */
router.post("/documentos/enlace", async (req, res, next) => {
  try {
    const tipo = req.body?.tipo;
    const id = Number.parseInt(req.body?.id, 10);
    if (!["remito", "recibo", "estado", "presupuesto"].includes(tipo) || !Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: "Documento inválido" });
    }
    if (tipo !== "remito" && !["SUPERADMIN", "ADMIN", "PREVENTISTA", "REPARTIDOR"].includes(req.user.role)) {
      return res.status(403).json({ success: false, message: "No tenés permiso para este documento" });
    }

    const dist = await documentosPdfService.distribuidora(req.distribuidoraId);
    let datos;
    const extra = {};
    if (tipo === "remito") {
      const { pedido } = await documentosPdfService.datosRemito(req.distribuidoraId, id);
      if (req.body?.formato === "ticket") extra.f = "ticket";
      datos = {
        comercio: pedido.cliente_nombre,
        telefono: pedido.cliente_telefono,
        texto: `te enviamos el remito ${pedido.numero_pedido} por $ ${importePdf(pedido.total)}.`,
      };
    } else if (tipo === "presupuesto") {
      const p = await require("../services/presupuestos.service").obtener(req.distribuidoraId, id, undefined, await alcancePresupuestos(req));
      const [a, m, d] = p.vence_el.split("-");
      datos = {
        comercio: p.cliente,
        telefono: p.telefono,
        texto: `te enviamos el presupuesto ${p.numero_texto} por $ ${importePdf(p.total)}, válido hasta el ${d}/${m}/${a}.`,
      };
    } else if (tipo === "recibo") {
      const [[m]] = await pool.query(
        `SELECT m.id, m.monto, c.nombre_fantasia, c.telefono
         FROM cuenta_corriente_movimientos m JOIN clientes_comercios c ON c.id = m.cliente_comercio_id
         WHERE m.id = ? AND m.distribuidora_id = ? AND m.tipo = 'CREDITO_PAGO' LIMIT 1`,
        [id, req.distribuidoraId],
      );
      if (!m) return res.status(404).json({ success: false, message: "Recibo no encontrado" });
      datos = {
        comercio: m.nombre_fantasia,
        telefono: m.telefono,
        texto: `te enviamos el recibo ${numeroRecibo(m.id)} por tu pago de $ ${importePdf(m.monto)}. ¡Gracias!`,
      };
    } else {
      const [[c]] = await pool.query(
        `SELECT nombre_fantasia, telefono, current_balance FROM clientes_comercios
         WHERE id = ? AND distribuidora_id = ? AND deleted_at IS NULL LIMIT 1`,
        [id, req.distribuidoraId],
      );
      if (!c) return res.status(404).json({ success: false, message: "Comercio cliente no encontrado" });
      if (fechaValida(req.body?.desde)) extra.de = req.body.desde;
      if (fechaValida(req.body?.hasta)) extra.ha = req.body.hasta;
      datos = {
        comercio: c.nombre_fantasia,
        telefono: c.telefono,
        texto: `te enviamos tu estado de cuenta. Saldo actual: $ ${importePdf(c.current_balance)}.`,
      };
    }

    const token = firmarEnlace({ tipo, distribuidoraId: req.distribuidoraId, id, extra });
    const base = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
    const url = `${base}/api/v1/public/documentos/${token}`;
    const mensaje = `Hola ${datos.comercio}, ${datos.texto}\n${url}\n\n${dist.nombre_fantasia}`;
    const numero = telefonoWhatsApp(datos.telefono);
    return sendSuccess(res, {
      url,
      vence_en_dias: DIAS_VALIDEZ,
      mensaje,
      telefono_whatsapp: numero,
      whatsapp_url: `https://wa.me/${numero || ""}?text=${encodeURIComponent(mensaje)}`,
    });
  } catch (error) {
    next(error);
  }
});

// Presupuestos (migración 016): administración y preventistas
const conPresupuestos = requireRole("SUPERADMIN", "ADMIN", "PREVENTISTA");
const presupuestos = () => require("../services/presupuestos.service");
const permisosDe = async (req) => ({ rol: req.user.role, ...(await require("../services/permisos.service").deReq(req)) });
// Sin el permiso "ver presupuestos de otros", cada vendedor ve solo los suyos
const alcancePresupuestos = async (req) => ((await require("../services/permisos.service").deReq(req)).ver_presupuestos_de_otros ? null : req.user.userId);
const idValido = (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ success: false, message: "Presupuesto inválido" });
    return null;
  }
  return id;
};
router.get("/presupuestos", conPresupuestos, async (req, res, next) => {
  try {
    return sendSuccess(res, await presupuestos().listar(req.distribuidoraId, { estado: String(req.query.estado || ""), q: String(req.query.q || "") }, await alcancePresupuestos(req)));
  } catch (error) {
    next(error);
  }
});
router.post("/presupuestos/calcular", conPresupuestos, async (req, res, next) => {
  try {
    return sendSuccess(res, await presupuestos().calcular(req.distribuidoraId, await permisosDe(req), req.body));
  } catch (error) {
    next(error);
  }
});
router.post("/presupuestos", conPresupuestos, bloqueaSiVencida(), async (req, res, next) => {
  try {
    const p = await presupuestos().crear(req.distribuidoraId, req.user.userId, await permisosDe(req), req.body);
    auditar(req, "PRESUPUESTO_CREAR", "presupuesto", p.id, `${p.numero_texto} para ${p.cliente} por $${p.total.toLocaleString("es-AR")}`);
    return sendSuccess(res, p, "Presupuesto guardado", 201);
  } catch (error) {
    next(error);
  }
});
router.get("/presupuestos/:id", conPresupuestos, async (req, res, next) => {
  try {
    const id = idValido(req, res);
    if (!id) return;
    return sendSuccess(res, await presupuestos().obtener(req.distribuidoraId, id, undefined, await alcancePresupuestos(req)));
  } catch (error) {
    next(error);
  }
});
router.put("/presupuestos/:id", conPresupuestos, async (req, res, next) => {
  try {
    const id = idValido(req, res);
    if (!id) return;
    const p = await presupuestos().actualizar(req.distribuidoraId, id, await permisosDe(req), req.body, await alcancePresupuestos(req));
    auditar(req, "PRESUPUESTO_EDITAR", "presupuesto", id, `${p.numero_texto}: $${p.total.toLocaleString("es-AR")}`);
    return sendSuccess(res, p);
  } catch (error) {
    next(error);
  }
});
router.patch("/presupuestos/:id/estado", conPresupuestos, async (req, res, next) => {
  try {
    const id = idValido(req, res);
    if (!id) return;
    const p = await presupuestos().cambiarEstado(req.distribuidoraId, id, req.body, await alcancePresupuestos(req));
    auditar(req, "PRESUPUESTO_ESTADO", "presupuesto", id, `${p.numero_texto}: ${p.estado}`);
    return sendSuccess(res, p);
  } catch (error) {
    next(error);
  }
});
router.post("/presupuestos/:id/pedido", conPresupuestos, bloqueaSiVencida(), async (req, res, next) => {
  try {
    const id = idValido(req, res);
    if (!id) return;
    const r = await presupuestos().pasarAPedido(req.distribuidoraId, id, req.user.userId, req.body, req.user.role, await alcancePresupuestos(req));
    auditar(req, "PRESUPUESTO_A_PEDIDO", "presupuesto", id, `${r.presupuesto.numero_texto} → pedido ${r.pedido.numeroPedido} (precios ${r.precios === "presupuesto" ? "del presupuesto" : "de hoy"})`);
    return sendSuccess(res, r, "Pedido cargado desde el presupuesto", 201);
  } catch (error) {
    next(error);
  }
});
router.get("/presupuestos/:id/pdf", conPresupuestos, async (req, res, next) => {
  try {
    const id = idValido(req, res);
    if (!id) return;
    await presupuestos().obtener(req.distribuidoraId, id, undefined, await alcancePresupuestos(req));
    const { buffer, numero } = await documentosPdfService.presupuesto(req.distribuidoraId, id);
    return enviarPdf(res, buffer, `presupuesto-${numero}.pdf`);
  } catch (error) {
    next(error);
  }
});

// Cobranza: antigüedad de la deuda y recordatorio por WhatsApp (texto editable con la migración 015)
router.get("/cobranza/antiguedad", conCuentas, async (req, res, next) => {
  try {
    return sendSuccess(res, await require("../services/cobranza.service").antiguedad(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});
router.post("/cobranza/recordatorio/:id", conCuentas, async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Comercio inválido" });
    const base = process.env.PUBLIC_API_URL || `${req.protocol}://${req.get("host")}`;
    const r = await require("../services/cobranza.service").recordatorio(req.distribuidoraId, req.user.userId, id, base);
    auditar(req, "RECORDATORIO_DEUDA", "cliente_comercio", id, `Recordatorio de deuda a ${r.comercio}`);
    return sendSuccess(res, r);
  } catch (error) {
    next(error);
  }
});
router.get("/cobranza/plantilla", conCuentas, async (req, res, next) => {
  try {
    return sendSuccess(res, await require("../services/cobranza.service").plantilla(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});
router.put("/cobranza/plantilla", requireRole("SUPERADMIN", "ADMIN"), async (req, res, next) => {
  try {
    const r = await require("../services/cobranza.service").guardarPlantilla(req.distribuidoraId, req.body);
    auditar(req, "PLANTILLA_RECORDATORIO", "distribuidora", req.distribuidoraId, r.propia ? "Mensaje de recordatorio editado" : "Mensaje de recordatorio de fábrica");
    return sendSuccess(res, r);
  } catch (error) {
    next(error);
  }
});

// Hoja de Ruta, Asignación de Camión, Cobranza en Calle y Cierre de Rendición
// Orden de reparto (migración 012): ordenar paradas, ubicación de comercios y punto de salida
router.post("/reparto/ordenar", requireRole("SUPERADMIN", "ADMIN", "DEPOSITO", "REPARTIDOR"), async (req, res, next) => {
  try {
    return sendSuccess(res, await repartoService.ordenarParadas(req.distribuidoraId, req.body), "Recorrido ordenado");
  } catch (error) {
    next(error);
  }
});
// POST porque puede guardar el CUIT que se escribió para consultar
router.post("/clientes/:id/bcra", requireRole("SUPERADMIN", "ADMIN"), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Comercio inválido" });
    const r = await require("../services/bcra.service").consultar(req.distribuidoraId, id, req.body?.cuit);
    auditar(req, "BCRA_CONSULTA", "cliente_comercio", id, `Consultó a ${r.comercio} (CUIT ${r.cuit}) en el BCRA`);
    return sendSuccess(res, r);
  } catch (error) {
    next(error);
  }
});
router.put("/clientes/:id/ubicacion", async (req, res, next) => {
  try {
    const r = await repartoService.guardarUbicacion(req.distribuidoraId, Number(req.params.id), req.body);
    auditar(req, "UBICACION_COMERCIO", "cliente_comercio", r.id, `${r.lat}, ${r.lng}`);
    return sendSuccess(res, r, "Ubicación guardada");
  } catch (error) {
    next(error);
  }
});
router.get("/reparto/base", async (req, res, next) => {
  try {
    return sendSuccess(res, { habilitado: await repartoService.conOrden(), base: await repartoService.base(req.distribuidoraId) });
  } catch (error) {
    next(error);
  }
});
router.put("/reparto/base", requireRole("SUPERADMIN", "ADMIN"), requiereMigracion(["reparto_base"], "012"), async (req, res, next) => {
  try {
    return sendSuccess(res, await repartoService.guardarBase(req.distribuidoraId, req.body), "Punto de salida guardado");
  } catch (error) {
    next(error);
  }
});
router.get("/reparto/hoja-ruta", async (req, res, next) => {
  try {
    const fecha = req.query.fecha || null;
    const data = await repartoService.obtenerHojaDeRuta(
      req.distribuidoraId,
      fecha,
    );
    return sendSuccess(res, data, "Hoja de ruta por zona generada");
  } catch (error) {
    next(error);
  }
});

router.post(
  "/reparto/asignar-camion",
  requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"),
  async (req, res, next) => {
    try {
      const result = await repartoService.asignarCamionLote(
        req.distribuidoraId,
        req.body,
      );
      auditar(
        req,
        "CAMION_ASIGNADO",
        "pedido",
        null,
        `${result.actualizados} pedidos asignados a ${result.camion_asignado}`,
      );
      return sendSuccess(res, result, "Camión asignado a los pedidos");
    } catch (error) {
      next(error);
    }
  },
);

router.post("/reparto/cobros", async (req, res, next) => {
  try {
    const result = await repartoService.registrarCobroEnCalle(
      req.distribuidoraId,
      req.user.userId,
      req.body,
    );
    auditar(
      req,
      "COBRO_CALLE",
      "cliente_comercio",
      result.comercio_id,
      `Cobro en calle $${result.monto_cobrado} a ${result.comercio_nombre}. Saldo: $${result.nuevo_saldo}`,
    );
    return sendSuccess(res, result, "Cobro registrado en cuenta corriente");
  } catch (error) {
    next(error);
  }
});

router.post(
  "/reparto/rendiciones",
  requireRole("SUPERADMIN", "ADMIN", "DEPOSITO"),
  async (req, res, next) => {
    try {
      const result = await repartoService.cerrarRendicionReparto(
        req.distribuidoraId,
        req.user.userId,
        req.body,
      );
      auditar(
        req,
        "RENDICION_REPARTO",
        "reparto_rendicion",
        result.rendicion_id,
        `Rendición ${result.camion_asignado} ${result.fecha_reparto}: diferencia $${result.diferencia_caja}`,
      );
      return sendSuccess(res, result, "Cierre de reparto registrado");
    } catch (error) {
      next(error);
    }
  },
);

// Dashboard Ejecutivo

// Avisos del día: todo lo pendiente, según el rol
router.get("/avisos", async (req, res, next) => {
  try {
    return res.json({ success: true, data: await require("../services/avisos.service").delDia(req.distribuidoraId, req.user.role) });
  } catch (error) {
    return next(error);
  }
});
router.get(
  "/dashboard/resumen",
  requireRole("SUPERADMIN", "ADMIN"),
  async (req, res, next) => {
    try {
      const data = await dashboardService.obtenerResumenEjecutivo(
        req.distribuidoraId,
      );
      return sendSuccess(res, data, "Resumen ejecutivo generado");
    } catch (error) {
      next(error);
    }
  },
);

// Control de camiones: carga, despacho en bloque y cierre con control de mercadería
const depositoOAdmin = requireRole("SUPERADMIN", "ADMIN", "DEPOSITO");

router.get("/reparto/camiones", depositoOAdmin, async (req, res, next) => {
  try {
    return sendSuccess(res, await camionService.listarCamiones(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});

router.post("/reparto/camiones/despachar", depositoOAdmin, async (req, res, next) => {
  try {
    const r = await camionService.despacharCamion(
      req.distribuidoraId,
      req.user.userId,
      req.user.role,
      req.body?.camion,
    );
    auditar(
      req,
      "DESPACHO_CAMION",
      "camion",
      null,
      `${r.camion}: ${r.despachados.length} pedidos despachados${r.errores.length ? `, ${r.errores.length} con error` : ""}`,
    );
    return sendSuccess(res, r, `${r.despachados.length} pedidos despachados en ${r.camion}`);
  } catch (error) {
    next(error);
  }
});

router.post("/reparto/camiones/cerrar", depositoOAdmin, async (req, res, next) => {
  try {
    const r = await camionService.cerrarCamion(
      req.distribuidoraId,
      req.user.userId,
      req.user.role,
      req.body,
    );
    const m = r.mercaderia;
    auditar(
      req,
      "CIERRE_CAMION",
      "camion",
      null,
      `${r.camion}: ${r.entregados.length} entregados, ${r.reprogramados.length} reprogramados, ${r.anulados.length} anulados. Mercadería: ${m.diferencias.length ? `${m.faltantes.length} faltantes, ${m.sobrantes.length} sobrantes` : "sin diferencias"}${m.sin_contar ? `, ${m.sin_contar} sin contar` : ""}${r.observaciones ? `. Obs.: ${r.observaciones}` : ""}`,
    );
    // Una línea por diferencia, para poder consultarlas por producto
    for (const d of m.diferencias) {
      auditar(
        req,
        d.diferencia < 0 ? "FALTANTE_CAMION" : "SOBRANTE_CAMION",
        "producto",
        d.producto_id,
        `${r.camion}: ${d.sku ? `${d.sku} ` : ""}${d.nombre} esperado ${d.esperado}, contado ${d.contado} (${d.diferencia > 0 ? "+" : ""}${d.diferencia})`,
      );
    }
    return sendSuccess(res, r, `Cierre de ${r.camion} registrado`);
  } catch (error) {
    next(error);
  }
});

// Equipo: usuarios de la distribuidora (solo Administración)
const soloAdmin = requireRole("SUPERADMIN", "ADMIN");

router.get("/usuarios", soloAdmin, async (req, res, next) => {
  try {
    return sendSuccess(res, await usuarioService.listar(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});

router.post("/usuarios", soloAdmin, async (req, res, next) => {
  try {
    const usuario = await usuarioService.crear(req.distribuidoraId, req.body);
    auditar(
      req,
      "USUARIO_CREADO",
      "usuario",
      usuario.id,
      `Alta de ${usuario.full_name} (${usuario.email}) como ${usuario.role}`,
    );
    return sendSuccess(res, usuario, "Usuario creado", 201);
  } catch (error) {
    next(error);
  }
});

router.patch("/usuarios/:id", soloAdmin, async (req, res, next) => {
  try {
    const usuarioId = Number(req.params.id);
    if (!Number.isInteger(usuarioId) || usuarioId <= 0) {
      const err = new Error("Usuario inválido");
      err.statusCode = 400;
      throw err;
    }
    const usuario = await usuarioService.actualizar(
      req.distribuidoraId,
      usuarioId,
      req.body,
      req.user.userId,
    );
    auditar(
      req,
      "USUARIO_ACTUALIZADO",
      "usuario",
      usuarioId,
      `${usuario.full_name}: ${usuario.cambios.join(", ")}`,
    );
    return sendSuccess(res, usuario, "Usuario actualizado");
  } catch (error) {
    next(error);
  }
});

// Papelera (migración 020): eliminar artículos, comercios y proveedores, y restaurar
const papelera = () => require("../services/papelera.service");
for (const [ruta, tipo] of [
  ["productos", "PRODUCTO"],
  ["clientes", "COMERCIO"],
  ["proveedores", "PROVEEDOR"],
]) {
  router.delete(`/${ruta}/:id`, soloAdmin, async (req, res, next) => {
    try {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Identificador inválido" });
      const r = await papelera().eliminar(req.distribuidoraId, req.user.userId, tipo, id);
      auditar(req, "ELIMINADO", tipo.toLowerCase(), id, `${r.nombre} (a la papelera)`);
      return sendSuccess(res, r, `${r.nombre} quedó en la papelera`);
    } catch (error) {
      next(error);
    }
  });
}
router.get("/auditoria", soloAdmin, async (req, res, next) => {
  try {
    return sendSuccess(res, await require("../services/auditoria.service").listar({ ...req.query, distribuidoraId: req.distribuidoraId }));
  } catch (error) {
    next(error);
  }
});
router.get("/papelera", soloAdmin, async (req, res, next) => {
  try {
    return sendSuccess(res, await papelera().listar(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});
router.post("/papelera/:id/restaurar", soloAdmin, async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Identificador inválido" });
    const r = await papelera().restaurar(req.distribuidoraId, req.user.userId, id);
    auditar(req, "RESTAURADO", r.tipo.toLowerCase(), r.id, `${r.tipo_texto}: ${r.nombre}`);
    return sendSuccess(res, r, `${r.tipo_texto} restaurado`);
  } catch (error) {
    next(error);
  }
});

// Mi suscripción (migración 021): lo que la distribuidora paga por el sistema
const suscripciones = () => require("../services/suscripciones.service");
router.get("/suscripcion/estado", async (req, res, next) => {
  try {
    const e = await suscripciones().estado(req.distribuidoraId);
    // Los montos y el vencimiento solo los ve Administración
    return sendSuccess(res, ["ADMIN", "SUPERADMIN"].includes(req.user.role) ? e : { estado: e.estado === "SOLO_LECTURA" ? "SOLO_LECTURA" : "OK" });
  } catch (error) {
    next(error);
  }
});
router.get("/suscripcion", soloAdmin, async (req, res, next) => {
  try {
    return sendSuccess(res, await suscripciones().miSuscripcion(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});
router.post("/suscripcion/informar-pago", soloAdmin, async (req, res, next) => {
  try {
    const r = await suscripciones().informarPago(req.distribuidoraId, req.user.userId, req.body);
    auditar(req, "SUSCRIPCION_PAGO_INFORMADO", "suscripcion", req.distribuidoraId, `Transferencia informada por $${Number(req.body?.monto || 0).toLocaleString("es-AR")}`);
    return sendSuccess(res, r, "Pago informado: te avisamos cuando se acredite");
  } catch (error) {
    next(error);
  }
});

// Permisos finos (migración 017): los míos, y los de cada usuario para Administración
router.get("/mis-permisos", async (req, res, next) => {
  try {
    return sendSuccess(res, await require("../services/permisos.service").deReq(req));
  } catch (error) {
    next(error);
  }
});
router.get("/usuarios/:id/permisos", soloAdmin, async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Usuario inválido" });
    return sendSuccess(res, await require("../services/permisos.service").deUsuarioParaEditar(req.distribuidoraId, id));
  } catch (error) {
    next(error);
  }
});
router.put("/usuarios/:id/permisos", soloAdmin, async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Usuario inválido" });
    const r = await require("../services/permisos.service").guardar(req.distribuidoraId, id, req.body);
    const distintos = r.permisos.filter((p) => p.valor !== p.de_fabrica).map((p) => `${p.titulo}: ${p.tipo === "si_no" ? (p.valor ? "sí" : "no") : `${p.valor}%`}`);
    auditar(req, "PERMISOS_USUARIO", "usuario", id, `${r.usuario.nombre}: ${distintos.length ? distintos.join("; ") : "permisos de fábrica"}`);
    return sendSuccess(res, r, "Permisos guardados");
  } catch (error) {
    next(error);
  }
});

// Configuración de la distribuidora: marca, portal, cobros (solo Administración)
router.get("/configuracion", soloAdmin, async (req, res, next) => {
  try {
    return sendSuccess(res, await configuracionService.obtener(req.distribuidoraId));
  } catch (error) {
    next(error);
  }
});

router.put("/configuracion", soloAdmin, async (req, res, next) => {
  try {
    const { configuracion, cambios } = await configuracionService.actualizar(
      req.distribuidoraId,
      req.body,
    );
    auditar(
      req,
      "CONFIGURACION_ACTUALIZADA",
      "distribuidora",
      req.distribuidoraId,
      `Cambios: ${cambios.join(", ") || "ninguno"}`,
    );
    return sendSuccess(res, configuracion, "Configuración guardada");
  } catch (error) {
    next(error);
  }
});

module.exports = router;
