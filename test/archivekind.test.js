'use strict';
// 6/12: archivio con ⭐ / 🅱️ / 🎈 (quello che il CRM ha davvero proposto in Oggi) al posto della vecchia Justice League
const assert = require('assert');
const I = require('../services/italia');
const K = I.kindOfArchive;
assert.strictEqual(K(null), null);                                       // nessuna traccia nella banca dati IA
assert.strictEqual(K({ best: true }), 'stella');
assert.strictEqual(K({ best: true, plan_b: true }), 'pianoB');
assert.strictEqual(K({ svago: true }), 'svago');
assert.strictEqual(K({ canon: true }), null);                            // solo "sulla carta": mai proposta
assert.strictEqual(K({ canon: true }, true), 'stella');                  // giocata e da regola: stella
assert.strictEqual(K({ best: false, plan_b: false, svago: false }), null);
// il 5/12: Celtiga 3,65 (quota sopra 3: mai ⭐), 5 Svago giocati a 1 €
const items = [
  { kind: null, odd: 3.65, result: 'lost' },
  { kind: 'svago', odd: 2.75, result: 'lost', played: { odd: 2.75, stake: 1 } },
  { kind: 'svago', odd: 1.62, result: 'won', played: { odd: 1.62, stake: 1 } },
  { kind: 'svago', odd: 1.53, result: 'lost', played: { odd: 1.53, stake: 1 } },
  { kind: 'svago', odd: 1.37, result: 'lost', played: { odd: 1.37, stake: 1 } },
  { kind: 'svago', odd: 2.4, result: 'won', played: { odd: 2.4, stake: 1 } },
  { kind: 'stella', odd: 2.2, result: null, played: { odd: 2.1, stake: 3 } },
];
const g = I.archiveGroups(items);
assert.deepStrictEqual(g.stella, { count: 1, won: 0, settled: 0, pnlEur: 0 });
assert.strictEqual(g.pianoB.count, 0);
assert.strictEqual(g.svago.count, 5); assert.strictEqual(g.svago.won, 2); assert.strictEqual(Math.round(g.svago.pnlEur * 100), -98);
assert.strictEqual(g.mine.count, 6); assert.strictEqual(g.mine.settled, 5); assert.strictEqual(g.mine.staked, 8); assert.strictEqual(Math.round(g.mine.pnlEur * 100), -98);
// puntata e quota vere: 3 € a 2,10 vinta = +3,30
const g2 = I.archiveGroups([{ kind: 'stella', odd: 2.2, result: 'won', played: { odd: 2.1, stake: 3 } }]);
assert.strictEqual(Math.round(g2.mine.pnlEur * 100), 330); assert.strictEqual(Math.round(g2.stella.pnlEur * 100), 120);   // a 1 € con la quota del segnale
console.log('archivio ⭐/🅱️/🎈: ok');
// 6/12: piano B fermato: plan_b senza best e' solo sulla carta
assert.strictEqual(I.kindOfArchive({ plan_b: true }), null);
assert.ok(I.CANON.planB.stopped);
console.log('piano B solo sulla carta: ok');
