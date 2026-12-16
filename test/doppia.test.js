'use strict';
// 7/12: svago doppia chance (stimata dalle quote 1X2 dei siti), probabilita' >= 2/3 e stima >= 1,50
const assert = require('assert');
const D = require('../services/doppia');
const now = Date.parse('2026-12-08T09:00:00Z');
const ev = (id, pin, snai, ko = '2026-12-08T19:00:00Z') => ({ event_id: id, home_team: 'Casa' + id, away_team: 'Ospite' + id, league: 'L' + id, commence_time: ko,
  bookmakers: [{ key: 'pinnacle', outcomes: { HOME: pin[0], DRAW: pin[1], AWAY: pin[2] } }, { key: 'snai', outcomes: { HOME: snai[0], DRAW: snai[1], AWAY: snai[2] } }] });
// stima della doppia chance del sito: 1/(1/2,40 + 1/3,30) = 1,389 → -2% = 1,361
assert.ok(Math.abs(D.estDc({ home: 2.4, draw: 3.3, away: 3.2 }, '1X') - 1.361) < 0.002);
const L = D.candidates([
  ev('a', [2.6, 3.0, 3.2], [2.9, 3.4, 3.0]),          // 1X: prob ~0,68, stima ~1,53 -> dentro
  ev('b', [2.3, 3.2, 3.6], [2.65, 3.45, 3.3]),        // 1X: prob ~0,71, stima ~1,47 -> dentro dal 13/12 (da 1,40 e sopra 1/prob = 1,41)
  ev('e', [3.0, 3.1, 2.4], [3.6, 3.3, 2.5]),          // 1X: prob ~0,59 -> fuori; dal 13/12 dentro il 12 (stima ~1,45, esce 70%)
  ev('c', [1.6, 4.0, 6.0], [1.7, 4.2, 5.5]),          // 1X probabilissima ma stima ~1,23 -> fuori
  ev('d', [2.3, 3.2, 3.6], [2.65, 3.45, 3.3], '2026-12-08T09:10:00Z'),   // inizia tra 10 minuti -> fuori
], now);
assert.deepStrictEqual(L.map(x => x.event_id + ':' + x.dc), ['b:1X', 'e:12', 'a:1X'], JSON.stringify(L));   // 13/12: anche e (12 a ~1,45, esce 70%: +1%)
assert.ok(L.every(x => x.prob >= 2 / 3 && x.est >= 1.3 && x.edge >= -3), 'dal 16/12 al massimo 3% sotto la quota giusta');
assert.strictEqual(D.minOddOf(0.75), 1.3); assert.strictEqual(D.minOddOf(0.8), 1.3); assert.strictEqual(D.minOddOf(0.9), 1.3);   // 16/12: tolleranza 3%
 assert.strictEqual(D.minOddOf(0.7), 1.39); assert.strictEqual(D.minOddOf(2 / 3), 1.46); assert.strictEqual(D.RULE.perDay, 1);
{ // 16/12: entra una doppia poco sotto la quota giusta (1X ~73%, giusta 1,38, sito ~1,36: -1%) che prima restava fuori
  const L3 = D.candidates([ev('g', [2.3, 3.3, 3.6], [2.4, 3.3, 3.2])], now);
  assert.strictEqual(L3.length, 1, JSON.stringify(L3)); assert.ok(L3[0].edge < 0 && L3[0].edge > -3, JSON.stringify(L3));
}
{ // 15/12: da 1,30 entra la doppia molto probabile (1X ~82%, sito ~1,32) che con l'1,40 restava fuori
  const L2 = D.candidates([ev('f', [1.85, 3.6, 5.5], [2.05, 3.9, 4.5])], now);
  assert.strictEqual(L2.length, 1, JSON.stringify(L2)); assert.ok(L2[0].est >= 1.3 && L2[0].est < 1.4 && L2[0].prob > 0.8, JSON.stringify(L2));
}
assert.strictEqual(D.resultOf('1X', '1-1'), 'won'); assert.strictEqual(D.resultOf('1X', '0-2'), 'lost'); assert.strictEqual(D.resultOf('12', '2-2'), 'lost'); assert.strictEqual(D.resultOf('X2', null), null);
(async () => {
  const pool = { query: async () => ({ rows: [], rowCount: 1 }) };
  assert.ok((await D.markPlayed(pool, 1, '1,25')).error);           // sotto 1,30: non si gioca
  assert.ok((await D.markPlayed(pool, 1, '1,52')).ok);
  console.log('doppia chance: ok');
})().catch(e => { console.error(e); process.exit(1); });
// 9/12: stesse squadre due volte nella stessa lettura (grandi e Under 19): ambigue, niente doppia
{
  const { ambiguous } = require('../services/doppia');
  const A = ambiguous([{ home_team: 'LASK Linz', away_team: 'Fenerbahce AS' }, { home_team: 'LASK Linz', away_team: 'Fenerbahce AS' }, { home_team: 'Inter', away_team: 'Milan' }]);
  assert.ok(A.has('lask linz|fenerbahce as')); assert.ok(!A.has('inter|milan'));
  console.log('doppia, partite ambigue: ok');
}
// 9/12: le doppie giocate entrano nel saldo del sito (puntata via, vincita a fine partita; esito anche a mano)
{
  const { dcBetsFrom, balanceOf } = require('../services/bookcash');
  const B = dcBetsFrom([
    { book: 'eurobet', dc: 'X2', played_odd: '2.5', played_stake: '1', played_at: '2026-12-09T14:00:00Z', commence_time: '2026-12-09T20:00:00Z', score: '1-2' },
    { book: 'eurobet', dc: '1X', played_odd: '1.6', played_stake: '1', played_at: '2026-12-09T08:04:00Z', commence_time: '2026-12-09T20:00:00Z', score: null, manual_result: 'won' },
    { book: 'eurobet', dc: '12', played_odd: '1.5', played_stake: null }]);
  assert.strictEqual(B.length, 2); assert.deepStrictEqual(B.map(b => b.result), ['won', 'won']);
  const r = balanceOf({ saldo: 40, at: '2026-12-09T07:00:00Z' }, B, Date.parse('2026-12-10T08:00:00Z'));
  assert.strictEqual(r.saldo, 42.1);   // 40 - 2 + 2,50 + 1,60
  console.log('doppia nel saldo del sito: ok');
}
