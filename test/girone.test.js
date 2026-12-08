'use strict';
// 7/12: osservazione "4ª ⭐ e oltre dello stesso girone" (stesso giorno, ordine di vantaggio)
const assert = require('assert');
const { summarize } = require('../services/aidb');
const row = (league, edge, result, day = '2026-12-06T13:30:00Z') => ({ league, commence_time: day, is_fav: true, is_draw: false, edge_pct: edge, odd: 2.2, win_prob: 0.48, result, clv_pct: 2, hours_before: 4 });
const rows = [row('Serie D, Group I', 9, 'won'), row('Serie D, Group I', 8, 'lost'), row('Serie D, Group I', 7, 'won'), row('Serie D, Group I', 6, 'lost'), row('Serie D, Group I', 5.5, 'lost'),
  row('Serie D, Group I', 6, 'won', '2026-12-13T13:30:00Z'), row('Tercera', 7, 'won')];
const P = summarize(rows).profile, g = l => P.find(x => x.label === l);
assert.strictEqual(g('⭐ 4ª e oltre dello stesso girone').n, 2);                 // la 4ª e 5ª del 6/12 (vantaggio 6 e 5,5)
assert.strictEqual(g('⭐ 4ª e oltre dello stesso girone').won, 0);
assert.strictEqual(g('⭐ Prime 3 del girone').n, 5);                             // 3 del girone I il 6/12 + quella del 13/12 + la Tercera
console.log('girone: ok');
// 7/12: osservazioni "meno di 2 ore" e per sito, con il nome del sito unificato
{
  const { summarize: S2, bookKey } = require('../services/aidb');
  assert.strictEqual(bookKey('Snai'), 'snai'); assert.strictEqual(bookKey('888sport'), '888sport_it'); assert.strictEqual(bookKey(null), null);
  const r2 = (h, book, result) => ({ league: 'X' + Math.random(), commence_time: '2026-12-06T13:30:00Z', is_fav: true, is_draw: false, edge_pct: 7, odd: 2.2, win_prob: 0.48, result, clv_pct: 2, hours_before: h, book });
  const P2 = S2([r2(1, 'Snai', 'lost'), r2(1.5, 'snai', 'won'), r2(5, '888sport_it', 'won')]).profile, g2 = l => P2.find(x => x.label === l);
  assert.strictEqual(g2('⭐ trovata a meno di 2 ore dal via').n, 2); assert.strictEqual(g2('⭐ trovata da 2 ore in su').n, 1);
  assert.strictEqual(g2('⭐ su Snai').n, 2); assert.strictEqual(g2('⭐ su 888sport').n, 1);
  // a parita' di quota (entro l'1%), finito il bonus Snai: prima 888, poi Snai, Goldbet per ultimo
  const { choosePlay } = require('../services/italia');
  const after = Date.parse('2026-12-20T10:00:00Z');
  assert.strictEqual(choosePlay({ Snai: 2.2, '888sport': 2.19, Goldbet: 2.2 }, 2.0, { nowMs: after }).book, '888sport');
  assert.strictEqual(choosePlay({ Snai: 2.3, '888sport': 2.19 }, 2.0, { nowMs: after }).book, 'Snai');   // Snai paga davvero di piu': Snai
  console.log('meno di 2 ore e siti: ok');
}
// 7/12: fascia 2,50–3: +25% solo da 100 partite chiuse, con resa e valore alla chiusura positivi
{
  const { boostFrom } = require('../services/aidb');
  assert.strictEqual(boostFrom({ settled: 88, roiPct: 31, avgClvPct: 5 }).active, false);
  assert.strictEqual(boostFrom({ settled: 100, roiPct: 25, avgClvPct: 4 }).active, true);
  assert.strictEqual(boostFrom({ settled: 120, roiPct: -2, avgClvPct: 4 }).active, false);
  assert.strictEqual(boostFrom({ settled: 120, roiPct: 10, avgClvPct: -1 }).active, false);
  assert.strictEqual(boostFrom(null).active, false); assert.strictEqual(boostFrom({ settled: 100, roiPct: 5, avgClvPct: 1 }).factor, 1.25);
  console.log('fascia 2,50–3: ok');
}
// 8/12: storico del campionato: da 15 partite; "sotto" solo da 30 con almeno 5 vittorie in meno delle attese
{
  const { leagueStatsFrom } = require('../services/aidb');
  const mk = (league, n, won, p, odd = 2) => Array.from({ length: n }, (_, i) => ({ league, result: i < won ? 'won' : 'lost', win_prob: p, odd }));
  const L = leagueStatsFrom([...mk('A', 14, 7, 0.5), ...mk('B', 20, 12, 0.5), ...mk('C', 30, 9, 0.5), ...mk('D', 30, 12, 0.5), { league: 'B', result: null, win_prob: 0.5 }]);
  assert.strictEqual(L.A, undefined);
  assert.deepStrictEqual([L.B.n, L.B.won, L.B.expected, L.B.flag], [20, 12, 10, null]);
  assert.strictEqual(L.C.flag, 'sotto'); assert.strictEqual(L.D.flag, null);   // C: 9 su 15 attese (-6); D: 12 su 15 (-3)
  console.log('storico del campionato: ok');
}
