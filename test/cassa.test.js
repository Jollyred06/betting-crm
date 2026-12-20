// 🏦 20/12: dove tenere i soldi (in proporzione alle ⭐ e 🎯 per sito) e quanto spostare
const assert = require('assert'), B = require('../services/bookcash');
const books = [{ key: 'snai', name: 'Snai', saldo: 70, open: 0 }, { key: 'eurobet', name: 'Eurobet', saldo: 26, open: 0 }, { key: 'goldbet', name: 'Goldbet', saldo: 23, open: 0 }, { key: '888sport', name: '888sport', saldo: 26, open: 3 }];
const t = B.targetOf({ snai: 25, '888sport': 12, eurobet: 4, goldbet: 4 }, books, 148);
assert.strictEqual(Object.values(t).reduce((a, x) => a + x.pct, 0) >= 99, true);
assert.ok(t.snai.pct > 50 && t.eurobet.pct === 10 && t.goldbet.pct === 10, JSON.stringify(t));
const mv = B.movesOf(books, t);
assert.ok(mv.length >= 1 && mv.length <= 2 && mv.every(m => m.eur > 5), JSON.stringify(mv));
assert.strictEqual(mv[0].to, 'Snai');
assert.strictEqual(B.targetOf({ snai: 3 }, books, 148), null, 'pochi dati: nessun consiglio');
assert.deepStrictEqual(B.movesOf(books, null), []);
console.log('cassa per sito: ok');
