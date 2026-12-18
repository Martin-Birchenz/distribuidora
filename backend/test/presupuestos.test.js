const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const { estadoVista } = require("../src/services/presupuestos.service");
const pedidoService = require("../src/services/pedido.service");

before(() => h.start());
after(() => h.stop());
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  h.db.on(/information_schema\.TABLES/, (params) => {
    const t = params[0];
    return [{ n: migracion ? t.length : t.filter((x) => !x.startsWith("presupuesto")).length }];
  });
}
beforeEach(() => escenario());

const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const dias = (n) => {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const PRODUCTOS = [
  { id: 10, sku: "YER", nombre: "Yerba 1 kg", marca: null, categoria_id: null, unidad_venta: "Unidad", stock_actual: 50, is_active: 1, precio: "1000.00" },
  { id: 11, sku: "AZU", nombre: "Azúcar", marca: null, categoria_id: null, unidad_venta: "Unidad", stock_actual: 1, is_active: 1, precio: "500.00" },
];

test("estado para mostrar: abierto, por vencer (2 días) y vencido", () => {
  assert.equal(estadoVista({ estado: "ABIERTO", vence_el: dias(5) }), "ABIERTO");
  assert.equal(estadoVista({ estado: "ABIERTO", vence_el: dias(2) }), "POR_VENCER");
  assert.equal(estadoVista({ estado: "ABIERTO", vence_el: dias(-1) }), "VENCIDO");
  assert.equal(estadoVista({ estado: "ACEPTADO", vence_el: dias(-10) }), "ACEPTADO");
});

test("calcular: aplica el descuento sobre el precio y el preventista cotiza con la lista del comercio", async () => {
  h.db.on(/FROM clientes_comercios\s+WHERE id = \? AND distribuidora_id = \?/, [{ id: 3, nombre_fantasia: "La Esquina", lista_precio_default: "ESPECIAL" }]);
  h.db.on(/FROM productos WHERE distribuidora_id = \? AND id IN/, PRODUCTOS);
  h.db.on(/FROM promociones/, []);
  const res = await h.request("POST", "/internal/presupuestos/calcular", {
    token: h.staffToken("PREVENTISTA"),
    body: { cliente_comercio_id: 3, lista_precio: "MINORISTA", items: [{ producto_id: 10, cantidad: 3, descuento_pct: 10 }, { producto_id: 11, cantidad: 2 }] },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.lista_precio, "ESPECIAL");
  assert.match(h.db.queries(/FROM productos WHERE distribuidora_id = \? AND id IN/)[0].sql, /precio_especial AS precio/);
  assert.equal(d.items[0].precio_unitario, 900);
  assert.equal(d.items[0].subtotal, 2700);
  assert.equal(d.total, 3700);
});

test("calcular: el descuento no puede pasar del 50%", async () => {
  const res = await h.request("POST", "/internal/presupuestos/calcular", {
    token: h.staffToken("ADMIN"),
    body: { items: [{ producto_id: 10, cantidad: 1, descuento_pct: 60 }] },
  });
  assert.equal(res.status, 400);
});

test("crear: numera por distribuidora y guarda vencimiento según la validez", async () => {
  h.db.on(/FROM productos WHERE distribuidora_id = \? AND id IN/, PRODUCTOS);
  h.db.on(/SELECT MAX\(numero\) AS n FROM presupuestos/, [{ n: 41 }]);
  h.db.on(/^INSERT INTO presupuestos /, { insertId: 77 });
  h.db.on(/FROM presupuestos p\s+LEFT JOIN clientes_comercios c/, [
    { id: 77, numero: 42, estado: "ABIERTO", fecha: hoy, vence_el: dias(10), total: "1000.00", pedido_id: null, cliente: "Obra Pérez" },
  ]);
  h.db.on(/SELECT \* FROM presupuesto_items/, []);
  const res = await h.request("POST", "/internal/presupuestos", {
    token: h.staffToken("ADMIN"),
    body: { cliente_nombre: "Obra Pérez", validez_dias: 10, items: [{ producto_id: 10, cantidad: 1 }] },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.data.numero_texto, "PR-000042");
  const [ins] = h.db.queries(/^INSERT INTO presupuestos /);
  assert.equal(ins.params[1], 42);
  assert.equal(ins.params[9], dias(10));
  assert.equal(h.db.queries(/INSERT INTO presupuesto_items/).length, 1);
});

test("crear: sin comercio ni nombre de cliente no se guarda", async () => {
  const res = await h.request("POST", "/internal/presupuestos", { token: h.staffToken("ADMIN"), body: { items: [{ producto_id: 10, cantidad: 1 }] } });
  assert.equal(res.status, 400);
});

function presupuestoGuardado(extra = {}) {
  h.db.on(/FROM presupuestos p\s+LEFT JOIN clientes_comercios c/, [
    {
      id: 5,
      numero: 7,
      estado: "ABIERTO",
      fecha: hoy,
      vence_el: dias(3),
      total: "2700.00",
      pedido_id: null,
      cliente_comercio_id: 3,
      cliente: "La Esquina",
      lista_precio: "MAYORISTA",
      referencia: null,
      observaciones: null,
      ...extra,
    },
  ]);
  h.db.on(/SELECT \* FROM presupuesto_items/, [{ id: 1, producto_id: 10, cantidad: 3, precio_lista: "1000", descuento_pct: "10", precio_unitario: "900", subtotal: "2700" }]);
}

test("pasar a pedido: vigente respeta los precios cotizados y marca el presupuesto como aceptado", async () => {
  presupuestoGuardado();
  h.db.on(/UPDATE presupuestos SET pedido_id = 0/, { affectedRows: 1 });
  const original = pedidoService.crearPedidoTransaccional;
  let recibido;
  pedidoService.crearPedidoTransaccional = async (opts) => {
    recibido = opts;
    return { pedidoId: 900, numeroPedido: "P-000900", total: 2700, estado: "CONFIRMADO" };
  };
  try {
    const res = await h.request("POST", "/internal/presupuestos/5/pedido", { token: h.staffToken("PREVENTISTA"), body: {} });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(recibido.payload.cliente_comercio_id, 3);
    assert.equal(recibido.payload.origen, "CALLE_APP");
    assert.deepEqual(recibido.payload.items, [{ producto_id: 10, cantidad: 3 }]);
    assert.equal(recibido.preciosPactados.get(10).precio, 900);
    const [fin] = h.db.queries(/UPDATE presupuestos SET pedido_id = \?, estado = 'ACEPTADO'/);
    assert.equal(fin.params[0], 900);
  } finally {
    pedidoService.crearPedidoTransaccional = original;
  }
});

test("pasar a pedido: vencido usa los precios de hoy; si falla, el presupuesto queda libre", async () => {
  presupuestoGuardado({ vence_el: dias(-3) });
  h.db.on(/UPDATE presupuestos SET pedido_id = 0/, { affectedRows: 1 });
  const original = pedidoService.crearPedidoTransaccional;
  let recibido;
  pedidoService.crearPedidoTransaccional = async (opts) => {
    recibido = opts;
    const e = new Error("Stock insuficiente");
    e.statusCode = 409;
    throw e;
  };
  try {
    const res = await h.request("POST", "/internal/presupuestos/5/pedido", { token: h.staffToken("ADMIN"), body: {} });
    assert.equal(res.status, 409);
    assert.equal(recibido.preciosPactados, null);
    assert.equal(h.db.queries(/UPDATE presupuestos SET pedido_id = NULL/).length, 1);
  } finally {
    pedidoService.crearPedidoTransaccional = original;
  }
});

test("pasar a pedido: dos veces a la vez, el segundo recibe 409", async () => {
  presupuestoGuardado();
  h.db.on(/UPDATE presupuestos SET pedido_id = 0/, { affectedRows: 0 });
  const res = await h.request("POST", "/internal/presupuestos/5/pedido", { token: h.staffToken("ADMIN"), body: {} });
  assert.equal(res.status, 409);
});

test("permisos y migración: depósito no entra; sin la 016 avisa qué falta", async () => {
  let res = await h.request("GET", "/internal/presupuestos", { token: h.staffToken("DEPOSITO") });
  assert.equal(res.status, 403);
  escenario({ migracion: false });
  res = await h.request("GET", "/internal/presupuestos", { token: h.staffToken("ADMIN") });
  assert.equal(res.status, 503);
  assert.equal(res.body.codigo, "FALTA_MIGRACION");
});
