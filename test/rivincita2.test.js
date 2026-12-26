// 26/12: la rivincita (stesso codice, giorni dopo) e' una partita nuova; la doppia chance superata sparisce
const assert = require('assert'), M = require('../services/samematch'), I = require('../services/italia'), D = require('../services/doppia');
const now = Date.parse('2026-12-24T09:00:00Z'), k = (event_id, commence_time) => ({ event_id, commence_time }), ids = (r, kn) => M.mapRematches(r, kn, now).map(x => x.event_id);
assert.deepStrictEqual(ids([k('a', '2026-12-24T19:00:00Z')], []), ['a']);
assert.deepStrictEqual(ids([k('a', '2026-12-24T19:00:00Z')], [k('a', '2026-11-24T19:00:00Z')]), ['a~20261224'], 'rivincita');
assert.deepStrictEqual(ids([k('a', '2026-12-24T21:00:00Z')], [k('a', '2026-11-24T19:00:00Z'), k('a~20261224', '2026-12-24T19:00:00Z')]), ['a~20261224'], 'stesso codice a ogni lettura');
assert.deepStrictEqual(ids([k('a', '2026-12-24T19:00:00Z')], [k('a', '2026-12-23T19:00:00Z')]), ['a'], 'rinviata di un giorno: la stessa');
assert.deepStrictEqual(ids([k('a', '2026-12-31T19:00:00Z')], [k('a', '2026-12-24T19:00:00Z')]), ['a'], 'spostata prima di cominciare: la stessa');
assert.strictEqual(M.feedId('a~20261224'), 'a'); assert.strictEqual(M.feedId('manuale:x-2026-12-09'), 'manuale:x-2026-12-09');
(async () => {
  let asked = null; const pool = { query: async q => ({ rows: /split_part/.test(q) ? [k('a', '2026-11-24T19:00:00Z')] : [] }) }, soon = new Date(Date.now() + 3600000).toISOString();
  const http = { get: async (u, o) => { asked = o.params; return { data: { odds: [k('a', soon)] }, headers: {} }; } };
  const r = await I.fetchOdds(pool, { key: 'k' }, { event_id: 'a~20261224,b,a' }, 'close', http);
  assert.strictEqual(asked.event_id, 'a,b', 'alla fonte il codice originale'); assert.strictEqual(r[0].event_id, 'a~' + soon.slice(0, 10).replace(/-/g, ''));
  assert.strictEqual((await I.fetchOdds(pool, { key: 'k' }, { sport: 'basket' }, 'x', http))[0].event_id, 'a', 'solo calcio');
  // 🛡️: confermata all'ultima lettura si', superata no
  const row = (id, min) => ({ id, event_id: 'e' + id, dc: '1X', est: 1.4, prob: 0.75, edge: 5, commence_time: new Date(now + 5 * 3600000), updated_at: new Date(now - min * 60000), book: 'snai' });
  const st = at => ({ query: async (q, a) => ({ rows: /calib_state/.test(q) && at ? [{ key: 'dc_last', val: JSON.stringify({ at }) }] : [] }) });
  const go = async at => (await D.forItalia(st(at), { nowMs: now, perDay: 5, pre: Promise.resolve([row(1, 20), row(2, 80)]) })).list.map(x => x.id);
  assert.deepStrictEqual(await go(now - 20 * 60000), [1]); assert.deepStrictEqual(await go(null), [1, 2]);
  console.log('rivincite e doppie superate: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
