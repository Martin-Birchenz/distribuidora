const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { escribirXlsx } = require("../src/utils/planilla");
const h = require("./helpers");
const catalogoService = require("../src/services/catalogo.service");

before(() => h.start());
after(() => h.stop());
beforeEach(() => h.db.reset());

const COLUMNAS_MOVIMIENTO =
  /INSERT INTO cuenta_corriente_movimientos \( distribuidora_id, cliente_comercio_id, pedido_id, registrado_por_user_id, tipo, (metodo_pago, )?monto, saldo_anterior, saldo_posterior, observaciones \)/;

test("devolución en cuenta corriente registra el movimiento con las columnas estándar", async () => {
  h.tenantActivo();
  h.db.on(/FROM pedidos WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 10, numero_pedido: "PED-1", cliente_comercio_id: 50, condicion_pago: "CUENTA_CORRIENTE", estado: "ENTREGADO", total: 1000 },
  ]);
  h.db.on(/FROM pedido_items WHERE pedido_id = \? FOR UPDATE/, [
    { id: 1, producto_id: 3, nombre_snapshot: "Gaseosa", cantidad: 10, precio_unitario: 100, subtotal: 1000 },
  ]);
  h.db.on(/SELECT current_balance FROM clientes_comercios/, [{ current_balance: 1000 }]);
  h.db.on(/AS neto/, [{ neto: 1000 }]);

  const res = await h.request("POST", "/internal/pedidos/10/devoluciones", {
    token: h.staffToken("DEPOSITO"),
    body: { motivo: "Botellas rotas", items: [{ producto_id: 3, cantidad_devuelta: 2 }] },
  });

  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.monto_acreditado, 200);
  assert.equal(res.body.data.saldo_cuenta_corriente, 800);
  const [mov] = h.db.queries(/INSERT INTO cuenta_corriente_movimientos/);
  assert.match(mov.sql, COLUMNAS_MOVIMIENTO);
  assert.match(mov.sql, /'NOTA_CREDITO_DEVOLUCION'/);
  assert.deepEqual(mov.params.slice(4, 7), [200, 1000, 800]);
});

test("no se puede devolver más de lo pedido", async () => {
  h.tenantActivo();
  h.db.on(/FROM pedidos WHERE id = \?/, [
    { id: 10, numero_pedido: "PED-1", cliente_comercio_id: 50, condicion_pago: "CONTADO_ENTREGA", estado: "ENTREGADO", total: 1000 },
  ]);
  h.db.on(/FROM pedido_items WHERE pedido_id/, [
    { id: 1, producto_id: 3, nombre_snapshot: "Gaseosa", cantidad: 1, precio_unitario: 100 },
  ]);
  const res = await h.request("POST", "/internal/pedidos/10/devoluciones", {
    token: h.staffToken("ADMIN"),
    body: { motivo: "Error", items: [{ producto_id: 3, cantidad_devuelta: 5 }] },
  });
  assert.equal(res.status, 400);
  assert.ok(h.db.queries(/^ROLLBACK$/).length >= 1);
});

test("cobro en calle registra el movimiento con las columnas estándar", async () => {
  h.tenantActivo();
  h.db.on(/SELECT id, nombre_fantasia, current_balance FROM clientes_comercios/, [
    { id: 50, nombre_fantasia: "Kiosco", current_balance: 3000 },
  ]);
  const res = await h.request("POST", "/internal/reparto/cobros", {
    token: h.staffToken("PREVENTISTA"),
    body: { cliente_comercio_id: 50, monto: 1200.5, metodo_pago: "TRANSFERENCIA" },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.nuevo_saldo, 1799.5);
  const [mov] = h.db.queries(/INSERT INTO cuenta_corriente_movimientos/);
  assert.match(mov.sql, COLUMNAS_MOVIMIENTO);
  assert.match(mov.sql, /'CREDITO_PAGO'/);
  assert.equal(mov.params[4], "TRANSFERENCIA");
});

test("las acciones sensibles quedan en auditoría", async () => {
  h.tenantActivo();
  h.db.on(/SELECT id, nombre_fantasia, current_balance FROM clientes_comercios/, [
    { id: 50, nombre_fantasia: "Kiosco", current_balance: 3000 },
  ]);
  await h.request("POST", "/internal/reparto/cobros", {
    token: h.staffToken("PREVENTISTA"),
    body: { cliente_comercio_id: 50, monto: 100 },
  });
  const [audit] = h.db.queries(/INSERT INTO audit_logs/);
  assert.ok(audit);
  assert.equal(audit.params[2], "COBRO_CALLE");
  assert.equal(audit.params[1], 7);
});

function excelBuffer(rows) {
  return escribirXlsx(rows, "Hoja1");
}

test("importar una lista de precios sin columna de stock no modifica el stock", async () => {
  h.db.on(/SELECT id, sku FROM productos/, [{ id: 5, sku: "BEB-001" }]);
  h.db.on(/FROM categorias WHERE distribuidora_id/, [{ id: 1, nombre_lower: "general" }]);

  const result = await catalogoService.importarDesdeExcel(
    1,
    excelBuffer([{ Codigo: "BEB-001", "Precio Mayorista": "$ 12.500,00" }]),
  );

  assert.equal(result.actualizados, 1);
  const [upd] = h.db.queries(/^UPDATE productos SET/);
  assert.doesNotMatch(upd.sql, /stock_actual/);
  assert.doesNotMatch(upd.sql, /precio_minorista|costo_reposicion/);
  assert.match(upd.sql, /precio_mayorista = \?/);
  assert.equal(upd.params[0], 12500);
});

test("importar un producto nuevo sin precio se rechaza sin guardar nada", async () => {
  h.db.on(/SELECT id, sku FROM productos/, []);
  await assert.rejects(
    () =>
      catalogoService.importarDesdeExcel(
        1,
        excelBuffer([{ SKU: "NUEVO-1", Nombre: "Producto sin precio", Stock: 10 }]),
      ),
    (err) => {
      assert.equal(err.statusCode, 400);
      assert.equal(err.validationErrors[0].fila, 2);
      return true;
    },
  );
  assert.equal(h.db.queries(/^INSERT INTO productos/).length, 0);
  assert.equal(h.db.queries(/^COMMIT$/).length, 0);
});

test("los errores de importación llegan al frontend con fila y detalle", async () => {
  h.tenantActivo();
  h.db.on(/SELECT id, sku FROM productos/, []);
  const form = new FormData();
  form.append(
    "file",
    new Blob([excelBuffer([{ SKU: "X1", Nombre: "Sin precio" }])]),
    "lista.xlsx",
  );
  const res = await fetch(`${await h.start()}/internal/productos/import-excel`, {
    method: "POST",
    headers: { Authorization: `Bearer ${h.staffToken("ADMIN")}` },
    body: form,
  });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.equal(body.errors[0].fila, 2);
});

test("la hoja de ruta incluye los estados reales del circuito", async () => {
  h.tenantActivo();
  await h.request("GET", "/internal/reparto/hoja-ruta", { token: h.staffToken("DEPOSITO") });
  const [q] = h.db.queries(/FROM pedidos p LEFT JOIN clientes_comercios/);
  assert.match(q.sql, /'CONFIRMADO', 'EN_PREPARACION', 'DESPACHADO'/);
});

test("un pedido de contado no se cobra contra la cuenta corriente", async () => {
  h.tenantActivo();
  h.db.on(/SELECT id, nombre_fantasia, current_balance FROM clientes_comercios/, [
    { id: 50, nombre_fantasia: "Kiosco", current_balance: 0 },
  ]);
  h.db.on(/SELECT id, condicion_pago, cliente_comercio_id FROM pedidos/, [
    { id: 10, condicion_pago: "CONTADO_ENTREGA", cliente_comercio_id: 50 },
  ]);
  const res = await h.request("POST", "/internal/reparto/cobros", {
    token: h.staffToken("REPARTIDOR"),
    body: { cliente_comercio_id: 50, pedido_id: 10, monto: 500 },
  });
  assert.equal(res.status, 400);
  assert.equal(h.db.queries(/INSERT INTO cuenta_corriente_movimientos/).length, 0);
});

test("la rendición espera el contado entregado más los cobros en calle del camión", async () => {
  h.tenantActivo();
  h.db.on(/AS total_contado/, [{ total_contado: 10000 }]);
  h.db.on(/AS total_cobros/, [{ total_cobros: 2500 }]);
  h.db.on(/INSERT INTO reparto_rendiciones/, { insertId: 3 });
  const res = await h.request("POST", "/internal/reparto/rendiciones", {
    token: h.staffToken("ADMIN"),
    body: {
      camion_asignado: "Camión 1",
      fecha_reparto: "2026-12-09",
      efectivo_rendido: 12000,
      transferencia_rendida: 0,
      cheques_rendidos: 0,
    },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.total_esperado, 12500);
  assert.equal(res.body.data.diferencia_caja, -500);
});

test("una devolución no acredita más de lo que el pedido debitó en la cuenta", async () => {
  h.tenantActivo();
  h.db.on(/FROM pedidos WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 10, numero_pedido: "PED-1", cliente_comercio_id: 50, condicion_pago: "CUENTA_CORRIENTE", estado: "ENTREGADO", total: 1000 },
  ]);
  h.db.on(/FROM pedido_items WHERE pedido_id = \? FOR UPDATE/, [
    { id: 1, producto_id: 3, nombre_snapshot: "Gaseosa", cantidad: 10, precio_unitario: 100, subtotal: 1000 },
  ]);
  h.db.on(/SELECT current_balance FROM clientes_comercios/, [{ current_balance: 5000 }]);
  h.db.on(/AS neto/, [{ neto: 150 }]);

  const res = await h.request("POST", "/internal/pedidos/10/devoluciones", {
    token: h.staffToken("ADMIN"),
    body: { motivo: "Vencidos", items: [{ producto_id: 3, cantidad_devuelta: 4 }] },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.monto_acreditado, 400);
  assert.equal(res.body.data.credito_cuenta_corriente, 150);
  assert.equal(res.body.data.saldo_cuenta_corriente, 4850);
});

test("editar un artículo solo cambia lo que viene: no pisa stock, costo, unidad ni visibilidad", async () => {
  h.db.reset();
  h.tenantActivo();
  h.db.on(/^UPDATE productos SET/, { affectedRows: 1 });
  const res = await h.request("PATCH", "/internal/productos/2", { token: h.staffToken("ADMIN"), body: { nombre: "Arroz largo fino" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const q = h.db.queries(/^UPDATE productos SET/)[0];
  assert.match(q.sql, /^UPDATE productos SET nombre = \? WHERE/);
  assert.doesNotMatch(q.sql, /stock_actual|costo_reposicion|unidad_venta|visible_en_web/);
});

test("editar un comercio (por ejemplo, el tope) no le cambia la lista de precios ni le corta el portal", async () => {
  h.db.reset();
  h.tenantActivo();
  h.db.on(/^UPDATE clientes_comercios SET/, { affectedRows: 1 });
  const res = await h.request("PATCH", "/internal/clientes/5", { token: h.staffToken("ADMIN"), body: { credit_limit: 500000 } });
  assert.ok([200, 201].includes(res.status), JSON.stringify(res.body));
  const q = h.db.queries(/^UPDATE clientes_comercios SET/)[0];
  assert.match(q.sql, /^UPDATE clientes_comercios SET credit_limit = \? WHERE/);
});

test("un identificador inválido en la dirección responde 400, no error interno", async () => {
  h.db.reset();
  h.tenantActivo();
  h.db.on(/FROM pedidos/, () => {
    const e = new Error("Unknown column 'NaN' in 'WHERE'");
    e.code = "ER_BAD_FIELD_ERROR";
    e.sqlMessage = "Unknown column 'NaN' in 'WHERE'";
    throw e;
  });
  const res = await h.request("GET", "/internal/pedidos/undefined", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 400);
});
