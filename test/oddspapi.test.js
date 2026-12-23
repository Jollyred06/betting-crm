// 🧭 21/12: quarto giudice in prova (OddsPapi) — funzioni pure e giro completo con server finto
const assert = require('assert');
const P = require('../services/oddspapi'), I = require('../services/italia');
// vantaggio contro quote senza margine
assert.strictEqual(P.edgeVs(2.2, 'home', [2.0, 3.6, 4.0]), Math.round((2.2 * ((1 / 2) / (1 / 2 + 1 / 3.6 + 1 / 4)) - 1) * 1000) / 10);
assert.strictEqual(P.edgeVs(2.2, 'home', null), null);
assert.strictEqual(P.edgeVs(2.2, 'home', [2.0, 0, 4.0]), null);
// quote 1X2 dalla risposta (chiave con suffisso, giocatore «0»)
const mk = (h, d, a) => ({ markets: { 101: { outcomes: { 101: { players: { 0: { price: h, active: true } } }, 102: { players: { 0: { price: d } } }, 103: { players: { 0: { price: a } } } } } } });
const data = { bookmakerOdds: { singbet: mk(1.9, 3.5, 4.2), 'betfair-ex': mk(1.95, 3.6, 4.4) } };
assert.deepStrictEqual(P.quotesOf(data, 'singbet'), [1.9, 3.5, 4.2]);
assert.deepStrictEqual(P.quotesOf(data, 'betfair-ex'), [1.95, 3.6, 4.4]);
assert.strictEqual(P.quotesOf({ bookmakerOdds: {} }, 'singbet'), null);
// 23/12: il motivo quando le quote non si leggono; sospeso e mercato chiuso = niente quota (sarebbe vecchia)
const why = b => P.readBook({ bookmakerOdds: { singbet: b } }, 'singbet').why, okM = mk(1.9, 3.5, 4.2).markets[101];
assert.strictEqual(P.readBook({}, 'singbet').why, 'non presente'); assert.strictEqual(why({ markets: {} }), 'nessun mercato');
assert.strictEqual(why({ markets: { 1010: {} } }), 'senza 1X2'); assert.strictEqual(why({ suspended: true, markets: { 101: okM } }), 'sospeso');
assert.strictEqual(why({ markets: { 101: { ...okM, marketActive: false } } }), '1X2 chiuso'); assert.strictEqual(why({ suspended: false, markets: { 101: { ...okM, marketActive: true } } }), 'ok');
assert.strictEqual(why(mk(1, 3.5, 4.2)), 'quote 1X2 non attive');
// partita: stessi nomi e inizio entro 3 ore, una sola
const list = [{ id: 'a', p1: 'Real Avila', p2: 'Talavera', t: Date.parse('2026-12-22T15:00:00Z') }, { id: 'b', p1: 'Real Avila', p2: 'Talavera', t: Date.parse('2026-12-29T15:00:00Z') }];
assert.strictEqual(P.findFixture(list, { home: 'Real Ávila CF', away: 'CF Talavera', commence_time: '2026-12-22T15:00:00Z' }, I.sameTeam).id, 'a');
assert.strictEqual(P.findFixture(list, { home: 'Gela', away: 'Nissa', commence_time: '2026-12-22T15:00:00Z' }, I.sameTeam), null);
// giro completo: 1 lista + 1 quota per la ⭐ trovata, nessuna chiamata per quella non trovata; il tetto del mese ferma tutto
(async () => {
  const now = Date.parse('2026-12-22T09:00:00Z'), updates = [], reqs = [];
  const stars = [{ event_id: 'e1', selection: 'home', home: 'Real Avila', away: 'Talavera', commence_time: new Date('2026-12-22T15:00:00Z'), odd: 2.1 },
    { event_id: 'e2', selection: 'away', home: 'Gela', away: 'Nissa', commence_time: new Date('2026-12-22T16:00:00Z'), odd: 2.5 }];
  let usedN = 0;
  const pool = { query: async (sql, p) => {
    if (/FROM ai_db\s+WHERE canon AND papi_at IS NULL/.test(sql)) return { rows: stars };
    if (/COUNT\(\*\)::int AS n FROM papi_requests/.test(sql)) return { rows: [{ n: usedN }] };
    if (/INSERT INTO papi_requests/.test(sql)) { reqs.push(p[0]); return { rows: [] }; }
    if (/UPDATE ai_db/.test(sql)) { updates.push(p); return { rows: [] }; }
    return { rows: [] }; } };
  const calls = [];
  const http = { get: async url => { calls.push(url.split('?')[0].split('/').pop());
    if (/\/fixtures\?/.test(url)) return { status: 200, data: [{ fixtureId: 'fx1', participant1Name: 'Real Avila', participant2Name: 'Talavera', startTime: '2026-12-22T15:00:00Z' }] };
    return { status: 200, data }; } };
  const r = await P.check(pool, { env: { ODDSPAPI_KEY: 'k' }, nowMs: now, http, sameTeam: I.sameTeam });
  assert.deepStrictEqual(calls, ['fixtures', 'odds'], 'una lista e una quota');
  const u1 = updates.find(x => x[0] === 'e1'), u2 = updates.find(x => x[0] === 'e2');
  assert.ok(u1 && u1[2] != null && u1[3] != null, 'Singbet e Betfair salvati per la ⭐ trovata');
  assert.ok(u2 && /non trovata/.test(sql2note(u2)), 'la ⭐ non trovata e\' segnata senza spendere richieste');
  // lista vuota: niente segnato
  { const P2 = require('../services/oddspapi'); updates.length = 0; usedN = 0;
    const httpE = { get: async () => ({ status: 200, data: [] }) };
    delete require.cache[require.resolve('../services/oddspapi')]; const P3 = require('../services/oddspapi');
    const rE = await P3.check(pool, { env: { ODDSPAPI_KEY: 'k' }, nowMs: now, http: httpE, sameTeam: I.sameTeam });
    assert.ok(/vuota/.test(rE.quartoGiudice), rE.quartoGiudice); assert.strictEqual(updates.length, 0, 'con la lista vuota non si segna niente'); }
  // tetto del mese raggiunto: nessuna chiamata
  usedN = P.MONTH_CAP; calls.length = 0;
  const r2 = await P.check(pool, { env: { ODDSPAPI_KEY: 'k' }, nowMs: now, http, sameTeam: I.sameTeam });
  assert.strictEqual(calls.length, 0); assert.ok(/finite/.test(r2.quartoGiudice));
  // senza chiave: niente
  assert.ok(/non impostata/.test((await P.check(pool, { env: {}, nowMs: now, http })).quartoGiudice));
  // 🧪 23/12 prova della chiave senza ⭐: due richieste, una volta sola; se fallisce aspetta 6 ore e si ferma a 3
  { const st = {}, log = []; let bad = null, c = 0;
    const pp = { query: async (sql, p) => {
      if (/FROM calib_state WHERE key = ANY/.test(sql)) return { rows: p[0].filter(k => st[k]).map(k => ({ key: k, val: st[k] })) };
      if (/FROM calib_state/.test(sql)) return { rows: st[p[0]] ? [{ val: st[p[0]] }] : [] };
      if (/INSERT INTO calib_state/.test(sql)) { st[p[0]] = p[1]; return { rows: [] }; }
      if (/COUNT\(\*\)::int AS n FROM papi_requests/.test(sql)) return { rows: [{ n: 0 }] };
      if (/INSERT INTO papi_requests/.test(sql)) { log.push(p); return { rows: [] }; }
      if (/FROM goal_watch/.test(sql)) return { rows: [{ event_id: 'e1', home: 'Real Avila', away: 'Talavera', commence_time: '2026-12-22T15:00:00Z' }, { event_id: 'e2', home: 'Gela', away: 'Nissa', commence_time: '2026-12-22T16:00:00Z' }] };
      return { rows: [] }; } };
    const h2 = { get: async u => { c++; if (bad) { const e = new Error('Request failed with status code ' + bad); e.response = { status: bad }; throw e; } return http.get(u); } };
    const go = t => P.check(pp, { env: { ODDSPAPI_KEY: 'segreta' }, nowMs: t, http: h2, sameTeam: I.sameTeam });
    bad = 401; assert.ok(/non riuscita \(401\)/.test((await go(now)).quartoGiudice)); assert.strictEqual(c, 1);
    await go(now + 3600000); assert.strictEqual(c, 1, 'aspetta 6 ore');
    bad = null; assert.ok(/chiave: riuscita/.test((await go(now + 6 * 3600000 + 1)).quartoGiudice));
    const v = JSON.parse(st.papi_prova); assert.ok(v.ok && v.sing && v.bf && v.n === 2, JSON.stringify(v)); assert.strictEqual(v.partite, 1);
    // poi, una volta sola, la prova di Singbet (qui una partita nostra trovata = una richiesta)
    const cS = c; await go(now + 1000); const vs = JSON.parse(st.papi_prova_sing); assert.strictEqual(vs.list.length, 1); assert.strictEqual(vs.list[0].sing, 'ok'); assert.ok(c - cS <= 2);
    const c0 = c; await go(now + 48 * 3600000); assert.strictEqual(c, c0, 'riuscita: non si ripete');
    assert.ok(!JSON.stringify([st, log]).includes('segreta'), 'la chiave non si salva mai');
    st.papi_prova = JSON.stringify({ at: new Date(now).toISOString(), n: 3, ok: false }); await go(now + 48 * 3600000); assert.strictEqual(c, c0, 'dopo 3 volte si ferma'); }
  console.log('oddspapi ok', r.quartoGiudice);
})().catch(e => { console.error(e); process.exit(1); });
function sql2note(u) { return u.length === 2 ? 'partita non trovata' : String(u[4] || ''); }
