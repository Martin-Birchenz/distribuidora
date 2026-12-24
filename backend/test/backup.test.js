// Respaldo de la base: genera SQL válido y completo.
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { escribirRespaldo, escapar } = require(path.join(__dirname, "..", "scripts", "backup-db.js"));

test("escapar valores", () => {
  assert.equal(escapar(null), "NULL");
  assert.equal(escapar(5), "5");
  assert.equal(escapar("O'Brien"), "'O\\'Brien'");
  assert.equal(escapar("a\\b\nc"), "'a\\\\b\\nc'");
  assert.equal(escapar(Buffer.from([1, 255])), "X'01ff'");
  assert.equal(escapar(Buffer.alloc(0)), "''");
  assert.equal(escapar({ a: 1 }), "'{\"a\":1}'");
  assert.equal(escapar("2026-12-15 10:00:00"), "'2026-12-15 10:00:00'");
});

test("el respaldo trae estructura y datos de todas las tablas, en lotes", async () => {
  let comillas = '"'; // como responde Aiven, que usa el modo ANSI
  const filasClientes = Array.from({ length: 450 }, (_, i) => ({ id: i + 1, nombre: i === 0 ? "Pérez 'el Grande'" : `Cliente ${i + 1}`, notas: i === 1 ? null : "ok" }));
  const conn = {
    async query(sql) {
      if (/^SET SESSION sql_mode = ''/.test(sql)) { comillas = "`"; return [{}]; }
      if (/^START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY$/.test(sql)) return [{}];
      if (/^SHOW FULL TABLES/.test(sql)) return [[{ Tables_in_x: "talleres", Table_type: "BASE TABLE" }, { Tables_in_x: "clientes", Table_type: "BASE TABLE" }]];
      let m;
      if ((m = /^SHOW CREATE TABLE `(\w+)`/.exec(sql))) return [[{ Table: m[1], "Create Table": `CREATE TABLE ${comillas}${m[1]}${comillas} (id INT)` }]];
      if ((m = /^SELECT \* FROM `(\w+)` LIMIT (\d+) OFFSET (\d+)/.exec(sql))) {
        const todas = m[1] === "clientes" ? filasClientes : [];
        return [todas.slice(Number(m[3]), Number(m[3]) + Number(m[2]))];
      }
      throw new Error("consulta inesperada: " + sql);
    },
  };
  let out = "";
  const r = await escribirRespaldo(conn, { write: (t) => { out += t; } }, { baseDatos: "x" });
  assert.deepEqual(r, { tablas: 2, filas: 450 });
  assert.ok(out.indexOf("CREATE TABLE `clientes`") < out.indexOf("CREATE TABLE `talleres`"), "tablas en orden");
  assert.equal((out.match(/INSERT INTO `clientes`/g) || []).length, 3, "450 filas = 3 lotes de 200");
  assert.ok(out.includes("'Pérez \\'el Grande\\''"));
  assert.ok(out.includes("NULL"));
  assert.ok(!/INSERT INTO `talleres`/.test(out), "tabla vacía: solo estructura");
  assert.ok(out.trimEnd().endsWith("-- FIN DEL RESPALDO"));
  assert.ok(out.includes("DROP TABLE IF EXISTS `talleres`"));
});
