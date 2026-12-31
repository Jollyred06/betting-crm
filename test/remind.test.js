// ⏰ 31/12: secondo avviso per le ⭐ non aperte, e 📈 gradini delle puntate
const assert = require('assert'), A = require('../services/alerts'), G = require('../services/gradini');
const i = (home, away, pick, min) => ({ home, away, pick, book: 'Snai', min, ko: '2027-01-02T14:00:00Z' });
const one = A.reminderOf([i('Internazionale', 'Lazio', '1', 1.85)]); assert.strictEqual(one.title, '⏰ ⭐ ancora da giocare: Inter – Lazio'); assert.ok(/1 Inter · Snai · solo da 1,85/.test(one.message) && /Se è sotto il minimo, lasciala/.test(one.message));
const two = A.reminderOf([i('A', 'B', '1', 2), JSON.stringify(i('C', 'D', '2', 3))]); assert.strictEqual(two.title, '⏰ 2 ⭐ ancora da giocare'); assert.ok(/1 A · /.test(two.message) && /2 D · /.test(two.message));
assert.ok(A.BATCH_RE.test('batch:abc12c'), 'l\'apertura di piu\' 🎯 insieme si registra');
(async () => {
  const mk = rows => { const sql = [], got = []; return { sql, got, pool: { query: async (q, p) => { sql.push([q, p]); return /UPDATE alerts_sent a SET reminded_at/.test(q) ? { rows } : { rows: [], rowCount: 0 }; } }, o: { env: { NTFY_TOPIC: 'x' }, http: { post: async (u, b) => { got.push(b); } } } }; };
  const a = mk([{ key: 'e1|home', batch: 'batch:abc12p', info: i('A', 'B', '1', 2) }]), r = await A.remind(a.pool, { ...a.o, force: true }); assert.deepStrictEqual([r.promemoria, a.got.length], [1, 1]);
  const q = a.sql.find(([x]) => /SET reminded_at/.test(x))[0]; for (const re of [/kind = 'play'/, /opened_at IS NULL/, /seen_at IS NULL/, /reminded_at IS NULL/, /'4 minutes'/, /'12 minutes'/, /played_bets/, /skipped_bets/, /RETURNING/]) assert.ok(re.test(q), String(re));
  const b = mk([]); await A.remind(b.pool, { ...b.o, force: true }); assert.strictEqual(b.got.length, 0);
  const c = mk([]); await A.remind(c.pool, { ...c.o, nowMs: Date.now() + 3600000 }); assert.strictEqual(c.sql.length, 0, 'lontano da un avviso: il database non si tocca');
  assert.strictEqual((await A.markSeen(a.pool, ['e1|home', 'x; drop', 5])).ok, true); assert.deepStrictEqual(a.sql.pop()[1], [['e1|home']]); assert.strictEqual((await A.markSeen(a.pool, 'e1|home')).ok, false);
  // gradini
  const it = (n, clv) => Array.from({ length: n }, (_, k) => ({ signalId: k, at: '2026-12-01T10:00:00Z', clvPct: clv })), ids = new Set(Array.from({ length: 200 }, (_, k) => k));
  assert.deepStrictEqual(G.starsOf([...it(33, 5.9), { signalId: 150, at: '2026-11-20T10:00:00Z', clvPct: 9 }, { signalId: 999, at: '2026-12-01T10:00:00Z', clvPct: 9 }], ids), { stars: 33, clv: 5.9, clvN: 33 });
  const ok = (s, c, cash) => G.stepsOf({ stars: s, clv: c, cash }).filter(x => x.ok).map(x => x.id);
  assert.deepStrictEqual(ok(33, 5.9, 164), []); assert.deepStrictEqual(ok(100, 4, 164), ['star3']); assert.deepStrictEqual(ok(120, 3.9, 219), []); assert.deepStrictEqual(ok(10, null, 220), ['small2']);
  console.log('secondo avviso e gradini: ok');
})().catch(e => { console.error(e); process.exit(1); });
