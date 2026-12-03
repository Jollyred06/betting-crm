'use strict';
/**
 * 🧮 KELLY CORRETTO DAI DATI (3/12/2026, Christian: "2" = il CRM ricalcola da solo).
 * Kelly funziona solo se il vantaggio e' vero. Dal 21/11 la puntata contava il vantaggio al 60% (sotto il 4%) e all'85% (dal 4%):
 * numeri fissi. Ora, ogni settimana, dalle partite chiuse: in ogni fascia di vantaggio, quanto ne resta alla chiusura
 * (valore alla chiusura medio / vantaggio medio segnalato). Backup del 3/12: 3-5% 57%, 5-8% 90%, 8-12% 63%.
 * Solo favorite, mai pareggio, quota 1,60-3 (le ⭐). Prima segnalazione di ogni esito. Mai sopra il 100%, mai sotto il 30%;
 * con meno di 30 partite in una fascia resta il valore fisso di prima.
 */
const BANDS = [{ key: 'sotto4', lo: 0, hi: 4, def: 0.6 }, { key: '4-8', lo: 4, hi: 8, def: 0.85 }, { key: '8-12', lo: 8, hi: 12, def: 0.85 }, { key: '12+', lo: 12, hi: 1e9, def: 0.85 }];
const MIN_N = 30, LO = 0.3, HI = 1, VERSION = 1, WEEK = 7 * 86400000;
const bandOf = e => BANDS.find(b => e >= b.lo && e < b.hi) || BANDS[BANDS.length - 1];

/** Puro. rows: { event_id, selection, created_at, edge_pct, clv_pct, odd, pin_h, pin_d, pin_a } */
function calibrate(rows) {
  const seen = new Set(), acc = new Map(BANDS.map(b => [b.key, { n: 0, edge: 0, clv: 0 }]));
  const T = v => (v instanceof Date ? v.getTime() : Date.parse(String(v)));
  for (const r of [...rows].sort((a, b) => T(a.created_at) - T(b.created_at))) {
    const k = r.event_id + '|' + r.selection; if (seen.has(k)) continue; seen.add(k);
    if (r.selection === 'draw' || r.clv_pct == null) continue;
    const e = Number(r.edge_pct), c = Number(r.clv_pct), o = Number(r.odd);
    if (!(e > 0) || !Number.isFinite(c) || !(o >= 1.6 && o <= 3)) continue;
    const h = Number(r.pin_h), d = Number(r.pin_d), a = Number(r.pin_a);
    if (h > 1 && d > 1 && a > 1) { const mine = r.selection === 'home' ? h : a, other = r.selection === 'home' ? a : h; if (mine > other) continue; }   // solo la favorita
    const x = acc.get(bandOf(e).key); x.n++; x.edge += e; x.clv += c;
  }
  const bands = BANDS.map(b => {
    const x = acc.get(b.key), raw = x.n && x.edge > 0 ? x.clv / x.edge : null, ok = x.n >= MIN_N && raw != null;
    return { key: b.key, lo: b.lo, hi: b.hi === 1e9 ? null : b.hi, n: x.n, edgePct: x.n ? Math.round(x.edge / x.n * 10) / 10 : null, clvPct: x.n ? Math.round(x.clv / x.n * 10) / 10 : null,
      kept: raw == null ? null : Math.round(raw * 100) / 100, factor: ok ? Math.round(Math.min(HI, Math.max(LO, raw)) * 100) / 100 : b.def, fromData: ok };
  });
  return { bands, version: VERSION };
}

/** Puro: il fattore per un vantaggio (frazione, es. 0.065) con la tabella dei fattori. */
function factorFor(edge, cal) {
  const e = Number(edge) * 100, b = bandOf(e), row = cal && Array.isArray(cal.bands) ? cal.bands.find(x => x.key === b.key) : null;
  return row && row.factor > 0 ? row.factor : b.def;
}

async function getKellyCal(pool, { nowMs = Date.now(), force = false } = {}) {
  const C = require('./calib'); await C.ensureCalib(pool);
  const sv = await C.loadState(pool, 'kelly_cal').catch(() => null);
  if (!force && sv && sv.version === VERSION && nowMs - Date.parse(sv.updatedAt) < WEEK) return sv;
  const rows = (await pool.query(`SELECT event_id, selection, created_at, edge_pct, clv_pct, odd, pin_h, pin_d, pin_a FROM italia_signals WHERE clv_pct IS NOT NULL`)).rows;
  const val = { ...calibrate(rows), updatedAt: new Date(nowMs).toISOString() };
  await C.saveState(pool, 'kelly_cal', val).catch(() => {});
  return val;
}

/** 3/12 (Christian, "vai"): il valore alla chiusura sito per sito (solo i suoi 4), sulle stesse partite delle ⭐ allargate
 *  (favorita, mai pareggio, quota 1,60-3, vantaggio dal 3%). Backup del 3/12: Goldbet +1,6% contro +5,5/6% degli altri. Solo misura. */
const MY_BOOKS = { '888sport_it': '888sport', '888sport': '888sport', eurobet: 'Eurobet', goldbet: 'Goldbet', snai: 'Snai' };
function bookClv(rows) {
  const seen = new Set(), acc = new Map(Object.values(MY_BOOKS).map(n => [n, { n: 0, clv: 0, pos: 0 }]));
  const T = v => (v instanceof Date ? v.getTime() : Date.parse(String(v)));
  for (const r of [...rows].sort((a, b) => T(a.created_at) - T(b.created_at))) {
    const k = r.event_id + '|' + r.selection; if (seen.has(k)) continue; seen.add(k);
    const name = MY_BOOKS[String(r.book || '').toLowerCase().replace(/[^a-z0-9_]/g, '')]; if (!name) continue;
    if (r.selection === 'draw' || r.clv_pct == null) continue;
    const e = Number(r.edge_pct), c = Number(r.clv_pct), o = Number(r.odd);
    if (!(e >= 3) || !Number.isFinite(c) || !(o >= 1.6 && o <= 3)) continue;
    const h = Number(r.pin_h), a = Number(r.pin_a); if (h > 1 && a > 1 && (r.selection === 'home' ? h > a : a > h)) continue;
    const x = acc.get(name); x.n++; x.clv += c; if (c > 0) x.pos++;
  }
  return [...acc.entries()].map(([book, x]) => ({ book, n: x.n, clvPct: x.n ? Math.round(x.clv / x.n * 10) / 10 : null, positivePct: x.n ? Math.round(100 * x.pos / x.n) : null }));
}
async function getBookClv(pool) {
  const rows = (await pool.query(`SELECT event_id, selection, created_at, book, edge_pct, clv_pct, odd, pin_h, pin_a FROM italia_signals WHERE clv_pct IS NOT NULL`)).rows;
  return { books: bookClv(rows), target: 50, updatedAt: new Date().toISOString() };
}

module.exports = { calibrate, factorFor, getKellyCal, bookClv, getBookClv, BANDS, MIN_N };
