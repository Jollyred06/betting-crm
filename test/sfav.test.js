'use strict';
// 🐺 13/12: gruppo Sfavorite (sfavorita di Pinnacle, quota 2,50-5, vantaggio dal 5%, trovata 2 ore prima; 1 €, massimo 2 al giorno, muta)
const assert = require('assert');
const I = require('../services/italia');
const AL = require('../services/alerts');
const base = { strategy: 'I', league: 'Serie D', home: 'Casa', away: 'Fuori', pick: '2', selection: 'away', pin_h: 1.8, pin_d: 3.6, pin_a: 4.4, fair_prob: 0.22, odd: 4.9, min_odd: 4.77,
  commence_time: '2026-12-14T14:00:00Z', created_at: '2026-12-14T09:00:00Z', play: { book: 'Snai', odd: 4.9 } };
assert.strictEqual(I.isSfav(base), true, 'sfavorita con valore');
assert.strictEqual(I.isSfav({ ...base, selection: 'home', pick: '1', odd: 2.6, play: { book: 'Snai', odd: 2.6 }, fair_prob: 0.52 }), false, 'la favorita no');
assert.strictEqual(I.isSfav({ ...base, selection: 'draw' }), false, 'mai il pareggio');
assert.strictEqual(I.isSfav({ ...base, created_at: '2026-12-14T12:30:00Z' }), false, 'trovata a meno di 2 ore: no');
assert.strictEqual(I.isSfav({ ...base, created_at: '2026-12-14T12:30:00Z' }, { created_at: '2026-12-14T08:00:00Z' }), true, 'conta la prima uscita');
assert.strictEqual(I.isSfav({ ...base, play: { book: 'Snai', odd: 4.6 } }), false, 'sulla quota da giocare il vantaggio e\' sotto il 5%');
assert.strictEqual(I.isSfav({ ...base, play: { book: 'Snai', odd: 5.2 }, fair_prob: 0.21 }), false, 'quota da 5 in su: no');
assert.strictEqual(I.isSfav({ ...base, play: { book: 'Snai', odd: 2.4 }, fair_prob: 0.45, pin_a: 2.2, pin_h: 2.0 }), false, 'quota sotto 2,50: no');
const now = Date.parse('2026-12-14T10:00:00Z'), today = '2026-12-14T09:30:00Z';
const b1 = I.sfavBudget([{ sfav: true, at: today }], I.sfavCfg({}), now);
assert.strictEqual(b1.left, 1); assert.strictEqual(b1.stopped, false);
const b2 = I.sfavBudget([{ sfav: true, at: today }, { sfav: true, at: today }, { svago: true, at: today }], I.sfavCfg({}), now);
assert.strictEqual(b2.stopped, true, 'al massimo 2 al giorno'); assert.ok(/2 sfavorite/.test(b2.stopWhy));
assert.strictEqual(I.sfavBudget([], I.sfavCfg({ SFAV_ENABLED: 'false' }), now).stopped, true, 'si spegne da Render');
// notifiche: titolo e testo propri, 1 €
const one = AL.messageOf({ ...base, sfavPick: true });
assert.ok(/🐺 Sfavorita/.test(one.title) && /1 €/.test(one.message), one.title + ' / ' + one.message);
const many = AL.batchMessageOf([base, { ...base, home: 'A', away: 'B' }], { sfav: true });
assert.ok(/🐺 Sfavorite: 2 partite/.test(many.title) && /3 su 10/.test(many.message), many.title);
// la notifica e' muta e separata dalle ⭐
(async () => {
  const sent = [];
  const pool = { query: async (sql) => /INSERT INTO alerts_sent/.test(sql) ? { rowCount: 1, rows: [] } : { rowCount: 0, rows: [] } };
  const http = { post: async (url, body) => { sent.push(body); return {}; } };
  const r = { ...base, id: 5, event_id: 'e5', commence_time: new Date(Date.now() + 5 * 3600000).toISOString() };
  const n = await AL.fromItalia(pool, { best: [], svagoList: [], sfavList: [5], recent: [r] }, { env: { NTFY_TOPIC: 'x' }, http, subs: 0 });
  assert.strictEqual(n, 1); assert.ok(/Sfavorita/.test(sent[0].title)); assert.strictEqual(sent[0].priority, 2, 'muta (priorita\' bassa)');
  console.log('sfav ok');
})().catch(e => { console.error(e); process.exit(1); });
