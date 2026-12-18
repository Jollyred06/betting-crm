'use strict';
// 6/12: una sola notifica per scansione, in ordine di gioco (dalla piu' robusta), le fragili 🐢 in fondo
const assert = require('assert');
const A = require('../services/alerts');
const mk = (id, home, away, pick, odd, min) => ({ id, event_id: 'e' + id, selection: pick === '1' ? 'home' : 'away', home, away, pick, commence_time: '2030-01-01T13:30:00Z', play: { book: 'Snai', odd }, min_odd: min, edge_pct: 8 });
// i margini del 6/12 alle 9
assert.ok(Math.abs(A.cushion(mk(1, 'Obermais', 'Unione', '2', 3.0, 2.7)) - 0.1111) < 0.001);
assert.strictEqual(A.cushion({ odd: 2, min_odd: null }), 0);
const rows = [mk(1, 'Gela', 'Nissa', '2', 2.5, 2.46), mk(2, 'Obermais', 'Unione La Rocca', '2', 3.0, 2.7), mk(3, 'Seravezza', 'Scandicci', '1', 1.95, 1.78)];
const m = A.batchMessageOf(rows);
assert.ok(m.title.startsWith('⭐ Da giocare: 3 segnali su Snai · inizia da Unione La Rocca'), m.title);
const L = m.message.split('\n');
assert.ok(L[0].startsWith('① 2 Unione La Rocca · Snai 3,00 (min 2,70)') && !/🐢/.test(L[0]), L[0]);
assert.ok(L[1].startsWith('② 1 Seravezza'), L[1]);
assert.ok(L[2].startsWith('③ 2 Nissa') && /🐢$/.test(L[2]), L[2]);   // +1,6%: fragile
// piu' di 6: il resto nella pagina
const many = Array.from({ length: 8 }, (_, i) => mk(10 + i, 'C' + i, 'O' + i, '1', 2 + i / 10, 1.9));
assert.ok(/…e altre 2 nella pagina/.test(A.batchMessageOf(many).message));
(async () => {
  const sql = [], got = [];
  const pool = { query: async (q, p) => { sql.push([q, p]); return /INSERT INTO alerts_sent/.test(q) ? { rowCount: 1 } : { rowCount: 0, rows: [] }; } };
  const http = { post: async (u, b) => { got.push(b); } };
  const sv = { ...mk(20, 'Siena', 'Terranuova', '1', 1.7, 1.6), svago: true };
  const out = { best: [1, 2, 3], svagoList: [20], recent: [...rows, sv] };
  // 3 ⭐ + 1 🎈: DUE notifiche (una con suono per le ⭐, una muta per lo Svago), non quattro
  assert.strictEqual(await A.fromItalia(pool, out, { env: { NTFY_TOPIC: 'x' }, http, nowMs: Date.parse('2030-01-01T08:04:00Z') }), 4);
  assert.strictEqual(got.length, 2);
  const star = got.find(x => x.title.startsWith('⭐')), sva = got.find(x => x.title.startsWith('🎈'));
  assert.ok(star.priority === 4 && /inizia da Unione La Rocca/.test(star.title), JSON.stringify(star));
  assert.ok(sva.priority === 2 && /Siena/.test(sva.title), JSON.stringify(sva));   // da sola: la notifica di sempre
  const up = sql.find(([q]) => /SET batch/.test(q)); assert.ok(up && A.BATCH_RE.test(up[1][0]) && up[1][1].length === 3, JSON.stringify(up));
  // tocco sulla notifica di gruppo: aperte tutte e tre
  const s2 = []; const p2 = { query: async (q, p) => { s2.push([q, p]); return { rowCount: 3, rows: [] }; } };
  assert.deepStrictEqual(await A.markOpened(p2, up[1][0]), { ok: true, updated: 3 });
  assert.ok(s2.some(([q]) => /WHERE batch = \$1/.test(q)));
  assert.strictEqual((await A.markOpened(p2, 'batch:../x')).ok, false);
  // invio fallito: si riprova tutto alla prossima
  const sql3 = []; const p3 = { query: async (q, p) => { sql3.push(q); return /INSERT/.test(q) ? { rowCount: 1 } : { rowCount: 0, rows: [] }; } };
  await A.fromItalia(p3, { best: [1, 2], recent: rows.slice(0, 2) }, { env: { NTFY_TOPIC: 'x' }, http: { post: async () => { throw new Error('429'); } }, nowMs: Date.parse('2030-01-01T08:04:00Z') });
  assert.ok(sql3.some(q => /DELETE FROM alerts_sent WHERE key = ANY/.test(q)));
  console.log('notifica unica per scansione: ok');
})().catch(e => { console.error(e); process.exit(1); });
// ⚡ 19/12: con la tenuta dei siti, prima le ⭐ dei siti fragili (Snai), poi 888sport anche se piu' robuste
{
  const T = require('../services/tenuta');
  const ten = T.summarize([{ book: 'snai', played: 20, dropped: 24 }, { book: '888sport_it', played: 92, dropped: 14 }, { book: 'Snai', played: 0, dropped: 0 }, { book: 'eurobet', played: 3, dropped: 1 }]);
  assert.ok(ten.byName.Snai.fragile && ten.byName.Snai.pct === 55 && ten.byName.Snai.tries === 44, JSON.stringify(ten.byName.Snai));
  assert.ok(!ten.byName['888sport'].fragile && ten.byName['888sport'].solid);
  assert.ok(!ten.byName.Eurobet.fragile && !ten.byName.Eurobet.solid);   // troppo pochi tentativi: non si giudica
  const a = { ...mk(31, 'A', 'B', '1', 3.0, 2.5), play: { book: '888sport', odd: 3.0 } }, b2 = { ...mk(32, 'C', 'D', '1', 2.0, 1.95) };
  const mm = A.batchMessageOf([a, b2], { ten });
  const LL = mm.message.split('\n');
  assert.ok(LL[0].startsWith('① 1 C · Snai') && /⚡$/.test(LL[0]), LL[0]);
  assert.ok(LL[1].startsWith('② 1 A · 888sport') && !/⚡/.test(LL[1]), LL[1]);
  assert.ok(/Prima le ⚡/.test(mm.message));
  assert.ok(/inizia da C/.test(mm.title), mm.title);
  const one = A.messageOf(b2, { ten });
  assert.ok(/⚡ Giocala subito: su Snai la quota è scesa 24 volte su 44/.test(one.message), one.message);
  assert.ok(!/⚡/.test(A.messageOf(a, { ten }).message));
  console.log('tenuta dei siti nella notifica: ok');
}
