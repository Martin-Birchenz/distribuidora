const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

const CLAVE = "k".repeat(40);
before(() => {
  process.env.BOT_API_KEY = CLAVE;
  return h.start();
});
after(() => {
  delete process.env.BOT_API_KEY;
  return h.stop();
});

const COMERCIOS = [
  { id: 1, nombre_fantasia: "Autoservicio La Esquina", telefono: "0343 15-412-3456", lista_precio_default: "MAYORISTA", credit_limit: 350000, current_balance: 51500, is_active: 1 },
  { id: 2, nombre_fantasia: "Kiosco El Paso", telefono: "343 499 0000", lista_precio_default: "MINORISTA", credit_limit: 0, current_balance: 0, is_active: 1 },
];

let creados;
beforeEach(() => {
  h.db.reset();
  creados = [];
  h.db.on(/FROM distribuidoras WHERE id = \? AND deleted_at IS NULL LIMIT 1/, [{ id: 2, nombre_fantasia: "Distribuidora Entre Ríos", is_active: 1 }]);
  h.db.on(/FROM clientes_comercios WHERE distribuidora_id = \? AND deleted_at IS NULL AND telefono IS NOT NULL/, COMERCIOS);
});

const pedir = (method, path, { body, clave = CLAVE } = {}) =>
  h.request(method, `/bot/2${path}`, { body, headers: clave ? { Authorization: `Bearer ${clave}` } : {} });

test("sin la clave del bot no responde nada", async () => {
  const res = await pedir("GET", "/contexto?telefono=5493434123456", { clave: "otra" });
  assert.equal(res.status, 401);
  const sin = await pedir("GET", "/contexto?telefono=5493434123456", { clave: null });
  assert.equal(sin.status, 401);
});

test("identifica al comercio aunque el teléfono esté cargado con 0 y 15", async () => {
  const res = await pedir("GET", "/contexto?telefono=5493434123456");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.cliente.nombreFantasia, "Autoservicio La Esquina");
  assert.equal(res.body.data.listaPrecios, "MAYORISTA");
  const nadie = await pedir("GET", "/contexto?telefono=5491100000000");
  assert.equal(nadie.body.data.cliente, null);
  assert.equal(nadie.body.data.listaPrecios, "MINORISTA");
});

test("el catálogo sale con el precio de la lista del comercio", async () => {
  h.db.on(/AS precio FROM productos/, [{ id: 10, sku: "ALM-201", nombre: "Yerba", unidad_venta: "Bulto", stock_actual: 8, precio: "31000.00" }]);
  const res = await pedir("GET", "/productos?telefono=5493434123456");
  assert.equal(res.body.data.lista, "MAYORISTA");
  assert.match(h.db.queries(/AS precio FROM productos/)[0].sql, /precio_mayorista AS precio/);
  assert.equal(res.body.data.productos[0].precio, 31000);
});

test("pedido de un comercio conocido: pasa por el servicio de pedidos con su lista y cuenta corriente", async () => {
  const pedidoService = require("../src/services/pedido.service");
  const original = pedidoService.crearPedidoTransaccional;
  pedidoService.crearPedidoTransaccional = async (args) => {
    creados.push(args);
    return { pedidoId: 77, numeroPedido: "P-000077", estado: "CONFIRMADO", total: 62000 };
  };
  try {
    const res = await pedir("POST", "/pedidos", {
      body: {
        telefono: "5493434123456",
        referencia: "borrador_12345678",
        items: [
          { producto_id: 10, cantidad: 1 },
          { producto_id: 10, cantidad: 1 },
        ],
      },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.numeroPedido, "P-000077");
    const [args] = creados;
    assert.equal(args.payload.cliente_comercio_id, 1);
    assert.equal(args.payload.condicion_pago, "CUENTA_CORRIENTE");
    assert.equal(args.payload.origen, "WHATSAPP_IA");
    assert.equal(args.usarListaDelCliente, true);
    assert.equal(args.revisionObligatoria, false);
    assert.deepEqual(args.payload.items, [{ producto_id: 10, cantidad: 2 }], "renglones repetidos unificados");
    assert.equal(args.payload.client_ref, "wa-borrador_12345678");
    const audit = h.db.queries(/INSERT INTO audit_logs/)[0];
    assert.match(audit.params[5], /P-000077 por WhatsApp de Autoservicio La Esquina/);
  } finally {
    pedidoService.crearPedidoTransaccional = original;
  }
});

test("pedido de un número desconocido: queda a aprobar, a precio minorista y de contado", async () => {
  const pedidoService = require("../src/services/pedido.service");
  const original = pedidoService.crearPedidoTransaccional;
  pedidoService.crearPedidoTransaccional = async (args) => {
    creados.push(args);
    return { pedidoId: 78, numeroPedido: "P-000078", estado: "PENDIENTE_APROBACION", total: 5000 };
  };
  try {
    const res = await pedir("POST", "/pedidos", { body: { telefono: "5491100000000", items: [{ producto_id: 10, cantidad: 1 }] } });
    assert.equal(res.body.data.clienteNuevo, true);
    assert.equal(res.body.data.superaCredito, false);
    const [args] = creados;
    assert.equal(args.revisionObligatoria, true);
    assert.equal(args.payload.lista_aplicada, "MINORISTA");
    assert.equal(args.payload.condicion_pago, "CONTADO_ENTREGA");
    assert.equal(args.payload.guest_telefono, "5491100000000");
  } finally {
    pedidoService.crearPedidoTransaccional = original;
  }
});

test("sin stock: el bot recibe el motivo para explicárselo al comercio", async () => {
  const pedidoService = require("../src/services/pedido.service");
  const original = pedidoService.crearPedidoTransaccional;
  pedidoService.crearPedidoTransaccional = async () => {
    const e = new Error('Stock insuficiente para "Yerba". Disponible: 1, solicitado: 5');
    e.statusCode = 400;
    throw e;
  };
  try {
    const res = await pedir("POST", "/pedidos", { body: { telefono: "5493434123456", items: [{ producto_id: 10, cantidad: 5 }] } });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.ok, false);
    assert.match(res.body.data.motivo, /Stock insuficiente/);
  } finally {
    pedidoService.crearPedidoTransaccional = original;
  }
});

test("pedido a aprobar por número nuevo no descuenta stock ni deuda (servicio real)", async () => {
  // Servicio real con base simulada: el pedido queda PENDIENTE_APROBACION
  h.db.on(/FROM productos WHERE id = \? AND distribuidora_id = \?/, [
    { id: 10, sku: "ALM-201", nombre: "Yerba", unidad_venta: "Bulto", stock_actual: 9, is_active: 1, precio_lista: "5000.00" },
  ]);
  h.db.on(/FOR UPDATE/, [{ id: 2, ultimo_numero_pedido: 77 }]);
  h.db.on(/^INSERT INTO pedidos/, { insertId: 79 });
  h.db.on(/^INSERT INTO pedido_items/, { insertId: 1 });
  const res = await pedir("POST", "/pedidos", { body: { telefono: "5491100000000", items: [{ producto_id: 10, cantidad: 1 }] } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.estado, "PENDIENTE_APROBACION");
  assert.equal(h.db.queries(/UPDATE productos SET stock_actual = stock_actual - \?/).length, 0);
  assert.equal(h.db.queries(/INSERT INTO cuenta_corriente_movimientos/).length, 0);
});
