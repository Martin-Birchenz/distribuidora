const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const svc = require("../src/services/inteligencia.service");

before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  h.tenantActivo();
});

const hace = (dias) => new Date(Date.now() - dias * 86_400_000).toISOString();

test("reposición: sin stock, poca cobertura, mínimo y mercadería quieta", async () => {
  h.db.on(/FROM productos pr LEFT JOIN \( SELECT pi\.producto_id/, [
    // 56 vendidas en 28 días = 2 por día; stock 6 → 3 días (< 7 de demora): urgente
    { id: 1, sku: "ALM-201", nombre: "Yerba", stock_actual: 6, stock_minimo: 0, costo_reposicion: 30000, vendidas: 56 },
    // sin stock y con ventas: urgente
    { id: 2, sku: "BEB-103", nombre: "Gaseosa", stock_actual: 0, stock_minimo: 5, costo_reposicion: 7000, vendidas: 14 },
    // 1 por día; stock 15 → 15 días (< 21): pronto
    { id: 3, sku: "LIM-010", nombre: "Lavandina", stock_actual: 15, stock_minimo: 0, costo_reposicion: 0, vendidas: 28 },
    // sobra stock: no aparece
    { id: 4, sku: "ALM-310", nombre: "Azúcar", stock_actual: 500, stock_minimo: 10, costo_reposicion: 10000, vendidas: 28 },
    // quieto: stock sin ventas
    { id: 5, sku: "ALM-999", nombre: "Fideos raros", stock_actual: 40, stock_minimo: 0, costo_reposicion: 1500, vendidas: 0 },
  ]);
  const r = await svc.reposicion(1, { dias: 28, demora: 7, cubrir: 14 });
  assert.deepEqual(r.sugerencias.map((s) => [s.sku, s.prioridad]), [
    ["BEB-103", "urgente"],
    ["ALM-201", "urgente"],
    ["LIM-010", "pronto"],
  ]);
  const yerba = r.sugerencias.find((s) => s.sku === "ALM-201");
  assert.equal(yerba.venta_diaria, 2);
  assert.equal(yerba.cobertura_dias, 3);
  assert.equal(yerba.sugerido, 2 * 21 - 6, "venta diaria × (demora + cubrir) − stock");
  assert.equal(yerba.costo_estimado, 36 * 30000);
  const gaseosa = r.sugerencias.find((s) => s.sku === "BEB-103");
  assert.equal(gaseosa.sugerido, Math.ceil(0.5 * 21 + 5), "incluye el stock mínimo");
  assert.equal(r.sin_costo, 1, "la lavandina no tiene costo cargado");
  assert.deepEqual(r.quietos.map((q) => [q.sku, q.inmovilizado]), [["ALM-999", 60000]]);
});

test("alertas: cliente que dejó de comprar, límite excedido, deuda sin pagos y precio bajo costo", async () => {
  h.db.on(/HAVING COUNT\(\*\) >= 3/, [
    // compraba cada 7 días (4 pedidos en 21 días) y hace 30 que no compra
    { id: 1, nombre: "La Esquina", pedidos: 4, primero: hace(51), ultimo: hace(30) },
    // compra cada 10 días y compró hace 5: normal
    { id: 2, nombre: "Don Julio", pedidos: 5, primero: hace(45), ultimo: hace(5) },
  ]);
  h.db.on(/AS pedidos_anteriores/, [
    { id: 1, nombre: "La Esquina", actual: 0, anterior: 200000, pedidos_anteriores: 3 },
    { id: 3, nombre: "El Paso", actual: 30000, anterior: 100000, pedidos_anteriores: 4 },
  ]);
  h.db.on(/AS primera_deuda/, [
    { id: 2, nombre: "Don Julio", saldo: 180000, limite: 150000, ultimo_pago: hace(10), primera_deuda: hace(60) },
    { id: 4, nombre: "El Sol", saldo: 90000, limite: 800000, ultimo_pago: null, primera_deuda: hace(100) },
  ]);
  h.db.on(/OR stock_actual < 0/, [
    { id: 9, sku: "X", nombre: "Aceite", costo_reposicion: 26000, precio_mayorista: 25900, precio_especial: 25000, precio_minorista: 31000, stock_actual: -2 },
  ]);
  h.db.on(/estado = 'PENDIENTE_APROBACION' AND p\.created_at < DATE_SUB/, [{ cantidad: 2 }]);

  const { alertas, totales } = await svc.alertas(1);
  const tipos = alertas.map((a) => `${a.tipo}:${a.entidad.nombre}`);
  assert.ok(tipos.includes("cliente_inactivo:La Esquina"));
  assert.ok(!tipos.includes("cliente_inactivo:Don Julio"));
  assert.ok(!tipos.includes("caida_compras:La Esquina"), "no se duplica con 'dejó de comprar'");
  assert.ok(tipos.includes("caida_compras:El Paso"));
  assert.ok(tipos.includes("limite_excedido:Don Julio"));
  assert.ok(tipos.includes("sin_pagos:El Sol"));
  assert.ok(!tipos.includes("sin_pagos:Don Julio"), "pagó hace 10 días");
  const precio = alertas.find((a) => a.tipo === "precio_bajo_costo");
  assert.match(precio.detalle, /mayorista, especial/);
  assert.ok(tipos.includes("stock_negativo:Aceite"));
  assert.ok(tipos.includes("aprobacion_demorada:A aprobar"));
  assert.equal(alertas[0].gravedad, "alta", "las graves primero");
  assert.equal(totales.alta + totales.media, alertas.length);
});

test("resumen semanal: con redactor usa solo las cifras; sin IA devuelve las cifras igual", async () => {
  h.db.on(/AS ventas_ant/, [{ ventas: 1500000, pedidos: 30, comercios: 12, ventas_ant: 1200000, pedidos_ant: 25 }]);
  h.db.on(/AS cobrado_ant/, [{ cobrado: 800000, cobrado_ant: 0 }]);
  h.db.on(/AS en_la_calle/, [{ en_la_calle: 391500 }]);

  let recibido;
  const r = await svc.resumenSemanal(1, {
    redactor: async (datos) => {
      recibido = datos;
      return "Semana con más ventas.";
    },
  });
  assert.equal(r.texto, "Semana con más ventas.");
  assert.equal(recibido.ventas, 1500000);
  assert.equal(recibido.ventas_variacion, 25);
  assert.equal(recibido.cobrado_variacion, null, "sin semana anterior no hay variación");
  assert.equal(recibido.ticket_promedio, 50000);

  const sinIA = await svc.resumenSemanal(1, {});
  assert.equal(sinIA.texto, null);
  assert.equal(sinIA.datos.ventas, 1500000);

  const falla = await svc.resumenSemanal(1, {
    redactor: async () => {
      throw new Error("Se alcanzó el límite temporal");
    },
  });
  assert.equal(falla.texto, null);
  assert.match(falla.motivo, /límite temporal/);
});

test("permisos: depósito ve reposición pero no alertas; sin add-on de IA responde 402", async () => {
  const dep = await h.request("GET", "/internal/inteligencia/reposicion", { token: h.staffToken("DEPOSITO") });
  assert.equal(dep.status, 200);
  const alertas = await h.request("GET", "/internal/inteligencia/alertas", { token: h.staffToken("DEPOSITO") });
  assert.equal(alertas.status, 403);

  h.db.reset();
  h.tenantActivo({ has_ai_addon: 0 });
  const sinAddon = await h.request("GET", "/internal/inteligencia/alertas", { token: h.staffToken("ADMIN") });
  assert.equal(sinAddon.status, 402);
});
