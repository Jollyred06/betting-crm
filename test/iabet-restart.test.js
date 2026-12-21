// prova: dopo il caricamento dello stato salvato, le partite gia' dentro lo stato non si rimparano
const path = require('path').join(__dirname, '..', 'services') + '/';
require.cache[require.resolve(path + 'highlightly')] = { exports: { ensureAll: async () => {} } };
require.cache[require.resolve(path + 'sigstore')] = { exports: { watch: { all: async () => [] } } };
require.cache[require.resolve(path + 'calib')] = { exports: { ensureCalib: async () => {} } };
const C = require(path + 'iabet-core'), IB = require(path + 'iabet'), zlib = require('zlib');
const snapAt = Date.parse('2026-12-21T02:00:00Z'), S = C.newState();
const snap = zlib.gzipSync(JSON.stringify({ at: snapAt, state: C.pack(S), W: null, preds: [], eval: {}, trained: 0, matches: 0 })).toString('base64');
const rows = [
  { day: '2026-12-19', league: 'X', home: 'Alfa', away: 'Beta', hg: 1, ag: 0, kickoff: '2026-12-19T15:00:00Z' },   // gia' nello stato
  { day: '2026-12-20', league: 'X', home: 'Gamma', away: 'Delta', hg: 2, ag: 2, kickoff: '2026-12-20T20:00:00Z' }, // gia' nello stato
  { day: '2026-12-21', league: 'X', home: 'Epsi', away: 'Zeta', hg: 0, ag: 1, kickoff: '2026-12-21T09:00:00Z' },   // nuova
];
const pool = { query: async (sql) => /calib_state/.test(sql) && /SELECT/.test(sql) ? { rows: [{ val: snap }] } : /iab_results/.test(sql) ? { rows } : { rows: [] } };
(async () => {
  const ok = await IB.loadSnap(pool); if (!ok) throw new Error('loadSnap');
  const n = await IB.incremental(pool, { nowMs: Date.parse('2026-12-21T10:00:00Z') });
  const st = IB._state(), learned = ['Epsi', 'Alfa', 'Gamma'].map(t => (st.S.teams.get(C.teamKey(t)) || { n: 0 }).n);
  console.log('imparate', n, 'partite per squadra', learned);
  if (n !== 1 || learned[0] !== 1 || learned[1] !== 0 || learned[2] !== 0) { console.error('ERRORE: rimparate partite vecchie'); process.exit(1); }
  console.log('OK: solo la partita nuova');
})().catch(e => { console.error(e); process.exit(1); });
