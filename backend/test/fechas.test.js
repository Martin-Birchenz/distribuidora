// De 21 a 24 h (hora argentina) en UTC ya es mañana: el sistema tiene que seguir en el día de hoy.
const test = require("node:test");
const assert = require("node:assert/strict");
const { hoyAR, enAR, deAR } = require("../src/utils/fechas");

test("a las 22:30 sigue siendo hoy, y a las 00:30 ya es el día nuevo", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-26T01:30:00Z") });
  assert.equal(hoyAR(), "2026-12-25");
  t.mock.timers.setTime(Date.parse("2026-12-26T03:30:00Z"));
  assert.equal(hoyAR(), "2026-12-26");
});

test("enAR y deAR convierten en sentidos opuestos", () => {
  assert.equal(enAR("x"), "CONVERT_TZ(x, @@session.time_zone, '-03:00')");
  assert.equal(deAR("x"), "CONVERT_TZ(x, '-03:00', @@session.time_zone)");
});
