const assert = require('assert');
const G = require('../services/goals');
// finta base dati: solo goal_watch
function fakePool(rows) {
  const W = new Map(rows.map(r => [r.event_id, { result_score: null, goals: null, result_src: null, verify: null, ...r }]));
  return { W, query: async (sql, p = []) => {
    if (/^\s*(CREATE|ALTER)/i.test(sql) || /calib_state|ILIKE 'Makeni|UPDATE \w+ x SET/.test(sql)) return { rows: [], rowCount: 0 };
    if (/UPDATE goal_watch SET result_score = \$2, goals = \$3, settled_at = NOW\(\), result_src = 'mano'/.test(sql)) { const w = W.get(p[0]); if (!w || !(w.result_score === null || w.result_src === 'mano')) return { rowCount: 0, rows: [] }; Object.assign(w, { result_score: p[1], goals: p[2], result_src: 'mano', verify: null }); return { rowCount: 1, rows: [{}] }; }
    if (/SELECT result_score FROM goal_watch WHERE event_id/.test(sql)) { const w = W.get(p[0]); return { rows: w ? [w] : [] }; }
    if (/SELECT result_score, result_src, verify FROM goal_watch/.test(sql)) { const w = W.get(p[0]); return { rows: w ? [w] : [] }; }
    if (/UPDATE goal_watch SET verify = \$2 WHERE/.test(sql)) { W.get(p[0]).verify = JSON.parse(p[1]); return { rowCount: 1 }; }
    if (/UPDATE goal_watch SET result_score = \$2, goals = \$3, result_src = \$4, verify = \$5/.test(sql)) { Object.assign(W.get(p[0]), { result_score: p[1], goals: p[2], result_src: p[3], verify: JSON.parse(p[4]) }); return { rowCount: 1 }; }
    if (/UPDATE goal_watch SET result_score = \$2, goals = \$3, settled_at = NOW\(\), result_src = \$4 WHERE event_id = \$1 AND result_score IS NULL/.test(sql)) { const w = W.get(p[0]); if (w && w.result_score === null) Object.assign(w, { result_score: p[1], goals: p[2], result_src: p[3] }); return { rowCount: 1 }; }
    if (/SELECT commence_time FROM goal_watch|FROM italia_signals WHERE event_id|UPDATE italia_signals s SET result = NULL/.test(sql)) return { rows: [], rowCount: 0 };   // 25/12: copia sui segnali (provata sotto sul testo delle regole)
    if (/SET result_score = NULL/.test(sql)) { const w = W.get(p[0]); if (w && w.result_src === 'mano') Object.assign(w, { result_score: null, goals: null, result_src: null, verify: null }); return { rowCount: 1 }; }
    throw new Error('query non prevista: ' + sql.slice(0, 80));
  } };
}
(async () => {
  const pool = fakePool([{ event_id: 'a' }, { event_id: 'b' }, { event_id: 'c', result_score: '1-0', result_src: 'hl' }]);
  // scritto a mano: vale subito
  assert.deepStrictEqual(await G.setManualScore(pool, 'a', 2, '1'), { score: '2-1' });
  assert.strictEqual(pool.W.get('a').result_score, '2-1'); assert.strictEqual(pool.W.get('a').result_src, 'mano');
  // gol non validi
  await assert.rejects(G.setManualScore(pool, 'a', '', 1)); await assert.rejects(G.setManualScore(pool, 'a', 1.5, 1));
  // c'e' gia' quello ufficiale: non si scrive sopra
  await assert.rejects(G.setManualScore(pool, 'c', 0, 0), /ufficiale/);
  // ufficiale uguale: ok, il risultato resta
  assert.strictEqual(await G.officialScore(pool, 'a', '2-1'), 'ok');
  assert.strictEqual(pool.W.get('a').verify.status, 'ok'); assert.strictEqual(pool.W.get('a').result_score, '2-1');
  // 31/12: ufficiale diverso: resta quello scritto da Christian e si chiede a lui
  await G.setManualScore(pool, 'b', 2, 1);
  assert.strictEqual(await G.officialScore(pool, 'b', '1-1'), 'diff');
  assert.strictEqual(pool.W.get('b').result_score, '2-1'); assert.strictEqual(pool.W.get('b').verify.official, '1-1'); assert.strictEqual(pool.W.get('b').result_src, 'mano');
  // senza mano: lo scrive se vuoto
  const p2 = fakePool([{ event_id: 'x' }]); assert.strictEqual(await G.officialScore(p2, 'x', '0-3'), 'nuovo'); assert.strictEqual(p2.W.get('x').result_score, '0-3');
  // annulla: torna in attesa
  const p3 = fakePool([{ event_id: 'y' }]); await G.setManualScore(p3, 'y', 1, 0); await G.clearManualScore(p3, 'y'); assert.strictEqual(p3.W.get('y').result_score, null);
  console.log('manuale: ok');
})().catch(e => { console.error(e); process.exit(1); });
