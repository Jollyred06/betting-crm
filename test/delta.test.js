// 📉 26/12: meno traffico dal database: arrivano solo le righe cambiate, il risultato e' uguale alla lettura intera
const assert = require('assert'), D = require('../services/delta'), crypto = require('crypto');
(async () => {
  let T = [{ id: 1, v: 'a' }, { id: 2, v: 'b' }, { id: 3, v: 'c' }], order = [3, 2, 1], sent = 0, full = 0, late = false; const h = r => crypto.createHash('md5').update(JSON.stringify(r)).digest('hex').slice(0, 16);
  const pool = { query: async (q, a) => { if (/_ids/.test(q)) return { rows: [{ _ids: order }] }; if (!/md5/.test(q)) { full++; return { rows: T }; }
    const k = new Map(a[0].map((i, j) => [i, a[1][j]])), rows = T.filter(r => k.get(r.id) !== h(r) && !(late && r.id === 9)).map(r => ({ ...r, _h: h(r) })); sent += rows.length; return { rows }; } };
  const go = async () => { sent = 0; return (await D.read(pool, 't', { base: 'B', ids: 'I' })).map(r => r.id + r.v).join(' '); };
  assert.strictEqual(await go(), '3c 2b 1a'); assert.strictEqual(sent, 3); assert.strictEqual(await go(), '3c 2b 1a'); assert.strictEqual(sent, 0);
  T[1] = { id: 2, v: 'B' }; assert.strictEqual(await go(), '3c 2B 1a'); assert.strictEqual(sent, 1, 'solo quella cambiata');
  T = T.filter(r => r.id !== 3); order = [2, 1]; assert.strictEqual(await go(), '2B 1a', 'quella tolta sparisce');
  const r = await D.read(pool, 't', { base: 'B', ids: 'I' }); r[0].v = 'sporco'; assert.strictEqual(await go(), '2B 1a', 'ognuno la sua copia'); assert.ok(!('_h' in r[0]));
  T.push({ id: 9, v: 'n' }); order = [9, 2, 1]; late = true; await go(); assert.strictEqual(full, 1, 'nata a meta\': si rilegge tutto'); late = false; assert.strictEqual(await go(), '9n 2B 1a');
  console.log('delta: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
