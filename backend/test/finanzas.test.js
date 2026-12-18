const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");

before(() => h.start());
after(() => h.stop());

let sesion;
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  sesion = { id: 3, estado: "ABIERTA", saldo_inicial: "10000.00", abierta_at: new Date("2026-12-16T11:00:00Z") };
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : 0 }]);
  h.db.on(/FROM caja_sesiones WHERE distribuidora_id = \? AND estado = 'ABIERTA'/, () => (sesion ? [sesion] : []));
  h.db.on(/FROM caja_sesiones s LEFT JOIN users u/, []);
}
beforeEach(() => escenario());
const admin = () => h.staffToken("ADMIN");

function movimientosDelDia() {
  h.db.on(/FROM reparto_rendiciones r/, [{ id: 1, created_at: new Date("2026-12-16T20:00:00Z"), camion_asignado: "Camión 1", efectivo_rendido: "50000.00", usuario: "Raúl" }]);
  h.db.on(/FROM cuenta_corriente_movimientos m JOIN clientes_comercios c/, [{ id: 9, created_at: new Date("2026-12-16T13:00:00Z"), monto: "8000.00", nombre_fantasia: "La Esquina", usuario: "Gabriel" }]);
  h.db.on(/FROM proveedor_movimientos m JOIN proveedores p/, [{ created_at: new Date("2026-12-16T14:00:00Z"), monto: "20000.00", proveedor: "Molinos", usuario: "Gabriel" }]);
  h.db.on(/FROM gastos g LEFT JOIN users u ON u\.id = g\.usuario_id WHERE g\.distribuidora_id = \? AND g\.medio_pago = 'EFECTIVO'/, [
    { id: 4, created_at: new Date("2026-12-16T15:00:00Z"), monto: "3000.00", categoria: "Combustible", descripcion: "Camión 1", usuario: "Raúl" },
  ]);
  h.db.on(/FROM caja_movimientos cm/, [
    { id: 1, created_at: new Date("2026-12-16T12:00:00Z"), tipo: "APORTE", monto: "1000.00", descripcion: null, usuario: "Gabriel" },
    { id: 2, created_at: new Date("2026-12-16T21:00:00Z"), tipo: "DEPOSITO_BANCO", monto: "30000.00", descripcion: "Nación", usuario: "Gabriel" },
  ]);
}

test("caja abierta: suma sola el efectivo del día (rendiciones, cobranzas, pagos, gastos y movimientos a mano)", async () => {
  movimientosDelDia();
  const res = await h.request("GET", "/internal/caja", { token: admin() });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const c = res.body.data.abierta;
  assert.equal(c.ingresos, 59000);
  assert.equal(c.egresos, 53000);
  assert.equal(c.esperado, 16000); // 10.000 + 59.000 − 53.000
  assert.deepEqual(
    c.lineas.map((l) => [l.origen, l.importe]),
    [
      ["MANUAL", 1000],
      ["COBRANZA", 8000],
      ["PAGO_PROVEEDOR", -20000],
      ["GASTO", -3000],
      ["RENDICION", 50000],
      ["MANUAL", -30000],
    ],
  );
  // Los cobros en la calle no se cuentan dos veces: entran con la rendición del camión
  assert.match(h.db.queries(/FROM cuenta_corriente_movimientos m JOIN clientes_comercios c/)[0].sql, /NOT LIKE 'Cobro en calle%'/);
});

test("cerrar la caja: queda lo esperado, lo contado y la diferencia", async () => {
  movimientosDelDia();
  h.db.on(/^UPDATE caja_sesiones SET estado = 'CERRADA'/, { affectedRows: 1 });
  const res = await h.request("POST", "/internal/caja/cerrar", { token: admin(), body: { contado: 15500, observaciones: "Faltan 500" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.diferencia, -500);
  const upd = h.db.queries(/^UPDATE caja_sesiones SET estado = 'CERRADA'/)[0].params;
  assert.deepEqual([upd[0], upd[1], upd[2], upd[3]], [16000, 15500, -500, 7]);
});

test("no se abren dos cajas; sin caja abierta no se cargan movimientos", async () => {
  let res = await h.request("POST", "/internal/caja/abrir", { token: admin(), body: { saldo_inicial: 5000 } });
  assert.equal(res.status, 409);
  sesion = null;
  h.db.on(/^INSERT INTO caja_sesiones/, { insertId: 4 });
  res = await h.request("POST", "/internal/caja/abrir", { token: admin(), body: { saldo_inicial: 5000 } });
  assert.equal(res.status, 201);
  sesion = null;
  res = await h.request("POST", "/internal/caja/movimientos", { token: admin(), body: { tipo: "RETIRO", monto: 100 } });
  assert.equal(res.status, 409);
});

test("gastos: validación, y un gasto en efectivo de una caja cerrada no se borra", async () => {
  let res = await h.request("POST", "/internal/gastos", { token: admin(), body: { fecha: "2026-12-16", categoria: "Combustible", monto: 0 } });
  assert.equal(res.status, 400);
  h.db.on(/^INSERT INTO gastos/, { insertId: 8 });
  res = await h.request("POST", "/internal/gastos", { token: admin(), body: { fecha: "2026-12-16", categoria: "Combustible", monto: 45000, medio_pago: "TARJETA", camion: "Camión 1" } });
  assert.equal(res.status, 201);
  h.db.on(/SELECT id, medio_pago, created_at FROM gastos/, [{ id: 2, medio_pago: "EFECTIVO", created_at: new Date("2026-12-15T15:00:00Z") }]);
  res = await h.request("DELETE", "/internal/gastos/2", { token: admin() });
  assert.equal(res.status, 409);
  assert.equal(h.db.queries(/^DELETE FROM gastos/).length, 0);
});

test("rentabilidad: margen con el costo guardado (o estimado), sin IVA, menos gastos y mermas", async () => {
  h.db.on(/SELECT condicion_iva FROM arca_config/, [{ condicion_iva: "RESPONSABLE_INSCRIPTO" }]);
  h.db.on(/FROM pedido_items pi JOIN pedidos p/, [
    { producto_id: 1, nombre_snapshot: "Yerba", cantidad: 10, subtotal: "12100.00", costo_guardado: "700.00", costo_reposicion: "800", alicuota: "21.00", categoria: "Almacén", cliente_comercio_id: 5, comercio: "La Esquina", zona_reparto: "Centro", preventista_id: 9, vendedor: "Lucía", origen: "CALLE_APP" },
    { producto_id: 2, nombre_snapshot: "Gaseosa", cantidad: 5, subtotal: "6050.00", costo_guardado: null, costo_reposicion: "900", alicuota: "21.00", categoria: "Bebidas", cliente_comercio_id: null, comercio: null, zona_reparto: null, preventista_id: null, vendedor: null, origen: "WHATSAPP_IA" },
  ]);
  h.db.on(/SELECT COALESCE\(SUM\(monto\), 0\) AS total FROM gastos/, [{ total: "2000.00" }]);
  h.db.on(/SELECT categoria, SUM\(monto\) AS total FROM gastos/, [{ categoria: "Combustible", total: "2000.00" }]);
  h.db.on(/FROM stock_ajustes WHERE distribuidora_id = \?/, [{ perdidas: "500.00" }]);
  const res = await h.request("GET", "/internal/rentabilidad?desde=2026-12-01&hasta=2026-12-16", { token: admin() });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const r = res.body.data;
  assert.equal(r.sin_iva, true);
  assert.equal(r.ventas, 15000); // 12.100 y 6.050 sin el 21%
  assert.equal(r.costo, 11500); // 10 × 700 guardado + 5 × 900 estimado
  assert.equal(r.margen_bruto, 3500);
  assert.equal(r.resultado, 1000); // 3.500 − 2.000 − 500
  assert.equal(r.avisos.ventas_con_costo_estimado, 5000);
  assert.deepEqual(r.por_vendedor.map((v) => v.nombre), ["Lucía", "Bot de WhatsApp"]);
  assert.equal(r.productos_menos_rentables[0].nombre, "Gaseosa");
  assert.equal(r.productos_menos_rentables[0].margen_pct, 10);
});

test("solo Administración y con la migración 009", async () => {
  assert.equal((await h.request("GET", "/internal/caja", { token: h.staffToken("DEPOSITO") })).status, 403);
  escenario({ migracion: false });
  const res = await h.request("GET", "/internal/rentabilidad", { token: admin() });
  assert.equal(res.status, 503);
});

// ───────────── Código de barras y costo vendido ─────────────

test("código de barras: no se repite entre artículos y se busca por coincidencia exacta", async () => {
  h.db.on(/SELECT nombre, codigo_barras AS codigo FROM productos/, [{ nombre: "Yerba 1 kg", codigo: "7790387000017" }]);
  let res = await h.request("PATCH", "/internal/productos/2", { token: admin(), body: { codigo_barras: "7790387000017" } });
  assert.equal(res.status, 409);
  assert.match(res.body.message, /Yerba 1 kg/);

  escenario();
  h.db.on(/SELECT p\.id, p\.categoria_id/, []);
  res = await h.request("GET", "/internal/productos?q=7790387000017", { token: admin() });
  assert.equal(res.status, 200);
  const q = h.db.queries(/SELECT p\.id, p\.categoria_id/)[0];
  assert.match(q.sql, /p\.codigo_barras IN \(\?\)/);
  assert.ok(q.params.some((v) => Array.isArray(v) && v.includes("7790387000017")));
});

test("el pedido guarda el costo de cada renglón al venderlo", async () => {
  h.db.on(/FROM clientes_comercios WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, [
    { id: 50, nombre_fantasia: "Almacén", credit_limit: 0, current_balance: 0, is_active: 1, lista_precio_default: "MAYORISTA" },
  ]);
  h.db.on(/SELECT \* FROM promociones/, []);
  h.db.on(/SELECT bonificacion_pct FROM clientes_comercios/, [{ bonificacion_pct: "0" }]);
  h.db.on(/FROM productos WHERE id = \? AND distribuidora_id = \?/, [
    { id: 1, sku: "Y1", nombre: "Yerba", marca: "X", categoria_id: 3, unidad_venta: "Bulto", stock_actual: 100, is_active: 1, costo_reposicion: "640.50", precio_lista: "1000.00" },
  ]);
  h.db.on(/AS total_pendiente/, [{ total_pendiente: 0 }]);
  h.db.on(/^INSERT INTO pedidos/, { insertId: 900, affectedRows: 1 });
  const res = await h.request("POST", "/internal/pedidos", {
    token: admin(),
    body: { cliente_comercio_id: 50, lista_aplicada: "MAYORISTA", condicion_pago: "CONTADO_ENTREGA", items: [{ producto_id: 1, cantidad: 2 }] },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const it = h.db.queries(/^INSERT INTO pedido_items/)[0];
  assert.match(it.sql, /costo_unitario/);
  assert.equal(it.params[it.params.length - 1], 640.5);
});
