const assert = require('assert');
const S = require('../services/sonda');
const rec = [
  { event_id: 'a', league: 'NBA', market: 'moneyline', commence_time: '2026-12-02T01:00:00Z', bookmakers: [{ key: 'pinnacle' }, { key: 'snai' }] },
  { event_id: 'a', league: 'NBA', market: 'totals', commence_time: '2026-12-02T01:00:00Z', bookmakers: [{ key: 'pinnacle' }] },
  { event_id: 'b', league: 'Eurolega', market: 'moneyline', commence_time: '2026-12-02T19:00:00Z', bookmakers: [{ key: '888sport_it' }] }];
const r = S.summarize(rec);
assert.deepStrictEqual([r.records, r.events, r.withPinnacle, r.withPinnacleAndMine], [3, 2, 1, 1]);
assert.strictEqual(r.leagues[0][0], 'NBA'); assert.ok(r.bookmakers.some(([b]) => b === '888sport'));
// la sonda non legge mai piu' di 3 volte e, con un risultato salvato, non legge piu'
(async () => {
  let calls = 0; const state = {};
  const pool = { query: async () => ({ rows: [] }) };
  const C = require('../services/calib'); C.ensureCalib = async () => {}; C.loadState = async (p, k) => state[k] || null; C.saveState = async (p, k, v) => { state[k] = JSON.parse(JSON.stringify(v)); };
  const http = { get: async () => { calls++; const e = new Error('404'); e.response = { status: 404 }; throw e; } };
  const a = await S.probeBasket(pool, { http, env: { ODSS_API_KEY: 'x' } });
  assert.ok(a.calls <= S.MAX_CALLS && calls <= S.MAX_CALLS, 'massimo 3 letture: ' + calls);
  const b = await S.probeBasket(pool, { http, env: { ODSS_API_KEY: 'x' } });
  assert.strictEqual(calls, a.calls, 'la seconda volta non legge'); assert.ok(/chiusa/.test(b.note));
  // seconda sonda: una sola lettura, con il mercato moneyline
  let params = null; const http2 = { get: async (u, o) => { calls++; params = o.params; return { data: { odds: rec }, headers: {} }; } };
  const before = calls; const x = await S.probeBasket2(pool, { http: http2, env: { ODSS_API_KEY: 'x' } });
  assert.strictEqual(params.market, 'moneyline'); assert.strictEqual(x.result.events, 2);
  await S.probeBasket2(pool, { http: http2, env: { ODSS_API_KEY: 'x' } }); assert.strictEqual(calls - before, 1, 'una sola lettura');
  console.log('sonda basket: ok');
})().catch(e => { console.error(e); process.exit(1); });
