const assert = require('assert');
const O = require('../services/osservatorio');
// i quattro verdetti
assert.strictEqual(O.verdictOf({ result: 'won', clv: 3 }).code, 'meritata');
assert.strictEqual(O.verdictOf({ result: 'won', clv: -1 }).code, 'fortuna');
assert.strictEqual(O.verdictOf({ result: 'lost', clv: 2 }).code, 'sfortuna');
const ev = O.verdictOf({ result: 'lost', clv: -2.1, isFav: true, pDraw: 0.31 });
assert.strictEqual(ev.code, 'evitare'); assert.ok(/girato contro \(valore alla chiusura -2,1%\)/.test(ev.why), ev.why); assert.ok(!/pareggio probabile/.test(ev.why), 'il rischio pareggio non è più un motivo (2/12)');
assert.ok(/era un pareggio/.test(O.verdictOf({ result: 'lost', clv: -1, isDraw: true }).why));
assert.ok(!/sopra il 12%/.test(O.verdictOf({ result: 'lost', clv: -5, edge: 14 }).why));   // 13/12: non e' piu' un motivo
assert.strictEqual(O.verdictOf({ result: 'void', clv: 1 }), null);
assert.strictEqual(O.verdictOf({ result: 'lost', clv: null }).emoji, '❔');
// diario: giocate vere dal 21/11 contate a parte dalle non giocate; la scalata conta tra le tue
const D = O.buildDiary({
  played: [{ result: 'won', clv: 4, odd: 2, stake: 1, created_at: '2026-11-25T10:00:00Z', commence_time: '2026-11-25T15:00:00Z', home: 'A', away: 'B', selection: 'home', tag: '⭐' },
           { result: 'lost', clv: 4, odd: 2, stake: 1, created_at: '2026-11-10T10:00:00Z', commence_time: '2026-11-10T15:00:00Z', home: 'C', away: 'D', selection: 'home' }],
  scalata: [{ result: 'lost', clv: -2.1, played_odd: 2.45, commence_time: '2026-11-29T22:30:00Z', home: 'Atletico Mineiro', away: 'Vasco da Gama', selection: 'home' }],
  unplayed: [{ result: 'won', clv: -1, odd: 2.2, commence_time: '2026-11-28T15:00:00Z', home: 'E', away: 'F', selection: 'away', isFav: true }] });
assert.deepStrictEqual([D.mine.meritata, D.mine.evitare, D.mine.sfortuna, D.skipped.fortuna], [1, 1, 0, 1]);
assert.strictEqual(D.entries[0].home, 'Atletico Mineiro'); assert.strictEqual(D.entries[0].emoji, '⚠️'); assert.strictEqual(D.entries[0].kind, 'scalata');
assert.strictEqual(D.entries.find(e => e.home === 'A').pnl, 1);
// le date come oggetti Date (come le restituisce il database): una giocata di prova del 10/11 NON conta tra i soldi veri
{ const D2 = O.buildDiary({ played: [{ result: 'lost', clv: 4, odd: 2, stake: 1, created_at: new Date('2026-11-10T10:00:00Z'), commence_time: new Date('2026-11-10T15:00:00Z'), home: 'C', away: 'D', selection: 'home' },
    { result: 'won', clv: 4, odd: 2, stake: 1, created_at: new Date('2026-11-25T10:00:00Z'), commence_time: new Date('2026-11-25T15:00:00Z'), home: 'A', away: 'B', selection: 'home' }] });
  assert.deepStrictEqual([D2.mine.sfortuna, D2.mine.meritata], [0, 1]); assert.strictEqual(D2.entries[0].home, 'A'); }
// tutti i segnali: contati a parte, non cambiano i tuoi numeri
{ const D3 = O.buildDiary({ played: [{ result: 'won', clv: 4, odd: 2, stake: 1, created_at: '2026-11-25T10:00:00Z', commence_time: '2026-11-25T15:00:00Z', home: 'A', away: 'B', selection: 'home' }],
    all: [{ result: 'lost', clv: -3, odd: 3.4, commence_time: '2026-11-20T15:00:00Z', home: 'G', away: 'H', selection: 'draw', tag: 'X' }, { result: 'won', clv: 2, odd: 2, commence_time: '2026-11-26T15:00:00Z', home: 'A', away: 'B', selection: 'home', isFav: true }] });
  assert.deepStrictEqual([D3.mine.meritata, D3.mine.evitare, D3.all.meritata, D3.all.evitare, D3.allN], [1, 0, 1, 1, 2]);
  assert.strictEqual(D3.allSince, '2026-11-20T15:00:00.000Z'); assert.ok(/era un pareggio/.test(D3.allEntries[1].why)); }
console.log('osservatorio (diario): ok');
