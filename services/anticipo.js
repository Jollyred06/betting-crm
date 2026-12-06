/**
 * 🗓️ ⭐ IN ANTICIPO, SULLA CARTA (6 dicembre 2026, Christian: "trovami una soluzione per guadagnare anche dal lunedi' al venerdi'").
 *
 * Le ⭐ escono quasi tutte nel weekend (Serie D, Tercera): ~7 al giorno contro ~1 nei feriali (banca dati, 146 ⭐). Le letture
 * normali guardano solo le prossime 6 ore, quindi nei feriali il CRM non vede MAI le partite della domenica, che i siti italiani
 * pubblicano gia' da giovedi'/venerdi'. Idea: nei feriali alle 19 una lettura delle partite di sabato e domenica, stessa regola
 * delle ⭐ (favorita di Pinnacle, niente pareggio, quota 1,60-3, vantaggio dal 5%, sui 4 siti di Christian).
 * SOLO SULLA CARTA: con giorni di anticipo Pinnacle e' meno precisa e il vantaggio puo' essere solo apparente. Il giudice e' il
 * prezzo di Pinnacle all'ultima lettura prima della partita (pin_history): se il valore alla chiusura e' positivo su ~50 partite,
 * diventano giocate vere (da giocare con calma il giovedi'/venerdi' sera).
 * Costo: 1 credito odss per giorno feriale.
 */
const MY = ['888sport_it', 'eurobet', 'goldbet', 'snai'];
const RULE = { minEdge: 5, minOdd: 1.6, maxOdd: 3, hour: 19 };
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x));
const ROME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' });
function romeParts(ms) { const p = Object.fromEntries(ROME.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return { ymd: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, weekday: p.weekday }; }
const ISO = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
// mezzanotte di Roma di un giorno (ora solare d'inverno +1, legale +2: si prova l'offset che da' davvero le 00 a Roma)
function romeMidnight(ymd) { for (const off of ['+01:00', '+02:00']) { const ms = Date.parse(`${ymd}T00:00:00${off}`); if (romeParts(ms).hour === 0 && romeParts(ms).ymd === ymd) return ms; } return Date.parse(`${ymd}T00:00:00+01:00`); }

/** Puro: la finestra del weekend che arriva (da sabato 00:00 a lunedi' 00:00, ora di Roma) se oggi e' un feriale dalle 19. */
function windowFor(nowMs) {
  const p = romeParts(nowMs), wd = ISO[p.weekday];
  if (!wd || wd > 5) return { skip: 'weekend: ci pensano le letture normali' };
  if (p.hour < RULE.hour) return { skip: `prima delle ${RULE.hour}` };
  const sat = new Date(Date.parse(`${p.ymd}T12:00:00Z`) + (6 - wd) * 86400000).toISOString().slice(0, 10);
  const mon = new Date(Date.parse(`${sat}T12:00:00Z`) + 2 * 86400000).toISOString().slice(0, 10);
  return { from: romeMidnight(sat), to: romeMidnight(mon), sat, today: p.ymd };
}

/** Puro: dalle ⭐ trovate (findSignals) tiene solo quelle con la regola delle ⭐ (favorita di Pinnacle, niente pareggio). */
function starsOf(found) {
  return found.filter(s => {
    if (s.selection === 'draw' || !MY.includes(s.book)) return false;
    const pin = { home: Number(s.pin[0]), draw: Number(s.pin[1]), away: Number(s.pin[2]) };
    const fav = ['home', 'draw', 'away'].reduce((a, b) => (pin[b] < pin[a] ? b : a), 'home');
    return fav === s.selection && s.edge_pct >= RULE.minEdge && s.odd >= RULE.minOdd && s.odd <= RULE.maxOdd;
  });
}

let ensured = false;
async function ensure(pool) {
  if (ensured) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS anticipo_paper (id SERIAL PRIMARY KEY, event_id TEXT NOT NULL, selection TEXT NOT NULL, league TEXT, home TEXT, away TEXT,
    commence_time TIMESTAMPTZ, book TEXT, odd NUMERIC(8,3), fair_prob NUMERIC(8,5), edge_pct NUMERIC(8,3), pin_h NUMERIC(8,3), pin_d NUMERIC(8,3), pin_a NUMERIC(8,3),
    seen_at TIMESTAMPTZ DEFAULT NOW(), UNIQUE (event_id, selection))`);
  ensured = true;
}

/** Nei feriali, una volta dalle 19: legge le partite del weekend e registra le ⭐ in anticipo (la prima volta che si vedono). */
async function maybeScan(pool, c, { nowMs = Date.now(), http, env = process.env } = {}) {
  if (env.ANTICIPO === 'false') return { anticipo: 'spento' };
  const w = windowFor(nowMs); if (w.skip) return { anticipo: w.skip };
  await ensure(pool);
  const done = (await pool.query(`SELECT COUNT(*)::int AS n FROM italia_requests WHERE kind = 'anticipo' AND at >= to_timestamp($1::double precision / 1000)`, [romeMidnight(w.today)])).rows[0].n;
  if (done) return { anticipo: 'lettura di oggi gia\' fatta' };
  const I = require('./italia');
  const records = await I.fetchOdds(pool, c, { bookmakers: ['pinnacle', ...MY].join(','), commence_from: new Date(Math.max(w.from, nowMs)).toISOString(), commence_to: new Date(w.to).toISOString() }, 'anticipo', http);
  // stessa ricerca delle letture normali, ma sulla finestra del weekend e con quote "vecchie" accettate (con giorni di anticipo cambiano di rado)
  const cc = { ...c, books: MY, minLeadMin: 0, windowHours: (w.to - nowMs) / 3600000 + 1, maxStaleMin: 48 * 60, minEdge: RULE.minEdge, minOdd: RULE.minOdd, maxOdd: RULE.maxOdd + 0.0001 };
  const stars = starsOf(I.findSignals(records, cc, nowMs));
  let nuove = 0;
  for (const s of stars) {
    const q = await pool.query(`INSERT INTO anticipo_paper (event_id, selection, league, home, away, commence_time, book, odd, fair_prob, edge_pct, pin_h, pin_d, pin_a)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (event_id, selection) DO NOTHING`,
      [s.event_id, s.selection, s.league, s.home, s.away, s.commence_time, s.book, s.odd, s.fair_prob, s.edge_pct, s.pin[0], s.pin[1], s.pin[2]]);
    nuove += q.rowCount;
  }
  return { anticipo: `letto il weekend del ${w.sat}: ${records.length} quote, ${stars.length} ⭐ (${nuove} nuove)` };
}

const SELS = ['home', 'draw', 'away'];
function fairOf(h, d, a, sel) { const o = [Number(h), Number(d), Number(a)]; if (!o.every(x => x > 1)) return null; const s = o.reduce((x, y) => x + 1 / y, 0); return 1 / o[SELS.indexOf(sel)] / s; }
const outOf = sc => { const m = /^(\d+)-(\d+)$/.exec(String(sc || '')); if (!m) return null; return +m[1] > +m[2] ? 'home' : +m[1] === +m[2] ? 'draw' : 'away'; };

/** Puro: il conto della prova. close = ultima quota Pinnacle prima del calcio d'inizio (dopo la ⭐), score = risultato. */
function summarize(rows) {
  let withClose = 0, clvSum = 0, settled = 0, won = 0, pnl = 0, expected = 0;
  const list = rows.map(r => {
    const fc = r.close ? fairOf(r.close.pin_h, r.close.pin_d, r.close.pin_a, r.selection) : null;
    const clv = fc ? (Number(r.odd) * fc - 1) * 100 : null;
    const out = outOf(r.score), res = out ? (out === r.selection ? 'won' : 'lost') : null;
    if (clv !== null) { withClose++; clvSum += clv; }
    if (res) { settled++; expected += fc || Number(r.fair_prob); if (res === 'won') { won++; pnl += Number(r.odd) - 1; } else pnl -= 1; }
    return { ...r, clv, result: res };
  });
  return { n: rows.length, withClose, clv: withClose ? clvSum / withClose : null, settled, won, expected, pnl, roi: settled ? 100 * pnl / settled : null, list };
}

async function getAnticipo(pool) {
  await ensure(pool);
  const rows = (await pool.query(`SELECT a.*, (SELECT row_to_json(p) FROM (SELECT pin_h, pin_d, pin_a, at FROM pin_history h WHERE h.event_id = a.event_id AND h.at > a.seen_at AND h.at < a.commence_time ORDER BY h.at DESC LIMIT 1) p) AS close,
    (SELECT w.result_score FROM goal_watch w WHERE w.event_id = a.event_id) AS score FROM anticipo_paper a ORDER BY a.commence_time DESC LIMIT 300`).catch(async () =>
    (await pool.query(`SELECT a.*, NULL::json AS close, NULL AS score FROM anticipo_paper a ORDER BY a.commence_time DESC LIMIT 300`)))).rows;
  const s = summarize(rows.map(r => ({ ...r, odd: Number(r.odd), edge_pct: Number(r.edge_pct), fair_prob: Number(r.fair_prob) })));
  return { ...s, list: s.list.slice(0, 40), rule: RULE, since: '2026-12-07' };
}

module.exports = { MY, RULE, windowFor, starsOf, summarize, maybeScan, getAnticipo, romeMidnight, perDay: () => 5 / 7 };
