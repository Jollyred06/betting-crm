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
assert.deepStrictEqual(c.scanHours, [9, 12, 15, 18, 21]); assert.deepStrictEqual(c.scanHoursPlus, [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19]); assert.ok(c.scanPlus);   // 14/12: ogni ora 9-19 ("se i crediti ci sono, sfruttali")
const mk = rem => hours => ({ ...I.planScans({ remaining: rem, daysLeft: 26, closesPerDay: 4, hours, maxReserve: 60 }) });
// 435 rimaste, 26 giorni: con 7 scansioni + 5 chiusure = 12 al giorno -> 435 - 312 = 123 >= riserva: ogni 2 ore
const a = I.choosePlan(mk(500), c);
assert.ok(a.plus && a.hours.length === 11 && a.leftAtReset >= 30, JSON.stringify(a));   // 14/12: 11 letture feriali se i crediti reggono
// 330 rimaste: con 7 -> 330 - 312 = 18 < 30: paracadute, si torna a 5
const b = I.choosePlan(mk(220), c);
assert.ok(!b.plus && b.hours.length === 5 && /riserva/.test(b.fallback), JSON.stringify(b));
assert.ok(!I.choosePlan(mk(435), { ...c, scanPlus: false }).plus, 'spento da Render');
assert.ok(!I.cfg({ ITALIA_SCAN_PLUS: 'false' }).scanPlus);
console.log('scansioni ogni 2 ore con paracadute: ok');
// 20/11/2026: ogni ora nel weekend se i crediti reggono contando tutti i weekend fino alla ricarica
{
  assert.strictEqual(c.scanHoursWeekend.length, 14); assert.ok(c.scanWeekend);   // 14/12: 8:30 e poi ogni ora 9-21   // 5/12: nel weekend 9-13 ogni ora (le ore delle stelle) + 15, 19, 21
  const mk22 = rem => hours => ({ ...I.planScans({ remaining: rem, daysLeft: 22, closesPerDay: 5, hours, maxReserve: 30 }) });
  const sat = I.choosePlan(mk22(480), c, { weekendDays: 6, isWeekend: true });
  assert.ok(sat.weekend && sat.hours.length === 14 && sat.leftAtReset >= 30, JSON.stringify(sat));
  const fri = I.choosePlan(mk22(480), c, { weekendDays: 6, isWeekend: false });
  assert.ok(!fri.weekend && fri.hours.length === 11 && fri.leftAtReset === sat.leftAtReset, 'nei feriali ogni 2 ore, ma il conto tiene i weekend');
  const poor = I.choosePlan(mk22(250), c, { weekendDays: 6, isWeekend: true });
  assert.ok(!poor.weekend && poor.hours.length <= 5, 'paracadute: senza crediti niente ogni ora');
  assert.ok(!I.choosePlan(mk22(385), { ...c, scanWeekend: false }, { weekendDays: 6, isWeekend: true }).weekend, 'spento da Render');
  console.log('ogni ora nel weekend con paracadute: ok');
// 14/12 (Christian: "nel weekend facciamo alle 8.30"): prima lettura del weekend alle 8:30, nei feriali si parte sempre alle 9
{
  const sat = h => Date.parse(`2026-12-19T${h}:00Z`), mon = h => Date.parse(`2026-12-14T${h}:00Z`);   // inverno: Roma = UTC+1
  assert.strictEqual(c.weekendStart, 510); assert.strictEqual(I.hm('8.30'), 510); assert.strictEqual(I.hm('x'), null);
  assert.strictEqual(I.startMinOf(c, sat('07:35')), 510); assert.strictEqual(I.startMinOf(c, mon('07:35')), 510, '30/12: anche lunedi\' alle 8:30'); assert.strictEqual(I.startMinOf({ ...c, scanPlus: false }, mon('07:35')), 540); assert.strictEqual(I.startMinOf(I.cfg({ ITALIA_WEEKDAY_START: '9:00' }), mon('07:35')), 540);
  assert.strictEqual(I.startMinOf({ ...c, scanWeekend: false }, sat('07:35')), 540);
  assert.strictEqual(I.scanTooSoon(0, sat('07:35'), 30), null, '8:35 sabato: si legge');
  assert.ok(I.scanTooSoon(0, sat('07:10'), 30), '8:10 sabato: troppo presto');
  assert.ok(I.scanTooSoon(0, sat('07:52'), 30), '8:52 sabato: finestra chiusa');
  assert.strictEqual(I.scanTooSoon(0, sat('08:05'), 0), null, '9:05: come sempre');
  console.log('weekend dalle 8:30: ok');
  // 15/12: la riprova 20 minuti dopo deve partire (lunedi' 14/12 alle 16:01 Pinnacle vecchio su 44 partite su 58, nessuna riprova)
  const at = mon('15:01'), now = at + 30 * 60000, hrs = c.scanHoursPlus;
  assert.strictEqual(I.timeGate({ hours: hrs, retry: true, lastOk: at, nowMs: now, every: 50 }), null, 'riprova: si legge');
  assert.ok(I.timeGate({ hours: hrs, retry: false, lastOk: at, nowMs: now, every: 50 }), 'senza riprova: fuori finestra');
  assert.strictEqual(I.timeGate({ hours: hrs, lastOk: at, nowMs: at + 60 * 60000, every: 50 }), null, 'ora dopo: si legge');
  assert.strictEqual(I.timeGate({ hours: [], lastOk: at, nowMs: at + 30 * 60000, every: 180 }), 'non ancora');
  console.log('riprova dopo Pinnacle vecchio: ok');
}
}
// 30/12 (Christian: «prima lettura tutti i giorni alle 8.30»): se le richieste non bastano per il mese si scende a passi, non a 5 letture
{
  const jan = (left, day, cl, isWeekend, o = {}) => { let wk = 0; for (let d = day; d <= 31; d++) if ([0, 6].includes(new Date(Date.UTC(2027, 0, d)).getUTCDay())) wk++;
    return I.choosePlan(hours => ({ ...I.planScans({ remaining: left, daysLeft: 32 - day, closesPerDay: cl, hours, maxReserve: 60 }) }), { ...c, ...o }, { weekendDays: wk, isWeekend }); };
  const d1 = jan(500, 1, 4, false), d2 = jan(486, 2, 4, true); assert.deepStrictEqual(d1.hours, [8, 9, 11, 12, 13, 15, 17, 19]); assert.ok(d1.plus && d1.leftAtReset >= 60);
  assert.deepStrictEqual(d2.hours, [8, 9, 10, 11, 12, 13, 14, 15, 16, 19]); assert.ok(d2.weekend);
  assert.strictEqual(jan(500, 1, 4, false, { scanSteps: [] }).hours.length, 5, 'prima: subito a 5');
  // un mese intero simulato: mai sotto zero, mai a 5 letture prima della fine
  let left = 500, minR = 99, days = []; for (let d = 1; d <= 31; d++) { const we = [0, 6].includes(new Date(Date.UTC(2027, 0, d)).getUTCDay()), p = jan(left, d, 4, we); days.push(p.hours.length); left -= p.hours.length + 4 + (we ? 0 : 1); }
  assert.ok(left > 0 && Math.min(...days) >= 6, JSON.stringify({ left, days })); console.log('gennaio a passi: ok', left, days.join(' '));
}
