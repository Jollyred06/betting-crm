'use strict';
// 7/12: colpaccio del weekend; 13/12 sera: DOPPIETTA (2 partite, ogni giorno, le piu' probabili, tetto 15 € di perdita)
const assert = require('assert');
const C = require('../services/colpaccio');
const now = Date.parse('2026-12-13T08:05:00Z');   // domenica 13/12, 9:05
const r = (id, league, alt, min, p, sel = 'home') => ({ id, event_id: 'e' + id, selection: sel, home: 'H' + id, away: 'A' + id, league, alt, min_odd: min, win_prob: p, commence_time: '2026-12-13T13:30:00Z' });
const rows = [
  r(1, 'Serie D, Group I', { Snai: 2.2, Eurobet: 2.1 }, 2.0, 0.69), r(2, 'Serie D, Group I', { Snai: 2.4 }, 2.2, 0.725),   // stesso girone: dal 14/12 vanno bene
  r(3, 'Tercera, Group 7', { Snai: 2.0, Eurobet: 2.05 }, 1.9, 0.71), r(4, 'Serie D, Group E', { Snai: 2.6, Eurobet: 2.7 }, 2.4, 0.42),
  r(5, 'Serie D, Group B', { Eurobet: 1.9 }, 1.8, 0.74), r(6, 'Pareggio', { Snai: 3.2 }, 3.0, 0.33, 'draw')];   // 20/12: probabilita' alte (doppietta da 45 su 100)
const p = C.pick(rows, { nowMs: now });
assert.ok(p, 'deve esserci'); assert.strictEqual(p.legs.length, 2);
assert.strictEqual(new Set(p.legs.map(l => l.event_id)).size, 2);                                // partite diverse
assert.ok(p.legs.every(l => l.selection !== 'draw'));
assert.ok(p.odd > 3 && p.odd < 5.5, String(p.odd)); assert.ok(p.ev > 0);
assert.deepStrictEqual(p.legs.map(l => l.id).sort(), [3, 5], 'le due piu\' probabili sullo stesso sito'); assert.strictEqual(p.book, 'Eurobet');
assert.ok(p.legs.every(l => l.odd >= l.min_odd));                                                // sopra la minima sul sito scelto
assert.strictEqual(p.stake, 1);
// 14/12: lo stesso girone va bene (1 e 2 su Snai), ma servono 2 partite diverse sullo stesso sito
assert.ok(C.pick(rows.slice(0, 2), { nowMs: now }));
assert.strictEqual(C.pick([rows[0], { ...rows[0], id: 9, selection: 'away' }], { nowMs: now }), null);
// 20/12: sotto 45 su 100 niente doppietta
assert.strictEqual(C.pick(rows.map(x => ({ ...x, win_prob: 0.6 })), { nowMs: now }), null, '0,6 x 0,6 = 36%: sotto 50 su 100');
assert.ok(p.prob >= C.MIN_PROB);
// gia' iniziata o tra meno di 10 minuti: esclusa
assert.strictEqual(C.pick(rows.map(x => ({ ...x, commence_time: '2026-12-13T08:10:00Z' })), { nowMs: now }), null);
// esito
assert.strictEqual(C.outcome(['won', 'won', 'won']), 'won'); assert.strictEqual(C.outcome(['won', 'lost', null]), 'lost'); assert.strictEqual(C.outcome(['won', null, 'won']), null);
assert.ok(C.isWeekend(now) && !C.isWeekend(Date.parse('2026-12-14T08:00:00Z')));
(async () => {
  // la proposta si congela: una al giorno (dal 13/12 anche in settimana)
  const ins = []; let stored = null;
  const pool = { query: async (q, a) => {
    if (/^CREATE/.test(q)) return { rows: [] };
    if (/WHERE day = \$1/.test(q) && /^SELECT/.test(q)) return { rows: stored ? [stored] : [] };
    if (/^INSERT INTO colpaccio/.test(q)) { ins.push(a); stored = { id: 1, day: a[0], book: a[1], legs: JSON.parse(a[2]), odd: a[3], prob: a[4], ev: a[5], stake: a[6], played_stake: null }; return { rows: [stored] }; }
    if (/ORDER BY day DESC/.test(q)) return { rows: stored ? [stored] : [] };
    if (/FROM italia_signals/.test(q)) return { rows: [] };
    return { rows: [], rowCount: 1 }; } };
  const out = { best: [1, 2, 3, 4, 5], planB: [], recent: rows };
  const a = await C.forItalia(pool, out, { nowMs: now }); assert.ok(a.today && a.today.legs.length === 2); assert.strictEqual(a.capLeft, 15);
  const b = await C.forItalia(pool, { ...out, recent: rows.map(x => ({ ...x, alt: { Snai: 9 } })) }, { nowMs: now + 3600000 });
  assert.strictEqual(ins.length, 1); assert.strictEqual(b.today.book, a.today.book);              // non cambia a ogni lettura
  stored = null; const c = await C.forItalia(pool, { ...out, recent: rows.map(x => ({ ...x, commence_time: '2026-12-14T13:30:00Z' })) }, { nowMs: Date.parse('2026-12-14T08:05:00Z') });
  assert.ok(c.today && c.today.legs.length === 2);                                                  // lunedi': anche in settimana
  // con le 🎯 Sicure: anche loro possono entrare
  stored = null; const d = await C.forItalia(pool, { best: [], sicList: [3, 5], planB: [], recent: rows }, { nowMs: now }); assert.ok(d.today && d.today.legs.length === 2);
  assert.strictEqual((await C.markPlayed(pool, 1, 9)).error !== undefined, true);
  console.log('colpaccio: ok');
})().catch(e => { console.error(e); process.exit(1); });
// 9/12: il colpaccio giocato entra nel saldo del sito; si chiude con l'ultima partita
{
  const { colpBetsFrom, balanceOf } = require('../services/bookcash');
  const B = colpBetsFrom([{ book: '888sport_it', odd: 8, played_stake: 1, played_at: '2026-12-12T09:00:00Z', result: null,
    legs: [{ commence_time: '2026-12-12T14:00:00Z' }, { commence_time: '2026-12-12T17:00:00Z' }] }, { book: 'snai', odd: 5, played_stake: null, legs: [] }]);
  assert.strictEqual(B.length, 1); assert.strictEqual(B[0].book, '888sport'); assert.strictEqual(B[0].kickoff, '2026-12-12T17:00:00.000Z');
  const r = balanceOf({ saldo: 20, at: '2026-12-12T08:00:00Z' }, B, Date.parse('2026-12-12T12:00:00Z'));
  assert.deepStrictEqual([r.saldo, r.open], [19, 1]);
  console.log('colpaccio nel saldo del sito: ok');
}
