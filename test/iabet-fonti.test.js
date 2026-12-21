// 🤖 21/12: IA Bet resta separata dalle quote, legge davvero Highlightly, non conta due volte una partita, avvisa se una fonte si ferma
const assert = require('assert'), fs = require('fs'), path = require('path'), S = path.join(__dirname, '..', 'services') + '/';
const C = require(S + 'iabet-core'), I = require(S + 'italia');
// 1) indipendenza: cambiando TUTTE le quote di Pinnacle, i pareri restano identici
const teams = Array.from({ length: 12 }, (_, i) => 'Squadra' + String.fromCharCode(65 + i) + 'xx'), mk = pin => { const rows = []; let t = Date.parse('2026-06-01'), seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 900; k++) { const a = Math.floor(rnd() * 12), b = (a + 1 + Math.floor(rnd() * 11)) % 12; t += 5 * 3600000; rows.push({ t, league: 'w:L', hk: C.teamKey(teams[a]), ak: C.teamKey(teams[b]), hg: Math.floor(rnd() * (a < 6 ? 4 : 2)), ag: Math.floor(rnd() * 3), ev: 'e' + k, pin: pin(k) }); } return { rows, t }; };
const A = mk(() => [0.5, 0.3, 0.2]), B = mk(k => (k % 2 ? [0.05, 0.05, 0.9] : null));
const ra = C.build(A.rows, { nowMs: A.t }), rb = C.build(B.rows, { nowMs: B.t });
assert.ok(ra.trained >= 300, 'il combinatore si addestra davvero'); assert.deepStrictEqual(ra.preds, rb.preds, 'le quote non toccano i pareri'); assert.deepStrictEqual(ra.W, rb.W); assert.deepStrictEqual(C.pack(ra.S), C.pack(rb.S));
// ... e nel codice le quote entrano solo nell'esame
assert.ok(!/pin/.test(C.features.toString() + C.update.toString() + C.combine.toString() + C.predict.toString() + C.fitCombiner.toString()));
// 2) le richieste al database: «AS» davanti a day (Postgres lo pretende)
assert.ok(!/'YYYY-MM-DD'\)\s+day\b/.test(fs.readFileSync(S + 'iabet.js', 'utf8')));
(async () => {
  require.cache[require.resolve(S + 'highlightly')] = { exports: { ensureAll: async () => {} } };
  require.cache[require.resolve(S + 'calib')] = { exports: { ensureCalib: async () => {} } };
  const watch = [{ event_id: 'w1', home: 'Real Ávila CF', away: 'CF Talavera', league: 'X', commence_time: '2026-12-21T09:00:00Z', result_score: '1-0', result_src: 'hl' },
    { event_id: 'w2', home: 'Gela', away: 'Nissa', league: 'X', commence_time: '2026-12-21T09:30:00Z', result_score: null },
    { event_id: 'w3', home: 'Lucchese', away: 'Scandicci', league: 'X', commence_time: '2026-12-20T20:00:00Z', result_score: '2-0', result_src: 'hl' }];
  require.cache[require.resolve(S + 'sigstore')] = { exports: { watch: { all: async () => watch } } };
  const snapAt = Date.parse('2026-12-21T02:00:00Z'), snap = v => require('zlib').gzipSync(JSON.stringify({ v, at: snapAt, state: C.pack(C.newState()), W: null, preds: [], eval: {} })).toString('base64');
  const all = [{ day: '2026-12-21', league: 'X', home: 'Real Avila', away: 'Talavera', hg: 1, ag: 0, kickoff: '2026-12-21T09:00:00Z' }, { day: '2026-12-21', league: 'X', home: 'Gela Calcio', away: 'Nissa', hg: 2, ag: 0, kickoff: '2026-12-21T09:30:00Z' },
    { day: '2026-12-20', league: 'X', home: 'Lucchese 1905', away: 'Scandicci', hg: 2, ag: 0, kickoff: '2026-12-20T20:00:00Z' }, { day: '2026-12-21', league: 'X', home: 'Epsi', away: 'Zeta', hg: 0, ag: 1, kickoff: '2026-12-21T10:00:00Z' }];
  let v = 2, broken = false; const pool = { query: async q => { if (/calib_state/.test(q) && /SELECT/.test(q)) return { rows: [{ val: snap(v) }] }; if (/iab_results/.test(q)) { if (broken) throw new Error('syntax error at or near "day"'); return { rows: all }; } return { rows: [] }; } };
  const IB = require(S + 'iabet'), now = Date.parse('2026-12-21T12:00:00Z');
  // 3) una volta sola: w1 (non anche da Highlightly), Epsi (solo Highlightly); Gela la portera' Pinnacle; Lucchese era gia' imparata: niente ripasso ne' parere
  await IB.loadSnap(pool); assert.strictEqual(await IB.incremental(pool, { nowMs: now }), 2);
  const st = IB._state(), n = k => (st.S.teams.get(C.teamKey(k)) || { n: 0 }).n;
  assert.deepStrictEqual(['Real Ávila CF', 'Real Avila', 'Epsi', 'Gela', 'Lucchese'].map(n), [1, 1, 1, 0, 0]); assert.strictEqual(st.preds.get('w3').known, false); assert.strictEqual(IB.status().fontiFerme.length, 0);
  // 4) uno stato vecchio (senza Highlightly) si riaddestra subito
  v = 1; await IB.loadSnap(pool); assert.strictEqual(IB._state().at, 0);
  // 5) una fonte ferma si vede, e sparisce quando riparte
  v = 2; await IB.loadSnap(pool); broken = true; await IB.incremental(pool, { nowMs: now }); assert.deepStrictEqual(IB.status().fontiFerme, ['Highlightly']);
  broken = false; await IB.incremental(pool, { nowMs: now }); assert.deepStrictEqual(IB.status().fontiFerme, []);
  console.log('IA Bet fonti: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
