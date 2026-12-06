'use strict';
// 6/12: pagella della settimana
const assert = require('assert');
const P = require('../services/pagella');
const at = s => Date.parse(s);
// domenica 6/12 sera: settimana in corso dal lunedi' 30/11, quella prima dal 23/11
const W = P.weeksOf(at('2026-12-06T21:00:00Z'));
assert.strictEqual(W.current.label, '2026-11-30'); assert.strictEqual(W.last.label, '2026-11-23');
assert.strictEqual(W.current.from, at('2026-11-29T23:00:00Z')); assert.strictEqual(W.current.to, at('2026-12-06T23:00:00Z'));
assert.strictEqual(P.weeksOf(at('2026-12-07T08:00:00Z')).last.label, '2026-11-30');   // lunedi' mattina: la settimana appena chiusa
const prop = ['a', 'b', 'c', 'd'].map(k => ({ key: k }));
const base = { proposed: prop, playedKeys: new Map([['a', 1], ['b', 1]]), skipped: new Map([['c', 1]]), alerts: new Map([['c', { sent: '2026-12-06T08:03:00Z', opened: '2026-12-06T08:15:00Z' }], ['d', { sent: '2026-12-06T08:03:00Z', opened: '2026-12-06T08:13:00Z' }]]),
  items: [{ list: 'stelle', clvPct: 6, result: 'won', pnlEur: 2 }, { list: 'stelle', clvPct: 2, result: 'lost', pnlEur: -1 }], starsAll: [{ list: 'stelle', result: 'won', stake: 2, pnlEur: 2.4 }, { list: 'stelle', result: 'lost', stake: 2, pnlEur: -2 }] };
let g = P.grade(base);
assert.strictEqual(g.caught, 2); assert.strictEqual(g.marks[0].value, '2 su 4'); assert.strictEqual(g.marks[0].mood, 'bad');   // 50%
assert.strictEqual(g.marks[1].value, '+4,0%'); assert.strictEqual(g.marks[1].mood, 'ok');
assert.strictEqual(g.marks[2].mood, 'ok'); assert.strictEqual(g.marks[3].value, '+10,0%');
assert.ok(/11 minuti/.test(g.todo), g.todo);                                           // aperte in media 11 minuti dopo
// fuori regola: e' la prima cosa da sistemare
g = P.grade({ ...base, items: [...base.items, { list: 'fuori', result: 'lost', pnlEur: -1 }] });
assert.ok(/fuori regola/.test(g.todo) && g.marks[2].mood === 'warn', g.todo);
// tutte prese, chiusura buona
g = P.grade({ ...base, playedKeys: new Map(prop.map(p => [p.key, 1])) });
assert.ok(/manuale/.test(g.todo), g.todo);
// nessuna ⭐
g = P.grade({ ...base, proposed: [] });
assert.ok(/Nessuna ⭐/.test(g.todo) && g.marks[0].mood === 'nd');
console.log('pagella: ok');
