'use strict';
/**
 * 🏀 BASKET SULLA CARTA (1/12/2026, Christian: "facciamola adesso").
 * Stesso metodo delle ⭐ del calcio, ma con 2 esiti (niente pareggio): vincente ("moneyline") sui suoi siti contro il prezzo
 * giusto di Pinnacle senza margine (metodo power). Si salva ogni esito con vantaggio dal 3% su un suo sito; "⭐ basket" =
 * favorita, vantaggio dal 5%, quota 1,60-3 (come il canone). Solo misura: niente soldi veri, niente avvisi.
 * Letture: chiave ODSS_BASKET_KEY (stesso account del calcio, stesse 500 richieste), al massimo 2 al giorno nei feriali
 * (dalle 17), a distanza di almeno 3 ore. Valore alla chiusura = quota presa contro l'ULTIMA lettura di Pinnacle prima
 * della partita (non e' la chiusura vera: e' la migliore possibile con 2 letture). Risultati: The Odds API (scores),
 * una volta al giorno, solo per NBA, Eurolega e NCAA se ci sono partite da chiudere (2 crediti per campionato).
 */
const axios = require('axios');
const T = x => new Date(x).getTime();
const MY = ['888sport_it', 'eurobet', 'goldbet', 'snai'];
const NAMES = { '888sport_it': '888sport', eurobet: 'Eurobet', goldbet: 'Goldbet', snai: 'Snai' };
const RULE = { store: 3, star: 5, minOdd: 1.6, maxOdd: 3, maxEdge: 25 };
const SCORE_KEYS = { NBA: 'basketball_nba', Euroleague: 'basketball_euroleague', NCAAB: 'basketball_ncaab', NCAA: 'basketball_ncaab' };   // il fornitore scrive il college sia "NCAAB" sia "NCAA" (2/12)
const ROME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: 'numeric', hourCycle: 'h23', weekday: 'short' });
const romeParts = ms => Object.fromEntries(ROME.formatToParts(new Date(ms)).map(p => [p.type, p.value]));

/** Prezzo giusto a 2 esiti, metodo power (come il calcio). */
function fair2(h, a) {
  const q = [1 / h, 1 / a]; if (!(h > 1 && a > 1)) return null;
  if (q[0] + q[1] <= 1) { const s = q[0] + q[1]; return [q[0] / s, q[1] / s]; }
  let lo = 1, hi = 30; for (let i = 0; i < 100; i++) { const c = (lo + hi) / 2; if (q[0] ** c + q[1] ** c > 1) lo = c; else hi = c; }
  const c = (lo + hi) / 2, r = [q[0] ** c, q[1] ** c], s = r[0] + r[1]; return [r[0] / s, r[1] / s];
}
// 2/12 (backup di Christian): il fornitore manda anche le quote di tempi/quarti e del live con lo stesso event_id. Senza filtro si
// confrontava la quota della partita intera con un Pinnacle di un altro mercato: vantaggi finti del 16-24% e due "prezzi giusti" diversi
// nella stessa lettura (Michigan State–Minnesota 32% e 22% a 8 secondi). Come nel calcio: solo partita intera, prima dell'inizio.
// 3/12: non so ancora come il fornitore scrive la partita intera nel basket (full_time, match, con supplementari...): invece di
// pretendere "full_time" si scartano solo i pezzi di partita (tempi, quarti) e il live. Le etichette viste si salvano (diag).
const PART = /half|quarter|^q[1-4]|^h[12]$|[1-4](st|nd|rd|th)|period_?[1-4]|^p[1-4]$|1h|2h|inning/i;
const mainOf = records => (records || []).filter(r => r && (!r.market || r.market === 'moneyline') && !PART.test(String(r.period || ''))
  && !PART.test(String(r.scope || '')) && !/live|inplay|in_play/i.test(String(r.state || '')));
/** Puro: le etichette viste in una lettura (per capire cosa manda il fornitore) e il vantaggio piu' alto trovato. */
function diagOf(records, sig) {
  const cnt = k => { const m = {}; for (const r of records || []) { const v = String(r[k] == null ? '-' : r[k]); m[v] = (m[v] || 0) + 1; } return m; };
  const tops = (sig || []).map(x => x.edge_pct).sort((a, b) => b - a).slice(0, 3);
  return { records: (records || []).length, main: mainOf(records).length, events: new Set(mainOf(records).map(r => r.event_id)).size,
    market: cnt('market'), scope: cnt('scope'), period: cnt('period'), state: cnt('state'), signals: (sig || []).length, topEdges: tops };
}
const RULE_V = 2;   // le partite salvate prima della correzione restano in archivio ma non entrano nei conti
const outOf = (b, side) => { const o = b && b.outcomes; if (!o) return null; const v = Number(side === 'home' ? (o.HOME ?? o.home ?? o['1']) : (o.AWAY ?? o.away ?? o['2'])); return v > 1 ? v : null; };

/** Parte pura: dalle quote grezze ai segnali (miglior sito suo per ogni esito, con il vantaggio sopra la soglia). */
function analyze(records, myBooks = MY) {
  const ev = new Map();
  for (const r of mainOf(records)) { const k = r.event_id; if (!ev.has(k)) ev.set(k, { ...r, bookmakers: [] }); ev.get(k).bookmakers.push(...(r.bookmakers || [])); }
  const out = [];
  for (const e of ev.values()) {
    const pin = e.bookmakers.find(b => String(b.key).toLowerCase() === 'pinnacle'); if (!pin) continue;
    const ph = outOf(pin, 'home'), pa = outOf(pin, 'away'), f = fair2(ph, pa); if (!f) continue;
    for (const [i, side] of [[0, 'home'], [1, 'away']]) {
      let best = null;
      for (const b of e.bookmakers) { if (!myBooks.includes(String(b.key))) continue; const o = outOf(b, side); if (o && (!best || o > best.odd)) best = { book: String(b.key), odd: o }; }
      if (!best) continue;
      const edge = (best.odd * f[i] - 1) * 100; if (edge < RULE.store || edge > RULE.maxEdge) continue;
      const fav = f[i] > f[1 - i];
      out.push({ event_id: e.event_id, side, league: e.league || '', home: e.home_team, away: e.away_team, commence_time: e.commence_time, book: best.book, odd: best.odd,
        pin_odd: i ? pa : ph, fair_prob: f[i], edge_pct: Math.round(edge * 100) / 100, fav, star: fav && edge >= RULE.star && best.odd >= RULE.minOdd && best.odd <= RULE.maxOdd });
    }
  }
  return out;
}
/** Il prezzo giusto di Pinnacle di adesso per ogni esito (per il valore alla chiusura). */
function fairNow(records) {
  const m = new Map();
  for (const r of mainOf(records)) { if (m.has(r.event_id + '|home')) continue; const pin = (r.bookmakers || []).find(b => String(b.key).toLowerCase() === 'pinnacle'); const f = pin && fair2(outOf(pin, 'home'), outOf(pin, 'away')); if (f) { m.set(r.event_id + '|home', f[0]); m.set(r.event_id + '|away', f[1]); } }
  return m;
}

let ensured = false;
async function ensure(pool) {
  if (ensured) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS basket_signals (id SERIAL PRIMARY KEY, event_id TEXT NOT NULL, side TEXT NOT NULL, league TEXT, home TEXT, away TEXT,
    commence_time TIMESTAMPTZ, book TEXT, odd NUMERIC, pin_odd NUMERIC, fair_prob NUMERIC, edge_pct NUMERIC, fav BOOLEAN, star BOOLEAN,
    last_fair_prob NUMERIC, last_seen TIMESTAMPTZ, result TEXT, score TEXT, settled_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE (event_id, side))`);
  await pool.query(`ALTER TABLE basket_signals ADD COLUMN IF NOT EXISTS rule_v INT DEFAULT 1`);
  ensured = true;
}

/** Lettura del basket nei feriali, alle 17 e alle 22 (1/12, Christian): alle 17 le partite europee della sera e le prime
 *  quote NBA, alle 22 il prezzo di Pinnacle a 3-4 ore dalle partite NBA (e orario comodo per giocare) (valore alla chiusura piu' vero). */
const SLOTS = [17, 22];
// 6/12 (Christian: "il basket lo togliamo?" → "ok fai tu"): letture FERMATE. In 6 letture dal 2/12 (~600 partite l'una) un solo
// segnale (Debreceni 1,28, campionato senza risultati). Archivio intatto.
const STOPPED = { since: '2026-12-06', why: 'in 6 letture (circa 600 partite l\'una) un solo segnale: i siti italiani copiano subito le quote del basket' };
const activeSlots = () => STOPPED ? [] : SLOTS;
async function maybeScan(pool, c, { nowMs = Date.now(), http, env = process.env } = {}) {
  if (!env.ODSS_BASKET_KEY) return { basket: 'chiave basket non impostata' };
  if (STOPPED && env.BASKET_RESUME !== 'true') return { basket: `fermo dal ${STOPPED.since}` };   // BASKET_RESUME=true su Render per riaccenderlo
  const p = romeParts(nowMs), h = Number(p.hour);
  if (['Sat', 'Sun'].includes(p.weekday)) return { basket: 'weekend: niente basket' };
  const slot = [...SLOTS].reverse().find(x => h >= x);
  if (slot === undefined) return { basket: 'prima delle 17' };
  await ensure(pool);
  // gia' letto in questa fascia? (dall'ora della fascia, ora italiana, cioe' nelle ultime (h - slot) ore e qualche minuto)
  const sinceMs = nowMs - ((h - slot) * 60 + new Date(nowMs).getUTCMinutes() + 1) * 60000;
  const r = (await pool.query(`SELECT MAX(at) AS last FROM italia_requests WHERE kind = 'basket'`)).rows[0];
  if (r.last && T(r.last) >= sinceMs) return { basket: `lettura delle ${slot} già fatta` };
  const I = require('./italia');
  const rec = await I.fetchOdds(pool, { ...c, key: env.ODSS_BASKET_KEY }, { sport: 'basket', market: 'moneyline', bookmakers: ['pinnacle', ...MY].join(','),
    commence_from: new Date(nowMs + 30 * 60000).toISOString(), commence_to: new Date(nowMs + 30 * 3600000).toISOString(), limit: 5000 }, 'basket', http);
  const sig = analyze(rec), now = fairNow(rec);
  for (const s of sig) await pool.query(`INSERT INTO basket_signals (event_id, side, league, home, away, commence_time, book, odd, pin_odd, fair_prob, edge_pct, fav, star, last_fair_prob, last_seen, rule_v)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$10,NOW(),$14) ON CONFLICT (event_id, side) DO NOTHING`,
    [s.event_id, s.side, s.league, s.home, s.away, s.commence_time, s.book, s.odd, s.pin_odd, s.fair_prob, s.edge_pct, s.fav, s.star, RULE_V]);
  // ultima lettura di Pinnacle prima della partita: aggiorna il "prezzo di chiusura" delle partite gia' salvate e non ancora iniziate
  for (const [k, f] of now) { const [ev, side] = k.split('|'); await pool.query(`UPDATE basket_signals SET last_fair_prob = $3, last_seen = NOW() WHERE event_id = $1 AND side = $2 AND commence_time > NOW()`, [ev, side, f]); }
  const d = { ...diagOf(rec, sig), at: new Date(nowMs).toISOString(), slot };
  try { const C = require('./calib'); await C.ensureCalib(pool); await C.saveState(pool, 'basket_diag', d); } catch (e) { /* solo diagnosi */ }
  return { basket: `letto: ${rec.length} quote (${d.main} di partita intera prima dell'inizio), ${sig.length} con vantaggio` };
}

const normTeam = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\b(fc|bc|bk|kk|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
const sameTeam = (a, b) => { a = normTeam(a); b = normTeam(b); if (!a || !b) return false; if (a === b || a.includes(b) || b.includes(a)) return true; const wa = new Set(a.split(' ').filter(w => w.length > 3)); return b.split(' ').some(w => w.length > 3 && wa.has(w)); };
/** Parte pura: risultato di un segnale dai punteggi di The Odds API. */
function resultOf(sig, games) {
  const t = T(sig.commence_time);
  const g = (games || []).find(x => x.completed && Math.abs(T(x.commence_time) - t) < 12 * 3600000 && sameTeam(x.home_team, sig.home) && sameTeam(x.away_team, sig.away));
  if (!g || !Array.isArray(g.scores)) return null;
  const sc = n => Number((g.scores.find(s => s.name === n) || {}).score);
  const hs = sc(g.home_team), as = sc(g.away_team); if (!Number.isFinite(hs) || !Number.isFinite(as) || hs === as) return null;
  return { result: (hs > as) === (sig.side === 'home') ? 'won' : 'lost', score: `${hs}-${as}` };
}

/** Chiusura dei risultati: una volta al giorno, solo i campionati che hanno partite da chiudere. */
let lastSettle = 0;
async function settle(pool, { nowMs = Date.now(), http = axios, env = process.env } = {}) {
  if (!env.ODDS_API_KEY || nowMs - lastSettle < 20 * 3600000) return { basketRisultati: 'non ora' };
  await ensure(pool);
  const open = (await pool.query(`SELECT * FROM basket_signals WHERE result IS NULL AND commence_time < NOW() - INTERVAL '4 hours' AND commence_time > NOW() - INTERVAL '3 days'`)).rows;
  await pool.query(`UPDATE basket_signals SET result = 'nd' WHERE result IS NULL AND commence_time <= NOW() - INTERVAL '3 days'`);
  lastSettle = nowMs;
  const leagues = [...new Set(open.map(s => s.league).filter(l => SCORE_KEYS[l]))]; let n = 0;
  const keys = [...new Set(leagues.map(l => SCORE_KEYS[l]))];
  for (const k of keys) {
    try {
      const r = await http.get(`https://api.the-odds-api.com/v4/sports/${k}/scores`, { params: { apiKey: env.ODDS_API_KEY, daysFrom: 3 }, timeout: 20000 });
      for (const s of open.filter(x => SCORE_KEYS[x.league] === k)) { const res = resultOf(s, r.data); if (res) { await pool.query(`UPDATE basket_signals SET result = $2, score = $3, settled_at = NOW() WHERE id = $1`, [s.id, res.result, res.score]); n++; } }
    } catch (e) { console.warn('basket risultati:', e.message); }
  }
  return { basketRisultati: `${n} chiuse (${leagues.join(', ') || 'nessun campionato'})` };
}

/** Parte pura: il riassunto per la pagina. */
function summarize(rows) {
  const g = xs => { const c = xs.filter(x => x.result === 'won' || x.result === 'lost'), m = xs.filter(x => Number(x.last_fair_prob) > 0 && x.last_seen && T(x.last_seen) > T(x.created_at) + 60000);
    return { n: xs.length, settled: c.length, won: c.filter(x => x.result === 'won').length, expected: Math.round(c.reduce((a, x) => a + Number(x.fair_prob), 0) * 10) / 10,
      pnl: Math.round(c.reduce((a, x) => a + (x.result === 'won' ? Number(x.odd) - 1 : -1), 0) * 100) / 100,
      roiPct: c.length ? Math.round(1000 * c.reduce((a, x) => a + (x.result === 'won' ? Number(x.odd) - 1 : -1), 0) / c.length) / 10 : null,
      measured: m.length, clvPct: m.length ? Math.round(100 * m.reduce((a, x) => a + (Number(x.odd) * Number(x.last_fair_prob) - 1) * 100, 0) / m.length) / 100 : null }; };
  return { all: g(rows), star: g(rows.filter(r => r.star)), books: Object.fromEntries(MY.map(b => [NAMES[b], g(rows.filter(r => r.book === b))])),
    leagues: Object.entries(rows.reduce((a, r) => (a[r.league] = (a[r.league] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1]).slice(0, 8),
    recent: rows.slice(0, 15).map(r => ({ league: r.league, home: r.home, away: r.away, side: r.side, book: NAMES[r.book] || r.book, odd: Number(r.odd), edge: Number(r.edge_pct), star: r.star, commence_time: r.commence_time, result: r.result, score: r.score })) };
}
async function getBasket(pool) {
  await ensure(pool);
  const all = (await pool.query(`SELECT * FROM basket_signals ORDER BY commence_time DESC, id DESC LIMIT 2000`)).rows;
  const rows = all.filter(r => Number(r.rule_v || 1) >= RULE_V);
  let lastRead = null; try { lastRead = await require('./calib').loadState(pool, 'basket_diag'); } catch (e) { /* facoltativo */ }
  return { ...summarize(rows), oldExcluded: all.length - rows.length, lastRead, rule: RULE, on: !!process.env.ODSS_BASKET_KEY && !STOPPED, stopped: STOPPED };
}

module.exports = { SLOTS, STOPPED, activeSlots, fair2, mainOf, diagOf, RULE_V, analyze, fairNow, resultOf, sameTeam, summarize, maybeScan, settle, getBasket, RULE };
