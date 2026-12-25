// 📦 Pacchetto dei feriali (17/12): 2 Svago migliori dell'ora + 2 doppie chance + 1 doppietta, solo dal lunedi' al venerdi'
const assert = require('assert'), Module = require('module'), origLoad = Module._load;
Module._load = function (request) {
  if (request === 'dotenv') return { config() {} };
  if (request === 'pg') return { Pool: function () { return { query: async () => ({ rows: [] }) }; } };
  return origLoad.apply(this, arguments);
};
const P = require('../services/pacchetto'), C = require('../services/colpaccio'), D = require('../services/doppia');
const NOW = Date.parse('2026-12-17T08:01:00Z');   // giovedi' 9:01 a Roma
const at = h => new Date(NOW + h * 3600e3).toISOString();
const ev = (id, league, h, pin, books) => ({ event_id: id, league, home_team: 'Casa' + id, away_team: 'Ospite' + id, commence_time: at(h),
  bookmakers: [{ key: 'pinnacle', outcomes: { HOME: pin[0], DRAW: pin[1], AWAY: pin[2] } }, ...Object.entries(books).map(([k, o]) => ({ key: k, outcomes: { HOME: o[0], DRAW: o[1], AWAY: o[2] }, last_update: new Date(NOW - 60000).toISOString() }))] });
const merged = [
  ev('a', 'Serie A', 9, [1.90, 3.60, 4.40], { snai: [1.92, 3.5, 4.2], goldbet: [1.90, 3.5, 4.3] }),     // margine basso, -1%: dentro
  ev('b', 'Liga', 10, [2.05, 3.40, 3.80], { snai: [2.10, 3.3, 3.7] }),                                      // dentro
  ev('c', 'Liga', 11, [2.10, 3.30, 3.70], { snai: [2.14, 3.3, 3.6] }),                                      // stesso campionato di b
  ev('d', 'Serie B', 9, [1.80, 3.50, 4.80], { snai: [1.70, 3.4, 4.5] }),                                    // stessa ora di a? (ore 18) e -6%: fuori
  ev('e', 'Ligue 1', 7, [3.40, 3.40, 2.15], { eurobet: [3.3, 3.3, 2.22] }),                                // trasferta favorita: dentro
  ev('f', 'Eredivisie', 8, [2.80, 2.60, 2.90], { snai: [2.7, 2.6, 2.8] }),                                  // favorito il pareggio: fuori
  ev('g', 'Bundesliga', 0.2, [1.9, 3.6, 4.4], { snai: [1.95, 3.5, 4.2] }),                                  // inizia tra 12 minuti: fuori
  ev('h', 'Primeira', 15, [1.9, 3.6, 4.4], { snai: [1.95, 3.5, 4.2] })                                      // oltre le 12,5 ore: fuori
];
const L = P.candidates(merged, NOW);
const ids = L.map(c => c.event_id);
assert.ok(ids.includes('a') && ids.includes('b') && ids.includes('e'), JSON.stringify(ids));
assert.ok(!ids.includes('d') && !ids.includes('f') && !ids.includes('g') && !ids.includes('h'), 'fuori: -6%, pareggio, troppo presto, troppo tardi ' + JSON.stringify(ids));
assert.ok(L.every(c => c.edge >= -3 && c.odd >= 1.6 && c.odd <= 3.5 && c.selection !== 'draw'));
assert.strictEqual(L.find(c => c.event_id === 'a').book, 'snai', 'il sito che paga di piu\'');
assert.strictEqual(L.find(c => c.event_id === 'e').selection, 'away');
const a = L.find(c => c.event_id === 'a'); assert.ok(Math.abs(a.minOdd * a.prob - 0.97) < 0.011, 'quota minima = 3% sotto la giusta');
// scelta: mai stesso campionato o stessa ora, prima il sito del pacchetto
const pick = P.choose(L, 2, [], { book: 'snai' });
assert.strictEqual(pick.length, 2); assert.ok(pick.every(c => c.book === 'snai'), 'tutte sul sito del pacchetto');
assert.notStrictEqual(pick[0].league, pick[1].league);
const pick2 = P.choose(L, 2, [{ event_id: 'a', league: 'Serie A', commence_time: at(9) }]);
assert.ok(!pick2.some(c => c.event_id === 'a' || c.league === 'Serie A'), 'non ripete');
assert.strictEqual(P.bookOf(L), 'snai'); assert.strictEqual(P.bookOf(L, { snai: 2, eurobet: 30 }), 'eurobet', 'saldo troppo basso: altro sito');
// feriali si', weekend no
assert.ok(P.isWeekday(NOW)); assert.ok(!P.isWeekday(Date.parse('2026-12-19T09:00:00Z')));
// doppietta dei feriali con le candidate: 2 partite piu' probabili, stesso sito, niente esclusi
// 20/12: la doppietta solo da 45 su 100: con queste candidate (circa 50% l'una) non esce; con probabilita' alte si', senza gli esclusi
assert.strictEqual(C.pickWeekday(L, { nowMs: NOW, exclude: new Set(['c']) }), null, 'circa 1 su 4: niente doppietta');
const LH = L.map(c => ({ ...c, prob: 0.72 })), W = C.pickWeekday(LH, { nowMs: NOW, exclude: new Set(['c']) });
assert.strictEqual(C.pickWeekday(LH, { nowMs: NOW, exclude: new Set(['a']) }), null, 'snai: rimangono due partite della stessa Liga, eurobet una sola: niente');
assert.ok(W && W.legs.length === 2 && W.legs.every(l => l.id === null && l.event_id !== 'c') && W.prob >= C.MIN_PROB, JSON.stringify(W));
assert.strictEqual(new Set(W.legs.map(l => W.book)).size, 1);
(async () => {
  // risultato delle gambe senza segnale: dalle partite viste
  const pool = { query: async (q, p) => /FROM goal_watch WHERE event_id = ANY/.test(q) ? { rows: [{ event_id: 'b', result_score: '2-1' }, { event_id: 'e', result_score: '1-1' }] } : { rows: [] } };
  const [r] = await C.withResults(pool, [{ id: 1, odd: 4, prob: 0.3, ev: 0, stake: 1, legs: [{ id: null, event_id: 'b', selection: 'home' }, { id: null, event_id: 'e', selection: 'away' }] }]);
  assert.deepStrictEqual(r.legs.map(l => l.result), ['won', 'lost']); assert.strictEqual(r.result, 'lost');
  // record: nel weekend niente; nei feriali 2 partite e una notifica sola
  const rows = [], pushed = [], st = {};
  const pool2 = { query: async (q, p) => {
    if (/INSERT INTO pacchetto/.test(q)) { rows.push(p); return { rows: [{ id: rows.length }] }; }
    if (/SELECT \* FROM pacchetto WHERE day/.test(q)) return { rows: [] };
    if (/SELECT val FROM calib_state/.test(q)) return { rows: st[p[0]] ? [{ val: st[p[0]] }] : [] };
    if (/INSERT INTO calib_state/.test(q)) { st[p[0]] = p[1]; return { rows: [] }; }
    return { rows: [] }; } };
  assert.strictEqual((await P.record(pool2, merged, Date.parse('2026-12-19T08:01:00Z'), { push: async m => pushed.push(m) })).pacchetto, 'weekend');
  const out = await P.record(pool2, merged, NOW, { push: async m => pushed.push(m) });
  assert.strictEqual(out.pacchetto, 2); assert.strictEqual(rows.length, 2); assert.strictEqual(pushed.length, 1); assert.ok(pushed[0].silent);
  assert.ok(st.pacchetto_cand && JSON.parse(st.pacchetto_cand).list.length >= 3, 'candidate salvate per la doppietta');
  // doppie chance: nei feriali 2, mai le partite del pacchetto, e contano quelle gia' giocate oggi
  const dcRows = [{ id: 1, event_id: 'x', dc: '1X', prob: 0.8, est: 1.3, edge: 0, commence_time: at(5), book: 'snai' }, { id: 2, event_id: 'a', dc: '1X', prob: 0.85, est: 1.3, edge: 0, commence_time: at(6), book: 'snai' },
    { id: 3, event_id: 'y', dc: '12', prob: 0.75, est: 1.35, edge: 0, commence_time: at(7), book: 'snai' }, { id: 4, event_id: 'z', dc: 'X2', prob: 0.7, est: 1.4, edge: 0, commence_time: at(8), book: 'snai' }];
  const poolD = { query: async q => (/FROM dc_paper d/.test(q) ? { rows: dcRows } : { rows: [] }) };
  const F = await D.forItalia(poolD, { nowMs: NOW, perDay: 2, exclude: new Set(['a']) });
  assert.deepStrictEqual(F.list.map(x => x.event_id), ['x', 'y'], JSON.stringify(F.list.map(x => x.event_id)));
  dcRows[0].played_stake = 1; dcRows[0].played_odd = 1.3; dcRows[0].played_at = new Date(NOW - 60000).toISOString();
  const F2 = await D.forItalia(poolD, { nowMs: NOW, perDay: 2, exclude: new Set(['a']) });
  assert.strictEqual(F2.list.length, 1, 'una gia\' giocata oggi: ne resta una');
  // 23/12: la stessa partita come 🎈 segnale e nel pacchetto (Cascada – Levels, segnata due volte) = una sola
  const row = { id: 9, day: '2026-12-23', event_id: 'cas', selection: 'away', book: '888sport_it', odd: '2.1', min_odd: '1.98', played_odd: '2.1', played_stake: '1.00', score: null, commence_time: at(4) };
  const S1 = [{ book: '888sport', stake: 1 }];
  assert.ok(P.isDup({ ...row, sig_bets: S1 })); assert.ok(!P.isDup({ ...row, sig_bets: null }));
  assert.ok(!P.isDup({ ...row, sig_bets: [{ book: 'Snai', stake: 1 }] }), 'altro sito: due giocate vere'); assert.ok(!P.isDup({ ...row, sig_bets: [{ book: '888sport', stake: 3 }] }), 'altra puntata: due giocate vere');
  assert.ok(!P.isDup({ ...row, played_stake: null, sig_bets: S1 }));
  // 25/12: 1 € aggiunto dopo sulla ⭐ (altra quota o ore dopo) = due giocate vere
  assert.ok(P.isDup({ ...row, played_at: '2026-12-23T08:02:00Z', sig_bets: [{ book: '888sport', stake: 1, odd: 2.1, at: '2026-12-23T08:05:00Z' }] }));
  assert.ok(!P.isDup({ ...row, played_at: '2026-12-23T08:02:00Z', sig_bets: [{ book: '888sport', stake: 1, odd: 2.5, at: '2026-12-23T08:05:00Z' }] }));
  assert.ok(!P.isDup({ ...row, played_at: '2026-12-23T08:02:00Z', sig_bets: [{ book: '888sport', stake: 1, odd: 2.1, at: '2026-12-23T13:05:00Z' }] }));
  const dupPool = sb => ({ query: async q => (/FROM pacchetto p/.test(q) ? { rows: [{ ...row, score: '0-1', sig_bets: sb }] } : { rows: [] }) });
  assert.strictEqual((await P.playedRows(dupPool(S1))).length, 0); assert.strictEqual((await P.playedRows(dupPool(null))).length, 1);
  assert.strictEqual(await P.monthPnl(dupPool(S1), NOW), 0); assert.strictEqual(await P.monthPnl(dupPool(null), NOW), 1.1);
  const K = { today: [{ event_id: 'cas', selection: 'away', played_stake: null }, { event_id: 'altra', selection: 'home', played_stake: null }, { event_id: 'cas2', selection: 'home', played_stake: 1, dup: true }] };
  const rec = [{ id: 5, event_id: 'cas', selection: 'away' }];
  assert.deepStrictEqual(P.mergeSignals(K, rec, [5]).today.map(x => x.event_id), ['altra']);
  assert.deepStrictEqual(P.mergeSignals(K, rec, []).today.map(x => x.event_id), ['cas', 'altra'], 'segnale non proposto: resta nel pacchetto');
  assert.deepStrictEqual(P.mergeSignals(K, [{ ...rec[0], skipped: { id: 1 } }], []).today.map(x => x.event_id), ['altra'], 'gia\' scartata');
  const push2 = []; await P.record(pool2, merged, NOW, { push: async m => push2.push(m), already: () => true }); assert.strictEqual(push2.length, 0, 'avvisa gia\' il segnale');
  console.log('pacchetto dei feriali: ok');
})().catch(e => { console.error(e); process.exit(1); });
