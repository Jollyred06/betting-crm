const assert = require('assert');
const W = require('../services/webpush');
// database finto: solo le query del modulo
const subs = new Map(); let id = 0; const keysRow = { public_key: 'PUB', private_key: 'PRIV' };
const pool = { query: async (sql, p = []) => {
  if (/CREATE TABLE/.test(sql)) return { rows: [] };
  if (/FROM push_keys/.test(sql)) return { rows: [keysRow] };
  if (/INSERT INTO push_subs/.test(sql)) { const ex = [...subs.values()].find(x => x.endpoint === p[0]); if (ex) ex.sub = p[1]; else { id++; subs.set(id, { id, endpoint: p[0], sub: p[1] }); } return { rows: [] }; }
  if (/COUNT\(\*\) AS n FROM push_subs/.test(sql)) return { rows: [{ n: subs.size }] };
  if (/SELECT id, sub FROM push_subs/.test(sql)) return { rows: [...subs.values()].map(x => ({ id: x.id, sub: x.sub })) };
  if (/UPDATE push_subs SET last_ok/.test(sql)) return { rows: [] };
  if (/DELETE FROM push_subs WHERE id/.test(sql)) { subs.delete(p[0]); return { rows: [], rowCount: 1 }; }
  throw new Error('query inattesa: ' + sql);
} };
(async () => {
  await assert.rejects(() => W.subscribe(pool, { endpoint: 'http://x' }), /non valida/);
  const mk = n => ({ endpoint: 'https://push.example/' + n, keys: { p256dh: 'p', auth: 'a' } });
  assert.strictEqual((await W.subscribe(pool, mk(1), 'tel')).n, 1);
  assert.strictEqual((await W.subscribe(pool, mk(1), 'tel')).n, 1, 'stesso telefono: una sola iscrizione');
  await W.subscribe(pool, mk(2), 'tablet');
  const got = [];
  const r = await W.sendAll(pool, { title: 'T', message: 'M', tag: 'k' }, { send: async (sub, payload) => { if (/2$/.test(sub.endpoint)) { const e = new Error('gone'); e.statusCode = 410; throw e; } got.push(JSON.parse(payload)); } });
  assert.strictEqual(r.sent, 1); assert.strictEqual(r.of, 2); assert.deepStrictEqual(got[0], { title: 'T', body: 'M', url: '/app.html', tag: 'k' });
  assert.strictEqual(subs.size, 1, 'iscrizione scaduta (410) tolta da sola');
  console.log('notifiche del browser: ok');
})().catch(e => { console.error(e); process.exit(1); });
