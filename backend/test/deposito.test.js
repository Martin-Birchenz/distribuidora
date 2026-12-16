const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const { distribuirFefo } = require("../src/services/deposito.service");

before(() => h.start());
after(() => h.stop());

const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const dias = (n) => {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

let stock;
function escenario({ migracion = true, movimientos = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  stock = { 1: 30, 2: 10 };
  h.db.on(/information_schema\.TABLES/, (params) => {
    const tablas = params[0];
    if (!migracion) return [{ n: 0 }];
    if (tablas.includes("stock_movimientos") && !movimientos) return [{ n: 0 }];
    if (tablas.includes("promociones")) return [{ n: 0 }];
    return [{ n: tablas.length }];
  });
  h.db.on(/SELECT id, nombre, stock_actual, costo_reposicion FROM productos WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, (params) =>
    stock[params[0]] === undefined ? [] : [{ id: params[0], nombre: params[0] === 1 ? "Yogur 1 l" : "Queso cremoso", stock_actual: stock[params[0]], costo_reposicion: params[0] === 1 ? "800.00" : "5000.00" }],
  );
  h.db.on(/SELECT stock_actual FROM productos WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, (params) => [{ stock_actual: stock[params[0]] }]);
  h.db.on(/^UPDATE productos SET stock_actual = \? WHERE id = \? AND distribuidora_id = \?/, (params) => {
    stock[params[1]] = params[0];
    return { affectedRows: 1 };
  });
}
beforeEach(() => escenario());
const depo = () => h.staffToken("DEPOSITO");

// ───────────── Vencimientos ─────────────

test("FEFO: el stock que queda está en los lotes que vencen último", () => {
  const lotes = [
    { id: 1, vencimiento: "2027-01-10", cantidad: 20 },
    { id: 2, vencimiento: "2027-03-10", cantidad: 20 },
    { id: 3, vencimiento: "2026-12-20", cantidad: 20 },
  ];
  assert.deepEqual(
    distribuirFefo(30, lotes).map((l) => [l.id, l.quedan]),
    [
      [3, 0],
      [1, 10],
      [2, 20],
    ],
  );
  // Si hay más stock que lotes cargados, los lotes están completos
  assert.deepEqual(distribuirFefo(100, lotes).map((l) => l.quedan), [20, 20, 20]);
  assert.deepEqual(distribuirFefo(0, lotes).map((l) => l.quedan), [0, 0, 0]);
});

test("vencimientos: lo que queda de cada lote, con valor al costo, agrupado por cuándo vence", async () => {
  h.db.on(/FROM lotes l JOIN productos p/, [
    { id: 1, producto_id: 1, nombre: "Yogur 1 l", sku: "Y", unidad_venta: "u", codigo: "L1", vencimiento: dias(-2), cantidad: 20, stock_actual: 45, costo_reposicion: "800" },
    { id: 2, producto_id: 1, nombre: "Yogur 1 l", sku: "Y", unidad_venta: "u", codigo: "L2", vencimiento: dias(5), cantidad: 20, stock_actual: 45, costo_reposicion: "800" },
    { id: 3, producto_id: 1, nombre: "Yogur 1 l", sku: "Y", unidad_venta: "u", codigo: "L3", vencimiento: dias(25), cantidad: 20, stock_actual: 45, costo_reposicion: "800" },
    { id: 4, producto_id: 2, nombre: "Queso", sku: "Q", unidad_venta: "kg", codigo: null, vencimiento: dias(200), cantidad: 10, stock_actual: 10, costo_reposicion: "5000" },
  ]);
  const res = await h.request("GET", "/internal/deposito/vencimientos?dias=60", { token: depo() });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const r = res.body.data;
  assert.deepEqual(r.lotes.map((l) => [l.lote_id, l.quedan]), [[1, 5], [2, 20], [3, 20]]);
  assert.deepEqual(r.resumen.vencidos, { cantidad: 1, unidades: 5, valor: 4000 });
  assert.deepEqual(r.resumen.semana, { cantidad: 1, unidades: 20, valor: 16000 });
  assert.equal(r.resumen.mes.unidades, 20);
  assert.equal(r.lotes.some((l) => l.lote_id === 4), false); // vence en 200 días: fuera del plazo
});

// ───────────── Ajustes y conteos ─────────────

test("baja por vencido: resta stock, guarda motivo y valor, y el movimiento de stock", async () => {
  let res = await h.request("POST", "/internal/deposito/ajustes", { token: depo(), body: { producto_id: 1, cantidad: 5, motivo: "VENCIDO" } });
  assert.equal(res.status, 400);
  res = await h.request("POST", "/internal/deposito/ajustes", { token: depo(), body: { producto_id: 1, cantidad: -5, motivo: "VENCIDO", detalle: "Lote L1" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(stock[1], 25);
  assert.equal(res.body.data.valor, -4000);
  const aj = h.db.queries(/^INSERT INTO stock_ajustes/)[0].params;
  assert.deepEqual(aj.slice(1, 8), [1, -5, "VENCIDO", "Lote L1", 800, 30, 25]);
  assert.equal(h.db.queries(/^INSERT INTO stock_movimientos/).length, 1);
});

test("no se puede bajar más de lo que hay", async () => {
  const res = await h.request("POST", "/internal/deposito/ajustes", { token: depo(), body: { producto_id: 2, cantidad: -11, motivo: "ROTO" } });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /hay 10/);
  assert.ok(h.db.log.some((q) => q.sql === "ROLLBACK"));
});

test("conteo de inventario: solo ajusta las diferencias y calcula faltante y sobrante", async () => {
  const res = await h.request("POST", "/internal/deposito/conteo", {
    token: depo(),
    body: {
      nombre: "Cámara de frío",
      items: [
        { producto_id: 1, contado: 28 },
        { producto_id: 2, contado: 11 },
      ],
    },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.data, { conteo: "Cámara de frío", contados: 2, ajustados: 2, faltante: 1600, sobrante: 5000, diferencia: 3400 });
  assert.deepEqual(stock, { 1: 28, 2: 11 });
  const aj = h.db.queries(/^INSERT INTO stock_ajustes/);
  assert.equal(aj[0].params[3], "CONTEO");
  assert.equal(aj[0].params[8], "Cámara de frío");

  escenario();
  const igual = await h.request("POST", "/internal/deposito/conteo", { token: depo(), body: { items: [{ producto_id: 1, contado: 30 }] } });
  assert.equal(igual.body.data.ajustados, 0);
  assert.equal(h.db.queries(/^INSERT INTO stock_ajustes/).length, 0);
});

test("el ajuste rápido del catálogo también queda registrado si está la migración", async () => {
  const res = await h.request("POST", "/internal/productos/2/stock", { token: h.staffToken("ADMIN"), body: { cantidad: -1, motivo: "Se cayó" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const aj = h.db.queries(/^INSERT INTO stock_ajustes/)[0].params;
  assert.equal(aj[3], "OTRO");
  assert.equal(aj[4], "Se cayó");

  escenario({ migracion: false });
  h.db.on(/SELECT id, nombre, stock_actual FROM productos WHERE id = \?/, [{ id: 2, nombre: "Queso", stock_actual: 10 }]);
  const viejo = await h.request("POST", "/internal/productos/2/stock", { token: h.staffToken("ADMIN"), body: { cantidad: -1 } });
  assert.equal(viejo.status, 200);
  assert.equal(h.db.queries(/stock_ajustes/).length, 0);
});

test("sin la migración 008 avisa; el preventista no hace ajustes", async () => {
  escenario({ migracion: false });
  let res = await h.request("GET", "/internal/deposito/vencimientos", { token: depo() });
  assert.equal(res.status, 503);
  escenario();
  res = await h.request("POST", "/internal/deposito/ajustes", { token: h.staffToken("PREVENTISTA"), body: { producto_id: 1, cantidad: -1, motivo: "ROTO" } });
  assert.equal(res.status, 403);
});

// ───────────── Envases ─────────────

test("al entregar un pedido el comercio queda debiendo sus envases (una sola vez)", async () => {
  h.db.on(/SELECT \* FROM pedidos WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 7, numero_pedido: "P-000007", estado: "DESPACHADO", cliente_comercio_id: 50, total: "1000" },
  ]);
  h.db.on(/FROM envase_movimientos WHERE distribuidora_id = \? AND pedido_id = \? AND tipo = 'ENTREGA'/, []);
  h.db.on(/FROM pedido_items pi JOIN producto_envases pe/, [{ envase_id: 3, cantidad: "12" }]);
  const res = await h.request("PATCH", "/internal/pedidos/7/estado", { token: h.staffToken("ADMIN"), body: { estado: "ENTREGADO" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const ins = h.db.queries(/^INSERT INTO envase_movimientos/);
  assert.equal(ins.length, 1);
  assert.deepEqual(ins[0].params, [1, 50, 3, 12, 7, 7]);
  const orden = h.db.log.map((q) => q.sql);
  assert.ok(orden.indexOf("COMMIT") > orden.indexOf(ins[0].sql));
});

test("devolución de envases: resta del saldo; el repartidor solo puede registrar devoluciones", async () => {
  h.db.on(/SELECT id FROM clientes_comercios WHERE id = \? AND distribuidora_id = \?/, [{ id: 50 }]);
  h.db.on(/SELECT id FROM envases WHERE id = \? AND distribuidora_id = \?/, [{ id: 3 }]);
  const rep = h.staffToken("REPARTIDOR");
  let res = await h.request("POST", "/internal/deposito/envases/movimientos", { token: rep, body: { cliente_comercio_id: 50, envase_id: 3, tipo: "DEVOLUCION", cantidad: 8 } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(h.db.queries(/^INSERT INTO envase_movimientos/)[0].params[4], -8);
  res = await h.request("POST", "/internal/deposito/envases/movimientos", { token: rep, body: { cliente_comercio_id: 50, envase_id: 3, tipo: "AJUSTE", cantidad: -20 } });
  assert.equal(res.status, 403);
});

test("saldos de envases por comercio, con valor de reposición", async () => {
  h.db.on(/FROM envase_movimientos m JOIN clientes_comercios c/, [
    { cliente_comercio_id: 50, nombre_fantasia: "Almacén", zona_reparto: "Centro", envase_id: 3, envase: "Cajón 1 l", valor: "9000", saldo: "4" },
    { cliente_comercio_id: 50, nombre_fantasia: "Almacén", zona_reparto: "Centro", envase_id: 4, envase: "Bidón 20 l", valor: "6000", saldo: "2" },
    { cliente_comercio_id: 60, nombre_fantasia: "Kiosco", zona_reparto: "Sur", envase_id: 3, envase: "Cajón 1 l", valor: "9000", saldo: "1" },
  ]);
  const res = await h.request("GET", "/internal/deposito/envases/saldos", { token: h.staffToken("REPARTIDOR") });
  assert.equal(res.status, 200);
  assert.equal(res.body.data[0].valor, 48000);
  assert.equal(res.body.data[0].envases.length, 2);
  assert.equal(res.body.data[1].valor, 9000);
});

// ───────────── Compras con vencimiento ─────────────

test("recibir una compra con vencimientos crea los lotes; sin la migración avisa antes de tocar nada", async () => {
  h.db.on(/FROM compras c JOIN proveedores p ON p\.id = c\.proveedor_id WHERE c\.id = \?/, [
    { id: 900, numero: "C-000042", estado: "PEDIDA", proveedor_id: 3, condicion: "CUENTA_CORRIENTE", iva: "0", otros_impuestos: "0", subtotal: "0", total: "0" },
  ]);
  h.db.on(/FROM compra_items i JOIN productos pr/, [{ id: 1, producto_id: 1, cantidad: 24, cantidad_recibida: 0, costo_unitario: "800", subtotal: "19200" }]);
  h.db.on(/SELECT stock_actual FROM productos WHERE id = \? AND distribuidora_id = \? FOR UPDATE/, [{ stock_actual: 30 }]);
  h.db.on(/FROM proveedores WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [{ id: 3, saldo: "0" }]);
  const body = { actualizar_costos: false, items: [{ producto_id: 1, cantidad_recibida: 24, vencimiento: dias(40), lote: "A77" }] };
  const res = await h.request("POST", "/internal/compras/900/recibir", { token: h.staffToken("ADMIN"), body });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const lote = h.db.queries(/^INSERT INTO lotes/)[0].params;
  assert.deepEqual(lote, [1, 1, "A77", dias(40), 24, 900, 7]);

  escenario({ migracion: false });
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: params[0].includes("lotes") ? 0 : params[0].length }]);
  h.db.on(/FROM compras c JOIN proveedores p ON p\.id = c\.proveedor_id WHERE c\.id = \?/, [
    { id: 900, numero: "C-000042", estado: "PEDIDA", proveedor_id: 3, condicion: "CUENTA_CORRIENTE", iva: "0", otros_impuestos: "0" },
  ]);
  h.db.on(/FROM compra_items i JOIN productos pr/, [{ id: 1, producto_id: 1, cantidad: 24, cantidad_recibida: 0, costo_unitario: "800" }]);
  const sin = await h.request("POST", "/internal/compras/900/recibir", { token: h.staffToken("ADMIN"), body });
  assert.equal(sin.status, 503);
  assert.equal(h.db.queries(/^UPDATE compra_items/).length, 0);
});
