// ⚡ 26/12 (Christian: «Analisi e' un po' lenta»): conti in comune una volta sola; dopo una giocata le statistiche si vedono subito e si rifanno
const assert = require('assert'), fs = require('fs'), path = require('path');
const A = require('../services/aidb'), C = require('../services/cache');
(async () => {
  let q = 0; const row = { id: 1, event_id: 'e', selection: 'home', odd: 2, edge_pct: 6, is_fav: true, is_draw: false, commence_time: '2026-12-01T15:00:00Z', seen_at: '2026-12-01T10:00:00Z', result: 'won', clv_pct: 3, canon: true };
  const pool = { query: async s => { if (/md5/.test(s) && /FROM ai_db a\b/.test(s)) { q++; return { rows: [row] }; } return { rows: [] }; } };
  const [a, b] = await Promise.all([A.summary(pool), A.summary(pool)]); assert.strictEqual(a, b, 'un conto solo'); assert.strictEqual(q, 1);
  C.clear(); assert.notStrictEqual(await A.summary(pool), a, 'dopo un cambiamento si rifa\''); assert.strictEqual(q, 2);
  const full = A.summarize([row]).profile, one = A.summarize([row], { only: new Set(['⭐ in casa']) }).profile; assert.deepStrictEqual(one, full.filter(g => g.label === '⭐ in casa')); assert.strictEqual(one.length, 1);
  // Analisi non aspetta /italia per disegnarsi
  const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.html'), 'utf8'), fn = app.slice(app.indexOf('async function loadItalia()'), app.indexOf('const LAZY = {}'));
  assert.ok(!/await[^\n]*tracker\/italia/.test(fn.slice(0, fn.indexOf("$('italia').innerHTML")))); for (const id of ['anTiles', 'decBox', 'anNext', 'judBox', 'tenBox']) assert.strictEqual(fn.split(`id="${id}"`).length, 2, id);
  const srv = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8'), m = /const fresh = (.+?),   heavy|const fresh = (.+),\s*\n?\s*(?:\/\/.*\n)?\s*heavy = (.+?);/s.exec(srv); assert.ok(m);
  const fresh = p => new Function('req', 'return ' + m[2].replace(/,\s*\/\/.*$/s, ''))({ path: p }), heavy = new Function('return ' + m[3])();
  assert.ok(fresh('/tracker/decisioni/x/applica').test('/api/tracker/decisioni'), 'dopo ✅ Applica subito il dato nuovo'); assert.ok(!fresh('/tracker/played').test('/api/tracker/decisioni')); assert.ok(heavy.test('/api/tracker/decisioni'));
  for (const p of ['played', 'scalata', 'casse-siti', 'archive']) assert.ok(fresh('/tracker/played').test('/api/tracker/' + p), 'soldi e giocate sempre freschi: ' + p);
  console.log('analisi veloce: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
