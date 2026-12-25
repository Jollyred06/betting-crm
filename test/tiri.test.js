// 🎯 25/12: tiri in porta e xG da Highlightly per IA Bet
const assert = require('assert'), S = require('path').join(__dirname, '..', 'services') + '/';
const T = require(S + 'tiri'), IA = require(S + 'iabet'), C = require(S + 'iabet-core'), I = require(S + 'italia'), H = require(S + 'highlightly');
const team = (name, st, xg) => ({ team: { id: 1, name }, statistics: [{ displayName: 'Possession', value: 0.5 }, { displayName: 'Shots on target', value: st }, { displayName: 'Shots off target', value: 9 }, ...(xg == null ? [] : [{ displayName: 'Expected Goals', value: xg }])] });
// lettura: casa e fuori dai nomi, mai dall'ordine; zeri = niente dati; nomi non sicuri = niente
assert.deepStrictEqual(T.parse([team('Lecco', 5, '1.4'), team('Renate', 2, 0.6)], 'Lecco', 'Renate', I.sameTeam), { hst: 5, ast: 2, hxg: 1.4, axg: 0.6 });
assert.deepStrictEqual(T.parse([team('Renate', 2), team('Lecco', 5)], 'Lecco', 'Renate', I.sameTeam), { hst: 5, ast: 2, hxg: null, axg: null });
assert.strictEqual(T.parse([team('Lecco', 0, 0), team('Renate', 0, 0)], 'Lecco', 'Renate', I.sameTeam), null);
assert.strictEqual(T.parse([team('Alfa', 3), team('Beta', 4)], 'Lecco', 'Renate', I.sameTeam), null);
for (const x of [[], null, {}, [team('Lecco', 5)], 'boh']) assert.strictEqual(T.parse(x, 'Lecco', 'Renate', I.sameTeam), null);
// scelta: prima dove ci sono piu' segnali; mai i 12 campionati gia' coperti, i campionati vuoti, quelli senza segnali; prova prudente
const c = (league, i) => ({ league, day: '2026-12-24', home: league + i, away: 'z' + i, kickoff: `2026-12-24T1${i}:00:00Z` });
const L = new Map([['Italy - Serie B', { score: 50, ok: 9, empty: 0 }], ['Nuovo', { score: 90, ok: 0, empty: 0 }], ['Vuoto', { score: 99, ok: 0, empty: 4 }], ['Italy - Serie A', { score: 99, ok: 5, empty: 0 }], ['Zero', { score: 0, ok: 3, empty: 0 }]]);
const pick = T.choose(['Italy - Serie B', 'Nuovo', 'Vuoto', 'Italy - Serie A', 'Zero'].flatMap(l => [0, 1, 2].map(i => c(l, i))), L, 4);
assert.deepStrictEqual(pick.map(x => x.home), ['Nuovo2', 'Nuovo1', 'Italy - Serie B2', 'Italy - Serie B1']);
// i tiri non si perdono piu' quando la partita arriva da due fonti; con un risultato diverso non passano
const W = [{ event_id: 'e1', home: 'Milan', away: 'Torino', league: 'Serie A', commence_time: '2026-12-10T19:00:00Z', result_score: '2-1', result_src: 'hl' }, { event_id: 'e2', home: 'Lecco', away: 'Renate', league: 'Serie C', commence_time: '2026-12-11T19:00:00Z', result_score: '1-0', result_src: 'hl' }];
const hist = [{ league: 'I1', match_date: '2026-12-10', home: 'Milan', away: 'Torino', hg: 2, ag: 1, hst: 7, ast: 3 }];
const all = [{ day: '2026-12-11', league: 'Italy - Serie C', home: 'Lecco', away: 'Renate', hg: 1, ag: 0, kickoff: '2026-12-11T19:00:00Z', hst: 6, ast: 1, hxg: 1.9, axg: 0.3 }, { day: '2026-12-10', league: 'Italy - Serie A', home: 'Milan', away: 'Torino', hg: 2, ag: 1, kickoff: '2026-12-10T19:00:00Z', hst: 99, ast: 99 }];
let r = IA.trainingRows(hist, W, I.sameTeam, all, []); const k = e => r.rows.find(x => x.ev === e);
assert.strictEqual(r.rows.length, 2); assert.deepStrictEqual([k('e1').hst, k('e1').ast, k('e1').hl, k('e2').hst, k('e2').xgh, k('e2').hl, r.withShots], [7, 3, undefined, 6, 1.9, 1, 2]);
r = IA.trainingRows([{ ...hist[0], hg: 0 }], W, I.sameTeam, [], []); assert.strictEqual(k('e1').hst, undefined);
// la prova con e senza: conta solo con abbastanza dati, e non cambia le righe
const teams = Array.from({ length: 12 }, (_, i) => 'sq' + String.fromCharCode(97 + i)), rows = []; let t = Date.parse('2026-06-01'), seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 1200; i++) { const a = Math.floor(rnd() * 12), b = (a + 1 + Math.floor(rnd() * 11)) % 12, q = x => 0.4 + x * 0.2, g = l => { let n = 0; for (let j = 0; j < 10; j++) if (rnd() < l / 10) n++; return n; };
  t += 4 * 3600000; rows.push({ t, league: 'w:L', hk: teams[a], ak: teams[b], hg: g(q(a)), ag: g(q(b)), xgh: q(a), xga: q(b), hl: 1, hlX: 1, ev: 'x' + i }); }
const copy = JSON.stringify(rows), p = C.provaTiri(rows, { nowMs: t }); assert.ok(p.n > 100 && p.llCon < p.llSenza, JSON.stringify(p)); assert.strictEqual(JSON.stringify(rows), copy); assert.strictEqual(C.provaTiri(rows.slice(0, 50), { nowMs: t }), null);
// raccolta: tetto, precedenza ai risultati, errore = pausa
(async () => {
  let used = 0, log = [], upd = []; const cands = [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ day: '2026-12-24', league: 'Italy - Serie B', home: 'Bari' + i, away: 'Pisa' + i, kickoff: '2026-12-24T14:00:00Z', hl_id: 100 + i }));
  const pool = { query: async (q, a) => { if (/day LIKE 'tiri/.test(q)) return { rows: [{ n: 0 }] }; if (/INSERT INTO results_requests/.test(q)) { log.push(a); return { rows: [] }; } if (/FROM results_requests/.test(q)) return { rows: [{ n: used }] }; if (/UPDATE iab_results/.test(q)) { upd.push(a); return { rows: [] }; }
    if (/GROUP BY league/.test(q)) return { rows: [{ league: 'Italy - Serie B', ok: 5, empty: 0 }] }; if (/hl_id IS NOT NULL/.test(q)) return { rows: cands }; return { rows: [] }; } };
  require(S + 'sigstore').all = async () => [{ event_id: 'a', home: 'Bari0', away: 'Pisa0', commence_time: '2026-12-20T14:00:00Z' }];
  let calls = 0, fail = null; const http = { get: async u => { calls++; if (fail) { const e = new Error('x'); e.response = { status: fail }; throw e; } const i = Number(u.split('/').pop()) - 100; return { data: [team('Bari' + i, 4, 1.1), team('Pisa' + i, 3, 0.8)] }; } }, env = { HIGHLIGHTLY_KEY: 'k' };
  const go = at => T.collect(pool, { env, http, nowMs: Date.parse(at) });
  assert.deepStrictEqual(await T.collect(pool, { env: {}, http }), {}); used = 58; assert.deepStrictEqual(await go('2026-12-25T10:00:00Z'), {}); assert.strictEqual(calls, 0);   // mattina: 22 da parte per i risultati
  assert.strictEqual((await go('2026-12-25T18:00:00Z')).tiri, 6); assert.strictEqual(calls, 6); assert.deepStrictEqual(upd[0].slice(3), [4, 3, 1.1, 0.8]);
  used = 0; fail = 429; assert.strictEqual((await go('2026-12-25T18:10:00Z')).tiriErrore, '429'); assert.strictEqual(calls, 7); await go('2026-12-25T18:20:00Z'); assert.strictEqual(calls, 7, 'dopo un rifiuto si aspetta');
  assert.strictEqual(H.allFinished([{ id: 77, homeTeam: { name: 'A' }, awayTeam: { name: 'B' }, state: { description: 'Finished', score: { current: '1 - 0' } } }])[0].id, 77);
  console.log('tiri e xG: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
