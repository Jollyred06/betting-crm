// 🚨 Sentinella (15/12): avvisa solo quando qualcosa si rompe davvero
const assert = require('assert'), Module = require('module'), origLoad = Module._load;
Module._load = function (request) {
  if (request === 'dotenv') return { config() {} };
  if (request === 'nodemailer') return { createTransport: () => ({ sendMail: async () => {} }) };
  if (request === 'pg') return { Pool: function () { return { query: async () => ({ rows: [] }) }; } };
  return origLoad.apply(this, arguments);
};
const S = require('../services/sentinella');
const t = s => Date.parse(`2026-12-${s}Z`);   // inverno: Roma = UTC+1
const ok = (at, val = 30) => ({ at: new Date(t(at)).toISOString(), ok: true, diag: { partite: 50, valutate: val, pinnacleVecchia: val ? 0 : 44 } });
const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
// giorno normale: niente
assert.deepStrictEqual(S.problems({ scans: [ok('15T11:01'), ok('15T10:01')], nowMs: t('15T11:31'), hours }), []);
// una sola lettura buttata: niente (c'e' la riprova)
assert.deepStrictEqual(S.problems({ scans: [ok('14T15:01', 0), ok('14T14:01')], nowMs: t('14T15:31'), hours }), []);
// due di fila buttate (lunedi' 14/12 alle 16 e 17): avviso A
const a = S.problems({ scans: [ok('14T16:01', 0), ok('14T15:01', 0)], nowMs: t('14T16:31'), hours });
assert.strictEqual(a.length, 1); assert.ok(a[0].key.startsWith('A:') && /2 letture/.test(a[0].text));
// la terza di fila buttata: non ripete
assert.deepStrictEqual(S.problems({ scans: [ok('14T17:01', 0), ok('14T16:01', 0), ok('14T15:01', 0)], nowMs: t('14T17:31'), hours }), []);
// errore di collegamento conta come buttata
assert.ok(S.wasted({ ok: false })); assert.ok(!S.wasted({ ok: true, diag: { partite: 5, valutate: 0 } }), 'poche partite: non e\' un guasto');
// lettura prevista mancata (ore 12, controllo alle 12:31): avviso B
const b = S.problems({ scans: [ok('15T10:01')], nowMs: t('15T11:31'), hours });
assert.strictEqual(b.length, 1); assert.strictEqual(b[0].key, 'B:2026-12-15:12'); assert.ok(/12:00/.test(b[0].text));
// troppo presto per dirlo (12:10): niente
assert.deepStrictEqual(S.problems({ scans: [ok('15T10:01')], nowMs: t('15T11:10'), hours }), []);
// saltata apposta per i crediti: niente
assert.deepStrictEqual(S.problems({ scans: [ok('15T10:01')], nowMs: t('15T11:31'), hours, reason: 'tetto mensile' }), []);
// ora non prevista o fuori orario: niente
assert.deepStrictEqual(S.problems({ scans: [ok('15T18:01')], nowMs: t('15T20:31'), hours }), []);
// weekend 8:30: alle 8:40 e' presto, alle 8:56 senza lettura avvisa
const wk = [8, ...hours, 20, 21];
assert.deepStrictEqual(S.problems({ scans: [ok('19T20:01')], nowMs: t('19T07:40'), hours: wk, startMin: 510 }), []);
const w = S.problems({ scans: [ok('18T18:01')], nowMs: t('19T07:56'), hours: wk, startMin: 510 });
assert.strictEqual(w.length, 1); assert.ok(/8:30/.test(w[0].text));
assert.deepStrictEqual(S.problems({ scans: [ok('19T07:31')], nowMs: t('19T07:56'), hours: wk, startMin: 510 }), [], 'letta alle 8:31: ok');
// check(): manda una volta sola
(async () => {
  const st = {}; const sent = [];
  const pool = { query: async (q, p) => {
    if (/FROM italia_requests WHERE kind = 'scan'/.test(q)) return { rows: [ok('14T16:01', 0), ok('14T15:01', 0)] };
    if (/SELECT val FROM calib_state/.test(q)) return { rows: st[p[0]] ? [{ val: st[p[0]] }] : [] };
    if (/INSERT INTO calib_state/.test(q)) { st[p[0]] = p[1]; return { rows: [] }; }
    return { rows: [] };
  } };
  const c = require('../services/italia').cfg({ ODSS_API_KEY: 'x' });
  const r1 = await S.check(pool, c, { nowMs: t('14T16:31'), notify: async x => sent.push(x) });
  const r2 = await S.check(pool, c, { nowMs: t('14T16:41'), notify: async x => sent.push(x) });
  assert.strictEqual(sent.length, 1, 'un avviso solo'); assert.ok(r1.sentinella && !r2.sentinella);
  console.log('sentinella: ok');
})().catch(e => { console.error(e); process.exit(1); });
