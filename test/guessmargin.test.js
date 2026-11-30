const assert = require('assert');
const G = require('../services/guess');
assert.ok(Math.abs(G.margOf(2, 3.4, 4) - (1 / 2 + 1 / 3.4 + 1 / 4 - 1) * 100) < 1e-9); assert.strictEqual(G.margOf(1, 3, 4), null);
// 240 partite con margine 6%: l'IA da' il 60% all'esito giusto, Pinnacle il 45% -> l'IA fa meno errore, in tutti e due i periodi
const evs = [], preds = new Map();
for (let i = 0; i < 240; i++) {
  const out = i % 2 ? 'home' : 'away', l = out === 'home' ? { home: 0.45, draw: 0.3, away: 0.25 } : { home: 0.25, draw: 0.3, away: 0.45 };
  evs.push({ id: 'e' + i, t: Date.UTC(2026, 10, 1) + i * 3600000, l, out, marg: 6 });
  const p = out === 'home' ? { home: 0.6, draw: 0.25, away: 0.15 } : { home: 0.15, draw: 0.25, away: 0.6 };
  preds.set('e' + i, { sel: out, p });
}
const R = G.marginStudy(evs, preds), b = R.find(x => x.label === '5–7%');
assert.strictEqual(b.n, 240); assert.ok(b.edge > 0 && b.prima.edge > 0 && b.dopo.edge > 0); assert.strictEqual(b.aiBetter, true);
assert.strictEqual(R.find(x => x.label === 'sotto 3%').n, 0);
// se l'IA e' peggio: aiBetter falso
const worse = new Map([...preds].map(([k, v]) => [k, { ...v, p: { home: 0.34, draw: 0.33, away: 0.33 } }]));
assert.strictEqual(G.marginStudy(evs, worse).find(x => x.label === '5–7%').aiBetter, false);
console.log('IA contro Pinnacle per margine: ok');
