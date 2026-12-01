const assert = require('assert');
const B = require('../services/basket');
// prezzo giusto a 2 esiti: senza margine resta uguale, con margine somma 1
{ const f = B.fair2(2, 2); assert.ok(Math.abs(f[0] - 0.5) < 1e-9); const g = B.fair2(1.8, 2.05); assert.ok(Math.abs(g[0] + g[1] - 1) < 1e-9 && g[0] > g[1]); }
const rec = [
  { event_id: 'e1', league: 'NBA', home_team: 'Boston Celtics', away_team: 'Los Angeles Lakers', commence_time: '2026-12-03T01:00:00Z', market: 'moneyline',
    bookmakers: [{ key: 'pinnacle', outcomes: { HOME: 1.80, AWAY: 2.10 } }, { key: 'snai', outcomes: { HOME: 1.95, AWAY: 1.95 } }, { key: 'eurobet', outcomes: { HOME: 1.90, AWAY: 2.00 } }, { key: 'netwin', outcomes: { HOME: 2.5, AWAY: 2.5 } }] },
  { event_id: 'e2', league: 'Euroleague', home_team: 'Real Madrid', away_team: 'Olympiacos', commence_time: '2026-12-03T19:00:00Z', market: 'moneyline',
    bookmakers: [{ key: 'goldbet', outcomes: { HOME: 2.5, AWAY: 1.6 } }] }];
const s = B.analyze(rec);
assert.strictEqual(s.length, 1, 'solo la casa di Boston: ' + JSON.stringify(s));
assert.strictEqual(s[0].book, 'snai'); assert.strictEqual(s[0].odd, 1.95); assert.ok(s[0].fav && s[0].star, 'favorita, vantaggio dal 5%, quota 1,60-3');
assert.ok(!s.some(x => x.book === 'netwin'), 'solo i suoi 4 siti');
// risultato da The Odds API
const games = [{ completed: true, commence_time: '2026-12-03T01:10:00Z', home_team: 'Boston Celtics', away_team: 'Los Angeles Lakers', scores: [{ name: 'Boston Celtics', score: '112' }, { name: 'Los Angeles Lakers', score: '104' }] }];
assert.deepStrictEqual(B.resultOf(s[0], games), { result: 'won', score: '112-104' });
assert.deepStrictEqual(B.resultOf({ ...s[0], side: 'away' }, games).result, 'lost');
assert.strictEqual(B.resultOf({ ...s[0], home: 'Chicago Bulls' }, games), null);
// riassunto
const now = Date.now(), rows = [{ ...s[0], result: 'won', fair_prob: s[0].fair_prob, last_fair_prob: 0.56, created_at: new Date(now - 7200000).toISOString(), last_seen: new Date(now).toISOString() },
  { ...s[0], event_id: 'x', star: false, result: 'lost', created_at: new Date(now).toISOString(), last_seen: new Date(now).toISOString() }];
const R = B.summarize(rows);
assert.deepStrictEqual([R.all.n, R.all.settled, R.all.won, R.star.n, R.all.measured], [2, 2, 1, 1, 1]);
assert.ok(Math.abs(R.all.pnl - (0.95 - 1)) < 1e-9); assert.ok(Math.abs(R.all.clvPct - (1.95 * 0.56 - 1) * 100) < 0.01);
// la lettura non parte nel weekend, prima delle 17 o senza chiave
(async () => {
  const pool = { query: async () => ({ rows: [{ n: 0, last: null }] }) };
  assert.ok(/chiave/.test((await B.maybeScan(pool, {}, { env: {} })).basket));
  assert.ok(/weekend/.test((await B.maybeScan(pool, {}, { env: { ODSS_BASKET_KEY: 'x' }, nowMs: Date.UTC(2026, 11, 5, 19) })).basket));
  assert.ok(/17/.test((await B.maybeScan(pool, {}, { env: { ODSS_BASKET_KEY: 'x' }, nowMs: Date.UTC(2026, 11, 2, 10) })).basket));
  // fasce delle 17 e delle 23 (mercoledi' 2/12, ora italiana = UTC+1)
  let last = null; const pool2 = { query: async q => (/MAX\(at\)/.test(q) ? { rows: [{ last }] } : { rows: [] }) };
  const I = require('../services/italia'); const orig = I.fetchOdds; I.fetchOdds = async () => { last = new Date(clock).toISOString(); return []; };
  let clock = Date.UTC(2026, 11, 2, 16, 5);   // 17:05
  assert.ok(/letto/.test((await B.maybeScan(pool2, {}, { env: { ODSS_BASKET_KEY: 'x' }, nowMs: clock })).basket));
  clock = Date.UTC(2026, 11, 2, 18, 30);       // 19:30: la fascia delle 17 e' gia' fatta
  assert.ok(/17 già fatta/.test((await B.maybeScan(pool2, {}, { env: { ODSS_BASKET_KEY: 'x' }, nowMs: clock })).basket));
  clock = Date.UTC(2026, 11, 2, 21, 2);        // 22:02: tocca alla lettura delle 22
  assert.ok(/letto/.test((await B.maybeScan(pool2, {}, { env: { ODSS_BASKET_KEY: 'x' }, nowMs: clock })).basket));
  clock = Date.UTC(2026, 11, 2, 21, 40);       // 22:40: gia' fatta
  assert.ok(/22 già fatta/.test((await B.maybeScan(pool2, {}, { env: { ODSS_BASKET_KEY: 'x' }, nowMs: clock })).basket));
  I.fetchOdds = orig;
  console.log('basket sulla carta: ok');
})().catch(e => { console.error(e); process.exit(1); });
