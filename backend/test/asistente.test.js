const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const { _limpiarCache } = require("../src/utils/esquema");
const asistente = require("../src/services/asistente.service");

let pedidos, respuestas;
before(() => h.start());
after(() => h.stop());
beforeEach(() => {
  h.db.reset();
  _limpiarCache();
  h.tenantActivo();
  pedidos = [];
  asistente.timeoutMs = 40;
  asistente.ai = {
    models: {
      generateContent: async (p) => {
        pedidos.push({ ...p, contents: [...p.contents] });
        const r = respuestas.shift();
        if (r instanceof Error) throw r;
        return r === "colgado" ? new Promise(() => {}) : r;
      },
    },
  };
});
const preguntar = (body = { mensaje: "¿Quién me debe?" }, rol = "ADMIN") => h.request("POST", "/internal/inteligencia/asistente", { token: h.staffToken(rol), body });
const usar = (name, args) => ({ functionCalls: [{ name, args }] });
const salida = () => pedidos.at(-1).contents.at(-1).parts[0].functionResponse.response;

test("consulta la base con la distribuidora del usuario, no con la que diga la IA", async () => {
  h.db.on(/FROM clientes_comercios WHERE distribuidora_id = \? AND deleted_at IS NULL AND current_balance > 0/, [
    { id: 1, nombre_fantasia: "Kiosco", current_balance: 500 },
    { id: 2, nombre_fantasia: "Súper", current_balance: 9000 },
  ]);
  respuestas = [usar("deudas_comercios", { distribuidora_id: 9 }), { text: "Súper te debe $9.000" }];
  const r = await preguntar();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.data.respuesta, "Súper te debe $9.000");
  assert.deepEqual([salida().total, salida().mayores[0].nombre_fantasia], [9500, "Súper"]);
});

test("todas las herramientas filtran por la distribuidora", async () => {
  h.db.on(/AS total FROM gastos WHERE distribuidora_id = \? AND fecha BETWEEN \? AND \?$/, [{ total: 0 }]);
  for (const { name } of asistente.HERRAMIENTAS) {
    h.db.log = [];
    const r = await asistente.ejecutar(name, { desde: "2026-12-01", hasta: "2026-12-24", texto: "50%", estado: "entregado" }, 1);
    assert.equal(r.error, undefined, name);
    const consultas = h.db.log.filter((q) => !/information_schema/.test(q.sql));
    assert.ok(consultas.length, name);
    for (const q of consultas) {
      assert.match(q.sql, /distribuidora_id = \?/, name);
      assert.ok(q.params.includes(1), name);
      assert.match(q.sql, /^SELECT/, "solo lectura");
    }
  }
  assert.ok((await asistente.ejecutar("ventas_periodo", { desde: "ayer", hasta: "hoy" }, 1)).error);
});

test("si un modelo está saturado o colgado prueba el siguiente; un dato que falla no corta la charla", async () => {
  h.db.on(/FROM proveedores/, () => { throw new Error("se cayó"); });
  respuestas = [Object.assign(new Error("high demand"), { status: 503 }), "colgado", usar("deudas_proveedores", {}), { text: "No pude ver eso." }];
  assert.equal((await preguntar()).body.data.respuesta, "No pude ver eso.");
  assert.equal(new Set(pedidos.slice(0, 3).map((p) => p.model)).size, 3);
  assert.match(salida().error, /No se pudo/);
  respuestas = [new Error("clave inválida AIza-secreta")];
  const r = await preguntar();
  assert.equal(r.status, 502);
  assert.doesNotMatch(JSON.stringify(r.body), /AIza/);
});

test("solo Administración, con el módulo de IA y con una pregunta", async () => {
  respuestas = [];
  assert.equal((await preguntar(undefined, "PREVENTISTA")).status, 403);
  assert.equal((await preguntar({ mensaje: "  " })).status, 400);
  h.db.reset();
  h.tenantActivo({ has_ai_addon: 0 });
  assert.equal((await preguntar()).status, 402);
  assert.equal(pedidos.length, 0);
});
