const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const conciliacion = require("../src/services/conciliacion.service");
const { parsearCsv } = require("../src/utils/planilla");

before(() => h.start());
after(() => h.stop());

const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const dias = (n) => {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

let cheques;
let saldoComercio;
let lineas;
function escenario({ migracion = true } = {}) {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  cheques = [];
  saldoComercio = 100000;
  lineas = [];
  h.db.on(/information_schema\.TABLES/, (params) => [{ n: migracion ? params[0].length : 0 }]);
  h.db.on(/SELECT id, nombre_fantasia, current_balance FROM clientes_comercios WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL FOR UPDATE/, () => [
    { id: 5, nombre_fantasia: "Autoservicio La Esquina", current_balance: String(saldoComercio) },
  ]);
  h.db.on(/SELECT id, current_balance FROM clientes_comercios WHERE id = \? AND distribuidora_id = \? FOR UPDATE/, () => [
    { id: 5, current_balance: String(saldoComercio) },
  ]);
  h.db.on(/^UPDATE clientes_comercios SET current_balance = \?/, (params) => {
    saldoComercio = params[0];
    return { affectedRows: 1 };
  });
  h.db.on(/^INSERT INTO cuenta_corriente_movimientos/, () => ({ insertId: 900 }));
  h.db.on(/SELECT id FROM cheques WHERE distribuidora_id = \? AND banco = \? AND numero = \?/, (params) =>
    cheques.filter((c) => c.banco === params[1] && c.numero === params[2] && c.estado !== "RECHAZADO"),
  );
  h.db.on(/^INSERT INTO cheques/, (params) => {
    const c = { id: 300 + cheques.length, distribuidora_id: params[0], cliente_comercio_id: params[1], movimiento_id: params[2], es_echeq: params[3], banco: params[4], numero: params[5], fecha_pago: params[7], monto: String(params[8]), estado: "EN_CARTERA" };
    cheques.push(c);
    return { insertId: c.id };
  });
  h.db.on(/SELECT \* FROM cheques WHERE distribuidora_id = \? AND id IN \(\?\) FOR UPDATE/, (params) => cheques.filter((c) => params[1].includes(c.id)));
  h.db.on(/^UPDATE cheques SET estado = '(\w+)'/, (params, sql) => {
    const estado = sql.match(/estado = '(\w+)'/)[1];
    const ids = Array.isArray(params[params.length - 1]) ? params[params.length - 1] : [params[params.length - 2]];
    for (const c of cheques) if (ids.includes(c.id)) c.estado = estado;
    return { affectedRows: ids.length };
  });
}
beforeEach(() => escenario());

const admin = () => h.staffToken("ADMIN");
const cheque = (extra = {}) => ({ banco: "Banco Nación", numero: "00012345", fecha_pago: hoy, monto: 60000, ...extra });

// ───────────── Cobranza con cheques ─────────────

test("cobranza con cheques: guarda cada cheque ligado al recibo", async () => {
  const res = await h.request("POST", "/internal/cuentas-corrientes/cobranzas", {
    token: admin(),
    body: {
      cliente_comercio_id: 5,
      metodo_pago: "CHEQUE",
      monto: 100000,
      cheques: [cheque(), cheque({ numero: "778899", banco: "Galicia", es_echeq: true, monto: 40000, fecha_pago: dias(30), cuit_librador: "20-28765432-5" })],
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body.data.cheques, [300, 301]);
  assert.equal(cheques.length, 2);
  assert.ok(cheques.every((c) => c.movimiento_id === 900 && c.cliente_comercio_id === 5));
  assert.equal(cheques[1].es_echeq, 1);
  assert.equal(saldoComercio, 0);
  assert.ok(h.db.log.some((q) => q.sql === "COMMIT"));
});

test("cobranza con cheques: si no suman el importe, o el medio no es cheque, no registra nada", async () => {
  let res = await h.request("POST", "/internal/cuentas-corrientes/cobranzas", {
    token: admin(),
    body: { cliente_comercio_id: 5, metodo_pago: "CHEQUE", monto: 100000, cheques: [cheque()] },
  });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /suman/);
  res = await h.request("POST", "/internal/cuentas-corrientes/cobranzas", {
    token: admin(),
    body: { cliente_comercio_id: 5, metodo_pago: "EFECTIVO", monto: 60000, cheques: [cheque()] },
  });
  assert.equal(res.status, 400);
  assert.equal(h.db.queries(/^INSERT INTO cuenta_corriente_movimientos/).length, 0);
});

test("cheque repetido (mismo banco y número): rechaza y deshace la cobranza", async () => {
  cheques.push({ id: 1, banco: "Banco Nación", numero: "00012345", estado: "EN_CARTERA" });
  const res = await h.request("POST", "/internal/cuentas-corrientes/cobranzas", {
    token: admin(),
    body: { cliente_comercio_id: 5, metodo_pago: "CHEQUE", monto: 60000, cheques: [cheque()] },
  });
  assert.equal(res.status, 409);
  assert.ok(h.db.log.some((q) => q.sql === "ROLLBACK"));
});

test("sin la migración 006: la cobranza común sigue igual y la de cheques con datos avisa", async () => {
  escenario({ migracion: false });
  let res = await h.request("POST", "/internal/cuentas-corrientes/cobranzas", {
    token: admin(),
    body: { cliente_comercio_id: 5, metodo_pago: "CHEQUE", monto: 60000 },
  });
  assert.equal(res.status, 201);
  res = await h.request("POST", "/internal/cuentas-corrientes/cobranzas", {
    token: admin(),
    body: { cliente_comercio_id: 5, metodo_pago: "CHEQUE", monto: 60000, cheques: [cheque()] },
  });
  assert.equal(res.status, 503);
  res = await h.request("GET", "/internal/cheques", { token: admin() });
  assert.equal(res.status, 503);
  assert.equal(res.body.codigo, "FALTA_MIGRACION");
});

test("cobro en la calle con cheque: el repartidor carga los datos del cheque", async () => {
  const res = await h.request("POST", "/internal/reparto/cobros", {
    token: h.staffToken("REPARTIDOR"),
    body: { cliente_comercio_id: 5, metodo_pago: "CHEQUE", monto: 60000, cheques: [cheque({ es_echeq: true })] },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(cheques.length, 1);
  assert.equal(cheques[0].movimiento_id, 900);
});

// ───────────── Cartera ─────────────

test("depositar: un diferido no se puede depositar antes de su fecha", async () => {
  cheques.push({ id: 1, banco: "Galicia", numero: "1", fecha_pago: dias(10), monto: "1000", estado: "EN_CARTERA" });
  cheques.push({ id: 2, banco: "Galicia", numero: "2", fecha_pago: dias(-2), monto: "2000", estado: "EN_CARTERA" });
  let res = await h.request("POST", "/internal/cheques/depositar", { token: admin(), body: { ids: [1, 2] } });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /diferido/);
  res = await h.request("POST", "/internal/cheques/depositar", { token: admin(), body: { ids: [2] } });
  assert.equal(res.status, 200);
  assert.equal(cheques[1].estado, "DEPOSITADO");
  assert.equal(res.body.data.total, 2000);
});

test("endosar a un proveedor: un pago con cheque por el total en la cuenta del proveedor", async () => {
  cheques.push({ id: 1, banco: "Galicia", numero: "111", fecha_pago: dias(5), monto: "1500.50", estado: "EN_CARTERA" });
  cheques.push({ id: 2, banco: "Macro", numero: "222", fecha_pago: dias(20), monto: "2500", estado: "EN_CARTERA" });
  h.db.on(/FROM proveedores WHERE id = \? AND distribuidora_id = \? AND deleted_at IS NULL/, [{ id: 9, nombre: "Molinos SA" }]);
  h.db.on(/SELECT id, saldo FROM proveedores/, [{ saldo: "10000" }]);
  h.db.on(/^INSERT INTO proveedor_movimientos/, () => ({ insertId: 77 }));
  const res = await h.request("POST", "/internal/cheques/endosar", { token: admin(), body: { ids: [1, 2], proveedor_id: 9 } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const mov = h.db.queries(/^INSERT INTO proveedor_movimientos/)[0];
  assert.equal(mov.params[2], "PAGO");
  assert.equal(mov.params[4], 4000.5);
  assert.equal(mov.params[7], "CHEQUE");
  assert.match(mov.params[8], /111, 222/);
  assert.ok(cheques.every((c) => c.estado === "ENDOSADO"));
});

test("rechazo: vuelve a deberlo el comercio con los gastos; si estaba endosado, también se le vuelve a deber al proveedor", async () => {
  cheques.push({ id: 1, cliente_comercio_id: 5, banco: "Galicia", numero: "111", fecha_pago: dias(-3), monto: "30000", estado: "DEPOSITADO" });
  let res = await h.request("POST", "/internal/cheques/1/rechazo", { token: admin(), body: { motivo: "Sin fondos", gastos: 1200 } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(saldoComercio, 131200);
  const aj = h.db.queries(/^INSERT INTO cuenta_corriente_movimientos/)[0];
  assert.match(aj.sql, /'AJUSTE_MANUAL'/);
  assert.equal(aj.params[3], 31200);
  assert.match(aj.params[7], /rechazado: Sin fondos/);
  assert.equal(cheques[0].estado, "RECHAZADO");

  cheques.push({ id: 2, cliente_comercio_id: 5, banco: "Macro", numero: "222", fecha_pago: dias(-3), monto: "5000", estado: "ENDOSADO", proveedor_id: 9 });
  h.db.on(/SELECT id, saldo FROM proveedores/, [{ saldo: "0" }]);
  res = await h.request("POST", "/internal/cheques/2/rechazo", { token: admin(), body: { motivo: "Firma" } });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.vuelve_a_deberse_al_proveedor, 5000);
  const ajProv = h.db.queries(/^INSERT INTO proveedor_movimientos/)[0];
  assert.equal(ajProv.params[2], "AJUSTE");
  assert.equal(ajProv.params[6], 5000); // saldo posterior: se le debe otra vez
});

test("un cheque acreditado ya no se puede rechazar", async () => {
  cheques.push({ id: 1, banco: "Galicia", numero: "1", monto: "1000", estado: "ACREDITADO" });
  const res = await h.request("POST", "/internal/cheques/1/rechazo", { token: admin(), body: { motivo: "x y" } });
  assert.equal(res.status, 409);
});

test("resumen de cartera: para depositar, por vencer (30 días), vencidos y calendario", async () => {
  h.db.on(/SELECT estado, fecha_pago, monto, fecha_estado FROM cheques/, [
    { estado: "EN_CARTERA", fecha_pago: dias(-1), monto: "1000" },
    { estado: "EN_CARTERA", fecha_pago: dias(-26), monto: "2000" }, // vence en 4 días
    { estado: "EN_CARTERA", fecha_pago: dias(-40), monto: "3000" }, // ya no se puede depositar
    { estado: "EN_CARTERA", fecha_pago: dias(8), monto: "4000" },
    { estado: "DEPOSITADO", fecha_pago: dias(-5), monto: "500" },
  ]);
  const res = await h.request("GET", "/internal/cheques/resumen", { token: admin() });
  const r = res.body.data;
  assert.deepEqual(r.en_cartera, { cantidad: 4, total: 10000 });
  assert.deepEqual(r.para_depositar, { cantidad: 2, total: 3000 });
  assert.deepEqual(r.por_vencer, { cantidad: 1, total: 2000 });
  assert.deepEqual(r.vencidos, { cantidad: 1, total: 3000 });
  assert.equal(r.depositados.total, 500);
  assert.equal(r.semanas.length, 8);
  assert.equal(r.semanas.reduce((a, s) => a + s.total, 0) >= 4000, true);
});

test("solo administración ve la cartera y la conciliación", async () => {
  assert.equal((await h.request("GET", "/internal/cheques", { token: h.staffToken("PREVENTISTA") })).status, 403);
  assert.equal((await h.request("GET", "/internal/conciliacion/pendientes", { token: h.staffToken("REPARTIDOR") })).status, 403);
});

// ───────────── Conciliación ─────────────

const EXTRACTO = `BANCO DE LA NACION ARGENTINA
Cuenta corriente en pesos 1234/56
Fecha;Concepto;Referencia;Débito;Crédito;Saldo
01/12/2026;SALDO ANTERIOR;;;;1.000.000,00
02/12/2026;TRANSF. RECIBIDA CUIT 20-28765432-5 PEREZ HNOS;88123;;45.300,00;1.045.300,00
02/12/2026;PAGO PROVEEDOR MOLINOS;;120.000,00;;925.300,00
03/12/2026;TRANSFERENCIA DE ALMACEN DON JULIO;;;12.500,50;937.800,50
03/12/2026;TRANSFERENCIA DE ALMACEN DON JULIO;;;12.500,50;950.301,00
`;

test("lee el extracto del home banking: salta encabezados, toma solo los créditos y entiende 1.234,56", () => {
  const r = conciliacion.interpretarExtracto([{ hoja: "CSV", filas: parsearCsv(EXTRACTO) }]);
  assert.equal(r.lineas.length, 3);
  assert.deepEqual(r.lineas[0], { fecha: "2026-12-02", descripcion: "TRANSF. RECIBIDA CUIT 20-28765432-5 PEREZ HNOS", referencia: "88123", importe: 45300 });
  assert.equal(r.lineas[1].importe, 12500.5);
  assert.equal(r.egresos, 1);
  assert.equal(conciliacion.leerFecha("5/1/26"), "2026-01-05");
  // Formato con una sola columna de importe (negativos = débitos)
  const r2 = conciliacion.interpretarExtracto([{ hoja: "x", filas: [["Fecha", "Descripción", "Importe"], [new Date("2026-12-02T00:00:00Z"), "Transf", 1000], ["02/12/2026", "Comisión", -50]] }]);
  assert.equal(r2.lineas.length, 1);
  assert.equal(r2.egresos, 1);
});

test("importar dos veces el mismo extracto no duplica, pero dos transferencias iguales el mismo día son dos", async () => {
  const huellas = new Set();
  h.db.on(/^INSERT IGNORE INTO banco_movimientos/, (params) => {
    if (huellas.has(params[6])) return { affectedRows: 0 };
    huellas.add(params[6]);
    lineas.push(params);
    return { affectedRows: 1, insertId: lineas.length };
  });
  const buf = Buffer.from(EXTRACTO, "utf8");
  const a = await conciliacion.importar(1, buf, "extracto.csv");
  assert.equal(a.nuevas, 3);
  assert.equal(lineas[0][5], "20287654325"); // CUIT detectado en el concepto
  const b = await conciliacion.importar(1, buf, "extracto.csv");
  assert.equal(b.nuevas, 0);
  assert.equal(b.ya_importadas, 3);
});

test("sugerencias: coincide con la transferencia que cargó el preventista, o propone el comercio por CUIT y por lo aprendido", async () => {
  h.db.on(/FROM banco_movimientos WHERE distribuidora_id = \? AND estado = 'PENDIENTE'/, [
    { id: 1, fecha: "2026-12-02", descripcion: "TRANSF. RECIBIDA CUIT 20-28765432-5 PEREZ HNOS", referencia: "88123", importe: "45300.00", cuit_detectado: "20287654325" },
    { id: 2, fecha: "2026-12-03", descripcion: "TRANSFERENCIA DE ALMACEN DON JULIO", referencia: null, importe: "12500.50", cuit_detectado: null },
    { id: 3, fecha: "2026-12-04", descripcion: "DEBIN 4455 MARIA GOMEZ", referencia: null, importe: "9999.00", cuit_detectado: null },
  ]);
  h.db.on(/FROM cuenta_corriente_movimientos m JOIN clientes_comercios c ON c\.id = m\.cliente_comercio_id LEFT JOIN users u/, [
    { id: 400, monto: "12500.50", created_at: new Date("2026-12-02T15:00:00Z"), cliente_comercio_id: 8, nombre_fantasia: "Almacén Don Julio", cuit: null, registrado_por: "Juan Preventista" },
  ]);
  h.db.on(/SELECT id, nombre_fantasia, razon_social, cuit, current_balance FROM clientes_comercios/, [
    { id: 5, nombre_fantasia: "Autoservicio La Esquina", razon_social: "Pérez Hnos. S.H.", cuit: "20-28765432-5", current_balance: "45300.00" },
    { id: 8, nombre_fantasia: "Almacén Don Julio", razon_social: null, cuit: null, current_balance: "0" },
    { id: 11, nombre_fantasia: "Kiosco El Sol", razon_social: null, cuit: null, current_balance: "9999.00" },
  ]);
  h.db.on(/SELECT cuit_detectado, descripcion, cliente_comercio_id FROM banco_movimientos/, []);
  const res = await h.request("GET", "/internal/conciliacion/pendientes", { token: admin() });
  assert.equal(res.status, 200);
  const [l1, l2, l3] = res.body.data;
  assert.equal(l1.sugeridos[0].cliente_comercio_id, 5);
  assert.equal(l1.sugeridos[0].seguro, true);
  assert.ok(l1.sugeridos[0].motivos.includes("CUIT"));
  assert.equal(l2.cobranza_cargada.movimiento_id, 400);
  assert.equal(l2.cobranza_cargada.registrado_por, "Juan Preventista");
  assert.equal(l3.sugeridos[0].cliente_comercio_id, 11); // el único que debe justo ese importe
  assert.equal(l3.sugeridos[0].seguro, false);
});

test("cobrar desde el banco: imputa el pago y concilia la línea en la misma operación", async () => {
  h.db.on(/SELECT \* FROM banco_movimientos WHERE id = \? AND distribuidora_id = \? FOR UPDATE/, [
    { id: 1, estado: "PENDIENTE", fecha: "2026-12-02", descripcion: "TRANSF PEREZ", referencia: "88123", importe: "45300.00" },
  ]);
  const res = await h.request("POST", "/internal/conciliacion/1/cobrar", { token: admin(), body: { cliente_comercio_id: 5 } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(saldoComercio, 54700);
  const mov = h.db.queries(/^INSERT INTO cuenta_corriente_movimientos/)[0];
  assert.equal(mov.params[4], "TRANSFERENCIA");
  assert.equal(mov.params[8], "88123");
  const upd = h.db.queries(/^UPDATE banco_movimientos SET estado = 'CONCILIADO'/)[0];
  assert.deepEqual(upd.params, [900, 5, 7, 1]);
  const orden = h.db.log.map((q) => q.sql);
  assert.ok(orden.indexOf("COMMIT") > orden.indexOf(upd.sql));
});

test("una línea ya conciliada no se cobra dos veces; vincular exige el mismo importe", async () => {
  h.db.on(/SELECT \* FROM banco_movimientos WHERE id = \? AND distribuidora_id = \? FOR UPDATE/, [
    { id: 1, estado: "CONCILIADO", importe: "45300.00" },
  ]);
  let res = await h.request("POST", "/internal/conciliacion/1/cobrar", { token: admin(), body: { cliente_comercio_id: 5 } });
  assert.equal(res.status, 409);
  assert.equal(h.db.queries(/^INSERT INTO cuenta_corriente_movimientos/).length, 0);

  escenario();
  h.db.on(/SELECT \* FROM banco_movimientos WHERE id = \? AND distribuidora_id = \? FOR UPDATE/, [{ id: 1, estado: "PENDIENTE", importe: "45300.00" }]);
  h.db.on(/FROM cuenta_corriente_movimientos m JOIN clientes_comercios c ON c\.id = m\.cliente_comercio_id WHERE m\.id = \?/, [
    { id: 400, monto: "45000.00", cliente_comercio_id: 5, nombre_fantasia: "La Esquina" },
  ]);
  res = await h.request("POST", "/internal/conciliacion/1/vincular", { token: admin(), body: { movimiento_id: 400 } });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /no coincide/);
});
