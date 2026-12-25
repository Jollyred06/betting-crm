'use strict';
/**
 * 🎯 TIRI E XG PER IA BET (25/12/2026, Christian: «come si potrebbe potenziare?» → «prepara»).
 * Dallo storico: con i tiri in porta IA Bet indovina da 0,3 a 1,2 punti in piu' (9.157 partite passate). Li aveva solo per 12 campionati.
 * Con le richieste gratuite che avanzano di Highlightly si leggono le statistiche delle partite finite: 1 richiesta = 1 partita, al massimo
 * STAT_DAY al giorno, prima i campionati dove il CRM trova piu' segnali. I risultati hanno sempre la precedenza (parte tenuta da parte).
 * Nessuna quota entra qui: IA Bet resta indipendente. Se un campionato non ha statistiche (4 prove a vuoto) non si chiede piu' per 30 giorni.
 */
const axios = require('axios');
const BASE = 'https://soccer.highlightly.net/statistics/';
const STAT_DAY = 30, PER_RUN = 6, EMPTY_MAX = 4, MIN_AB = 200;
// questi 12 hanno gia' i tiri di ogni partita, gratis, dallo storico (football-data)
const GIA = new Set(['Germany - Bundesliga', 'Scotland - Premiership', 'Turkey - Süper Lig', 'Netherlands - Eredivisie', 'Spain - La Liga', 'Portugal - Primeira Liga', 'England - Premier League',
  'Italy - Serie A', 'Belgium - Jupiler Pro League', 'France - Ligue 1', 'England - Championship', 'Greece - Super League 1']);
let pausa = 0, last = null, stc = null;

const num = v => { if (v == null || v === '') return null; const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.').replace('%', '').trim()); return Number.isFinite(n) ? n : null; };
/** Puro: dalla risposta di Highlightly {hst, ast, hxg, axg} per la partita (casa, fuori), oppure null se non ci sono dati utili. */
function parse(data, home, away, sameTeam) {
  const L = Array.isArray(data) ? data : data && Array.isArray(data.data) ? data.data : null;
  if (!L || L.length !== 2) return null;
  const nm = x => (x && x.team && (x.team.name || x.team.displayName)) || '';
  const is = (a, b) => a === b || (!!sameTeam && sameTeam(a, b));
  let h = null, a = null;
  // chi e' in casa si decide dai nomi (mai dall'ordine): se non e' sicuro, si lascia perdere
  if (nm(L[0]) === home || nm(L[1]) === away) [h, a] = L; else if (nm(L[1]) === home || nm(L[0]) === away) [a, h] = L;
  else if (is(nm(L[0]), home) && is(nm(L[1]), away)) [h, a] = L; else if (is(nm(L[1]), home) && is(nm(L[0]), away)) [a, h] = L;
  if (!h) return null;
  const get = (t, re) => { const s = (t.statistics || []).find(x => re.test(String(x.displayName || x.name || '').trim())); return s ? num(s.value) : null; };
  const ok = (v, max) => (v != null && v >= 0 && v <= max ? v : null);
  let hst = ok(get(h, /^shots on (target|goal)$/i), 40), ast = ok(get(a, /^shots on (target|goal)$/i), 40), hxg = ok(get(h, /^expected goals( \(xg\))?$/i), 12), axg = ok(get(a, /^expected goals( \(xg\))?$/i), 12);
  if (hst == null || ast == null || hst + ast === 0) hst = ast = null;   // tutto a zero = statistiche mai compilate
  if (hxg == null || axg == null || hxg + axg === 0) hxg = axg = null;
  return hst == null && hxg == null ? null : { hst, ast, hxg, axg };
}

/** Puro: quali partite chiedere. leagues = Map campionato → {score, ok, empty}. Prima i campionati con piu' segnali, poi le piu' recenti. */
function choose(cands, leagues, n) {
  const of = l => leagues.get(l) || { score: 0, ok: 0, empty: 0 }, out = [], perL = new Map();
  const L = cands.filter(c => { const x = of(c.league); return x.score > 0 && !GIA.has(c.league) && !/women|frauen|feminin|femenin|\bu ?(17|18|19|20|21|23)\b/i.test(c.league || '') && !(x.ok === 0 && x.empty >= EMPTY_MAX); })
    .sort((a, b) => of(b.league).score - of(a.league).score || Date.parse(b.kickoff || b.day) - Date.parse(a.kickoff || a.day));
  for (const c of L) {
    if (out.length >= n) break;
    // un campionato mai provato: al massimo 2 richieste per volta, finche' non si sa se le statistiche ci sono
    const k = perL.get(c.league) || 0; if (of(c.league).ok === 0 && k >= 2) continue;
    perL.set(c.league, k + 1); out.push(c);
  }
  return out;
}

/** Quanti segnali degli ultimi 60 giorni per campionato di Highlightly (una squadra uguale = conta). */
function leagueScores(signals, rows, teamKey, nowMs) {
  const w = new Map(), seen = new Set();
  for (const s of signals) { if (seen.has(s.event_id) || nowMs - Date.parse(s.commence_time) > 60 * 86400000) continue; seen.add(s.event_id); for (const n of [s.home, s.away]) { const k = teamKey(n); w.set(k, (w.get(k) || 0) + 1); } }
  const T = new Map(); for (const r of rows) { if (!T.has(r.league)) T.set(r.league, new Set()); T.get(r.league).add(teamKey(r.home)).add(teamKey(r.away)); }
  return new Map([...T].map(([l, ks]) => [l, [...ks].reduce((s, k) => s + (w.get(k) || 0), 0)]));
}

async function collect(pool, { env = process.env, http = axios, nowMs = Date.now() } = {}) {
  const key = env.HIGHLIGHTLY_KEY; if (!key || nowMs < pausa) return {};
  const H = require('./highlightly'), R = require('./results'), B = require('./iabet'), C = require('./iabet-core');
  await H.ensureAll(pool);
  const used = await H.usedToday(pool);
  // le letture dei risultati vengono prima: fino alle 16 UTC se ne tengono da parte 22, poi 8
  const room = H.DAILY_CAP - used - (new Date(nowMs).getUTCHours() < 16 ? 22 : 8);
  if (room < 1) return {};
  const today = (await pool.query(`SELECT COALESCE(SUM(COALESCE(NULLIF(substring(note from 'pagine=([0-9]+)'), '')::int, 1)), 0)::int AS n FROM results_requests WHERE src = 'hl' AND day LIKE 'tiri %' AND at >= date_trunc('day', NOW())`)).rows[0].n;
  const n = Math.min(room, STAT_DAY - today, PER_RUN); if (n < 1) return {};
  const cands = (await pool.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, league, home, away, kickoff, hl_id FROM iab_results WHERE hl_id IS NOT NULL AND stat_at IS NULL AND day >= (NOW() - INTERVAL '10 days')::date`)).rows;
  if (!cands.length) return {};
  const seen = (await pool.query(`SELECT league, COUNT(*) FILTER (WHERE hst IS NOT NULL OR hxg IS NOT NULL)::int AS ok, COUNT(*) FILTER (WHERE hst IS NULL AND hxg IS NULL)::int AS empty FROM iab_results WHERE stat_at > NOW() - INTERVAL '30 days' GROUP BY league`)).rows;
  const score = leagueScores(await require('./sigstore').all(pool, s => nowMs - Date.parse(s.commence_time) < 61 * 86400000), cands, C.teamKey, nowMs);
  const leagues = new Map([...score].map(([l, s]) => [l, { score: s, ok: 0, empty: 0 }]));
  for (const x of seen) leagues.set(x.league, { score: score.get(x.league) || 0, ok: x.ok, empty: x.empty });
  const list = choose(cands, leagues, n); if (!list.length) return {};
  const same = require('./italia').sameTeam; let ok = 0, vuote = 0, chieste = 0, err = null;
  for (const m of list) {
    chieste++;
    let d; try { d = (await http.get(BASE + m.hl_id, { headers: { 'x-rapidapi-key': key }, timeout: 15000 })).data; }
    catch (e) { const st = e.response && e.response.status; if (st === 404) d = []; else { err = String(st || e.message).slice(0, 60); pausa = nowMs + (st === 429 || st === 401 || st === 403 ? 6 : 1) * 3600000; break; } }
    const s = parse(d, m.home, m.away, same) || { hst: null, ast: null, hxg: null, axg: null };
    await pool.query(`UPDATE iab_results SET hst = $4, ast = $5, hxg = $6, axg = $7, stat_at = NOW() WHERE day = $1::date AND home = $2 AND away = $3`, [m.day, m.home, m.away, s.hst, s.ast, s.hxg, s.axg]);
    if (s.hst != null || s.hxg != null) { ok++; B.noteStats(m, s); } else vuote++;
  }
  stc = null; last = { at: new Date(nowMs).toISOString(), ok, vuote, errore: err };
  await R.logRequestPublic(pool, 'tiri ' + new Date(nowMs).toISOString().slice(0, 10), !err, ok, `tiri e xG: ${ok} partite, ${vuote} senza dati${err ? ', errore ' + err : ''} pagine=${chieste}`, 'hl');
  return { tiri: ok, tiriVuote: vuote, ...(err ? { tiriErrore: err } : {}) };
}

/** Per la scheda di IA Bet: quante partite lette, quante con i dati, i campionati. In memoria per 10 minuti. */
async function status(pool, { nowMs = Date.now() } = {}) {
  if (stc && nowMs - stc.at < 600000) return stc.out;
  await require('./highlightly').ensureAll(pool);
  const L = (await pool.query(`SELECT league, COUNT(*) FILTER (WHERE hst IS NOT NULL OR hxg IS NOT NULL)::int AS ok, COUNT(*) FILTER (WHERE hxg IS NOT NULL)::int AS xg, COUNT(*)::int AS n FROM iab_results WHERE stat_at IS NOT NULL GROUP BY league`)).rows;
  const s = k => L.reduce((t, x) => t + x[k], 0);
  const out = { lette: s('n'), conDati: s('ok'), conXg: s('xg'), alGiorno: STAT_DAY, campionati: L.filter(x => x.ok).sort((a, b) => b.ok - a.ok).slice(0, 8).map(x => ({ l: x.league, n: x.ok })), senza: L.filter(x => !x.ok && x.n >= EMPTY_MAX).map(x => x.league).slice(0, 12), ultima: last };
  stc = { at: nowMs, out }; return out;
}
module.exports = { parse, choose, leagueScores, collect, status, GIA, STAT_DAY, MIN_AB, _reset: () => { pausa = 0; stc = null; last = null; } };
