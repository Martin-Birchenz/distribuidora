const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");

before(() => h.start());
after(() => h.stop());

/**
 * Camión 1: P-1 (DESPACHADO, Kiosco), P-2 (DESPACHADO, Almacén), P-3 (CONFIRMADO, El Sol)
 * Estados simulados por pedido para que cambiarEstadoPedido los lea.
 */
let estados;
function escenario() {
  h.db.reset();
  h.tenantActivo();
  estados = { 1: "DESPACHADO", 2: "DESPACHADO", 3: "CONFIRMADO" };
  const pedidos = () =>
    [
      { id: 1, numero_pedido: "P-1", estado: estados[1], condicion_pago: "CONTADO_ENTREGA", total: "3000.00", camion_asignado: "Camión 1", comercio: "Kiosco", direccion: "", zona_reparto: "Centro" },
      { id: 2, numero_pedido: "P-2", estado: estados[2], condicion_pago: "CONTADO_ENTREGA", total: "5000.00", camion_asignado: "Camión 1", comercio: "Almacén", direccion: "", zona_reparto: "Norte" },
      { id: 3, numero_pedido: "P-3", estado: estados[3], condicion_pago: "CONTADO_ENTREGA", total: "2000.00", camion_asignado: "Camión 1", comercio: "El Sol", direccion: "", zona_reparto: "Sur" },
    ].filter((p) => ["CONFIRMADO", "EN_PREPARACION", "DESPACHADO"].includes(p.estado));
  h.db.on(/FROM pedidos p LEFT JOIN clientes_comercios c ON c.id = p.cliente_comercio_id/, pedidos);
  h.db.on(/FROM pedido_items pi WHERE pi.pedido_id IN/, [
    { pedido_id: 1, producto_id: 10, sku_snapshot: "ALM-201", nombre_snapshot: "Yerba", unidad_snapshot: "Bulto", cantidad: 2 },
    { pedido_id: 2, producto_id: 10, sku_snapshot: "ALM-201", nombre_snapshot: "Yerba", unidad_snapshot: "Bulto", cantidad: 3 },
    { pedido_id: 2, producto_id: 20, sku_snapshot: "BEB-103", nombre_snapshot: "Gaseosa", unidad_snapshot: "Pack", cantidad: 1 },
    { pedido_id: 3, producto_id: 20, sku_snapshot: "BEB-103", nombre_snapshot: "Gaseosa", unidad_snapshot: "Pack", cantidad: 4 },
  ]);
  h.db.on(/AS cantidad FROM pedidos WHERE distribuidora_id/, [{ cantidad: 2 }]);
  // cambiarEstadoPedido lee el pedido y sus ítems y actualiza el estado simulado
  h.db.on(/SELECT \* FROM pedidos WHERE id = \?/, (params) => [
    { id: params[0], numero_pedido: `P-${params[0]}`, estado: estados[params[0]], total: 1000, cliente_comercio_id: null, condicion_pago: "CONTADO_ENTREGA" },
  ]);
  h.db.on(/FROM pedido_items WHERE pedido_id/, []);
  h.db.on(/^UPDATE pedidos SET estado = \?/, (params) => {
    estados[params[1]] = params[0];
    return { affectedRows: 1 };
  });
}
beforeEach(escenario);

test("lista los camiones con lo que falta cargar y lo que está en la calle", async () => {
  const res = await h.request("GET", "/internal/reparto/camiones", { token: h.staffToken("DEPOSITO") });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [c] = res.body.data.camiones;
  assert.equal(c.camion, "Camión 1");
  assert.equal(c.en_calle, 2);
  assert.equal(c.por_cargar, 1);
  assert.equal(c.total_bultos, 10);
  assert.deepEqual(c.carga_pendiente.map((i) => [i.sku, i.cantidad]), [["BEB-103", 4]]);
  assert.equal(res.body.data.pedidos_sin_camion, 2);
});

test("preventa no ve el control de camiones", async () => {
  const res = await h.request("GET", "/internal/reparto/camiones", { token: h.staffToken("PREVENTISTA") });
  assert.equal(res.status, 403);
});

test("despachar el camión pasa a la calle solo los pedidos listos", async () => {
  const res = await h.request("POST", "/internal/reparto/camiones/despachar", {
    token: h.staffToken("DEPOSITO"),
    body: { camion: "Camión 1" },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.despachados, ["P-3"]);
  assert.equal(estados[3], "DESPACHADO");
  assert.equal(h.db.queries(/INSERT INTO audit_logs/)[0].params[2], "DESPACHO_CAMION");
});

test("el cierre exige resolver todos los pedidos en la calle", async () => {
  const res = await h.request("POST", "/internal/reparto/camiones/cerrar", {
    token: h.staffToken("DEPOSITO"),
    body: { camion: "Camión 1", resoluciones: [{ pedido_id: 1, accion: "ENTREGADO" }] },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /P-2/);
  assert.equal(estados[1], "DESPACHADO", "no aplica nada si falta resolver alguno");
});

test("cierre: entrega, reprograma y controla la mercadería que vuelve", async () => {
  const res = await h.request("POST", "/internal/reparto/camiones/cerrar", {
    token: h.staffToken("DEPOSITO"),
    body: {
      camion: "Camión 1",
      resoluciones: [
        { pedido_id: 1, accion: "ENTREGADO" },
        { pedido_id: 2, accion: "REPROGRAMAR" },
      ],
      // Volvían 3 yerbas y 1 gaseosa: contaron 2 yerbas y 1 gaseosa
      conteo: [
        { producto_id: 10, contado: 2 },
        { producto_id: 20, contado: 1 },
      ],
    },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.deepEqual(d.entregados, ["P-1"]);
  assert.deepEqual(d.reprogramados, ["P-2"]);
  assert.equal(estados[1], "ENTREGADO");
  assert.equal(estados[2], "CONFIRMADO");
  assert.ok(h.db.queries(/UPDATE pedidos SET camion_asignado = NULL/).length === 1, "el reprogramado queda sin camión");

  const yerba = d.mercaderia.control.find((c) => c.producto_id === 10);
  assert.deepEqual([yerba.esperado, yerba.contado, yerba.diferencia], [3, 2, -1]);
  assert.equal(d.mercaderia.faltantes.length, 1);
  assert.equal(d.mercaderia.sobrantes.length, 0);

  const audit = h.db.queries(/INSERT INTO audit_logs/).find((q) => q.params[2] === "CIERRE_CAMION");
  assert.match(audit.params[5], /1 entregados, 1 reprogramados, 0 anulados.*1 faltantes/);
  const faltante = h.db.queries(/INSERT INTO audit_logs/).find((q) => q.params[2] === "FALTANTE_CAMION");
  assert.equal(faltante.params[4], 10);
  assert.match(faltante.params[5], /ALM-201 Yerba esperado 3, contado 2 \(-1\)/);
});

test("depósito no puede anular pedidos despachados en el cierre", async () => {
  const res = await h.request("POST", "/internal/reparto/camiones/cerrar", {
    token: h.staffToken("DEPOSITO"),
    body: {
      camion: "Camión 1",
      resoluciones: [
        { pedido_id: 1, accion: "ANULAR" },
        { pedido_id: 2, accion: "ENTREGADO" },
      ],
    },
  });
  assert.equal(res.status, 403);
  assert.equal(estados[1], "DESPACHADO");
});

test("el repartidor no puede reprogramar desde la pantalla de pedidos", async () => {
  const res = await h.request("PATCH", "/internal/pedidos/1/estado", {
    token: h.staffToken("REPARTIDOR"),
    body: { estado: "CONFIRMADO" },
  });
  assert.equal(res.status, 403);
});

test("un conteo negativo se rechaza", async () => {
  const res = await h.request("POST", "/internal/reparto/camiones/cerrar", {
    token: h.staffToken("ADMIN"),
    body: {
      camion: "Camión 1",
      resoluciones: [
        { pedido_id: 1, accion: "ENTREGADO" },
        { pedido_id: 2, accion: "ENTREGADO" },
      ],
      conteo: [{ producto_id: 10, contado: -1 }],
    },
  });
  assert.equal(res.status, 400);
});
