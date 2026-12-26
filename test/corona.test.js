// 👑 26/12: la piu' sicura di oggi anche nei campionati minori (margine di Pinnacle fino al 12%, come ⭐ e 🎯) e con la notifica
const assert = require('assert'), P = require('path').join(__dirname, '..', 'services') + '/';
const S = require(P + 'scalata'), M = require(P + 'migliori'), now = Date.parse('2026-12-20T08:00:00Z');
const o = (a, b, c) => [{ name: 'HOME', price: a }, { name: 'DRAW', price: b }, { name: 'AWAY', price: c }];
const I = require(P + 'italia'); const mk = (k, pin, mine) => { const g = { event_id: k, league: 'Tercera Division', home_team: 'Mosconia', away_team: 'Siero', commence_time: '2026-12-20T16:00:00Z', bookmakers: [{ key: 'pinnacle', outcomes: o(...pin) }, { key: 'snai', outcomes: o(...mine) }] };
  if (!I.trio(g.bookmakers[0].outcomes)) for (const b of g.bookmakers) b.outcomes = { HOME: b.key === 'pinnacle' ? pin[0] : mine[0], DRAW: b.key === 'pinnacle' ? pin[1] : mine[1], AWAY: b.key === 'pinnacle' ? pin[2] : mine[2] }; return g; };
const mg = p => (1 / p[0] + 1 / p[1] + 1 / p[2] - 1) * 100, medio = [1.46, 3.95, 6.3], alto = [1.4, 3.7, 5.4];
assert.ok(mg(medio) > 8 && mg(medio) < 12 && mg(alto) > 12);
const cand = p => S.pickScalata(M.pickMigliori([mk('a', p, [1.62, 3.7, 5])], ['snai'], now, new Map(), { minProb: 0.25, maxMargin: S.MAX_PIN_MARGIN }), 8);
assert.strictEqual(cand(medio).length, 1); assert.strictEqual(cand(alto).length, 0);
assert.strictEqual(M.pickMigliori([mk('a', medio, [1.62, 3.7, 5])], ['snai'], now, new Map(), { minProb: 0.25 }).length, 0, 'le vecchie Migliori non cambiano');
const row = { id: 9, day: '2026-12-20', event_id: 'a', selection: 'home', home: 'Mosconia', away: 'Siero', commence_time: '2026-12-20T16:00:00Z', prob: '0.656', book: 'snai', odd: '1.62', played_odd: null, result: null };
const won = (id, d) => ({ ...row, id, event_id: 'x' + id, commence_time: `2026-12-${d}T16:00:00Z`, day: `2026-12-${d}`, played_odd: 1.5, result: 'won' });
(async () => {
  let rows = [won(1, 17), won(2, 18), row], sent = []; const pool = { query: async q => ({ rows: /FROM scalata_picks/.test(q) ? rows : [] }) }, push = async m => sent.push(m);
  assert.strictEqual(await S.notifyPick(pool, { nowMs: now, push }), true);
  assert.ok(/^👑 .*Mosconia – Siero$/.test(sent[0].title)); assert.strictEqual(sent[0].message, '1 · vince Mosconia su Snai a 1,62 (minimo 1,58)\n💶 8 € · inizia alle 17:00');
  rows = [{ ...row, played_odd: 1.6 }]; assert.strictEqual(await S.notifyPick(pool, { nowMs: now, push }), false); assert.strictEqual(sent.length, 1);
  console.log('corona: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
