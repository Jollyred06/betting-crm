'use strict';
// 🎯 13/12 sera: gruppo Sicure (favorita di Pinnacle, quota 1,40-1,80, vantaggio dal 3%; 2% della cassa, notifica con suono)
const assert = require('assert');
const I = require('../services/italia');
const AL = require('../services/alerts');
const BC = require('../services/bookcash');
const base = { strategy: 'I', league: 'Serie D', home: 'Casa', away: 'Fuori', pick: '1', selection: 'home', pin_h: 1.62, pin_d: 3.9, pin_a: 5.6, fair_prob: 0.6, odd: 1.75, min_odd: 1.72,
  commence_time: '2026-12-14T14:00:00Z', created_at: '2026-12-14T13:00:00Z', play: { book: 'Snai', odd: 1.75 } };
assert.strictEqual(I.isSicura(base), true, 'favorita a 1,75 con il 5% di valore');
assert.strictEqual(I.isSicura({ ...base, selection: 'away', pick: '2' }), false, 'la sfavorita no');
assert.strictEqual(I.isSicura({ ...base, selection: 'draw' }), false, 'mai il pareggio');
assert.strictEqual(I.isSicura({ ...base, play: { book: 'Snai', odd: 1.68 } }), false, 'vantaggio sotto il 3% sulla quota da giocare: no');
assert.strictEqual(I.isSicura({ ...base, play: { book: 'Snai', odd: 1.85 }, fair_prob: 0.58 }), false, 'da 1,80 in su: no');
assert.strictEqual(I.isSicura({ ...base, play: { book: 'Snai', odd: 1.38 }, fair_prob: 0.76 }), false, 'sotto 1,40: no');
assert.strictEqual(I.isSicura({ ...base, play: { book: 'Snai', odd: 1.45 }, fair_prob: 0.72 }), true, '1,45 con valore: si');
const now = Date.parse('2026-12-14T10:00:00Z'), today = '2026-12-14T09:30:00Z';
const b1 = I.sicBudget([{ sicura: true, at: today, result: 'won', pnlEur: 0.75 }], I.sicCfg({}), now);
assert.strictEqual(b1.stopped, false, 'nessun tetto al giorno'); assert.strictEqual(b1.playedToday, 1); assert.strictEqual(b1.won, 1);
assert.strictEqual(I.sicBudget([{ sicura: true, at: today }, { sicura: true, at: today }], I.sicCfg({ SIC_PER_DAY: '2' }), now).stopped, true, 'tetto da Render se serve');
assert.strictEqual(I.sicBudget([], I.sicCfg({ SIC_ENABLED: 'false' }), now).stopped, true, 'si spengono da Render');
const one = AL.messageOf({ ...base, sicPick: true });
assert.ok(/🎯 Sicura/.test(one.title) && /puntata è sulla scheda/.test(one.message), one.title + ' / ' + one.message);
const many = AL.batchMessageOf([base, { ...base, home: 'A', away: 'B' }], { sic: true });
assert.ok(/🎯 Sicure: 2 partite/.test(many.title), many.title);
// 2% della cassa, freno all'1% quando la cassa e' scesa del 20% sotto il massimo (versamenti e prelievi non contano)
assert.deepStrictEqual(BC.peakOf(135, 3, 3), { cash: 135, dropPct: 0, brake: false, pct: 2 });
assert.strictEqual(BC.peakOf(110, -22, 3).brake, false, '18,5% sotto: ancora 2%');
assert.strictEqual(BC.peakOf(100, -32, 3).pct, 1, '26% sotto: freno, 1%');
assert.strictEqual(BC.peakOf(235, 3, 3).brake, false, 'un versamento di 100 € non cambia niente');
(async () => {
  const sent = [];
  const pool = { query: async (sql) => /INSERT INTO alerts_sent/.test(sql) ? { rowCount: 1, rows: [] } : { rowCount: 0, rows: [] } };
  const http = { post: async (url, body) => { sent.push(body); return {}; } };
  const r = { ...base, id: 5, event_id: 'e5', commence_time: new Date(Date.now() + 5 * 3600000).toISOString() };
  const n = await AL.fromItalia(pool, { best: [], svagoList: [], sicList: [5], recent: [r] }, { env: { NTFY_TOPIC: 'x' }, http, subs: 0 });
  assert.strictEqual(n, 1); assert.ok(/Sicura/.test(sent[0].title)); assert.strictEqual(sent[0].priority, 4, 'con il suono, come le ⭐');
  console.log('sicura ok');
})().catch(e => { console.error(e); process.exit(1); });
// 14/12: letture feriali ogni 3 ore (9-12-15-18) e una seconda prova se Pinnacle arriva vecchio su piu' di meta' delle partite
assert.deepStrictEqual(I.cfg({}).scanHoursPlus, [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
assert.strictEqual(I.needsRetry({ partite: 65, pinnacleVecchia: 46 }), true, 'il caso delle 15:01 del 14/12');
assert.strictEqual(I.needsRetry({ partite: 53, pinnacleVecchia: 3 }), false);
assert.strictEqual(I.needsRetry({ partite: 6, pinnacleVecchia: 6 }), false, 'poche partite: niente seconda prova');
{ const now = Date.parse('2026-12-14T14:21:00Z');
  assert.strictEqual(I.retryDue({ at: now - 60000 }, now), true); assert.strictEqual(I.retryDue({ at: now + 60000 }, now), false, 'non prima dei 20 minuti');
  assert.strictEqual(I.retryDue({ at: now - 45 * 60000 }, now), false, 'scaduta'); assert.strictEqual(I.retryDue({ at: 0 }, now), false, 'gia\' fatta'); }
