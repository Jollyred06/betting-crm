const assert = require('assert');
const { riposoTest, restClass } = require('../services/riposo');
assert.strictEqual(restClass(3), 'corta'); assert.strictEqual(restClass(5), 'media'); assert.strictEqual(restClass(7), 'normale'); assert.strictEqual(restClass(20), null); assert.strictEqual(restClass(null), null);
// la riposata (7 giorni) contro la stanca (3 giorni) vince sempre a quota 2,5: la prova deve dire "aiuta"
const rows = []; const d0 = Date.UTC(2020, 7, 1);
const day = n => new Date(d0 + n * 86400000).toISOString().slice(0, 10);
for (let w = 0; w < 300; w++) {
  const b = w * 7, R = 'R' + (w % 2), S = 'S' + (w % 2);   // la stanca gioca 3 giorni prima con un'altra squadra
  rows.push({ match_date: day(b), league: 'X', home: S, away: 'Z' + w, hg: 0, ag: 0, ph: 2, pd: 3.3, pa: 4 });
  rows.push({ match_date: day(b + 3), league: 'X', home: R, away: S, hg: 1, ag: 0, ph: 2.5, pd: 3.3, pa: 2.8 });
}
const rows2 = rows.map(r => ({ ...r }));
for (const r of rows2) if (/^R/.test(r.home)) r.home = 'R';
const t = riposoTest(rows2);
assert.ok(t.riposata.tutte.n >= 100, 'misurate ' + t.riposata.tutte.n);
assert.strictEqual(t.verdict, 'aiuta'); assert.ok(t.riposata.tutte.roiPct > 0);
// se la riposata perde sempre: "no"
const rows3 = rows2.map(r => (r.home === 'R' ? { ...r, hg: 0, ag: 1 } : r));
assert.strictEqual(riposoTest(rows3).verdict, 'no');
// le date come oggetti Date (come le restituisce il database) devono dare gli stessi giorni
const { dayMs } = require('../services/riposo');
assert.strictEqual(dayMs(new Date(2026, 10, 29)) - dayMs(new Date(2026, 10, 26)), 3 * 86400000);
const t4 = riposoTest(rows2.map(r => ({ ...r, match_date: new Date(r.match_date + 'T00:00:00') })));
assert.strictEqual(t4.verdict, 'aiuta'); assert.strictEqual(t4.riposata.tutte.n, t.riposata.tutte.n);
// le partite senza quote contano per il riposo ma non si misurano
const t5 = riposoTest(rows2.map(r => (/^Z/.test(r.away) ? { ...r, ph: null, pd: null, pa: null } : r)));
assert.strictEqual(t5.riposata.tutte.n, t.riposata.tutte.n, 'la stanca resta stanca anche se la partita prima non ha quote');
assert.ok(t.days['7'] > 0 && t.days['3'] > 0, JSON.stringify(t.days));
console.log('riposo sullo storico: ok');
