// 🚨 21/12: sentinella degli errori nascosti
const assert = require('assert'), path = require('path');
const E = require('../services/errwatch'), now = Date.parse('2026-12-21T12:00:00Z'), err = (code, message) => Object.assign(new Error(message), { code });
const st = 'Error\n at pool.query (/app/db/pool.js:40:1)\n at allRows (/app/services/iabet.js:20:9)\n at x (/app/routes/tracker.js:9:1)';
assert.deepStrictEqual(E.alerts(now), []);
// il bug di stasera si sarebbe visto subito, con il punto esatto
E.record(err('42601', 'syntax error at or near "day"'), 'SELECT  to_char(day) day\n FROM iab_results', st, now); E.record(err('42601', 'syntax error at or near "day"'), 'SELECT', st, now + 1000);
let a = E.alerts(now + 2000); assert.strictEqual(a.length, 1); assert.strictEqual(a[0].level, 'warn'); assert.ok(/services\/iabet\.js:20 \(42601\)/.test(a[0].text)); assert.strictEqual(E.list(now)[0].n, 2);
assert.deepStrictEqual(E.alerts(now + 25 * 3600000), [], 'dopo 24 ore senza ripetersi sparisce');
// mai i dati nel registro
E.record(err('22P02', 'invalid input syntax for type numeric: "saldo 99,50"'), 'UPDATE book_cash SET saldo = $1', st, now); assert.ok(!/99,50/.test(JSON.stringify(E.snapshot(now))));
// innocui e connessioni cadute ogni tanto: nessun avviso; tante in un'ora: si'
E.reset(); E.record(err('42P07', 'already exists'), 'x', st, now); E.record(err('23505', 'duplicate'), 'x', st, now); for (let i = 0; i < 9; i++) E.record(err('ECONNRESET', 'x'), 'x', st, now); assert.deepStrictEqual(E.alerts(now), []);
E.record(new Error('Connection terminated'), 'x', st, now); assert.ok(/lento/.test(E.alerts(now)[0].title)); assert.deepStrictEqual(E.alerts(now + 2 * 3600000), []);
E.record(null, null, null); E.record(err('42P01', 'x'), undefined, undefined, now); E.reset();
// dal vero: un errore ignorato con .catch() passa lo stesso dal registro, e chi chiama lo riceve come prima
(async () => {
  const pgPath = require.resolve('pg'); class P { on() {} query(t) { return /rotta/.test(t) ? Promise.reject(err('42703', 'column "x" does not exist')) : Promise.resolve({ rows: [{ ok: 1 }] }); } }
  require.cache[pgPath] = { exports: { Pool: P } }; delete require.cache[require.resolve('../db/pool')]; const pool = require('../db/pool');
  assert.strictEqual((await pool.query('SELECT 1')).rows[0].ok, 1); let got = null; await pool.query('SELECT rotta').catch(e => { got = e.code; }); assert.strictEqual(got, '42703');
  await new Promise(r => setImmediate(r)); assert.strictEqual(E.list()[0].code, '42703'); console.log('sentinella errori: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
