/**
 * 🔍 CONTROLLA UNA QUOTA (6 dicembre 2026, Christian: "una soluzione per i giorni feriali" → quote maggiorate).
 *
 * I siti italiani pubblicano ogni giorno quote maggiorate (spesso Champions/Europa, martedi'-giovedi'): sono le uniche messe
 * APPOSTA sopra il prezzo giusto, ma non tutte. Christian scrive partita, esito (1/X/2) e quota; il CRM legge il prezzo di
 * Pinnacle (1 credito odss, riusato per 20 minuti), dice se conviene e quanto puntare (1/4 Kelly, massimo 2% della cassa,
 * minimo 1 €, mai oltre il tetto della promo). Ogni controllo resta registrato: dopo un mese sappiamo quanto rendono davvero.
 * Solo 1X2 (niente Over/Under, combinate o marcatori: Pinnacle li quota diversamente o non li quota).
 */
const SELS = ['home', 'draw', 'away'], PICK = { '1': 'home', X: 'draw', '2': 'away' }, SIGN = { home: '1', draw: 'X', away: '2' };
const MY = ['888sport_it', 'eurobet', 'goldbet', 'snai'];
const MAX_PER_DAY = 15, REUSE_MS = 20 * 60000, LOOK_AHEAD_H = 96;
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x));
const STOP = new Set(['fc', 'cf', 'ac', 'as', 'us', 'ss', 'ssc', 'sc', 'cd', 'ud', 'sd', 'afc', 'fk', 'sk', 'club', 'calcio', 'football', 'the', 'de', 'di', 'del', 'la', 'le', 'el', 'vs', 'contro']);
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ');
const words = s => norm(s).split(' ').filter(w => w.length >= 3 && !STOP.has(w));
// nomi italiani → come li scrive il feed (i piu' comuni nelle coppe)
const ALIAS = { barcellona: 'barcelona', siviglia: 'sevilla', monaco: 'munich', bayern: 'bayern', lipsia: 'leipzig', parigi: 'paris', psg: 'paris', marsiglia: 'marseille',
  lisbona: 'lisbon', sporting: 'sporting', porto: 'porto', londra: 'london', tottenham: 'tottenham', inter: 'inter', milan: 'milan', juve: 'juventus', atletico: 'atletico',
  real: 'real', glasgow: 'glasgow', salisburgo: 'salzburg', praga: 'prague', copenaghen: 'copenhagen', bruges: 'brugge', anversa: 'antwerp', eindhoven: 'psv', belgrado: 'belgrade' };
const qWords = s => words(s).map(w => ALIAS[w] || w);

/** Puro: quanto un testo ("Inter Barcellona") somiglia a una partita (0 = per niente). Servono parole di entrambe le squadre. */
function matchScore(query, home, away) {
  const q = qWords(query), hw = words(home), aw = words(away);
  const hit = list => q.filter(w => list.some(x => x.startsWith(w) || w.startsWith(x) && x.length >= 4)).length;
  const h = hit(hw), a = hit(aw);
  return h && a ? h + a + 1 : Math.max(h, a) ? 0.5 * Math.max(h, a) : 0;
}

/** Puro: prezzo giusto (Pinnacle senza margine, potenza come nel resto del CRM), vantaggio e puntata. */
function evaluate({ pin, selection, odd, cassa = 0, maxStake = null }) {
  const { noVigPower } = require('./sharpSignals');
  const fair = noVigPower(pin)[selection], o = Number(odd);
  if (!(fair > 0) || !(o > 1)) return null;
  const edge = (o * fair - 1) * 100, fairOdd = 1 / fair;
  let stake = 0;
  if (edge > 0) {
    const k = (fair * o - 1) / (o - 1);                 // Kelly pieno
    stake = Math.max(1, Math.min(0.25 * k * cassa, 0.02 * cassa));
    if (!(cassa > 0)) stake = 1;
    if (Number(maxStake) > 0) stake = Math.min(stake, Number(maxStake));
    stake = Math.floor(stake + 1e-9);                   // euro interi (vanno bene su tutti i siti), mai sopra il 2% della cassa
    if (stake < 1) stake = 1;
  }
  const verdict = edge >= 3 ? 'gioca' : edge > 0 ? 'poco' : 'no';
  return { fair, fairOdd, edge, stake: verdict === 'no' ? 0 : stake, verdict, minOdd: fairOdd * 1.03 };
}

let ensured = false;
async function ensure(pool) {
  if (ensured) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS odd_checks (id SERIAL PRIMARY KEY, at TIMESTAMPTZ DEFAULT NOW(), query TEXT, event_id TEXT, league TEXT, home TEXT, away TEXT,
    commence_time TIMESTAMPTZ, selection TEXT, book TEXT, odd NUMERIC(8,3), fair_prob NUMERIC(8,5), edge_pct NUMERIC(8,3), stake NUMERIC(8,2), verdict TEXT,
    pin_h NUMERIC(8,3), pin_d NUMERIC(8,3), pin_a NUMERIC(8,3), played_stake NUMERIC(8,2), played_at TIMESTAMPTZ)`);
  ensured = true;
}

let feed = null;   // { at, records }: una lettura vale 20 minuti (un controllo dopo l'altro non spende altri crediti)
async function pinnacleFeed(pool, { nowMs, http, env }) {
  if (feed && nowMs - feed.at < REUSE_MS) return { records: feed.records, reused: true };
  const I = require('./italia'), c = I.cfg(env);
  if (!c.key) throw new Error('chiave odss non impostata');
  const used = (await pool.query(`SELECT COUNT(*)::int AS n FROM italia_requests WHERE kind = 'controllo' AND at >= NOW() - INTERVAL '24 hours'`)).rows[0].n;
  if (used >= MAX_PER_DAY) throw new Error(`già ${used} controlli nelle ultime 24 ore: si riprende domani (crediti)`);
  const records = await I.fetchOdds(pool, c, { bookmakers: 'pinnacle', commence_from: new Date(nowMs + 5 * 60000).toISOString(), commence_to: new Date(nowMs + LOOK_AHEAD_H * 3600000).toISOString() }, 'controllo', http);
  feed = { at: nowMs, records };
  return { records, reused: false };
}

/** Il controllo: { query, pick, odd, book, maxStake, eventId? } → verdetto, oppure le partite candidate se il nome e' ambiguo. */
async function check(pool, input, { nowMs = Date.now(), http, env = process.env } = {}) {
  const sel = PICK[String(input.pick || '').toUpperCase()], odd = Number(String(input.odd || '').replace(',', '.'));
  if (!sel) return { error: 'Scegli 1, X o 2' };
  if (!(odd > 1 && odd < 100)) return { error: 'Scrivi la quota, per esempio 2,60' };
  if (!input.eventId && words(input.query).length < 2) return { error: 'Scrivi le due squadre, per esempio "Inter Barcellona"' };
  await ensure(pool);
  const { records, reused } = await pinnacleFeed(pool, { nowMs, http, env });
  const I = require('./italia');
  const ev = I.mergeWithPinnacle(records).map(r => ({ r, pin: I.trio((r.bookmakers.find(b => b.key === 'pinnacle') || {}).outcomes) })).filter(x => x.pin);
  let pickEv = null, cands = [];
  if (input.eventId) pickEv = ev.find(x => x.r.event_id === input.eventId) || null;
  else {
    cands = ev.map(x => ({ ...x, s: matchScore(input.query, x.r.home_team, x.r.away_team) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s || T(a.r.commence_time) - T(b.r.commence_time));
    if (cands.length && cands[0].s >= 3 && !(cands[1] && cands[1].s === cands[0].s)) pickEv = cands[0];
  }
  if (!pickEv) {
    return { choose: cands.slice(0, 6).map(x => ({ eventId: x.r.event_id, home: x.r.home_team, away: x.r.away_team, league: x.r.league, at: x.r.commence_time })), reused,
      error: cands.length ? null : `Non trovo la partita nelle prossime ${LOOK_AHEAD_H / 24} giorni su Pinnacle: controlla i nomi delle squadre` };
  }
  const { r, pin } = pickEv;
  const cassa = Number(input.cassa) || 0;
  const v = evaluate({ pin, selection: sel, odd, cassa, maxStake: input.maxStake });
  const book = MY.includes(input.book) ? input.book : null;
  const ins = await pool.query(`INSERT INTO odd_checks (query, event_id, league, home, away, commence_time, selection, book, odd, fair_prob, edge_pct, stake, verdict, pin_h, pin_d, pin_a)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [String(input.query || '').slice(0, 120), r.event_id, r.league, r.home_team, r.away_team, r.commence_time, sel, book, odd, v.fair, v.edge, v.stake, v.verdict, pin.home, pin.draw, pin.away]);
  return { id: ins.rows[0].id, reused, home: r.home_team, away: r.away_team, league: r.league, at: r.commence_time, pick: SIGN[sel], odd, book, ...v };
}

async function markPlayed(pool, id, stake) {
  await ensure(pool);
  const st = Number(String(stake || '').replace(',', '.'));
  if (!(st > 0 && st <= 500)) return { error: 'puntata non valida' };
  const q = await pool.query('UPDATE odd_checks SET played_stake = $2, played_at = NOW() WHERE id = $1', [Number(id), st]);
  return { ok: q.rowCount === 1 };
}

const outOf = sc => { const m = /^(\d+)-(\d+)$/.exec(String(sc || '')); if (!m) return null; return +m[1] > +m[2] ? 'home' : +m[1] === +m[2] ? 'draw' : 'away'; };
/** Puro: il conto dei controlli (giocati: soldi veri; tutti quelli "gioca": sulla carta a 1 €). */
function summarize(rows) {
  const done = rows.map(r => ({ ...r, result: outOf(r.score) ? (outOf(r.score) === r.selection ? 'won' : 'lost') : null }));
  const agg = L => { const s = L.filter(x => x.result); return { n: L.length, settled: s.length, won: s.filter(x => x.result === 'won').length,
    pnl1: s.reduce((a, x) => a + (x.result === 'won' ? Number(x.odd) - 1 : -1), 0),
    pnlReal: s.filter(x => Number(x.played_stake) > 0).reduce((a, x) => a + (x.result === 'won' ? (Number(x.odd) - 1) : -1) * Number(x.played_stake), 0) }; };
  return { all: agg(done), good: agg(done.filter(x => x.verdict === 'gioca')), played: agg(done.filter(x => Number(x.played_stake) > 0)), list: done };
}
async function getChecks(pool) {
  await ensure(pool);
  const rows = (await pool.query(`SELECT c.*, (SELECT w.result_score FROM goal_watch w WHERE w.event_id = c.event_id) AS score FROM odd_checks c ORDER BY c.at DESC LIMIT 200`)
    .catch(async () => pool.query('SELECT c.*, NULL AS score FROM odd_checks c ORDER BY c.at DESC LIMIT 200'))).rows;
  const s = summarize(rows);
  return { ...s, list: s.list.slice(0, 20), maxPerDay: MAX_PER_DAY };
}

module.exports = { matchScore, evaluate, check, markPlayed, getChecks, summarize, words, MAX_PER_DAY, _reset: () => { feed = null; ensured = false; } };
