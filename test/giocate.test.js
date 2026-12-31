// 26/12/2026 (Christian: «la sezione giocate è un po' lenta»): niente attese inutili e riquadri sempre aggiornati
const assert = require('assert'), fs = require('fs'), path = require('path');
const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.html'), 'utf8');
const fn = n => { const i = app.indexOf(`function ${n}(`); assert.ok(i > 0, n); return app.slice(i, app.indexOf('\n  }', i)); };
assert.ok(!/getJson\('\/api\/tracker\/italia'\)/.test(fn('loadScalata')), 'casse e 👑 non aspettano /italia');
assert.ok(/loadContano\(\); loadPlayed\(\)/.test(fn('loadBankroll')), 'aprendo Giocate si aggiornano anche i riquadri');
assert.ok(/memo\.clear\(\)/.test(fn('deletePlay')) && /loadContano\(\)/.test(fn('deletePlay')), 'una giocata cancellata sparisce subito');
console.log('giocate: ok');
// 27/12: la lista «Da giocare» che arriva tardi non copre piu' l'Archivio (e viceversa)
const ls = fn('loadSignals'), la = fn('loadArchive');
assert.ok(ls.indexOf("sigTab === 'archive') return;", ls.indexOf('await Promise.all')) > 0, 'Da giocare in ritardo non copre Archivio');
assert.ok(la.indexOf("sigTab !== 'archive') return;", la.indexOf('await getJson')) > 0, 'Archivio in ritardo non copre Da giocare');
assert.ok(/archive\?days=7/.test(fn('prefetch')));
console.log('archivio: ok');
// 27/12: i dati gia' visti si riusano subito, ma mai quelli chiesti prima dell'ultimo salvataggio
const gj = fn('getJson');
assert.ok(/li\.at > savedAt/.test(gj) && /OLD_MS/.test(gj) && /asked >= forceUntil/.test(gj), 'copia vecchia solo se piu\' recente dell\'ultimo salvataggio');
assert.ok(/pr\.then\(mark, mark\)/.test(app), 'il salvataggio segna l\'ora anche quando finisce');
console.log('copia rapida: ok');
// 31/12: risultati diversi: decide Christian con due tasti (prima «Ho capito»)
assert.ok(/decideCorr\(this, true\)/.test(app) && /decideCorr\(this, false\)/.test(app) && !/conti corretti/.test(app)); console.log('avviso: ok');
