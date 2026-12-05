'use strict';
const assert = require('assert');
const A = require('../services/aidb');
// fotografia di una scheda
const r = { id: 7, event_id: 'e1', pick: '1', selection: 'home', league: 'Serie A', home: 'A', away: 'B', commence_time: '2030-01-01T18:00:00Z', play: { book: 'Goldbet', odd: 2.4 },
  min_odd: 2.2, edge_pct: 6, win_prob: 0.45, guess: { pick: '1', ai: { pick: '1', prob: 0.5 } }, market: { dir: 'con' }, alt: { Goldbet: 2.4, Eurobet: 2.3 } };
const s = A.snapshot(r, { best: new Set([7]), nowMs: Date.parse('2030-01-01T12:00:00Z') });
assert.deepStrictEqual([s.selection, s.is_fav, s.agree_ai, s.agree_pin, s.canon, s.best, s.hours_before, s.my_books, s.odd], ['home', true, true, true, true, true, 6, 2, 2.4]);
const d = A.snapshot({ ...r, pick: 'X', selection: 'draw', guess: { pick: '1', ai: { pick: 'X', prob: 0.3 } } }, {});
assert.deepStrictEqual([d.is_draw, d.is_fav, d.agree_ai, d.agree_pin, d.canon], [true, false, true, false, false]);
assert.strictEqual(A.resultOf('home', '2-1'), 'won'); assert.strictEqual(A.resultOf('draw', '2-1'), 'lost'); assert.strictEqual(A.resultOf('away', 'x'), null);
// profilo: buone = valore alla chiusura > 0, ottime = buone e vinte
const rows = [
  { ...s, source: 'live', result: 'won', clv_pct: 4, seen_at: '2030-01-01' }, { ...s, event_id: 'e2', result: 'lost', clv_pct: 3 },
  { ...d, event_id: 'e3', result: 'lost', clv_pct: -2 }, { ...s, event_id: 'e4', result: null, clv_pct: null },
];
const S = A.summarize(rows), all = S.profile.find(g => g.label === 'Tutte'), can = S.profile.find(g => g.label.startsWith('⭐'));
assert.deepStrictEqual([S.n, S.settled, S.measured, S.ottime], [4, 3, 3, 1]);
assert.deepStrictEqual([all.n, all.won, Math.round(all.goodPct), Math.round(all.topPct)], [4, 1, 67, 33]);
assert.deepStrictEqual([can.n, can.settled, can.won], [3, 2, 1]);
assert.ok(S.identikit.length && S.identikit[0].top === 100);
// 29/11: siti sopra Pinnacle (prezzo giusto senza margine) e movimento di Pinnacle dopo il segnale
{ const pin = { h: 2.0, d: 3.4, a: 4.0 }, q = { a: [2.2, 3.3, 3.9], b: [2.1, 3.5, 4.5], c: [1.9, 3.2, 3.8], x: null };
  assert.strictEqual(A.booksAbove(q, 'home', pin), 2); assert.strictEqual(A.booksAbove(JSON.stringify(q), 'home', pin), 2);
  assert.strictEqual(A.booksAbove(q, 'away', pin), 1); assert.strictEqual(A.booksAbove(null, 'home', pin), null);
  const S2 = A.summarize([{ ...s, books_above: 6, result: 'lost', clv_pct: 1, edge_pct: 7 }, { ...s, event_id: 'z', books_above: 1, result: 'won', clv_pct: 6, edge_pct: 5 }]);
  const g5 = S2.profile.find(g => g.label.startsWith('👥')), g1 = S2.profile.find(g => g.label.startsWith('👤'));
  assert.deepStrictEqual([g5.n, g5.movePts, g1.n, g1.movePts], [1, -6, 1, 1]); }
// 30/11: piano B contato dalla regola anche sulle schede vecchie (favorita, no X, vantaggio 3-5%, quota 1,60-3)
{ const S3 = A.summarize([{ ...s, event_id: 'b1', is_fav: true, is_draw: false, edge_pct: 4, odd: 2.1, plan_b: false, result: 'won' },
    { ...s, event_id: 'b2', is_fav: true, is_draw: false, edge_pct: 6, odd: 2.1, plan_b: false, result: 'won' },
    { ...s, event_id: 'b3', is_fav: true, is_draw: false, edge_pct: 4, odd: 3.4, plan_b: false, result: 'won' }]);
  assert.strictEqual(S3.profile.find(g => g.label === '🅱️ Piano B').n, 1); }
console.log('aidb: tutti i controlli passati');
// 5/12: la quota c'era ancora alla chiusura sui siti di Christian?
{
  const { closeOk } = require('../services/aidb');
  const q = { snai: [2.6, 2.9, 2.5], eurobet: [2.65, 2.9, 2.45], netwin: [3, 3, 3] };
  assert.strictEqual(closeOk(q, 'home', 2.6), true, 'eurobet 2,65 sopra il minimo 2,60');
  assert.strictEqual(closeOk(q, 'away', 2.6), false, 'sui suoi siti al massimo 2,50 (netwin non conta)');
  assert.strictEqual(closeOk(JSON.stringify(q), 'draw', 2.9), true);
  assert.strictEqual(closeOk(null, 'home', 2), null); assert.strictEqual(closeOk(q, 'home', null), null);
  console.log('quota ancora buona alla chiusura: ok');
}
