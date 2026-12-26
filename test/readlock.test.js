// 🔒 21/12: anche per leggere serve la chiave (server Express vero, senza database)
const assert = require('assert'), express = require('express'), http = require('http');
process.env.RUN_SECRET_KEY = 'prova-123';
const R = require('../services/readlock'), V = require('../services/verifica');
(async () => {
  const app = express(); app.use('/api', R.middleware()); app.use((q, s) => s.json({ ok: true })); const srv = app.listen(0); const port = srv.address().port;
  const get = (path, headers = {}, method = 'GET') => new Promise((ok, no) => { const r = http.request({ port, path, headers, method }, x => { x.resume(); x.on('end', () => ok(x.statusCode)); }); r.on('error', no); r.end(); });
  for (const p of ['/api/tracker/italia', '/api/tracker/played', '/api/tracker/casse-siti', '/api/bankroll', '/api/stats', '/api/tracker/italia-export', '/api/tracker/avvisi-prova', '/api/tracker/sonda-basket', '/api/tracker/giudici/../played', '/API/tracker/played', '/api/tracker/played/', '/api//tracker/played', '/api/tracker/pagina-nuova'])
    assert.strictEqual(await get(p), 401, p + ' chiusa');
  assert.strictEqual(await get('/api/tracker/played', {}, 'HEAD'), 401);
  assert.strictEqual(await get('/api/tracker/played', { 'x-run-key': 'sbagliata' }), 401);
  assert.strictEqual(await get('/api/tracker/played', { 'x-run-key': 'prova-123' }), 200);
  assert.strictEqual(await get('/api/tracker/played?key=prova-123'), 200);
  assert.strictEqual(await get('/api/tracker/played', R.selfHeaders()), 200, 'il server legge se stesso');
  for (const p of ['/api/status', '/api/tracker/health', '/api/tracker/scans?limit=20', '/api/tracker/perf', '/api/tracker/giudici']) assert.strictEqual(await get(p), 200, p + ' aperta');
  assert.strictEqual(await get('/api/tracker/push-open', {}, 'POST'), 200, 'le scritture hanno il loro controllo');
  assert.strictEqual(await get('/app.html'), 200);
  process.env.READ_LOCK = '0'; assert.strictEqual(await get('/api/tracker/played'), 200, 'interruttore'); delete process.env.READ_LOCK;
  srv.close();
  // autocontrollo: solo esito e tempi, mai i dati
  const r = await V.run({ get: async (p, o) => (Object.keys(o.headers).length ? { code: 200, ms: 5, json: p.endsWith('played') ? { count: 3, saldo: 99.5 } : {} } : { code: 401, ms: 1 }), headers: { 'x-run-key': 'k' } });
  assert.ok(r.chiusaSenzaChiave && r.pages.find(p => p.path.endsWith('played')).ok); assert.ok(!r.ok); assert.ok(!/99\.5|saldo/.test(JSON.stringify(r)));
  // banca dati: una lettura sola per piu' pagine, copie separate, si butta con la cache
  const A = require('../services/aidb'), C = require('../services/cache'); let q = 0;
  const pool = { query: async s => { if (/md5/.test(s) && /FROM ai_db a\b/.test(s) && /clv_pct/.test(s)) { q++; return { rows: [{ id: 1, event_id: 'e', selection: 'home' }] }; } return { rows: [] }; } };
  const [a, b] = await Promise.all([A.loadRows(pool), A.loadRows(pool)]); assert.strictEqual(q, 1); a[0].x = 1; assert.strictEqual(b[0].x, undefined);
  await A.loadRows(pool); assert.strictEqual(q, 1); C.clearMatching(/niente/); await A.loadRows(pool); assert.strictEqual(q, 2, 'dopo un salvataggio si rilegge');
  console.log('readlock ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
