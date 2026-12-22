// 22/12/2026: letture di calib_state a gruppi e pagine che leggono in parallelo (stessi numeri, meno viaggi)
const assert = require('assert'), C = require('../services/calib');
(async () => {
  const st = { a: '{"x":1}', b: '[1,2]', rotto: '{no' }, log = []; let giu = false;
  const pool = { query: async (sql, p) => { log.push(sql); if (giu) throw new Error('giù');
    if (/ANY/.test(sql)) return { rows: p[0].filter(k => st[k]).map(k => ({ key: k, val: st[k] })) };
    return { rows: st[p[0]] ? [{ val: st[p[0]] }] : [] }; } };
  const [a, b, a2, no] = await Promise.all(['a', 'b', 'a', 'manca'].map(k => C.loadState(pool, k)));
  assert.deepStrictEqual([a, b, a2, no], [{ x: 1 }, [1, 2], { x: 1 }, null]);
  assert.strictEqual(log.length, 1, 'quattro domande insieme = una richiesta');
  a.x = 9; assert.strictEqual(a2.x, 1, 'ognuno ha la sua copia');
  // un valore rovinato fa fallire solo chi lo chiede
  const r = await Promise.allSettled([C.loadState(pool, 'rotto'), C.loadState(pool, 'a')]);
  assert.strictEqual(r[0].status, 'rejected'); assert.deepStrictEqual(r[1].value, { x: 1 });
  // mai dati vecchi: dopo una scrittura si rilegge
  st.a = '{"x":2}'; assert.deepStrictEqual(await C.loadState(pool, 'a'), { x: 2 });
  // il database giu' si vede come errore, non come "vuoto" (altrimenti un saldo sembrerebbe mai scritto)
  giu = true; const g = await Promise.allSettled([C.loadState(pool, 'a'), C.loadState(pool, 'b')]);
  assert.ok(g.every(x => x.status === 'rejected'));
  // crediti: l'ordine a schermo non cambia e una fonte che manca non blocca le altre
  const cr = await require('../services/credits').getCredits({ query: async sql => { if (/results_requests/.test(sql)) throw new Error('manca');
    if (/pg_database_size/.test(sql)) return { rows: [{ b: 44e6 }] }; if (/COUNT/.test(sql)) return { rows: [{ n: 0 }] }; return { rows: [] }; } }, {}, Date.parse('2026-12-22T14:00:00Z'));
  const k = cr.items.map(x => x.key); assert.ok(!k.includes('fd')); assert.ok(k.indexOf('oddsapi') < k.indexOf('highlightly') && k.indexOf('highlightly') < k.indexOf('db'), k.join());
  console.log('letture a gruppi e in parallelo: ok');
})().catch(e => { console.error(e); process.exit(1); });
