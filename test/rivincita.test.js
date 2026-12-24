// 24/12: stesso codice per due partite diverse (Alajuelense – Cartagines 24/11 1-2 e 24/12 1-0): i risultati non si mescolano
const assert = require('assert'), M = require('../services/samematch'), R = require('../services/results');
assert.ok(M.near('2026-12-24T02:00:00Z', '2026-12-26T02:00:00Z'), 'rinviata di 2 giorni = stessa partita');
assert.ok(!M.near('2026-11-24T02:00:00Z', '2026-12-24T02:00:00Z'), 'un mese dopo = un\'altra partita');
assert.ok(/'@'/.test(M.scoreSql('p')) && /302400/.test(M.scoreSql('p')));
(async () => {
  const db = [{ id: 1, event_id: 'e', selection: 'draw', commence_time: new Date('2026-11-24T02:00:00Z') }, { id: 2, event_id: 'e', selection: 'home', commence_time: new Date('2026-12-23T02:00:00Z') },
    { id: 3, event_id: 'e', selection: 'away', commence_time: new Date('2026-12-23T02:00:00Z') }], up = [], keep = [];
  const pool = { query: async (sql, p) => {
    if (/SELECT id, event_id, commence_time FROM italia_signals WHERE id/.test(sql) || /SELECT event_id, commence_time FROM italia_signals WHERE id/.test(sql)) return { rows: db.filter(r => r.id === p[0]) };
    if (/SELECT id, selection, commence_time FROM italia_signals WHERE event_id/.test(sql)) return { rows: db };
    if (/SET result = \$2/.test(sql)) up.push(p); if (/'kept'/.test(sql)) keep.push([sql, p]);
    return { rows: [], rowCount: 0 }; } };
  const realNow = Date.now; Date.now = () => Date.parse('2026-12-24T08:00:00Z');
  try {
    const r = await R.settleItaliaManual(pool, 2, 1, 0);
    assert.deepStrictEqual(up.map(x => [x[0], x[1], x[2]]), [[2, 'won', '1-0'], [3, 'lost', '1-0']], 'solo la partita di oggi'); assert.strictEqual(r.updated, 2);
    await R.keepManual(pool, 2); assert.ok(/302400/.test(keep[0][0]) && keep[0][1].length === 2, '«il mio è giusto» vale solo per questa partita');
  } finally { Date.now = realNow; }
  console.log('rivincita con lo stesso codice: ok');
})().catch(e => { console.error(e); process.exit(1); });
