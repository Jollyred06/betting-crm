// 31/12 (Christian: «quando segno una partita vorrei che salvi subito, e subito anche la cassa»): cassa a schermo = server + salvataggi non ancora contati
const assert = require('assert'), s = require('fs').readFileSync(require('path').join(__dirname, '../public/app.html'), 'utf8');
const fn = s.slice(s.indexOf('  const signOf = sc =>'), s.indexOf('  function obxBadge()', s.indexOf('  function applyLocal(')));
const mk = (OBX, LOC, store = {}) => new Function('OBX', 'LOC', 'lastOk', 'getJson', `const bookNorm = b => { const k = String(b || '').toLowerCase().replace(/[^a-z0-9]/g, ''); return k === '888sportit' ? '888sport' : k; }; ${fn}; return { applyMoney, applyBudget, movesOf, applyLocal, settleAll };`)(OBX, LOC, new Map(Object.entries(store)), () => Promise.resolve(null));
const now = new Date().toISOString(), BC = (sa, op, pnl) => ({ books: [{ key: '888sport', saldo: sa, open: op, pnl: 0 }, { key: 'snai', saldo: 70, open: 0, pnl: 0 }], total: sa + 70, realPnl: pnl, deposited: 100, periodi: { today: { n: 0, won: 0, pnl: 0 }, week: { n: 0, won: 0, pnl: 0 }, month: { n: 0, won: 0, pnl: 0 } } });
const base = { '888sport': { s: 50, o: 0 }, snai: { s: 70, o: 0 } };
const play = { kind: 'sig-played', ref: 7, base, baseSt: 0, mv: [{ b: '888sport', ds: -3, dop: 3, dp: 0, st: 3, ct: now }] };
const end = { kind: 'man-sig', ref: 7, base, baseSt: 0, mv: [{ b: '888sport', ds: 6, dop: -3, dp: 3, st: -3, ct: now, end: 'won' }] }, L = { done: true, until: Date.now() + 60000 };
const see = (o, l, bc) => { const r = mk(o, l).applyMoney(bc), b = r.books[0]; return [b.saldo, b.open, r.total, r.realPnl, r.periodi.today.pnl]; };
assert.deepStrictEqual(see([play], [], BC(50, 0, 20)), [47, 3, 117, 20, 0], 'giocata: esce dal saldo, entra in gioco');
assert.deepStrictEqual(see([play, end], [], BC(50, 0, 20)), [53, 0, 123, 23, 3], 'vinta: saldo, guadagno e oggi subito');
assert.deepStrictEqual(see([], [{ ...play, ...L }], BC(47, 3, 20)), [47, 3, 117, 20, 0], 'il server l\'ha contata: non due volte');
assert.deepStrictEqual(see([end], [{ ...play, ...L }], BC(47, 3, 20)), [53, 0, 123, 23, 3], 'il server e\' a meta\': si aggiunge solo il resto');
assert.deepStrictEqual(see([], [{ ...play, ...L }, { ...end, ...L }], BC(53, 0, 23)), [53, 0, 123, 23, 0], 'tutto contato');
assert.deepStrictEqual(see([], [{ ...play, ...L }], BC(50, 0, 20)), [47, 3, 117, 20, 0], 'salvata ma copia vecchia del server');
assert.deepStrictEqual(see([], [{ ...play, ...L }], BC(61, 3, 31)), [61, 3, 131, 31, 0], 'saldo diverso da ogni passo: vale il server');
assert.deepStrictEqual(see([], [], BC(50, 0, 20)), [50, 0, 120, 20, 0], 'rifiutata: torna com\'era');
const A = mk([play], []), b1 = A.applyBudget({ real: true, balance: 120, pnl: 20, stakedToday: 0, dayCap: 12 }, A.applyMoney(BC(50, 0, 20))); assert.deepStrictEqual([b1.balance, b1.stakedToday, b1.dayCapLeft], [120, 3, 9]);
assert.strictEqual(mk([], [{ ...play, ...L }]).applyBudget({ real: true, stakedToday: 3, dayCap: 12 }, null).stakedToday, 3);
// un risultato chiude tutte le giocate della partita, ognuna sul suo sito
const m = { event_id: 'k', home: 'A', away: 'B', commence_time: now, result: null }, P = { items: [{ ...m, signalId: 7, selection: 'home', book: '888sport', odd: 2, stake: 3 }], pacchetto: [], doppie: [{ ...m, id: 1, dc: 'X2', book: 'Snai', odd: 1.4, stake: 1 }], scalata: [{ ...m, id: 5, played: true, selection: 'home', book: 'Snai', odd: 1.5, stake: 2 }], colpaccio: [] };
const mv = mk([], [], { '/api/tracker/played': P }).movesOf({ kind: 'man-sig', ref: 7, patch: { sc: '2-0' } });
assert.deepStrictEqual(mv.map(x => [x.b, x.ds, x.dop, x.dp]), [['888sport', 6, -3, 3], ['snai', 3, -2, 1], ['snai', 0, -1, -1]]); assert.strictEqual(P.items[0].result, null, 'i dati in memoria non si toccano');
const me = mk([], [], { '/api/tracker/played': P }).movesOf({ kind: 'bet-end', ref: 5, patch: { list: 'scalata', result: 'lost' } }); assert.deepStrictEqual(me.map(x => [x.b, x.ds, x.dop, x.dp]), [['snai', 0, -2, -2]]);
assert.ok(/id: x\.id/.test(/return \{ scalata: true,[^\n]*/.exec(require('fs').readFileSync(require('path').join(__dirname, '../services/italia.js'), 'utf8'))[0]));
// la giocata appena segnata e' subito nell'elenco, una volta sola
const op = { kind: 'sig-played', ref: 9, patch: { list: 'items', row: { ...m, id: null, signalId: 9, selection: 'home', odd: 2, stake: 3 } } };
assert.strictEqual(mk([op], []).applyLocal(null, { items: [], count: 0 }).P.items.length, 1); assert.strictEqual(mk([], [{ ...op, ...L }]).applyLocal(null, { items: [{ signalId: 9, id: 4 }], count: 1 }).P.items.length, 1);
assert.ok(!/postRetry\('\/api\/tracker\/played\//.test(s) && /kind: 'scal-played'/.test(s) && (s.match(/getCash\(\)/g) || []).length >= 5);
console.log('salvataggi e cassa subito: ok');
