// 26/12/2026 (Christian: «la sezione giocate è un po' lenta»): niente attese inutili e riquadri sempre aggiornati
const assert = require('assert'), fs = require('fs'), path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.html'), 'utf8');
const fn = n => { const i = app.indexOf(`function ${n}(`); assert.ok(i > 0, n); return app.slice(i, app.indexOf('\n  }', i)); };
assert.ok(!/getJson\('\/api\/tracker\/italia'\)/.test(fn('loadScalata')), 'casse e 👑 non aspettano /italia');
assert.ok(/loadContano\(\); loadPlayed\(\)/.test(fn('loadBankroll')), 'aprendo Giocate si aggiornano anche i riquadri');
assert.ok(/memo\.clear\(\)/.test(fn('deletePlay')) && /loadContano\(\)/.test(fn('deletePlay')), 'una giocata cancellata sparisce subito');
console.log('giocate: ok');
