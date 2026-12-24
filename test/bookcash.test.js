const assert = require('assert');
const { balanceOf, norm } = require('../services/bookcash');
assert.strictEqual(norm('888sport_it'), '888sport'); assert.strictEqual(norm('888sport'), '888sport'); assert.strictEqual(norm('Goldbet'), 'goldbet');
const now = Date.parse('2026-11-22T20:00:00Z'), set = { saldo: 100, at: '2026-11-22T10:00:00Z' };
const bets = [
  { stake: 2, odd: 2.5, result: 'won', placedAt: '2026-11-22T12:00:00Z', kickoff: '2026-11-22T14:00:00Z' },   // dopo: -2 +5
  { stake: 4, odd: 2, result: 'lost', placedAt: '2026-11-22T12:00:00Z', kickoff: '2026-11-22T15:00:00Z' },    // dopo: -4
  { stake: 3, odd: 2, result: null, placedAt: '2026-11-22T18:00:00Z', kickoff: '2026-11-22T21:00:00Z' },      // aperta: -3, in gioco 3
  { stake: 1, odd: 3, result: 'won', placedAt: '2026-11-22T09:00:00Z', kickoff: '2026-11-22T11:00:00Z' },     // prima, chiusa dopo: +3
  { stake: 5, odd: 2, result: 'won', placedAt: '2026-11-21T09:00:00Z', kickoff: '2026-11-21T11:00:00Z' },     // tutta prima: niente
  { stake: 2, odd: 2, result: 'void', placedAt: '2026-11-22T12:00:00Z', kickoff: '2026-11-22T13:00:00Z' }     // annullata: 0
];
const b = balanceOf(set, bets, now);
assert.strictEqual(b.saldo, 100 - 2 + 5 - 4 - 3 + 3 - 2 + 2);
assert.strictEqual(b.open, 3); assert.strictEqual(b.bets, 4); assert.strictEqual(b.pnl, 3 - 4 + 0);
console.log('casse per sito: ok', b);
// 29/11: scalata giocata alle 19:15, saldo scritto alle 21:14 (gia' senza i 2 €), partita alle 23:30: non va tolta di nuovo
{ const B = require('../services/bookcash');
  const step = { commence_time: '2026-11-29T22:30:00Z', played_at: '2026-11-29T18:15:49Z' };
  const bets = [{ book: '888sport', stake: 2, odd: 2.45, result: null, placedAt: B.scalPlacedAt(step), kickoff: step.commence_time }];
  const r = B.balanceOf({ saldo: 17.17, at: '2026-11-29T20:14:01Z' }, bets, Date.parse('2026-11-29T20:20:00Z'));
  assert.strictEqual(r.saldo, 17.17); assert.strictEqual(r.open, 2);
  assert.strictEqual(B.scalPlacedAt({ commence_time: '2026-11-29T22:30:00Z' }), Date.parse('2026-11-29T22:00:00Z'), 'senza played_at: mezz\'ora prima');
  console.log('scalata segnata prima del saldo: ok'); }

// 💶 24/12: i soldi veri di ogni giorno, tutte le giocate insieme
{ const assert2 = require('assert'), B2 = require('../services/bookcash');
  const m = B2.dayMoney([{ kind: 'giocata', stake: 1, odd: 2, result: 'lost', kickoff: '2026-12-24T14:00:00Z' }, { kind: 'doppia', stake: 1, odd: 1.9, result: 'won', kickoff: '2026-12-24T18:00:00Z' },
    { kind: 'scalata', stake: 2, odd: 1.75, result: 'won', kickoff: '2026-12-24T23:30:00Z' }, { kind: 'scalata', stake: 2, odd: 1.7, result: null, kickoff: '2026-12-24T18:00:00Z' },
    { kind: 'giocata', stake: 3, odd: 2, result: 'void', kickoff: '2026-12-23T14:00:00Z' }, { kind: 'colpaccio', stake: 1, odd: 3, result: 'lost', kickoff: '2026-12-23T14:00:00Z' }]);
  assert2.deepStrictEqual(m.get('2026-12-24'), { tot: -0.1, settled: 2, open: 1, parts: { segnali: -1, doppie: 0.9 } });
  assert2.deepStrictEqual(m.get('2026-12-25'), { tot: 1.5, settled: 1, open: 0, parts: { scalata: 1.5 } }, 'dopo mezzanotte in Italia = giorno dopo');
}
