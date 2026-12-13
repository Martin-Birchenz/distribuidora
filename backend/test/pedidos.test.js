const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { publicOrderLimiter } = require("../src/middlewares/rateLimit.middleware");

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  publicOrderLimiter.reset();
});

function clienteYProducto({ lista = "MAYORISTA", balance = 0, limite = 0 } = {}) {
  h.db.on(/FROM clientes_comercios WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    {
      id: 50,
      nombre_fantasia: "Almacén Don Pepe",
      credit_limit: limite,
      current_balance: balance,
      is_active: 1,
      lista_precio_default: lista,
    },
  ]);
  h.db.on(/FROM productos WHERE id = \? AND distribuidora_id = \?/, (params, sql) => {
    const col = sql.match(/(precio_\w+) AS precio_lista/)[1];
    const precios = { precio_minorista: 150, precio_mayorista: 120, precio_especial: 100 };
    return [
      {
        id: params[0],
        sku: `SKU-${params[0]}`,
        nombre: "Yerba 1kg",
        unidad_venta: "Bulto",
        stock_actual: 100,
        is_active: 1,
        precio_lista: precios[col],
      },
    ];
  });
  h.db.on(/AS total_pendiente/, [{ total_pendiente: 0 }]);
  h.db.on(/^INSERT INTO pedidos/, { insertId: 900, affectedRows: 1 });
}

test("preventa: el payload que envía el frontend es aceptado", async () => {
  h.tenantActivo();
  clienteYProducto();
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("ADMIN"),
    body: {
      cliente_comercio_id: 50,
      lista_aplicada: "MAYORISTA",
      condicion_pago: "CONTADO_ENTREGA",
      items: [{ producto_id: 1, cantidad: 2 }],
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.total, 240);
  assert.equal(res.body.data.estado, "CONFIRMADO");
});

test("preventa: el preventista no puede aplicar una lista distinta a la del comercio", async () => {
  h.tenantActivo();
  clienteYProducto({ lista: "MAYORISTA" });
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("PREVENTISTA"),
    body: {
      cliente_comercio_id: 50,
      lista_aplicada: "ESPECIAL",
      condicion_pago: "CONTADO_ENTREGA",
      items: [{ producto_id: 1, cantidad: 1 }],
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.listaAplicada, "MAYORISTA");
  assert.equal(res.body.data.total, 120);
});

test("preventa: un administrador sí puede aplicar otra lista", async () => {
  h.tenantActivo();
  clienteYProducto({ lista: "MAYORISTA" });
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("ADMIN"),
    body: {
      cliente_comercio_id: 50,
      lista_aplicada: "ESPECIAL",
      condicion_pago: "CONTADO_ENTREGA",
      items: [{ producto_id: 1, cantidad: 1 }],
    },
  });
  assert.equal(res.body.data.listaAplicada, "ESPECIAL");
  assert.equal(res.body.data.total, 100);
});

test("pedido: renglones repetidos del mismo producto se unifican", async () => {
  h.tenantActivo();
  clienteYProducto();
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("ADMIN"),
    body: {
      cliente_comercio_id: 50,
      lista_aplicada: "MAYORISTA",
      condicion_pago: "CONTADO_ENTREGA",
      items: [
        { producto_id: 1, cantidad: 2 },
        { producto_id: 1, cantidad: 3 },
      ],
    },
  });
  assert.equal(res.status, 201);
  const inserts = h.db.queries(/^INSERT INTO pedido_items/);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].params[5], 5);
});

test("pedido en cuenta corriente que supera el límite queda retenido sin mover stock", async () => {
  h.tenantActivo();
  clienteYProducto({ balance: 900, limite: 1000 });
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("PREVENTISTA"),
    body: {
      cliente_comercio_id: 50,
      lista_aplicada: "MAYORISTA",
      condicion_pago: "CUENTA_CORRIENTE",
      items: [{ producto_id: 1, cantidad: 2 }],
    },
  });
  assert.equal(res.body.data.estado, "PENDIENTE_APROBACION");
  assert.equal(h.db.queries(/UPDATE productos SET stock_actual/).length, 0);
  assert.equal(h.db.queries(/INSERT INTO cuenta_corriente_movimientos/).length, 0);
});

test("portal: el comercio logueado no puede elegir la lista ESPECIAL", async () => {
  h.tenantActivo();
  clienteYProducto({ lista: "MAYORISTA" });
  const res = await h.request("POST", "/public/t/distri-test/pedidos", {
    token: h.comercioToken(50),
    body: {
      lista_aplicada: "ESPECIAL",
      condicion_pago: "CUENTA_CORRIENTE",
      items: [{ producto_id: 1, cantidad: 1 }],
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.listaAplicada, "MAYORISTA");
});

test("portal: un invitado compra a precio minorista y debe dejar contacto", async () => {
  h.tenantActivo();
  clienteYProducto();
  const sinContacto = await h.request("POST", "/public/t/distri-test/pedidos", {
    body: { lista_aplicada: "ESPECIAL", items: [{ producto_id: 1, cantidad: 1 }] },
  });
  assert.equal(sinContacto.status, 400);

  const ok = await h.request("POST", "/public/t/distri-test/pedidos", {
    body: {
      lista_aplicada: "ESPECIAL",
      condicion_pago: "CUENTA_CORRIENTE",
      guest_nombre: "Juan",
      guest_telefono: "3511234567",
      guest_direccion: "Calle 123",
      items: [{ producto_id: 1, cantidad: 1 }],
    },
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.data.listaAplicada, "MINORISTA");
  assert.equal(ok.body.data.total, 150);
  const [insert] = h.db.queries(/^INSERT INTO pedidos/);
  assert.ok(insert.params.includes("CONTADO_ENTREGA"), "un invitado no puede comprar en cuenta corriente");
});

function pedidoEnEstado(estado, { netoDebitado = 500 } = {}) {
  h.db.on(/AS neto/, [{ neto: netoDebitado }]);
  h.db.on(/SELECT \* FROM pedidos WHERE id = \?/, [
    {
      id: 10,
      numero_pedido: "PED-1",
      estado,
      total: 500,
      cliente_comercio_id: 50,
      condicion_pago: "CUENTA_CORRIENTE",
    },
  ]);
  h.db.on(/FROM pedido_items WHERE pedido_id/, [
    { producto_id: 1, cantidad: 2, nombre_snapshot: "Yerba" },
  ]);
  h.db.on(/SELECT stock_actual FROM productos/, [{ stock_actual: 50 }]);
  h.db.on(/SELECT current_balance FROM clientes_comercios/, [{ current_balance: 1000 }]);
}

test("estados: un pedido entregado no puede volver a confirmado", async () => {
  h.tenantActivo();
  pedidoEnEstado("ENTREGADO");
  const res = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("ADMIN"),
    body: { estado: "CONFIRMADO" },
  });
  assert.equal(res.status, 400);
  assert.equal(h.db.queries(/UPDATE pedidos SET estado/).length, 0);
});

test("estados: un pedido retenido por crédito no se puede despachar sin aprobar", async () => {
  h.tenantActivo();
  pedidoEnEstado("PENDIENTE_APROBACION");
  const res = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("ADMIN"),
    body: { estado: "DESPACHADO" },
  });
  assert.equal(res.status, 403);
});

test("estados: depósito no puede aprobar crédito, administración sí", async () => {
  h.tenantActivo();
  pedidoEnEstado("PENDIENTE_APROBACION");
  const deposito = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("DEPOSITO"),
    body: { estado: "CONFIRMADO" },
  });
  assert.equal(deposito.status, 403);

  h.db.reset();
  h.tenantActivo();
  pedidoEnEstado("PENDIENTE_APROBACION");
  const admin = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("ADMIN"),
    body: { estado: "CONFIRMADO" },
  });
  assert.equal(admin.status, 200);
  const [mov] = h.db.queries(/INSERT INTO cuenta_corriente_movimientos/);
  assert.ok(mov, "la aprobación debe debitar la cuenta corriente");
  assert.deepEqual(mov.params.slice(-3, -1), [1000, 1500]);
});

test("estados: cancelar un pedido confirmado repone stock y acredita la cuenta", async () => {
  h.tenantActivo();
  pedidoEnEstado("CONFIRMADO");
  const res = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("DEPOSITO"),
    body: { estado: "CANCELADO" },
  });
  assert.equal(res.status, 200);
  assert.equal(h.db.queries(/stock_actual = stock_actual \+/).length, 1);
  assert.match(
    h.db.queries(/INSERT INTO cuenta_corriente_movimientos/)[0].sql,
    /NOTA_CREDITO_DEVOLUCION/,
  );
});

test("estados: solo administración cancela un pedido ya despachado", async () => {
  h.tenantActivo();
  pedidoEnEstado("DESPACHADO");
  const res = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("DEPOSITO"),
    body: { estado: "CANCELADO" },
  });
  assert.equal(res.status, 403);
});

test("estados: la hoja de ruta puede marcar entregado un pedido confirmado", async () => {
  h.tenantActivo();
  pedidoEnEstado("CONFIRMADO");
  const res = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("DEPOSITO"),
    body: { estado: "ENTREGADO" },
  });
  assert.equal(res.status, 200);
  assert.equal(h.db.queries(/stock_actual = stock_actual/).length, 0, "entregar no mueve stock");
});

test("estados: el repartidor solo puede marcar entregas", async () => {
  h.tenantActivo();
  pedidoEnEstado("DESPACHADO");
  const cancelar = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("REPARTIDOR"),
    body: { estado: "CANCELADO" },
  });
  assert.equal(cancelar.status, 403);

  h.db.reset();
  h.tenantActivo();
  pedidoEnEstado("DESPACHADO");
  const entregar = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("REPARTIDOR"),
    body: { estado: "ENTREGADO" },
  });
  assert.equal(entregar.status, 200);
});

test("cancelar un pedido que nunca se debitó (cargado por un sistema externo) no acredita la cuenta", async () => {
  h.tenantActivo();
  pedidoEnEstado("DESPACHADO", { netoDebitado: 0 });
  const res = await h.request("PATCH", "/internal/pedidos/10/estado", {
    token: h.staffToken("ADMIN"),
    body: { estado: "CANCELADO" },
  });
  assert.equal(res.status, 200);
  assert.equal(h.db.queries(/INSERT INTO cuenta_corriente_movimientos/).length, 0);
  assert.equal(h.db.queries(/UPDATE clientes_comercios SET current_balance/).length, 0);
});
