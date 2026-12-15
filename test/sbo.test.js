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
console.log('SBOBet secondo giudice: ok');
