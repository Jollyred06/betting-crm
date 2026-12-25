/**
 * PROVA DI HIGHLIGHTLY (1° novembre 2026): prima di collegarlo ai risultati, si misura se copre le NOSTRE partite.
 * Con la chiave HIGHLIGHTLY_KEY (messa solo su Render) legge le partite di un giorno e le abbina ai segnali italiani di quel giorno:
 * quante trovate, quante con il risultato finale, quali campionati mancano. Una lettura ogni 10 minuti al massimo
 * (piano gratuito: 100 richieste al giorno). Non scrive niente nel database.
 */
const axios = require('axios');
const BASES = ['https://soccer.highlightly.net', 'https://sports.highlightly.net/football'];
let last = null;

const arr = d => (Array.isArray(d) ? d : d && Array.isArray(d.data) ? d.data : []);
const nameOf = t => (t && (t.name || t.displayName || t.shortName)) || '';
/** Punteggio finale di una partita di Highlightly in forma "2-1", oppure null se non e' finita o manca. */
function finalScore(m) {
  const st = m && m.state, desc = String((st && (st.description || st.status)) || m.status || '').toLowerCase();
  // solo i 90 minuti: con supplementari o rigori il punteggio non e' quello della scommessa, si lascia a mano
  if (/extra|penalt|aet|pen\b/.test(desc)) return null;
  const done = /finished|full time|\bft\b|ended/.test(desc);
  const s = (st && st.score && (st.score.current || st.score.fulltime)) || (m.score && (m.score.current || m.score.fulltime)) || null;
  if (!done || !s) return null;
  const txt = typeof s === 'string' ? s : (s.home !== undefined ? `${s.home}-${s.away}` : '');
  const g = txt.match(/(\d+)\s*[-:]\s*(\d+)/);
  return g ? `${g[1]}-${g[2]}` : null;
}

/**
 * Trova la partita di Highlightly per un nostro segnale: prima con tutte e due le squadre; se non basta,
 * stesso orario (entro 20 minuti) e almeno una squadra uguale (i nomi delle serie minori sono scritti in modi diversi).
 */
function findMatch(s, matches, sameTeam) {
  const both = matches.filter(x => sameTeam(s.home, nameOf(x.homeTeam)) && sameTeam(s.away, nameOf(x.awayTeam)));
  if (both.length === 1) return both[0];
  const t = Date.parse(s.commence_time);
  if (!Number.isFinite(t)) return both[0] || null;
  const near = x => { const d = Date.parse(x.date || x.startDate || ''); return Number.isFinite(d) && Math.abs(d - t) <= 20 * 60000; };
  const timed = (both.length ? both : matches.filter(x => sameTeam(s.home, nameOf(x.homeTeam)) || sameTeam(s.away, nameOf(x.awayTeam)))).filter(near);
  return timed.length === 1 ? timed[0] : null;   // piu' di un candidato: meglio non indovinare
}

/** Parte pura (testata): abbina le partite di Highlightly ai segnali di quel giorno. */
function coverage(matches, signals, sameTeam) {
  const events = new Map();
  for (const s of signals) if (!events.has(s.event_id)) events.set(s.event_id, s);
  const rows = [...events.values()].map(s => {
    const m = findMatch(s, matches, sameTeam);
    return { league: s.league, match: `${s.home} – ${s.away}`, found: !!m, score: m ? finalScore(m) : null };
  });
  const missingLeagues = {};
  for (const r of rows.filter(x => !x.found)) missingLeagues[r.league] = (missingLeagues[r.league] || 0) + 1;
  // 22/11: per le partite non trovate, quelle di Highlightly alla stessa ora con un pezzo di nome in comune (per capire se e' un
  // problema di nomi scritti diversamente o se Highlightly proprio non ha quel campionato)
  const words = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !['club', 'futbol', 'football', 'sport', 'united', 'city', 'deportivo', 'athletic', 'atletico', 'real', 'sporting'].includes(w));
  const forse = [];
  for (const s of [...events.values()]) {
    if (findMatch(s, matches, sameTeam)) continue;
    const t = Date.parse(s.commence_time), ws = new Set([...words(s.home), ...words(s.away)]);
    const c = matches.filter(x => { const d = Date.parse(x.date || x.startDate || ''); return Number.isFinite(d) && Math.abs(d - t) <= 20 * 60000; })
      .filter(x => [...words(nameOf(x.homeTeam)), ...words(nameOf(x.awayTeam))].some(w => ws.has(w)));
    forse.push({ league: s.league, nostra: `${s.home} – ${s.away}`, simili: c.slice(0, 3).map(x => `${nameOf(x.homeTeam)} – ${nameOf(x.awayTeam)} (${(x.league && x.league.name) || ''})`) });
  }
  return { partiteHighlightly: matches.length, nostrePartite: rows.length, trovate: rows.filter(r => r.found).length, conRisultato: rows.filter(r => r.score).length,
    campionatiMancanti: Object.entries(missingLeagues).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([l, n]) => `${l} (${n})`), esempi: rows.slice(0, 8),
    nonTrovate: { conSimili: forse.filter(f => f.simili.length).length, senzaSimili: forse.filter(f => !f.simili.length).length, elenco: forse.filter(f => f.simili.length).slice(0, 150) } };
}

async function check(pool, { env = process.env, http = axios, nowMs = Date.now(), day = null } = {}) {
  const key = env.HIGHLIGHTLY_KEY;
  if (!key) return { ok: false, motivo: 'HIGHLIGHTLY_KEY non impostata su Render' };
  if (last && nowMs - last.at < 10 * 60000) return { ...last.out, dallaCopia: true };
  const d = day || new Date(nowMs - 86400000).toISOString().slice(0, 10);   // ieri: partite finite
  let matches = null, base = 'Highlightly', errors = [];
  if (await usedToday(pool) >= DAILY_CAP) return { ok: false, giorno: d, motivo: 'tetto giornaliero di richieste raggiunto: riprova domani' };
  try { matches = await fetchDay(key, d, http, 30); await require('./results').logRequestPublic(pool, 'prova ' + d, true, matches.length, `prova pagine=${matches.pages || 1}`, 'hl'); }
  catch (e) { errors.push(String((e.response && e.response.status) || e.message)); }
  if (!matches) { const out = { ok: false, giorno: d, motivo: 'Highlightly non risponde con questa chiave', errori: errors }; last = { at: nowMs, out }; return out; }
  const I = require('./italia');
  // 22/11: tutte le partite viste quel giorno (goal_watch), prima squadra, non solo quelle con segnale
  const { rows: all } = await pool.query(`SELECT event_id, league, home, away, commence_time FROM goal_watch WHERE commence_time >= $1::date AND commence_time < $1::date + INTERVAL '1 day'`, [d]);
  const rows = all.filter(r => !I.isNoise(r));
  const out = { ok: true, giorno: d, fonte: base, ...coverage(matches, rows, I.sameTeam) };
  last = { at: nowMs, out };
  return out;
}

/** Tutte le partite di un giorno (a pagine da 100). Conta le richieste fatte (pagine) per il tetto giornaliero. */
const DAILY_CAP = 80;   // piano gratuito 100 al giorno: 20 restano di margine (prova manuale, imprevisti)
async function fetchDay(key, day, http, budget = 30) {
  let lastErr = null, pages = 0;
  for (const b of BASES) {
    try {
      const all = [];
      for (let offset = 0; offset < 3000 && pages < budget; offset += 100) {
        const r = await http.get(`${b}/matches`, { params: { date: day, timezone: 'Etc/UTC', limit: 100, offset }, headers: { 'x-rapidapi-key': key }, timeout: 30000 });
        pages++;
        const page = arr(r.data); all.push(...page);
        if (page.length < 100) break;
      }
      all.pages = pages;
      return all;
    } catch (e) { pages++; lastErr = e; }
  }
  if (lastErr) lastErr.pages = pages;
  throw lastErr || new Error('nessuna risposta');
}
/** Richieste a Highlightly gia' fatte oggi (UTC), dal registro. */
async function usedToday(pool) {
  const { rows } = await pool.query(`SELECT COALESCE(SUM(COALESCE(NULLIF(substring(note from 'pagine=([0-9]+)'), '')::int, 1)), 0)::int AS n FROM results_requests WHERE src = 'hl' AND at >= date_trunc('day', NOW())`);
  return rows[0].n;
}

/**
 * RISULTATI AUTOMATICI DA HIGHLIGHTLY (1° novembre 2026). Gira a ogni giro dopo football-data, solo sui segnali ancora senza risultato
 * degli ultimi 3 giorni. Ogni giorno si legge al massimo due volte (dalle 6 del giorno dopo, poi di nuovo dopo 10 ore per le partite
 * della sera): circa 20 richieste al giorno sulle 100 del piano gratuito. Il risultato vale per tutte le righe della stessa partita.
 */
async function settleFromHighlightly(pool, { env = process.env, http = axios, nowMs = Date.now() } = {}) {
  const key = env.HIGHLIGHTLY_KEY;
  if (!key) return { highlightly: 'chiave non impostata' };
  const R = require('./results'), I = require('./italia');
  await R.ensureResults(pool);
  const { rows } = await pool.query(`SELECT id, event_id, selection, home, away, league, commence_time FROM italia_signals
    WHERE (result IS NULL OR result = 'notfound') AND commence_time < to_timestamp($1::double precision / 1000) - INTERVAL '150 minutes'
      AND commence_time > to_timestamp($1::double precision / 1000) - INTERVAL '3 days'`, [nowMs]);
  // ⚽ anche le partite viste per i gol (stesse pagine: nessuna richiesta in piu' per i giorni gia' da leggere)
  const G = require('./goals'), watchRows = await G.pendingWatch(pool, nowMs);
  // 🔍 risultati scritti a mano (o da altre fonti) ancora da confrontare con quello ufficiale, ultimi 3 giorni
  const checkRows = (await pool.query(`SELECT DISTINCT ON (event_id) id, event_id, home, away, league, commence_time, result_score FROM italia_signals
    WHERE result_score ~ '^[0-9]+-[0-9]+$' AND verify IS NULL AND COALESCE(result_src, 'mano') <> 'hl'
      AND commence_time > to_timestamp($1::double precision / 1000) - INTERVAL '3 days' ORDER BY event_id, id`, [nowMs])).rows;
  // ⏸️ 19/12: partite rinviate ancora nei 3 giorni del recupero: si cercano (stesse squadre) nei giorni dopo quello previsto
  const rinvRows = (await pool.query(`SELECT DISTINCT ON (event_id) id, event_id, home, away, league, commence_time, result, result_score, verify FROM italia_signals
    WHERE result = 'void' AND result_score IN ('rinviata', 'PST') AND commence_time > to_timestamp($1::double precision / 1000) - INTERVAL '5 days'
    ORDER BY event_id, id`, [nowMs]).catch(() => ({ rows: [] }))).rows.filter(r => R.pendingVoid(r, nowMs) || (R.rinvioUntil(r.commence_time) || 0) > nowMs - 86400000);
  const dayOf = r => new Date(r.commence_time).toISOString().slice(0, 10);
  const rinvDays = r => { const out = [], t0 = Date.parse(r.commence_time), until = R.rinvioUntil(r.commence_time);
    for (let k = 1; k <= R.RINVIO_DAYS + 1; k++) { const d = new Date(t0 + k * 86400000).toISOString().slice(0, 10); if (Date.parse(d) <= until && Date.parse(d) + 86400000 + 5 * 3600000 <= nowMs) out.push(d); } return out; };
  const rinvByDay = new Map(); for (const r of rinvRows) for (const d of rinvDays(r)) { if (!rinvByDay.has(d)) rinvByDay.set(d, []); rinvByDay.get(d).push(r); }
  if (!rows.length && !watchRows.length && !checkRows.length && !rinvByDay.size) return { highlightly: 'niente da chiudere' };
  const mainDays = new Set([...rows, ...watchRows].map(dayOf));
  const days = [...new Set([...mainDays, ...checkRows.map(dayOf), ...rinvByDay.keys()])].sort();
  let lette = 0, chiuse = 0; const fatti = [];
  for (const day of days) {
    const tries = (await pool.query(`SELECT at FROM results_requests WHERE src = 'hl' AND day = $1 ORDER BY id DESC`, [day])).rows;
    const dayEnd = Date.parse(day + 'T00:00:00Z') + 86400000;
    const first = nowMs >= dayEnd + 5 * 3600000 || nowMs - Date.parse(day) > 30 * 3600000;
    const due = mainDays.has(day)
      ? (tries.length === 0 ? first : tries.length === 1 ? nowMs - Date.parse(tries[0].at) >= 10 * 3600000 : false)
      // giorno con solo controlli: una lettura in piu' al massimo (tre in tutto), mai prima di 6 ore dall'ultima
      : (tries.length === 0 ? first : tries.length < 3 && nowMs - Date.parse(tries[0].at) >= 6 * 3600000);
    if (!due) continue;
    const room = DAILY_CAP - await usedToday(pool);
    if (room < 10) { fatti.push(`${day}: tetto giornaliero`); break; }
    let matches;
    try { matches = await fetchDay(key, day, http, room); }
    catch (e) { await R.logRequestPublic(pool, day, false, 0, `${(e.response && e.response.status) || e.message} pagine=${e.pages || 1}`, 'hl'); continue; }
    lette += matches.length;
    try { await saveAll(pool, day, matches); } catch (e) { /* 🤖 IA Bet: facoltativo */ }
    const sigs = rows.filter(r => new Date(r.commence_time).toISOString().slice(0, 10) === day);
    const byEvent = new Map(); for (const s of sigs) if (!byEvent.has(s.event_id)) byEvent.set(s.event_id, s);
    let n = 0;
    for (const s of byEvent.values()) {
      const m = findMatch(s, matches, I.sameTeam), sc = m && finalScore(m);
      if (!sc) continue;
      const [h, a] = sc.split('-').map(Number);
      const all = (await pool.query(`SELECT id, selection, commence_time FROM italia_signals WHERE event_id = $1`, [s.event_id])).rows.filter(r => require('./samematch').near(r.commence_time, s.commence_time));   // 24/12: mai la rivincita
      for (const r of all) await pool.query(`UPDATE italia_signals SET result = $2, result_score = $3, settled_at = NOW(), result_src = 'hl' WHERE id = $1 AND (result IS NULL OR result = 'notfound')`, [r.id, R.outcome(r.selection, h, a), sc]);
      n++;
    }
    let ng = 0;
    for (const w of watchRows.filter(r => new Date(r.commence_time).toISOString().slice(0, 10) === day)) {
      const m = findMatch(w, matches, I.sameTeam), sc = m && finalScore(m);
      if (sc) { try { await G.officialScore(pool, w.event_id, sc, 'hl', nowMs); ng++; } catch (e) { /* facoltativo */ } }   // ✏️ 18/12: controlla anche quelle scritte a mano
    }
    let nc = 0;
    for (const w of checkRows.filter(r => dayOf(r) === day)) {
      const m = findMatch(w, matches, I.sameTeam), sc = m && finalScore(m), st = R.verifyStatus(w.result_score, sc);
      if (!st) continue;
      await pool.query(`UPDATE italia_signals SET verify = $2 WHERE event_id = $1 AND ${require('./samematch').nearSql('commence_time', '$3::timestamptz')}`, [w.event_id, JSON.stringify({ status: st, mine: w.result_score, official: sc, src: 'Highlightly', at: new Date(nowMs).toISOString() }), w.commence_time]);
      nc++;
    }
    // ⏸️ recuperata entro i 3 giorni: vale il risultato vero (vinta o persa), non piu' «rimborsata»
    let nr = 0;
    for (const w of rinvByDay.get(day) || []) {
      const both = matches.filter(x => I.sameTeam(w.home, nameOf(x.homeTeam)) && I.sameTeam(w.away, nameOf(x.awayTeam))), sc = both.length === 1 && finalScore(both[0]);
      if (!sc) continue;
      const [h, a] = sc.split('-').map(Number);
      for (const r of (await pool.query(`SELECT id, selection, commence_time FROM italia_signals WHERE event_id = $1 AND result = 'void'`, [w.event_id])).rows.filter(x => require('./samematch').near(x.commence_time, w.commence_time)))
        await pool.query(`UPDATE italia_signals SET result = $2, result_score = $3, settled_at = NOW(), result_src = 'hl', verify = $4 WHERE id = $1`,
          [r.id, R.outcome(r.selection, h, a), sc, JSON.stringify({ status: 'recuperata', day, src: 'Highlightly' })]);
      nr++;
    }
    if (nr) n += nr;
    chiuse += n; fatti.push(day);
    await R.logRequestPublic(pool, day, true, matches.length, `${n} partite chiuse su ${byEvent.size}, gol ${ng}, controlli ${nc} pagine=${matches.pages || 1}`, 'hl');
  }
  return fatti.length ? { highlightly: 'fatto', giorni: fatti, partiteLette: lette, partiteChiuse: chiuse } : { highlightly: 'non ancora' };
}

/**
 * 🔍 19/12 (Christian: «fai anche un controllo generale»): i risultati scritti a mano piu' vecchi di 3 giorni non erano mai stati
 * confrontati con quello ufficiale (il controllo guardava solo gli ultimi 3 giorni): 46 giocate con soldi veri. Si confrontano con
 * l'archivio di Highlightly gia' scaricato (iab_results, tutti i risultati del giorno): nessuna richiesta in piu'. Se diverso, va in
 * «🔍 Risultati da ricontrollare» come gli altri (Usa quello ufficiale / Il mio è giusto).
 */
// ⚡ 21/12 (Christian: «controllo approfondito»): questo controllo bloccava il server per ~22 secondi a ogni lettura (ogni 10 minuti):
// rifaceva sempre le stesse partite senza riscontro, e per ognuna rileggeva le date di decine di migliaia di partite dell'archivio.
// Ora: una partita senza riscontro si riprova solo dopo 6 ore, le date dell'archivio si leggono una volta sola, e se l'orario
// d'inizio c'e' basta che sia entro 3 ore (prima 36: migliaia di nomi da confrontare per niente).
const archTried = new Map();
const ARCH_RETRY_MS = 6 * 3600000;
async function verifyFromArchive(pool, { limit = 400, nowMs = Date.now() } = {}) {
  await ensureAll(pool);
  const I = require('./italia'), R = require('./results');
  const all = (await pool.query(`SELECT DISTINCT ON (s.event_id, s.commence_time) s.id, s.event_id, s.home, s.away, s.commence_time, s.result_score FROM italia_signals s
    WHERE s.result_src = 'mano' AND s.result_score ~ '^[0-9]+-[0-9]+$' AND s.verify IS NULL
      AND EXISTS (SELECT 1 FROM iab_days d WHERE d.day = (s.commence_time AT TIME ZONE 'UTC')::date)
    ORDER BY s.event_id, s.commence_time, s.id`)).rows;
  const rows = all.filter(r => !(nowMs - (archTried.get(r.event_id + r.commence_time) || 0) < ARCH_RETRY_MS)).slice(0, limit);
  if (!rows.length) return { controllate: 0 };
  for (const r of rows) archTried.set(r.event_id + r.commence_time, nowMs);
  if (archTried.size > 5000) for (const [k, v] of archTried) if (nowMs - v > ARCH_RETRY_MS) archTried.delete(k);
  const days = [...new Set(rows.map(r => new Date(r.commence_time).toISOString().slice(0, 10)))];
  const arch = (await pool.query(`SELECT day, home, away, hg, ag, kickoff FROM iab_results WHERE day = ANY($1::date[]) OR day = ANY($2::date[])`,
    [days, days.map(d => new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10))])).rows;
  for (const m of arch) { m._k = !!m.kickoff; m._t = m.kickoff ? Date.parse(m.kickoff) : Date.parse(m.day); }
  let ok = 0, diff = 0;
  for (const r of rows) {
    const t = Date.parse(r.commence_time);
    // prima l'orario (veloce: entro 3 ore se c'e' l'inizio, altrimenti 36 ore dal giorno), poi i nomi
    const c = arch.filter(m => Math.abs(m._t - t) < (m._k ? 3 : 36) * 3600000 && I.sameTeam(r.home, m.home) && I.sameTeam(r.away, m.away));
    if (c.length !== 1) continue;
    const sc = `${c[0].hg}-${c[0].ag}`, st = R.verifyStatus(r.result_score, sc);
    if (!st) continue;
    await pool.query(`UPDATE italia_signals SET verify = $2 WHERE event_id = $1 AND verify IS NULL AND ${require('./samematch').nearSql('commence_time', '$3::timestamptz')}`, [r.event_id, JSON.stringify({ status: st, mine: r.result_score, official: sc, src: 'Highlightly (archivio)', at: new Date().toISOString() }), r.commence_time]);
    if (st === 'ok') ok++; else diff++;
  }
  return { controllate: ok + diff, giuste: ok, diverse: diff };
}

// ------------------------------------------------------------------------------------------------------------------
// 🤖 19/12/2026 (IA Bet «con tutti i dati che abbiamo»): le pagine di Highlightly contengono TUTTE le partite del giorno, non solo
// le nostre. Si tengono tutte (iab_results): IA Bet impara la forza di migliaia di squadre, anche dei campionati minori, senza
// nessuna richiesta in piu'. Con le richieste che avanzano (tetto giornaliero) si recuperano anche i giorni passati, uno alla volta.
let allReady = false;
async function ensureAll(pool) {
  if (allReady) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS iab_results (day DATE NOT NULL, league TEXT, home TEXT NOT NULL, away TEXT NOT NULL, hg SMALLINT NOT NULL, ag SMALLINT NOT NULL,
    kickoff TIMESTAMPTZ, PRIMARY KEY (day, home, away))`);
  await pool.query(`CREATE TABLE IF NOT EXISTS iab_days (day DATE PRIMARY KEY, n INT, pages INT, at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  // 🎯 25/12: tiri in porta e xG delle partite finite (services/tiri.js), per IA Bet
  await pool.query(`ALTER TABLE iab_results ADD COLUMN IF NOT EXISTS hl_id BIGINT, ADD COLUMN IF NOT EXISTS hst SMALLINT, ADD COLUMN IF NOT EXISTS ast SMALLINT, ADD COLUMN IF NOT EXISTS hxg REAL, ADD COLUMN IF NOT EXISTS axg REAL, ADD COLUMN IF NOT EXISTS stat_at TIMESTAMPTZ`);
  allReady = true;
}
const leagueName = m => { const l = m && (m.league || m.competition); const c = m && m.country; const n = (l && (l.name || l.displayName)) || ''; const cn = (c && (c.name || c)) || (l && l.country && (l.country.name || l.country)) || '';
  return [typeof cn === 'string' ? cn : '', n].filter(Boolean).join(' - '); };
/** Puro: le partite finite di una pagina di Highlightly, nella forma di iab_results. */
function allFinished(matches) {
  const out = [];
  for (const m of matches || []) {
    const sc = finalScore(m), h = nameOf(m.homeTeam), a = nameOf(m.awayTeam); if (!sc || !h || !a) continue;
    const [hg, ag] = sc.split('-').map(Number), ko = m.date || m.startDate || null;
    out.push({ league: leagueName(m) || null, home: h, away: a, hg, ag, kickoff: ko && Number.isFinite(Date.parse(ko)) ? new Date(ko).toISOString() : null, id: Number.isSafeInteger(Number(m.id)) && Number(m.id) > 0 ? Number(m.id) : null });
  }
  return out;
}
async function saveAll(pool, day, matches) {
  await ensureAll(pool);
  let L = allFinished(matches);
  // si tengono i campionati dove gioca almeno una squadra che il CRM vede da Pinnacle (tutte le partite di quel campionato: servono anche gli avversari)
  try { const rel = await require('./iabet').relevantFn(pool), keep = new Set(); for (const x of L) if (!keep.has(x.league) && (rel(x.home) || rel(x.away))) keep.add(x.league); L = L.filter(x => keep.has(x.league)); } catch (e) { /* senza filtro */ }
  const una = new Set(); L = L.filter(x => { const k = x.home + '|' + x.away; if (una.has(k)) return false; una.add(k); return true; });   // la stessa partita su due pagine
  if (!L.length) { await pool.query(`INSERT INTO iab_days (day, n, pages) VALUES ($1, 0, $2) ON CONFLICT (day) DO UPDATE SET n = GREATEST(iab_days.n, 0), pages = EXCLUDED.pages, at = NOW()`, [day, matches.pages || 1]); return 0; }
  await pool.query(`INSERT INTO iab_results (day, league, home, away, hg, ag, kickoff, hl_id)
    SELECT $1::date, * FROM unnest($2::text[], $3::text[], $4::text[], $5::smallint[], $6::smallint[], $7::timestamptz[], $8::bigint[]) ON CONFLICT (day, home, away) DO UPDATE SET hl_id = EXCLUDED.hl_id WHERE iab_results.hl_id IS NULL`,
    [day, L.map(x => x.league), L.map(x => x.home), L.map(x => x.away), L.map(x => x.hg), L.map(x => x.ag), L.map(x => x.kickoff), L.map(x => x.id)]);
  await pool.query(`INSERT INTO iab_days (day, n, pages) VALUES ($1, $2, $3) ON CONFLICT (day) DO UPDATE SET n = GREATEST(iab_days.n, EXCLUDED.n), pages = EXCLUDED.pages, at = NOW()`, [day, L.length, matches.pages || 1]);
  return L.length;
}
/** Un giorno passato alla volta (il piu' recente che manca, fino a 90 giorni fa), solo se avanzano richieste. */
async function backfillAll(pool, { env = process.env, http = axios, nowMs = Date.now() } = {}) {
  const key = env.HIGHLIGHTLY_KEY; if (!key) return {};
  await ensureAll(pool);
  const room = DAILY_CAP - await usedToday(pool); if (room < 40) return { iaBetStorico: 'tetto' };
  const have = new Set((await pool.query(`SELECT to_char(day, 'YYYY-MM-DD') d FROM iab_days WHERE n > 0 OR at > NOW() - INTERVAL '7 days'`)).rows.map(r => r.d));
  let day = null; for (let i = 2; i <= 90; i++) { const d = new Date(nowMs - i * 86400000).toISOString().slice(0, 10); if (!have.has(d)) { day = d; break; } }
  if (!day) return { iaBetStorico: 'completo' };
  const R = require('./results');
  try {
    const matches = await fetchDay(key, day, http, Math.min(30, room - 20)), n = await saveAll(pool, day, matches);
    await R.logRequestPublic(pool, 'iab ' + day, true, matches.length, `IA Bet storico: ${n} partite finite pagine=${matches.pages || 1}`, 'hl');
    return { iaBetStorico: day, partite: n };
  } catch (e) {
    await R.logRequestPublic(pool, 'iab ' + day, false, 0, `IA Bet storico: ${(e.response && e.response.status) || e.message} pagine=${e.pages || 1}`, 'hl');
    await pool.query(`INSERT INTO iab_days (day, n, pages) VALUES ($1, -1, $2) ON CONFLICT (day) DO UPDATE SET at = NOW()`, [day, e.pages || 1]).catch(() => {});
    return { iaBetStorico: 'errore ' + day };
  }
}

module.exports = { verifyFromArchive, check, coverage, finalScore, findMatch, settleFromHighlightly, usedToday, DAILY_CAP, allFinished, saveAll, backfillAll, ensureAll };
