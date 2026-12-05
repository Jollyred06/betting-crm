'use strict';
// 6/12: ora di apertura delle notifiche (toccata dal telefono) e orari sulla scheda
const assert = require('assert');
const A = require('../services/alerts');
(async () => {
  const rows = new Map([['ev1|home', { sent_at: new Date('2026-12-06T12:02:00Z'), opened_at: null, track_open: true }], ['old|away', { sent_at: new Date('2026-12-05T12:00:00Z'), opened_at: null, track_open: null }]]);
  const sqls = [];
  const pool = { query: async (sql, p) => {
    sqls.push(sql);
    if (/^UPDATE alerts_sent/.test(sql)) { const r = rows.get(p[0]); if (r && !r.opened_at) { r.opened_at = new Date('2026-12-06T12:09:00Z'); return { rowCount: 1 }; } return { rowCount: 0 }; }
    if (/^SELECT key/.test(sql)) return { rows: [...rows].map(([key, r]) => ({ key, ...r })) };
    return { rows: [], rowCount: 0 };
  } };
  assert.ok(A.KEY_RE.test('ev1|home') && A.KEY_RE.test('abc-123_x|away'));
  for (const bad of ['', 'ev1', 'ev1|win', 'a b|home', 'x'.repeat(200) + '|home', null, 5]) assert.strictEqual((await A.markOpened(pool, bad)).ok, false, String(bad));
  assert.deepStrictEqual(await A.markOpened(pool, 'ev1|home'), { ok: true, updated: 1 });
  assert.deepStrictEqual(await A.markOpened(pool, 'ev1|home'), { ok: true, updated: 0 });   // conta solo la prima apertura
  assert.deepStrictEqual(await A.markOpened(pool, 'ev9|home'), { ok: true, updated: 0 });   // notifica mai mandata: niente
  assert.ok(sqls.some(q => /ADD COLUMN IF NOT EXISTS opened_at/.test(q)));
  const t = await A.alertTimes(pool);
  assert.deepStrictEqual(t.get('ev1|home'), { sent: '2026-12-06T12:02:00.000Z', opened: '2026-12-06T12:09:00.000Z', tracked: true });
  assert.strictEqual(t.get('old|away').tracked, false);   // prima del 6/12 l'apertura non si registrava
  assert.ok(sqls.some(q => /track_open SET DEFAULT TRUE/.test(q)));
  // senza database: mappa vuota, nessun errore
  assert.strictEqual((await A.alertTimes({ query: async () => { throw new Error('giu'); } })).size, 0);
  console.log('apertura notifiche: ok');
})().catch(e => { console.error(e); process.exit(1); });
