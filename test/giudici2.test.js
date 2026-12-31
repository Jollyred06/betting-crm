// 26/12: Singbet e Betfair anche su 🎯 e 👑, senza togliere richieste alle ⭐; pareri dei giudici sulla scheda della 👑
const assert = require('assert'), P = require('../services/oddspapi'), I = require('../services/italia');
const D = s => Date.parse(s + 'T10:00:00Z');
assert.strictEqual(P.spare(12, D('2026-12-26')), true); assert.strictEqual(P.spare(206, D('2026-12-26')), false); assert.strictEqual(P.spare(205, D('2026-12-26')), true); assert.strictEqual(P.spare(110, D('2027-01-01')), false); assert.strictEqual(P.spare(100, D('2027-01-01')), true);
(async () => {
  const now = D('2026-12-26'), t = h => new Date(now + h * 3600000), row = (id, canon, home) => ({ event_id: id, selection: 'home', home, away: 'Nissa', commence_time: t(4), odd: 1.6, canon });
  let used = 0, asked = [], par = null; const rows = [row('s', true, 'Ragusa'), row('g', false, 'Lucchese'), row('c', false, 'Prato')];
  const pool = { query: async (q, a) => { if (/FROM scalata_picks/.test(q)) return { rows: [{ event_id: 'c', selection: 'home' }] }; if (/FROM ai_db\s+WHERE \(canon OR sicura/.test(q)) { par = a; assert.ok(/ORDER BY canon DESC/.test(q)); return { rows }; } if (/AS n FROM papi_requests/.test(q)) return { rows: [{ n: used }] }; if (/UPDATE ai_db/.test(q)) asked.push(a[0]); return { rows: [] }; } };
  const http = { get: async u => /fixtures/.test(u) ? { status: 200, data: rows.map(r => ({ fixtureId: 'f' + r.event_id, participant1Name: r.home, participant2Name: r.away, startTime: r.commence_time.toISOString() })) } : { status: 200, data: {} } };
  const go = () => P.check(pool, { env: { ODDSPAPI_KEY: 'k' }, nowMs: now, http, sameTeam: I.sameTeam });
  await go(); assert.deepStrictEqual(asked, ['s', 'g', 'c'], '⭐ prima, poi 🎯 e 👑'); assert.deepStrictEqual(par[3], ['c|home']);
  asked = []; used = 225; await go(); assert.deepStrictEqual(asked, ['s'], 'poche richieste: solo le ⭐');
  const J = I.judgesOf({ home: 'A', away: 'B', selection: 'home', sbo_h: 1.6, sbo_d: 4, sbo_a: 6 }, { pin_h: 1.5, pin_d: 4, pin_a: 7 }); assert.strictEqual(J.pin.pick, '1'); assert.strictEqual(J.sbo.pick, '1');
  console.log('giudici 🎯 👑: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
