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
// 31/12: grafico, conteggio e lista con TUTTE le giocate vere (👑 compresa); in alto i soldi veri = saldi dei siti; il simbolo € non va a capo
const ep = new Function(app.slice(app.indexOf('  const extraPlays ='), app.indexOf('\n', app.indexOf('  const extraPlays ='))) + '; return extraPlays;')();
const EX = ep({ doppie: [{ kind: 'doppia', id: 1 }], colpaccio: [{ kind: 'colpaccio', id: 1 }], pacchetto: [{ kind: 'pacchetto', id: 1 }], scalata: [{ played: true, pnlEur: 1 }, { played: false }] });
assert.deepStrictEqual(EX.map(x => x.list), ['doppia', 'colpaccio', 'pacchetto', 'scalata'], 'la 👑 non giocata non conta'); assert.strictEqual(ep(null).length, 0);
assert.ok(/extraPlays\(P\)/.test(fn('contanoDraw')) && /extraPlays\(d\)/.test(fn('loadPlayed')) && /'👑 Scalata', 'scalata'/.test(fn('loadPlayed')));
assert.ok(/bcP\.then/.test(fn('loadPlayed')) && !/await bcP/.test(fn('loadPlayed')), 'la lista non aspetta i saldi');
assert.ok(/num\(Math\.abs\(v\), 2\) \+ '\\u00a0€'/.test(app)); console.log('giocate, conti completi: ok');
// 31/12 (Christian: «la sezione segnali sfarfalla»): uguale = non si ridisegna; dopo un risultato mai la riga vecchia
{ const la = fn('loadArchive'), ls = fn('loadSignals'); assert.ok(/applyArch\(await getJson/.test(la) && /replaceWith\(nu\)/.test(la) && /A0\.extra/.test(la)); assert.ok(/el\.__view !== h/.test(ls) && !/await Promise\.all\([^;]*loadLearnMap/.test(ls)); assert.ok(/bar\.__h === strip/.test(fn('paintDayStrip')));
  const i = app.indexOf('  const signOf = sc =>'), code = app.slice(i, app.indexOf('  function obxBadge()', app.indexOf('  function applyLocal('))), A = new Function('OBX', 'LOC', 'bookNorm', code + app.slice(app.indexOf('  function applyArch('), app.indexOf('  async function loadArchive(')) + '; return applyArch;');
  const t = '2026-12-31T16:00:00Z', D = { days: [{ items: [{ id: 1, event_id: 'a', home: 'X', away: 'Y', commence_time: t, pick: '1', result: null }, { id: 2, event_id: 'b', home: 'X', away: 'Y', commence_time: t, pick: '2', result: null }, { id: 3, event_id: 'c', home: 'Z', away: 'W', commence_time: t, pick: '1', result: null }] }] };
  const r = A([{ kind: 'man-sig', ref: 1, patch: { sc: '0-2' } }], [], x => x)(D).days[0].items.map(x => [x.result, x.result_score]); assert.deepStrictEqual(r, [['lost', '0-2'], ['won', '0-2'], [null, undefined]]); assert.strictEqual(D.days[0].items[0].result, null); console.log('segnali senza sfarfallio: ok'); }
// 1/1/2027 (Christian: «ho cliccato su apri ma nulla»): con 3 € di svago già giocati niente riga «apri» verso una sezione chiusa
{ const Q = new Function('esc', 'num', 'money', 'pickLong', 'shortTeam', 'dcMin', 'SCAL_PLAY', 'SCAL_SUM', fn('quickStrip') + '\n  }; return quickStrip;')(String, String, v => v + ' €', r => 'vince ' + r.away, String, () => 1.3, false, '');
  const t = new Date(Date.now() + 36e5).toISOString(), D = { recent: [{ id: 1, away: 'Hilal', play: { book: '888sport', odd: 1.79 } }, { id: 2, away: 'Zeta', svagoWarn: 'x', play: { book: 'a', odd: 2 } }], svagoList: [1, 2], svagoBudget: { on: true }, sicBudget: { on: true }, sicList: [], doppie: { list: [{ dc: '1X', home: 'A', away: 'B', bookName: 'Snai' }] } };
  const ok = Q(D, { full: false }), no = Q(D, { full: true, today: 3, cap: 3 }); assert.ok(/Hilal/.test(ok) && /openFold\('svago'\)/.test(ok) && /openFold\('doppie'\)/.test(ok) && !/Zeta/.test(ok));
  assert.ok(!/apri/.test(no) && /Piccole di oggi finite: 3 € su 3 €/.test(no)); assert.strictEqual(Q({ ...D, svagoList: [], doppie: null }, { full: true }), ''); assert.ok(/quickStrip\(d, FUN\)/.test(app));
  const A = require('../services/alerts'), now = Date.now(), iso = new Date(now).toISOString(), o = { svagoBudget: { playedToday: 1 }, pacchetto: { today: [{ played_stake: '1' }, {}] }, doppie: { mine: [{ played_at: iso, played_stake: 1 }, { played_at: '2026-12-01T10:00:00Z', played_stake: 1 }] } };
  assert.strictEqual(A.funToday(o, now), 3); assert.strictEqual(A.funToday(null), 0); console.log('svago finito, niente apri: ok'); }
// 1/1/2027: a tetto raggiunto 🎈 🛡️ 📦 dicono «finito per oggi · 3 € su 3 €», niente piu' «1 su 5»
{ const line = n => app.slice(app.indexOf(`  const ${n} =`), app.indexOf('\n', app.indexOf(`  const ${n} =`))), F = new Function('num', line('funSum') + line('funNote') + '; return { funSum, funNote };')(v => String(v));
  assert.strictEqual(F.funSum({ full: true, today: 3, cap: 3 }), '✅ finito per oggi · 3 € su 3 €'); assert.strictEqual(F.funSum({ full: false, today: 1, cap: 3 }), ''); assert.strictEqual(F.funSum(), '');
  assert.ok(!/sb\.playedToday\} su \$\{sb\.perDay/.test(app) && /funSum\(FUN\)/.test(fn('doppieHtml')) && /funSum\(FUN\)/.test(fn('pacchettoHtml'))); console.log('piccole, tetto del giorno: ok'); }
