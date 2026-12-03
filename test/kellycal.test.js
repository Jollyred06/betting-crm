const assert = require('assert');
const K = require('../services/kellycal');
// fascia 8-12: vantaggio 10%, alla chiusura ne restano 6 -> 0,6; poche partite in una fascia -> resta il fisso
const rows = [];
for (let i = 0; i < 40; i++) rows.push({ event_id: 'a' + i, selection: 'home', created_at: '2026-11-0' + (1 + i % 9), edge_pct: 10, clv_pct: 6, odd: 2, pin_h: 1.9, pin_d: 3.4, pin_a: 4 });
for (let i = 0; i < 40; i++) rows.push({ event_id: 'b' + i, selection: 'away', created_at: '2026-11-02', edge_pct: 6, clv_pct: 9, odd: 2.2, pin_h: 4, pin_d: 3.4, pin_a: 2.1 });   // resta piu' del segnalato: mai sopra 100%
rows.push({ event_id: 'a0', selection: 'home', created_at: '2026-11-20', edge_pct: 10, clv_pct: -50, odd: 2, pin_h: 1.9, pin_d: 3.4, pin_a: 4 });   // seconda segnalazione: non conta
rows.push({ event_id: 'c', selection: 'draw', created_at: '2026-11-02', edge_pct: 10, clv_pct: -20, odd: 3.2, pin_h: 2, pin_d: 3.3, pin_a: 3 });     // pareggio: fuori
rows.push({ event_id: 'd', selection: 'away', created_at: '2026-11-02', edge_pct: 10, clv_pct: -20, odd: 2.6, pin_h: 1.6, pin_d: 3.8, pin_a: 5 });   // non favorita: fuori
for (let i = 0; i < 5; i++) rows.push({ event_id: 'e' + i, selection: 'home', created_at: '2026-11-02', edge_pct: 2, clv_pct: 0, odd: 1.8, pin_h: 1.7, pin_d: 3.6, pin_a: 5 });
const c = K.calibrate(rows), band = k => c.bands.find(b => b.key === k);
assert.strictEqual(band('8-12').n, 40); assert.strictEqual(band('8-12').factor, 0.6); assert.ok(band('8-12').fromData);
assert.strictEqual(band('4-8').factor, 1, 'mai sopra il 100%');
assert.strictEqual(band('sotto4').fromData, false); assert.strictEqual(band('sotto4').factor, 0.6, 'poche partite: resta il fisso');
assert.strictEqual(K.factorFor(0.1, c), 0.6); assert.strictEqual(K.factorFor(0.03, c), 0.6); assert.strictEqual(K.factorFor(0.15, null), 0.85);
// le date come oggetti Date (come le restituisce il database)
assert.strictEqual(K.calibrate(rows.map(r => ({ ...r, created_at: new Date(r.created_at) }))).bands.find(b => b.key === '8-12').factor, 0.6);
console.log('kelly corretto dai dati: ok');
// 3/12: valore per sito, solo i tuoi 4, prima segnalazione, solo favorite 1,60-3 dal 3%
{
  const r = (id, book, clv, extra = {}) => ({ event_id: id, selection: 'home', created_at: '2026-11-02', book, edge_pct: 5, clv_pct: clv, odd: 2, pin_h: 1.9, pin_a: 4, ...extra });
  const b = K.bookClv([r('1', 'goldbet', 1), r('2', 'goldbet', 3), r('3', '888sport_it', 6), r('1', 'goldbet', 50, { created_at: '2026-11-09' }), r('4', 'netwin', 9), r('5', 'snai', 9, { odd: 3.5 }), r('6', 'eurobet', 9, { pin_h: 4, pin_a: 1.9 })]);
  const g = n => b.find(x => x.book === n);
  assert.deepStrictEqual([g('Goldbet').n, g('Goldbet').clvPct, g('Goldbet').positivePct], [2, 2, 100]);
  assert.strictEqual(g('888sport').n, 1); assert.strictEqual(g('Snai').n, 0, 'quota sopra 3'); assert.strictEqual(g('Eurobet').n, 0, 'non favorita'); assert.ok(!b.find(x => x.book === 'netwin'));
  console.log('valore per sito: ok');
}
