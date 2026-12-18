const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");

before(() => h.start());
after(() => h.stop());

// Estado simulado: depósito 1 = principal, 2 = Sucursal Norte
let total;
let norte;
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  total = { 1: 100 };
  norte = { 1: 30 };
  h.db.on(/information_schema\.TABLES/, (params) => {
    if (!migracion) return [{ n: 0 }];
    if (params[0].includes("promociones") || params[0].includes("gastos")) return [{ n: 0 }];
    return [{ n: params[0].length }];
  });
  h.db.on(/SELECT id, nombre, es_principal, activo FROM depositos WHERE id = \? AND distribuidora_id = \?/, (params) =>
    params[0] === 1 ? [{ id: 1, nombre: "Depósito principal", es_principal: 1, activo: 1 }] : params[0] === 2 ? [{ id: 2, nombre: "Sucursal Norte", es_principal: 0, activo: 1 }] : [],
  );
  h.db.on(/SELECT cantidad FROM stock_deposito WHERE deposito_id = \? AND producto_id = \?/, (params) => [{ cantidad: norte[params[1]] ?? 0 }]);
  h.db.on(/SELECT COALESCE\(SUM\(sd\.cantidad\), 0\) AS otros FROM stock_deposito sd/, (params) => [{ otros: norte[params[1]] ?? 0 }]);
  h.db.on(/^INSERT INTO stock_deposito/, (params) => {
    norte[params[2]] = (norte[params[2]] ?? 0) + params[3];
    return { affectedRows: 1 };
  });
  h.db.on(/FROM clientes_comercios WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 50, nombre_fantasia: "Almacén", credit_limit: 0, current_balance: 0, is_active: 1, lista_precio_default: "MAYORISTA" },
  ]);
  h.db.on(/FROM productos\s+WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL\s+FOR UPDATE/, (params) => [
    { id: params[0], sku: "Y1", nombre: "Yerba", marca: null, categoria_id: 1, unidad_venta: "Bulto", stock_actual: total[params[0]], is_active: 1, costo_reposicion: "500", precio_lista: "1000" },
  ]);
  h.db.on(/^UPDATE productos SET stock_actual = stock_actual - \?/, (params) => {
    total[params[1]] -= params[0];
    return { affectedRows: 1 };
  });
  h.db.on(/AS total_pendiente/, [{ total_pendiente: 0 }]);
  h.db.on(/^INSERT INTO pedidos/, { insertId: 900, affectedRows: 1 });
}
beforeEach(() => escenario());
const pedido = (extra = {}) => ({ cliente_comercio_id: 50, lista_aplicada: "MAYORISTA", condicion_pago: "CONTADO_ENTREGA", items: [{ producto_id: 1, cantidad: 10 }], ...extra });

test("pedido desde una sucursal: valida y descuenta el stock de esa sucursal", async () => {
  const res = await h.request("POST", "/internal/pedidos", { token: h.staffToken("ADMIN"), body: pedido({ deposito_id: 2 }) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(total[1], 90);
  assert.equal(norte[1], 20);
  const ins = h.db.queries(/^INSERT INTO pedidos/)[0];
  assert.match(ins.sql, /deposito_id/);
  assert.equal(ins.params[ins.params.length - 1], 2);
});

test("en la sucursal no alcanza aunque el total sí: no se toma", async () => {
  const res = await h.request("POST", "/internal/pedidos", { token: h.staffToken("ADMIN"), body: pedido({ deposito_id: 2, items: [{ producto_id: 1, cantidad: 40 }] }) });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /Sucursal Norte\. Disponible: 30/);
  assert.equal(total[1], 100);
});

test("desde el principal: tiene lo que no está en las sucursales (100 − 30 = 70)", async () => {
  let res = await h.request("POST", "/internal/pedidos", { token: h.staffToken("ADMIN"), body: pedido({ items: [{ producto_id: 1, cantidad: 71 }] }) });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /depósito principal\. Disponible: 70/);
  escenario();
  res = await h.request("POST", "/internal/pedidos", { token: h.staffToken("ADMIN"), body: pedido({ items: [{ producto_id: 1, cantidad: 70 }] }) });
  assert.equal(res.status, 201);
  assert.equal(norte[1], 30); // la sucursal no se toca
  const ins = h.db.queries(/^INSERT INTO pedidos/)[0];
  assert.equal(ins.params[ins.params.length - 1], null);
});

test("traspaso: mueve entre depósitos sin cambiar el total y no deja pasar más de lo que hay", async () => {
  h.db.on(/SELECT id, nombre, es_principal, activo FROM depositos WHERE distribuidora_id = \? AND id IN/, [
    { id: 1, nombre: "Depósito principal", es_principal: 1, activo: 1 },
    { id: 2, nombre: "Sucursal Norte", es_principal: 0, activo: 1 },
  ]);
  h.db.on(/SELECT id, nombre, stock_actual FROM productos WHERE id = \?/, [{ id: 1, nombre: "Yerba", stock_actual: 100 }]);
  h.db.on(/^INSERT INTO traspasos/, { insertId: 4 });
  const depo = h.staffToken("DEPOSITO");
  let res = await h.request("POST", "/internal/depositos/traspasos", { token: depo, body: { origen_id: 1, destino_id: 2, items: [{ producto_id: 1, cantidad: 25 }] } });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(norte[1], 55);
  assert.equal(h.db.queries(/^UPDATE productos/).length, 0);
  res = await h.request("POST", "/internal/depositos/traspasos", { token: depo, body: { origen_id: 2, destino_id: 1, items: [{ producto_id: 1, cantidad: 60 }] } });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /hay 55 en Sucursal Norte/);
  res = await h.request("POST", "/internal/depositos/traspasos", { token: depo, body: { origen_id: 2, destino_id: 2, items: [{ producto_id: 1, cantidad: 1 }] } });
  assert.equal(res.status, 400);
});

test("cancelar un pedido de la sucursal devuelve la mercadería a la sucursal", async () => {
  h.db.on(/SELECT \* FROM pedidos WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 7, numero_pedido: "P-7", estado: "CONFIRMADO", cliente_comercio_id: 50, condicion_pago: "CONTADO_ENTREGA", total: "10000", deposito_id: 2 },
  ]);
  h.db.on(/FROM pedido_items WHERE pedido_id = \?/, [{ producto_id: 1, cantidad: 10, nombre_snapshot: "Yerba" }]);
  const res = await h.request("PATCH", "/internal/pedidos/7/estado", { token: h.staffToken("ADMIN"), body: { estado: "CANCELADO" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(norte[1], 40);
});

test("sin la migración 011 todo sigue igual y la lista de depósitos viene vacía", async () => {
  escenario({ migracion: false });
  let res = await h.request("POST", "/internal/pedidos", { token: h.staffToken("ADMIN"), body: pedido({ deposito_id: 2 }) });
  assert.equal(res.status, 201);
  assert.doesNotMatch(h.db.queries(/^INSERT INTO pedidos/)[0].sql, /deposito_id/);
  assert.equal(h.db.queries(/stock_deposito/).length, 0);
  res = await h.request("GET", "/internal/depositos", { token: h.staffToken("PREVENTISTA") });
  assert.deepEqual(res.body.data, []);
});
