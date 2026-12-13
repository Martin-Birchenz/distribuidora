const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(() => h.start());
after(() => h.stop());

function base() {
  h.db.reset();
  h.tenantActivo();
  // La base tiene la columna de migrations/002
  h.db.on(/SHOW COLUMNS FROM pedidos LIKE 'client_ref'/, [{ Field: "client_ref" }]);
  h.db.on(/FROM clientes_comercios WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 50, nombre_fantasia: "Kiosco", credit_limit: 0, current_balance: 0, is_active: 1, lista_precio_default: "MAYORISTA" },
  ]);
  h.db.on(/FROM productos WHERE id = \? AND distribuidora_id = \?/, (params) => [
    { id: params[0], sku: "S", nombre: "Yerba", unidad_venta: "Bulto", stock_actual: 100, is_active: 1, precio_lista: 1000 },
  ]);
  h.db.on(/^INSERT INTO pedidos/, { insertId: 77 });
}
beforeEach(base);

const pedidoOffline = {
  cliente_comercio_id: 50,
  lista_aplicada: "MAYORISTA",
  condicion_pago: "CONTADO_ENTREGA",
  items: [{ producto_id: 1, cantidad: 2 }],
  client_ref: "OFF-1702-ABCD1234",
  tomado_en: "2026-12-13T14:30:00.000Z",
};

test("un pedido tomado sin conexión guarda su referencia y la hora real de la toma", async () => {
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("PREVENTISTA"),
    body: pedidoOffline,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [ins] = h.db.queries(/^INSERT INTO pedidos/);
  assert.match(ins.sql, /numero_pedido, client_ref, cliente_comercio_id/);
  assert.equal(ins.params[2], "OFF-1702-ABCD1234");
  assert.ok(
    ins.params.some((p) => typeof p === "string" && p.startsWith("[Tomado sin conexión 13/12")),
    "las notas dejan constancia de la toma sin conexión",
  );
});

test("reenviar la misma referencia devuelve el pedido existente sin duplicarlo", async () => {
  h.db.on(/FROM pedidos WHERE distribuidora_id = \? AND client_ref = \?/, [
    { id: 77, numero_pedido: "P-000010", estado: "CONFIRMADO", total: "2000.00", lista_aplicada: "MAYORISTA" },
  ]);
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("PREVENTISTA"),
    body: pedidoOffline,
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.duplicado, true);
  assert.equal(res.body.data.numeroPedido, "P-000010");
  assert.equal(h.db.queries(/^INSERT INTO pedidos/).length, 0);
  assert.equal(h.db.queries(/UPDATE productos SET stock_actual/).length, 0);
  assert.equal(h.db.queries(/INSERT INTO audit_logs/).length, 0);
});

test("dos reintentos simultáneos: el segundo recibe el pedido del primero", async () => {
  let consultas = 0;
  h.db.on(/FROM pedidos WHERE distribuidora_id = \? AND client_ref = \?/, () => {
    consultas += 1;
    return consultas === 1
      ? []
      : [{ id: 77, numero_pedido: "P-000010", estado: "CONFIRMADO", total: "2000.00", lista_aplicada: "MAYORISTA" }];
  });
  h.db.handlers = h.db.handlers.filter((x) => !String(x.match).includes("INSERT INTO pedidos"));
  h.db.on(/^INSERT INTO pedidos/, () => {
    const err = new Error("Duplicate entry");
    err.code = "ER_DUP_ENTRY";
    throw err;
  });
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("PREVENTISTA"),
    body: pedidoOffline,
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.duplicado, true);
  assert.ok(h.db.queries(/^ROLLBACK$/).length >= 1);
});

test("una referencia con caracteres inválidos se rechaza", async () => {
  const res = await h.request("POST", "/internal/pedidos", {
    token: h.staffToken("PREVENTISTA"),
    body: { ...pedidoOffline, client_ref: "x'; DROP TABLE" },
  });
  assert.equal(res.status, 400);
});
