// L'app e' un solo script: due funzioni con lo stesso nome si sovrascrivono in silenzio e rompono una scheda (successo il 14/11 con calibCard).
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync(require('path').join(__dirname, '..', 'public', 'app.html'), 'utf8');
const script = (html.match(/<script>([\s\S]*?)<\/script>/g) || []).map(s => s.replace(/<\/?script>/g, '')).sort((a, b) => b.length - a.length)[0];
const names = [...script.matchAll(/^\s*(?:async\s+)?function\s+(\w+)\s*\(/gm)].map(m => m[1]);
const dup = names.filter((n, i) => names.indexOf(n) !== i);
assert.deepStrictEqual(dup, [], 'funzioni con lo stesso nome in app.html: ' + dup.join(', '));
new Function(script);   // sintassi
console.log('app: nessuna funzione doppia: ok');

// ⚖️ 25/12: gli aumenti della puntata non si sommano (⭐ da 5 € invece di 4) e la ⭐ gia' giocata dal pacchetto chiede solo la differenza
{ const cut = (a, b) => script.slice(script.indexOf(a), script.indexOf(b, script.indexOf(a)));
  const mk = new Function('S', `let STAKE_PCT = 2, KELLY = S.cash, BANK = null, BOOST2530 = { active: true, factor: 1.25 }, DEC = S.dec, BOOK_MIN = {};
    const isFav = () => true, treAccordo = r => !!r.tre, risky = () => false, earlyOf = () => false;
    ${cut('  function boostsOf(', '  function kFactor(')}
    ${cut('  function stakeFor(', '  // 15/12 (Christian: "elenca sempre')}
    return { stakeFor, boostOf };`);
  const all = { fav812: true, vant12: true, tre_accordo: true }, r = o => ({ best: true, selection: 'away', edge_pct: 10, fair_prob: 0.45, ...o });
  const A = mk({ cash: 145, dec: all });
  assert.strictEqual(A.boostOf(r({ tre: true }), 2.5), 1.25, 'tre aumenti insieme = uno solo'); assert.strictEqual(A.stakeFor(r({}), 'Goldbet', 2.5), 4, 'Kouba: 4 €, non 5');
  assert.strictEqual(A.stakeFor(r({ pkStake: 1 }), 'Goldbet', 2.5), 3, 'gia\' 1 € dal pacchetto: se ne aggiungono 3');
  assert.strictEqual(A.stakeFor(r({ edge_pct: 6, fair_prob: 0.6 }), 'Goldbet', 2), 3, 'senza aumenti: 2% come prima');
  assert.strictEqual(mk({ cash: 40, dec: {} }).stakeFor(r({ edge_pct: 6, fair_prob: 0.6, pkStake: 1 }), 'Goldbet', 2), 0, 'gia\' coperta: niente da aggiungere');
  assert.strictEqual(mk({ cash: 145, dec: { vant56: true } }).boostOf(r({ edge_pct: 5.5 }), 2), 0.5, 'la riduzione resta');
  console.log('puntate: un solo aumento e differenza dal pacchetto: ok'); }
// ✏️ 25/12: risultato scritto una volta sola = tutte le giocate della partita si chiudono subito a schermo (Kouba), la rivincita no
{ const i = script.indexOf('  function applyLocal('), fn = script.slice(script.indexOf('  const signOf = sc =>'), script.indexOf('  function obxBadge()', i));
  const run = (o, d, P) => new Function('OBX', 'd', 'P', `let LOC = []; const bookNorm = b => String(b || '').toLowerCase(); ${fn}; return applyLocal(d, P);`)([o], d, P);
  const m = { home: 'Benali', away: 'Kouba', commence_time: '2026-12-25T14:00:00Z', selection: 'away', result: null };
  const D0 = () => ({ manuali: [], pacchetto: { mine: [{ ...m, event_id: 'k', id: 1 }], today: [] }, doppie: { mine: [{ ...m, event_id: 'k', dc: 'X2' }] } }), P0 = () => ({ items: [{ ...m, signalId: 7, odd: 2.5, stake: 5 }, { ...m, signalId: 8, odd: 2, stake: 1, commence_time: '2026-11-20T14:00:00Z' }] });
  for (const o of [{ kind: 'man-sig', ref: 7, patch: { sc: '0-1' } }, { kind: 'man-ev', ref: 'k', patch: { sc: '0-1' } }]) { const r = run(o, D0(), P0());
    assert.deepStrictEqual([r.P.items[0].result, r.P.items[0].pnlEur, r.d.pacchetto.mine[0].result, r.d.doppie.mine[0].result, r.P.items[1].result], ['won', 7.5, 'won', 'won', null], o.kind); }
  console.log('un risultato, tutte le giocate: ok'); }
