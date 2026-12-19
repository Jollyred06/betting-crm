// 🅢 SBOBet secondo giudice (15/12): si salva accanto a Pinnacle, solo misura
const assert = require('assert'), Module = require('module'), origLoad = Module._load;
Module._load = function (request) {
  if (request === 'dotenv') return { config() {} };
  if (request === 'pg') return { Pool: function () { return { query: async () => ({ rows: [] }) }; } };
  return origLoad.apply(this, arguments);
};
const it = require('../services/italia'), A = require('../services/aidb');
const NOW = Date.parse('2026-10-17T10:00:00Z');
const t = h => new Date(NOW + h * 3600000).toISOString(), upd = new Date(NOW - 5 * 60000).toISOString();
const bk = (key, h, d, a) => ({ key, outcomes: { HOME: h, DRAW: d, AWAY: a }, suspended: [], last_update: upd });
const rec = books => ({ event_id: 'e1', event: 'Casa - Ospite', league: 'Serie A', home_team: 'Casa', away_team: 'Ospite', commence_time: t(3), market: '1x2', scope: 'match', period: 'full_time', state: 'prematch', bookmakers: books });
const c = it.cfg({ ODSS_API_KEY: 'x' }), pin = bk('pinnacle', 2.10, 3.40, 3.90);
let s = it.findSignals([rec([pin, bk('sbobet', 2.08, 3.45, 3.85), bk('netwin', 2.00, 3.80, 3.60)])], c, NOW);
assert.strictEqual(s.length, 1); assert.deepStrictEqual(s[0].sbo, [2.08, 3.45, 3.85], 'quote SBOBet salvate');
s = it.findSignals([rec([pin, bk('netwin', 2.00, 3.80, 3.60)])], c, NOW);
assert.strictEqual(s[0].sbo, null, 'SBOBet assente: null, il segnale resta');
s = it.findSignals([rec([pin, bk('sbobet', 1.2, 9, 20), bk('netwin', 2.00, 3.80, 3.60)])], c, NOW);
assert.strictEqual(s[0].sbo, null, 'SBOBet incoerente (altro mercato): ignorato');
// vantaggio contro SBOBet senza margine
const e = A.sboEdge(3.8, 'draw', 2.08, 3.45, 3.85);
assert.ok(e > 2 && e < 15, String(e)); assert.strictEqual(A.sboEdge(3.8, 'draw', null, 3.45, 3.85), null);
// 19/12: perche' manca SBOBet (contatore nella scansione)
{
  const old = { ...bk('sbobet', 2.08, 3.45, 3.85), last_update: new Date(NOW - 60 * 60000).toISOString() }, ancient = { ...old, last_update: new Date(NOW - 300 * 60000).toISOString() };
  const r2 = (id, books) => ({ ...rec(books), event_id: id });
  it.findSignals([r2('a', [pin, bk('sbobet', 2.08, 3.45, 3.85), bk('netwin', 2.00, 3.80, 3.60)]), r2('b', [pin, bk('netwin', 2.00, 3.80, 3.60)]), r2('c', [pin, old, bk('netwin', 2.00, 3.80, 3.60)]),
    r2('d', [pin, ancient, bk('netwin', 2.00, 3.80, 3.60)]), r2('e', [pin, bk('sbobet', 1.2, 9, 20), bk('netwin', 2.00, 3.80, 3.60)])], c, NOW);
  const D = it.lastDiagOf().sbo;
  assert.deepStrictEqual([D.margineAlto, D.margineBasso, D.sottoUno, it.lastDiagOf().sboEsempi.length], [0, 1, 0, 1], 'margine: alto o basso, con esempio');
  assert.deepStrictEqual([D.ok, D.assente, D.vecchia, D.vecchia2h, D.margine + D.diversa, D.conSegnale, D.senzaSegnale], [1, 1, 2, 1, 1, 1, 4], JSON.stringify(D));
}
console.log('SBOBet secondo giudice: ok');
// 🕐 16/12: finestra dei feriali a 12 ore, notifica "presto" a 1 €
{
  const c2 = it.cfg({ ODSS_API_KEY: 'x' }); assert.strictEqual(c2.weekdayWindowHours, 12); assert.strictEqual(c2.weekendWindowHours, 12); assert.strictEqual(c2.windowHours, 6);   // 17/12 sera: 12 ore anche nel weekend
  const AL = require('../services/alerts'), now = Date.parse('2026-12-16T09:00:00Z');
  const base = { pick: '1', home: 'A', away: 'B', book: 'Snai', odd: 2.1, min_odd: 2.0, created_at: new Date(now).toISOString() };
  const far = AL.messageOf({ ...base, commence_time: new Date(now + 9 * 3600e3).toISOString() }, { nowMs: now });
  assert.ok(/1 € \(🕐 presto/.test(far.message), far.message);
  const near = AL.messageOf({ ...base, commence_time: new Date(now + 4 * 3600e3).toISOString() }, { nowMs: now });
  assert.ok(/puntata è sulla scheda/.test(near.message), near.message);
  console.log('feriali a 12 ore, presto a 1 €: ok');
}
