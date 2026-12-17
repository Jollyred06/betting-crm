'use strict';
// 📉 13/12: "Pinnacle in calo" (punti di probabilita' guadagnati dalla nostra scelta nelle 6 ore prima del segnale)
const assert = require('assert');
const A = require('../services/aidb');
const I = require('../services/italia');
const at = h => new Date(Date.UTC(2026, 11, 13, 8) + h * 3600000).toISOString();
// casa da 2,20 a 2,00 in due ore: la probabilita' di casa sale di qualche punto
const hist = new Map([['ev1', [{ at: at(0), pin_h: 2.2, pin_d: 3.4, pin_a: 3.4 }, { at: at(1), pin_h: 2.1, pin_d: 3.4, pin_a: 3.6 }, { at: at(2), pin_h: 2.0, pin_d: 3.5, pin_a: 3.9 }]]]);
const v = I.quickRise({ event_id: 'ev1', selection: 'home', created_at: at(2) }, hist);
assert.ok(v > 3 && v < 6, 'sale di 3-6 punti: ' + v);
assert.ok(I.quickRise({ event_id: 'ev1', selection: 'away', created_at: at(2) }, hist) <= 0, 'la trasferta scende');
assert.strictEqual(I.quickRise({ event_id: 'ev2', selection: 'home', created_at: at(2) }, hist), null, 'senza storia: niente');
(async () => {
  const ups = [];
  const pool = { query: async (sql, args) => {
    if (/FROM ai_db a JOIN LATERAL/.test(sql)) return { rows: [{ id: 7, event_id: 'ev1', selection: 'home', created_at: at(2) }, { id: 8, event_id: 'ev9', selection: 'home', created_at: at(2) }] };
    if (/FROM pin_history/.test(sql)) return { rows: hist.get('ev1').map(r => ({ event_id: 'ev1', ...r })) };
    // 17/12: un solo UPDATE per tutte le righe (unnest di id e valori)
    if (/UPDATE ai_db a SET pin_rise/.test(sql)) { args[0].forEach((id, i) => ups.push([id, args[1][i]])); assert.ok(/pin_rise_done = TRUE/.test(sql)); return { rows: [] }; }
    return { rows: [] };
  } };
  const n = await A.fillPinRise(pool, { nowMs: Date.parse(at(5)) });
  assert.strictEqual(n, 2);
  assert.ok(ups.find(u => u[0] === 7)[1] > 3, 'scritto il calo');
  assert.strictEqual(ups.find(u => u[0] === 8)[1], null, 'senza storia: null, ma segnato come fatto');
  // gruppi di In osservazione
  const rows = [{ event_id: 'a', selection: 'home', is_fav: true, is_draw: false, edge_pct: 6, odd: 2, pin_rise: 2, result: 'won', clv_pct: 5, hours_before: 4, commence_time: at(3), seen_at: at(0), source: 'live' },
    { event_id: 'b', selection: 'home', is_fav: true, is_draw: false, edge_pct: 6, odd: 2, pin_rise: 0.2, result: 'lost', clv_pct: -1, hours_before: 4, commence_time: at(3), seen_at: at(0), source: 'live' }];
  const S = A.summarize(rows), g = l => S.profile.find(x => x.label === l);
  assert.strictEqual(g('📉 Pinnacle in calo').n, 1); assert.strictEqual(g('📉 Pinnacle fermo o contro').n, 1); assert.strictEqual(g('📉 ⭐ con Pinnacle in calo').n, 1);
  console.log('pinrise ok');
})().catch(e => { console.error(e); process.exit(1); });
