'use strict';
// 6/12: ⭐ in anticipo sulla carta (nei feriali alle 19, le partite di sabato e domenica)
const assert = require('assert');
const A = require('../services/anticipo');
const at = s => Date.parse(s);
// lunedi' 7/12 alle 19:05 di Roma: finestra sabato 12 00:00 → lunedi' 14 00:00 (ora di Roma)
const w = A.windowFor(at('2026-12-07T18:05:00Z'));
assert.strictEqual(w.sat, '2026-12-12'); assert.strictEqual(w.from, at('2026-12-11T23:00:00Z')); assert.strictEqual(w.to, at('2026-12-13T23:00:00Z'));
assert.strictEqual(A.windowFor(at('2026-12-11T18:30:00Z')).sat, '2026-12-12');            // venerdi' sera: il weekend di domani
assert.ok(/prima delle 19/.test(A.windowFor(at('2026-12-07T17:00:00Z')).skip));           // lunedi' alle 18
assert.ok(/weekend/.test(A.windowFor(at('2026-12-12T18:30:00Z')).skip));                  // sabato
assert.strictEqual(A.romeMidnight('2026-07-04'), at('2026-07-03T22:00:00Z'));             // ora legale
// la regola delle ⭐: favorita di Pinnacle, niente pareggio, 1,60-3, dal 5%, solo i 4 siti
const s = (sel, book, odd, edge, pin) => ({ selection: sel, book, odd, edge_pct: edge, pin });
const got = A.starsOf([s('home', 'snai', 2.1, 7, [1.95, 3.4, 4.2]), s('away', 'snai', 2.1, 7, [3.5, 3.4, 2.0]), s('home', 'snai', 3.3, 9, [1.95, 3.4, 4.2]),
  s('draw', 'snai', 3.4, 6, [2.5, 3.1, 2.9]), s('away', 'snai', 3.6, 8, [1.9, 3.4, 3.3]), s('home', 'netwin', 2.1, 7, [1.95, 3.4, 4.2]), s('home', 'eurobet', 2.0, 4, [1.95, 3.4, 4.2])]);
assert.deepStrictEqual(got.map(x => `${x.selection}@${x.book}`), ['home@snai', 'away@snai']);
// il conto: valore alla chiusura dall'ultima quota Pinnacle, esito dal risultato
const sum = A.summarize([
  { selection: 'home', odd: 2.2, fair_prob: 0.5, close: { pin_h: 2.0, pin_d: 3.5, pin_a: 4.0 }, score: '2-1' },
  { selection: 'away', odd: 2.5, fair_prob: 0.43, close: null, score: '1-1' },
  { selection: 'home', odd: 1.9, fair_prob: 0.56, close: null, score: null }]);
assert.strictEqual(sum.n, 3); assert.strictEqual(sum.withClose, 1); assert.strictEqual(sum.settled, 2); assert.strictEqual(sum.won, 1);
assert.ok(Math.abs(sum.pnl - 0.2) < 1e-9); assert.ok(sum.clv > 5 && sum.clv < 15, String(sum.clv));
(async () => {
  // una sola lettura al giorno; spenta con ANTICIPO=false
  assert.strictEqual((await A.maybeScan({}, {}, { env: { ANTICIPO: 'false' }, nowMs: at('2026-12-07T18:05:00Z') })).anticipo, 'spento');
  const pool = { query: async q => /COUNT/.test(q) ? { rows: [{ n: 1 }] } : { rows: [], rowCount: 0 } };
  assert.ok(/gia' fatta/.test((await A.maybeScan(pool, {}, { env: {}, nowMs: at('2026-12-07T18:05:00Z') })).anticipo));
  console.log('⭐ in anticipo: ok');
})().catch(e => { console.error(e); process.exit(1); });
