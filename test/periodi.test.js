// 29/12 (Christian: «vedi cos'è successo»): settimana e mese con tutte le giocate, IA Bet di notte, ora degli errori
const assert = require('assert'), { periodsOf, dayMoney } = require('../services/bookcash');
const now = Date.parse('2026-12-29T09:00:00Z'), b = (kickoff, kind, stake, odd, result) => ({ kickoff, kind, stake, odd, result });
const L = [b('2026-12-27T14:00:00Z', 'scalata', 8, 1.44, 'won'), b('2026-12-28T15:00:00Z', 'pacchetto', 1, 1.79, 'won'), b('2026-12-29T08:00:00Z', 'giocata', 3, 2, 'lost'), b('2026-12-20T15:00:00Z', 'giocata', 3, 2, 'void'),
  b('2026-12-29T20:00:00Z', 'giocata', 3, 2, null), b('2026-11-30T23:30:00Z', 'doppia', 1, 1.5, 'won'), b('2026-11-29T15:00:00Z', 'giocata', 1, 2, 'lost')];
const P = periodsOf(L, now);
assert.deepStrictEqual(P, { today: { n: 1, won: 0, pnl: -3 }, week: { n: 2, won: 1, pnl: -2.21 }, month: { n: 4, won: 3, pnl: 1.81 }, days: 4 });   // le 23:30 UTC del 30/11 sono gia' 1/12 in Italia
let tot = 0; for (const [d, v] of dayMoney(L)) if (d.startsWith('2026-12')) tot += v.tot; assert.strictEqual(Math.round(tot * 100) / 100, P.month.pnl, 'uguale ad Archivio');
assert.deepStrictEqual(periodsOf([], now).month, { n: 0, won: 0, pnl: 0 });
const { nightDue } = require('../services/iabet'), t = s => Date.parse(s), last = t('2026-12-29T07:37:00Z');
assert.strictEqual(nightDue(last, t('2026-12-29T21:00:00Z')), false, 'alle 22 no'); assert.strictEqual(nightDue(last, t('2026-12-30T01:59:00Z')), false, 'alle 2:59 no');
assert.strictEqual(nightDue(last, t('2026-12-30T02:05:00Z')), true, 'alle 3:05 si\''); assert.strictEqual(nightDue(t('2026-12-30T02:05:00Z'), t('2026-12-30T02:20:00Z')), false, 'una volta sola'); assert.strictEqual(nightDue(last, t('2026-07-01T01:10:00Z') + 0 * last), false);
assert.strictEqual(nightDue(t('2026-06-30T06:00:00Z'), t('2026-07-01T01:10:00Z')), true, 'ora legale: le 3:10'); assert.strictEqual(nightDue(last, t('2026-12-30T04:00:00Z')), false, 'alle 5 no');
const E = require('../services/errwatch'); E.reset();
for (let i = 0; i < 3; i++) E.record(new Error('timeout exceeded when trying to connect'), 'x', 'Error\n at a (/app/services/italia.js:5:1)', now + i * 1000);
E.record(new Error('Connection terminated: saldo 99,50'), 'x', '', now + 120000); const S = E.snapshot(now + 180000);
assert.deepStrictEqual(S.connessioni, [{ at: '2026-12-29T09:00:00.000Z', kind: 'connessione non arrivata in 10 s', where: 'services/italia.js:5', n: 3 }, { at: '2026-12-29T09:02:00.000Z', kind: 'connessione caduta', where: 'punto non trovato', n: 1 }]);
assert.strictEqual(S.connessioniUltimaOra, 4); E.reset(); console.log('periodi: ok');
