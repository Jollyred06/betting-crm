// Scansioni ogni 2 ore (16/11/2026) con paracadute: se alla ricarica resterebbero meno di 30 richieste, si torna agli orari di base.
const assert = require('assert'), Module = require('module'), origLoad = Module._load;
Module._load = function (request) {
  if (request === 'dotenv') return { config() {} };
  if (request === 'nodemailer') return { createTransport: () => ({ sendMail: async () => {} }) };
  if (request === 'pg') return { Pool: function () { return { query: async () => ({ rows: [] }) }; } };
  return origLoad.apply(this, arguments);
};
const I = require('../services/italia');
const c = I.cfg({ ODSS_API_KEY: 'x' });
assert.deepStrictEqual(c.scanHours, [9, 12, 15, 18, 21]); assert.deepStrictEqual(c.scanHoursPlus, [9, 12, 15, 18]); assert.ok(c.scanPlus);   // 5/12: 9-13-15-19-21; 14/12: ogni 3 ore (le ⭐ nuove a lettura)
const mk = rem => hours => ({ ...I.planScans({ remaining: rem, daysLeft: 26, closesPerDay: 4, hours, maxReserve: 60 }) });
// 435 rimaste, 26 giorni: con 7 scansioni + 5 chiusure = 12 al giorno -> 435 - 312 = 123 >= riserva: ogni 2 ore
const a = I.choosePlan(mk(435), c);
assert.ok(a.plus && a.hours.length === 4 && a.leftAtReset >= 30, JSON.stringify(a));   // 14/12: 4 letture feriali
// 330 rimaste: con 7 -> 330 - 312 = 18 < 30: paracadute, si torna a 5
const b = I.choosePlan(mk(220), c);
assert.ok(!b.plus && b.hours.length === 5 && /riserva/.test(b.fallback), JSON.stringify(b));
assert.ok(!I.choosePlan(mk(435), { ...c, scanPlus: false }).plus, 'spento da Render');
assert.ok(!I.cfg({ ITALIA_SCAN_PLUS: 'false' }).scanPlus);
console.log('scansioni ogni 2 ore con paracadute: ok');
// 20/11/2026: ogni ora nel weekend se i crediti reggono contando tutti i weekend fino alla ricarica
{
  assert.strictEqual(c.scanHoursWeekend.length, 7); assert.ok(c.scanWeekend);   // 14/12: 9-13 ogni ora, poi 16 e 19   // 5/12: nel weekend 9-13 ogni ora (le ore delle stelle) + 15, 19, 21
  const mk22 = rem => hours => ({ ...I.planScans({ remaining: rem, daysLeft: 22, closesPerDay: 5, hours, maxReserve: 30 }) });
  const sat = I.choosePlan(mk22(385), c, { weekendDays: 6, isWeekend: true });
  assert.ok(sat.weekend && sat.hours.length === 7 && sat.leftAtReset >= 30, JSON.stringify(sat));
  const fri = I.choosePlan(mk22(385), c, { weekendDays: 6, isWeekend: false });
  assert.ok(!fri.weekend && fri.hours.length === 4 && fri.leftAtReset === sat.leftAtReset, 'nei feriali ogni 2 ore, ma il conto tiene i weekend');
  const poor = I.choosePlan(mk22(250), c, { weekendDays: 6, isWeekend: true });
  assert.ok(!poor.weekend && poor.hours.length <= 5, 'paracadute: senza crediti niente ogni ora');
  assert.ok(!I.choosePlan(mk22(385), { ...c, scanWeekend: false }, { weekendDays: 6, isWeekend: true }).weekend, 'spento da Render');
  console.log('ogni ora nel weekend con paracadute: ok');
}
