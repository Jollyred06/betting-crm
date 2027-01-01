// 🎈 Svago (16/11/2026): quali segnali, budget a parte, le ⭐ non perdono posti ne' freni. Senza rete e senza database.
const assert = require('assert'), Module = require('module'), origLoad = Module._load;
Module._load = function (request) {
  if (request === 'dotenv') return { config() {} };
  if (request === 'nodemailer') return { createTransport: () => ({ sendMail: async () => {} }) };
  if (request === 'pg') return { Pool: function () { return { query: async () => ({ rows: [] }) }; } };
  return origLoad.apply(this, arguments);
};
const I = require('../services/italia');
// campionato minore (margine alto), favorita in casa
const base = { strategy: 'I', league: 'Serie D', pin_h: 1.7, pin_d: 3.6, pin_a: 4.4, edge_pct: 3 };
assert.ok(I.isSvago({ ...base, selection: 'home', odd: 1.8 }), 'risultato piu probabile: si');
assert.ok(!I.isSvago({ ...base, selection: 'away', odd: 4.8 }), 'non il piu probabile: no');
assert.ok(!I.isSvago({ ...base, selection: 'home', odd: 1.8, play: { odd: 3.7 } }), 'quota oltre 3,50: no');
assert.ok(!I.isSvago({ ...base, league: 'FA Cup', selection: 'away', odd: 2.6, pin_h: 3.2, pin_d: 3.4, pin_a: 2.2 }), 'Coppe: no (e una giocata vera)');
// budget: 5 al giorno e -20 euro al mese
const now = Date.parse('2026-11-20T15:00:00Z'), c = { perDay: 5, monthLossEur: 20, on: true };
const it = (at, pnl, svago = true) => ({ at, pnlEur: pnl, svago, result: pnl === null ? null : pnl > 0 ? 'won' : 'lost' });
let b = I.svagoBudget([it('2026-11-20T10:00:00Z', -2), it('2026-11-18T10:00:00Z', 1.6), it('2026-10-30T10:00:00Z', -2)], c, now);
assert.strictEqual(b.playedToday, 1); assert.ok(Number.isInteger(b.wonToday) && b.wonToday <= b.playedToday); assert.ok(Math.abs(b.pnlMonth - (-0.4)) < 1e-9, 'solo il mese corrente'); assert.ok(!b.stopped);
b = I.svagoBudget(Array.from({ length: 10 }, (_, i) => it(`2026-11-1${i % 9}T10:00:00Z`, -2)), c, now);
assert.ok(b.stopped && /mese/.test(b.stopWhy), '-20 euro nel mese: fermo');
b = I.svagoBudget(Array.from({ length: 5 }, () => it('2026-11-20T09:00:00Z', null)), c, now);
assert.ok(b.stopped && /oggi/.test(b.stopWhy), '5 oggi: fermo per oggi');
assert.ok(I.svagoBudget([], { ...c, on: false }, now).stopped, 'spento da Render');
// le ⭐: le giocate Svago non consumano posti e non fanno scattare "3 perse oggi"
const bc = { start: 100, stop: 75, maxPerDay: 10 };
const played = { items: [it('2026-11-20T10:00:00Z', -2), it('2026-11-20T11:00:00Z', -2), it('2026-11-20T12:00:00Z', -2), it('2026-11-20T13:00:00Z', 3, false)] };
const bb = I.budgetOf(played, bc, now);
assert.strictEqual(bb.playedToday, 1, 'conta solo la giocata non Svago'); assert.strictEqual(bb.lostToday, 0); assert.ok(!bb.dayStop);
assert.ok(Math.abs(bb.balance - (100 - 6 + 3)) < 1e-9, 'i soldi contano tutti nel budget');
console.log('svago: ok');
// 4/12: niente pareggi nello Svago da oggi; quelli di prima restano Svago (conti e budget non cambiano)
{
  const { isSvago } = require('../services/italia');
  const draw = { selection: 'draw', pin_h: 3.2, pin_d: 2.6, pin_a: 3.4, odd: 2.5 };
  assert.strictEqual(isSvago({ ...draw, commence_time: '2026-12-05T15:00:00Z' }), false, 'pareggio dopo il 4/12');
  assert.strictEqual(isSvago({ ...draw, commence_time: '2026-12-04T12:30:00Z' }), true, 'Ethio Electric resta Svago');
  assert.strictEqual(isSvago({ selection: 'home', pin_h: 1.8, pin_d: 3.6, pin_a: 4.5, odd: 1.85, commence_time: '2026-12-05T15:00:00Z' }), true);
  console.log('svago senza pareggi: ok');
}
// 5/12: Svago da quota 1,50 in su da oggi; le partite di prima restano Svago
{
  const { isSvago } = require('../services/italia');
  const low = { selection: 'home', pin_h: 1.35, pin_d: 4.5, pin_a: 8, odd: 1.37 };
  assert.strictEqual(isSvago({ ...low, commence_time: '2026-12-06T15:00:00Z' }), false, 'sotto 1,50 dopo il 5/12');
  assert.strictEqual(isSvago({ ...low, commence_time: '2026-12-05T13:00:00Z' }), true, 'Kouba resta Svago');
  assert.strictEqual(isSvago({ selection: 'home', pin_h: 1.5, pin_d: 4, pin_a: 6, odd: 1.52, commence_time: '2026-12-06T15:00:00Z' }), false, '1,52: sotto 1,60');
  assert.strictEqual(isSvago({ selection: 'home', pin_h: 1.6, pin_d: 3.9, pin_a: 5.5, odd: 1.62, commence_time: '2026-12-06T15:00:00Z' }), true);
  console.log('svago da 1,60: ok');
}
