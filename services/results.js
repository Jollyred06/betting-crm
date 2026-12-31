/**
 * Risultati automatici dei segnali I, B e F (vinta / persa) da API-Football (variabile APIFOOTBALL_KEY, piano gratuito).
 * Riserva: se API-Football non risponde (account sospeso, limite, errore) si leggono i campionati principali da
 * football-data.org (stessa chiave FOOTBALL_DATA_KEY della strategia A), con una sola richiesta per tutti i giorni in attesa.
 * I segnali dei campionati minori restano in attesa fino a 7 giorni, finche' API-Football torna disponibile.
 * Una richiesta restituisce tutte le partite di una data: il CRM abbina ogni segnale per orario e nomi delle squadre.
 * Gira dentro lo stesso passo della strategia I, al massimo una volta l'ora e solo se ci sono partite finite da chiudere.
 * Tetto prudente di richieste al giorno (RESULTS_DAILY_CAP, predefinito 80 su 100 del piano gratuito).
 * Il risultato 1X2 e' quello dei 90 minuti (score.fulltime); rinviate o annullate = "void" (non contano).
 * Qualsiasi errore viene registrato (scheda Strategie: stato dei risultati) e non ferma mai il resto.
 */
const axios = require('axios');

const BASE = 'https://v3.football.api-sports.io';
const FD_BASE = 'https://api.football-data.org/v4';
const RAPID_HOST = 'api-football-v1.p.rapidapi.com';
const FINISHED = new Set(['FT', 'AET', 'PEN']);
const VOID = new Set(['PST', 'CANC', 'ABD', 'AWD', 'WO']);
const FD_STATUS = { FINISHED: 'FT', POSTPONED: 'PST', CANCELLED: 'CANC', SUSPENDED: 'ABD', AWARDED: 'AWD' };
const clean = v => String(v || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
const STAKE = 2;

function rcfg(env = process.env) {
  const n = (k, d) => (env[k] !== undefined && env[k] !== '' && !isNaN(Number(env[k])) ? Number(env[k]) : d);
  return {
    // con RAPIDAPI_KEY si passa da RapidAPI (stesso servizio API-Football, ma la richiesta non parte dall'indirizzo condiviso di Render)
    key: clean(env.RAPIDAPI_KEY) || clean(env.APIFOOTBALL_KEY),
    rapid: !!clean(env.RAPIDAPI_KEY),
    fdKey: env.RESULTS_FD === 'false' ? '' : clean(env.FOOTBALL_DATA_KEY),
    dailyCap: n('RESULTS_DAILY_CAP', 80),
    everyMin: n('RESULTS_EVERY_MIN', 60),
    afterMin: n('RESULTS_AFTER_MIN', 150),      // si cerca il risultato 2 ore e mezza dopo il calcio d'inizio
    giveUpHours: n('RESULTS_GIVE_UP_HOURS', 168),   // 7 giorni: se una fonte e' ferma si aspetta che torni
    toleranceMin: n('RESULTS_TOLERANCE_MIN', 20)
  };
}

// ------------------------------------------------------------------------------------------- parte pura (testata)

/** Esito di una scommessa 1X2 dato il punteggio dei 90 minuti. */
function outcome(selection, home, away) {
  const res = home > away ? 'home' : home < away ? 'away' : 'draw';
  return res === selection ? 'won' : 'lost';
}

/** Cerca la partita che corrisponde al segnale (stesso orario entro la tolleranza, stesse squadre; vale anche il nome breve). */
function matchFixture(signal, fixtures, sameTeam, toleranceMin = 20) {
  const t = Date.parse(signal.commence_time);
  const same = (name, team) => [team.name, ...(team.alt || [])].filter(Boolean).some(x => sameTeam(name, x));
  const cands = (fixtures || []).filter(f => {
    const ft = Date.parse(f.fixture && f.fixture.date);
    return Math.abs(ft - t) <= toleranceMin * 60000 && same(signal.home, f.teams.home) && same(signal.away, f.teams.away);
  });
  return cands.length === 1 ? cands[0] : null;     // piu' di un candidato: meglio non indovinare
}

/** Da una partita di API-Football al risultato del segnale, oppure null se non e' ancora finita. */
function settle(signal, fx) {
  const st = fx.fixture && fx.fixture.status && fx.fixture.status.short;
  if (VOID.has(st)) return { result: 'void', score: st };
  if (!FINISHED.has(st)) return null;
  const ft = (fx.score && fx.score.fulltime) || {};
  const h = ft.home ?? (fx.goals && fx.goals.home), a = ft.away ?? (fx.goals && fx.goals.away);
  if (h === null || h === undefined || a === null || a === undefined) return null;
  return { result: outcome(signal.selection, h, a), score: `${h}-${a}` };
}

/** Partita di football-data.org nella stessa forma di API-Football (risultato dei 90 minuti anche con supplementari). */
function fromFootballData(m) {
  const sc = m.score || {}, ft = sc.regularTime || sc.fullTime || {};
  const team = t => ({ name: (t && t.name) || '', alt: [t && t.shortName].filter(Boolean) });
  return {
    fixture: { id: -Number(m.id), date: m.utcDate, status: { short: FD_STATUS[m.status] || m.status } },
    teams: { home: team(m.homeTeam), away: team(m.awayTeam) },
    goals: { home: ft.home ?? null, away: ft.away ?? null },
    score: { fulltime: { home: ft.home ?? null, away: ft.away ?? null } }
  };
}

/** Testo leggibile dell'errore restituito da API-Football (piano, chiave, limite giornaliero). */
function apiError(data) {
  const e = data && data.errors;
  if (!e || (Array.isArray(e) && !e.length) || (typeof e === 'object' && !Object.keys(e).length)) return null;
  return Array.isArray(e) ? e.join('; ') : Object.values(e).join('; ');
}

// ------------------------------------------------------------------------------------------- database e rete

let ready = false;
async function ensureResults(pool) {
  if (ready) return;
  // result_src: chi ha scritto il risultato (mano / hl / fd / af); verify: il controllo dei risultati scritti a mano (1° novembre 2026)
  for (const col of ['result TEXT', 'result_score TEXT', 'settled_at TIMESTAMPTZ', 'af_fixture_id BIGINT', 'result_src TEXT', 'verify JSONB']) {
    await pool.query(`ALTER TABLE italia_signals ADD COLUMN IF NOT EXISTS ${col}`);
  }
  await pool.query(`CREATE TABLE IF NOT EXISTS results_requests (
    id SERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT NOW(), day TEXT, ok BOOLEAN, fixtures INT, note TEXT)`);
  await pool.query(`ALTER TABLE results_requests ADD COLUMN IF NOT EXISTS src TEXT DEFAULT 'af'`);
  // 22/11/2026, una volta sola: Pachuca-Toluca (21/11) era stata segnata "rinviata" dalla riga con l'orario sbagliato del feed (15:15)
  // e l'annullamento era passato anche alle giocate delle 22:50 (partita giocata). Si riaprono tutte, con l'orario giusto.
  try {
    const C = require('./calib'); await C.ensureCalib(pool);
    if (!(await C.loadState(pool, 'fix_pachuca_2211'))) {
      await pool.query(`UPDATE italia_signals SET result = NULL, result_score = NULL, settled_at = NULL, result_src = NULL, verify = NULL, commence_time = '2026-11-21T22:50:00Z'
        WHERE event_id = '130f74b56ba018d6' AND (result = 'void' OR result IS NULL)`);
      await C.saveState(pool, 'fix_pachuca_2211', { at: new Date().toISOString() });
    }
  } catch (e) { /* facoltativo */ }
  ready = true;
}

async function logRequest(pool, day, ok, n, note, src) {
  try { await pool.query(`INSERT INTO results_requests (day, ok, fixtures, note, src) VALUES ($1,$2,$3,$4,$5)`, [day, ok, n, note ? String(note).slice(0, 300) : null, src]); } catch (e) { /* solo registro */ }
}

/** Riserva: tutte le partite dei campionati principali tra due date, con una sola richiesta a football-data.org. */
async function fetchFD(pool, c, from, to, http = axios) {
  let ok = false, n = 0, note = null;
  try {
    const res = await http.get(`${FD_BASE}/matches`, { params: { dateFrom: from, dateTo: to }, headers: { 'X-Auth-Token': c.fdKey }, timeout: 45000 });
    const list = ((res.data && res.data.matches) || []).map(fromFootballData);
    n = list.length; ok = true;
    return list;
  } catch (e) {
    note = (e.response && e.response.data && (e.response.data.message || e.response.data.error)) || e.message;
    return null;
  } finally {
    await logRequest(pool, from === to ? from : `${from}..${to}`, ok, n, note, 'fd');
  }
}

async function fetchDay(pool, c, day, http = axios) {
  let ok = false, n = 0, note = null;
  try {
    const url = c.rapid ? `https://${RAPID_HOST}/v3/fixtures` : `${BASE}/fixtures`;
    const headers = c.rapid ? { 'x-rapidapi-key': c.key, 'x-rapidapi-host': RAPID_HOST } : { 'x-apisports-key': c.key };
    const res = await http.get(url, { params: { date: day, timezone: 'UTC' }, headers, timeout: 45000 });
    const err = apiError(res.data);
    if (err) { note = err; return null; }
    const list = (res.data && res.data.response) || [];
    n = list.length; ok = true;
    return list;
  } catch (e) {
    note = (e.response && e.response.data && (apiError(e.response.data) || e.response.data.message)) || e.message;
    return null;
  } finally {
    await logRequest(pool, day, ok, n, note, 'af');
  }
}

/** Un passo: chiude i segnali con partita finita. Non lancia mai. */
async function settleSignals(pool, { env = process.env, nowMs = Date.now(), http, sameTeam } = {}) {
  const c = rcfg(env);
  if (!c.key && !c.fdKey) return { risultati: 'APIFOOTBALL_KEY non impostata' };
  await ensureResults(pool);
  // segnali dati per "non trovati" quando l'attesa era piu' corta: tornano in attesa finche' sono dentro la finestra
  await pool.query(`UPDATE italia_signals SET result = NULL, settled_at = NULL
    WHERE result = 'notfound' AND commence_time > to_timestamp($1::double precision / 1000) - make_interval(hours => $2::int)`, [nowMs, c.giveUpHours]);
  const last = (await pool.query(`SELECT MAX(at) AS t FROM results_requests`)).rows[0].t;
  if (last && nowMs - Date.parse(last) < c.everyMin * 60000) return { risultati: 'non ancora' };
  const today = (await pool.query(`SELECT COUNT(*)::int AS n FROM results_requests WHERE at >= date_trunc('day', NOW()) AND COALESCE(src, 'af') = 'af'`)).rows[0].n;
  // account API-Football sospeso (dal 16 ottobre 2026 ogni ora la stessa risposta): si riprova solo una volta al giorno
  const lastAF = c.key ? (await pool.query(`SELECT at, note FROM results_requests WHERE COALESCE(src, 'af') = 'af' ORDER BY id DESC LIMIT 1`)).rows[0] : null;
  const afPaused = !!(lastAF && /suspend/i.test(lastAF.note || '') && nowMs - Date.parse(lastAF.at) < 24 * 3600000);
  const useAF = c.key && today < c.dailyCap && !afPaused;
  if (!useAF && !c.fdKey) return { risultati: 'tetto giornaliero' };
  const { rows } = await pool.query(
    `SELECT id, home, away, selection, commence_time, odd FROM italia_signals
     WHERE result IS NULL AND commence_time < to_timestamp($1::double precision / 1000) - make_interval(mins => $2::int)
       AND commence_time > to_timestamp($1::double precision / 1000) - make_interval(hours => $3::int)
     ORDER BY commence_time`, [nowMs, c.afterMin, c.giveUpHours]);
  // segnali troppo vecchi senza abbinamento: "non trovato", per non riprovare all'infinito
  await pool.query(`UPDATE italia_signals SET result = 'notfound', settled_at = NOW()
    WHERE result IS NULL AND commence_time <= to_timestamp($1::double precision / 1000) - make_interval(hours => $2::int)`, [nowMs, c.giveUpHours]);
  if (!rows.length) return { risultati: 'niente da chiudere' };
  const dayOf = r => new Date(r.commence_time).toISOString().slice(0, 10);
  let chiusi = 0, letti = 0;
  const apply = async (list, sigs) => {
    letti += list.length;
    for (const s of sigs) {
      const m = matchFixture(s, list, sameTeam, c.toleranceMin);
      const out = m && settle(s, m);
      if (!out) continue;
      await pool.query(`UPDATE italia_signals SET result = $2, result_score = $3, settled_at = NOW(), af_fixture_id = $4, result_src = 'auto' WHERE id = $1`,
        [s.id, out.result, out.score, m.fixture.id]);
      chiusi++;
    }
  };
  // 1) API-Football: tutti i campionati, una richiesta per giorno. Il piano gratuito legge solo ieri, oggi e domani:
  //    i giorni piu' vecchi si saltano (li copre la riserva), cosi' un giorno vecchio non blocca quelli recenti.
  const fonti = [];
  if (useAF) {
    const minDay = new Date(nowMs - 86400000).toISOString().slice(0, 10);
    for (const day of [...new Set(rows.map(dayOf))].filter(d => d >= minDay).slice(0, 3)) {
      const fx = await fetchDay(pool, c, day, http);
      if (!fx) break;
      await apply(fx, rows.filter(r => dayOf(r) === day));
      if (!fonti.includes('API-Football')) fonti.push('API-Football');
    }
  }
  // 2) Riserva football-data.org per quello che resta (campionati principali): una richiesta per tutti i giorni (massimo 10)
  if (!c.fdKey) return { risultati: fonti.length ? 'fatto' : 'errore', fonte: fonti.join(' + '), partiteLette: letti, chiusi };
  const left = (await pool.query(`SELECT id FROM italia_signals WHERE result IS NULL AND id = ANY($1::int[])`, [rows.map(r => r.id)])).rows.map(r => r.id);
  const todo = rows.filter(r => left.includes(r.id));
  if (!todo.length) return { risultati: 'fatto', fonte: fonti.join(' + '), partiteLette: letti, chiusi };
  const from = dayOf(todo[0]), to = new Date(Math.min(Date.parse(from) + 9 * 86400000, Date.parse(dayOf(todo[todo.length - 1])))).toISOString().slice(0, 10);
  const fd = await fetchFD(pool, c, from, to, http);
  if (!fd) return { risultati: fonti.length ? 'fatto' : 'errore', fonte: fonti.join(' + '), partiteLette: letti, chiusi };
  await apply(fd, todo);
  fonti.push('football-data.org');
  return { risultati: 'fatto', fonte: fonti.join(' + '), partiteLette: letti, chiusi };
}

/**
 * Risultato scritto a mano (serie minori che nessuna fonte gratuita copre): gol dei 90 minuti di casa e trasferta.
 * Vale per tutte le righe della stessa partita (prima uscita e rilettura, ogni esito), e si puo' correggere riscrivendolo.
 */
async function settleItaliaManual(pool, id, homeGoals, awayGoals, { voided = false } = {}) {
  const ok = v => Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 30 && String(v).trim() !== '';
  if (!voided && (!ok(homeGoals) || !ok(awayGoals))) { const e = new Error('Scrivi i gol di tutte e due le squadre (numeri da 0 a 30).'); e.status = 400; throw e; }
  await ensureResults(pool);
  const s = (await pool.query(`SELECT id, event_id, commence_time FROM italia_signals WHERE id = $1`, [id])).rows[0];
  if (!s) { const e = new Error('Segnale non trovato.'); e.status = 404; throw e; }
  if (Date.parse(s.commence_time) > Date.now()) { const e = new Error('La partita non è ancora iniziata.'); e.status = 400; throw e; }
  const rows = (await pool.query(`SELECT id, selection, commence_time FROM italia_signals WHERE event_id = $1`, [s.event_id])).rows.filter(r => require('./samematch').near(r.commence_time, s.commence_time));   // 24/12: solo questa partita, non la rivincita con lo stesso codice
  // partita rinviata o annullata: la giocata viene rimborsata dal bookmaker, quindi non conta (ne' vinta ne' persa)
  if (voided) {
    // 22/11: solo le righe con lo stesso orario (entro 12 ore): se la partita e' stata spostata, le giocate sul nuovo orario restano aperte
    for (const r of rows.filter(x => Math.abs(Date.parse(x.commence_time) - Date.parse(s.commence_time)) < 12 * 3600000)) await pool.query(`UPDATE italia_signals SET result = 'void', result_score = 'rinviata', settled_at = NOW(), result_src = 'mano', verify = NULL WHERE id = $1`, [r.id]);
    return { updated: rows.length, result: 'void', score: 'rinviata' };
  }
  const h = Number(homeGoals), a = Number(awayGoals);
  for (const r of rows) {
    await pool.query(`UPDATE italia_signals SET result = $2, result_score = $3, settled_at = NOW(), result_src = 'mano', verify = NULL WHERE id = $1`, [r.id, outcome(r.selection, h, a), `${h}-${a}`]);
  }
  try { await require('./goals').copyFromSignal(pool, s.event_id, s.commence_time, h, a); } catch (e) { /* le altre giocate si chiudono alla prossima lettura */ }
  const mine = rows.find(r => Number(r.id) === Number(id));
  return { updated: rows.length, result: mine ? outcome(mine.selection, h, a) : null, score: `${h}-${a}` };
}

/**
 * CONTROLLO DEI RISULTATI SCRITTI A MANO (1° novembre 2026). Parte pura (testata): confronta il punteggio scritto con quello ufficiale.
 * Non cambia mai il risultato da solo: se non combacia, l'app chiede a Christian quale tenere.
 */
/**
 * ⏸️ RINVIO (19/12, Christian: «su 888sport porta 26,30, non hanno restituito i 3 € della partita rinviata» -> «prepara»).
 * Regola dei siti italiani: la partita rinviata resta valida se si recupera entro i 3 giorni successivi (fino alle 23:59 del terzo),
 * altrimenti la puntata torna. Nel frattempo i soldi restano fuori dalla cassa, come sul sito.
 */
const RINVIO_DAYS = 3;
const ROME_P = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const romeWall = ms => { const p = Object.fromEntries(ROME_P.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second); };
/** Puro: fino a quando si aspetta il recupero (ms): 23:59:59 ora italiana del terzo giorno dopo la data della partita. */
function rinvioUntil(commence) {
  const t = Date.parse(commence); if (!Number.isFinite(t)) return null;
  const w = new Date(romeWall(t)), endWall = Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() + RINVIO_DAYS + 1) - 1000;
  const guess = endWall - (romeWall(t) - t); return endWall - (romeWall(guess) - guess);
}
/** Puro: segnata «rinviata» e ancora nei 3 giorni (e il rimborso non e' gia' arrivato). */
function pendingVoid(r, nowMs = Date.now()) {
  if (!r || r.result !== 'void' || !/^(rinviata|PST)$/i.test(String(r.result_score || r.score || ''))) return false;
  const v = typeof r.verify === 'string' ? (() => { try { return JSON.parse(r.verify); } catch (e) { return null; } })() : r.verify;
  if (v && v.status === 'rimborsata') return false;
  const u = rinvioUntil(r.commence_time); return u !== null && nowMs <= u;
}
/** Il sito ha gia' restituito la puntata: la rinviata si chiude subito. */
async function refundArrived(pool, id) {
  await ensureResults(pool);
  const s = (await pool.query(`SELECT event_id, commence_time FROM italia_signals WHERE id = $1`, [id])).rows[0];
  if (!s) { const e = new Error('Segnale non trovato.'); e.status = 404; throw e; }
  await pool.query(`UPDATE italia_signals SET verify = jsonb_build_object('status', 'rimborsata', 'at', NOW()) WHERE event_id = $1 AND result = 'void' AND ${require('./samematch').nearSql('commence_time', '$2::timestamptz')}`, [s.event_id, s.commence_time]);
  return { refunded: true };
}

function verifyStatus(mine, official) {
  if (!official || !/^\d+-\d+$/.test(String(mine || ''))) return null;
  return String(mine).replace(/\s/g, '') === official ? 'ok' : 'diff';
}
/** Il punteggio scritto a mano era giusto: si tiene e non si ricontrolla piu'. */
async function keepManual(pool, id) {
  await ensureResults(pool);
  const s = (await pool.query(`SELECT event_id, commence_time FROM italia_signals WHERE id = $1`, [id])).rows[0];
  if (!s) { const e = new Error('Segnale non trovato.'); e.status = 404; throw e; }
  await pool.query(`UPDATE italia_signals SET verify = COALESCE(verify, '{}'::jsonb) || jsonb_build_object('status', 'kept', 'keptAt', NOW()) WHERE event_id = $1 AND ${require('./samematch').nearSql('commence_time', '$2::timestamptz')}`, [s.event_id, s.commence_time]);
  // 31/12: vale anche per pacchetto, doppie chance e doppietta (stessa domanda, una risposta sola)
  try { await require('./goals').decideScore(pool, s.event_id, true); } catch (e) { if (!e.status) console.warn('tieni il mio:', e.message); }
  return { kept: true };
}
/** Partite con il risultato scritto diverso da quello ufficiale, ancora da decidere. */
async function pendingChecks(pool) {
  await ensureResults(pool);
  const { rows } = await pool.query(`SELECT DISTINCT ON (event_id, commence_time) id, event_id, home, away, league, commence_time, result_score, verify FROM italia_signals
    WHERE verify->>'status' = 'diff' AND result_score = verify->>'mine' ORDER BY event_id, commence_time, id`);
  return rows.map(r => ({ id: r.id, match: `${r.home} – ${r.away}`, home: r.home, away: r.away, league: r.league, commence_time: r.commence_time, mine: r.result_score, official: r.verify.official, src: r.verify.src }));
}

/** Stato per l'app: attivo, ultimo esito, eventuale messaggio del piano. */
async function resultsStatus(pool, env = process.env) {
  const c = rcfg(env);
  if (!c.key && !c.fdKey && !env.HIGHLIGHTLY_KEY) return { active: false, text: 'Risultati automatici spenti: manca la variabile APIFOOTBALL_KEY su Render.' };
  try {
    await ensureResults(pool);
    const last = src => pool.query(`SELECT at, ok, fixtures, note FROM results_requests WHERE COALESCE(src, 'af') = $1 ORDER BY id DESC LIMIT 1`, [src]).then(x => x.rows[0]);
    const r = c.key ? await last('af') : null, f = c.fdKey ? await last('fd') : null;
    const h = env.HIGHLIGHTLY_KEY ? await last('hl') : null;
    if (h && h.ok) return { active: true, ok: true, text: `✅ Risultati automatici da Highlightly (ultima lettura: ${h.fixtures} partite, ${h.note || ''}) e football-data.org. Le partite che mancano si scrivono a mano.` };
    if (!r && !f) return { active: true, ok: null, text: 'Risultati automatici: in attesa della prima partita finita.' };
    if (r && r.ok) return { active: true, ok: true, text: `✅ Risultati automatici attivi (ultima lettura: ${r.fixtures} partite).` };
    const why = !c.key ? 'manca APIFOOTBALL_KEY' : /suspend/i.test(r.note || '') ? 'account sospeso' : /access to this date/i.test(r.note || '') ? 'il piano gratuito legge solo ieri e oggi' : (r.note || 'non risponde');
    if (f && f.ok) return { active: true, ok: true, text: `✅ Risultati dei campionati principali da football-data.org (ultima lettura: ${f.fixtures} partite). API-Football: ${why}; gli altri campionati restano in attesa fino a 7 giorni.` };
    if (!r) return { active: true, ok: false, text: `⚠️ Risultati non letti: ${f.note}` };
    const plan = /season|plan/i.test(r.note || '');
    return { active: true, ok: false, text: plan ? `⚠️ Il piano gratuito di API-Football non dà la stagione in corso: ${r.note}` : `⚠️ Risultati non letti: ${r.note}` };
  } catch (e) { return { active: true, ok: false, text: `⚠️ Risultati: ${e.message}` }; }
}

/** Vinte, perse e saldo di carta a puntata fissa (i "void" e i non trovati non contano). */
function resultStats(list, stake = STAKE) {
  const done = list.filter(r => r.result === 'won' || r.result === 'lost');
  const won = done.filter(r => r.result === 'won');
  const pnl = done.reduce((a, r) => a + (r.result === 'won' ? (Number(r.odd) - 1) * stake : -stake), 0);
  return { settled: done.length, won: won.length, lost: done.length - won.length, pnlEur: pnl, roiPct: done.length ? 100 * pnl / (stake * done.length) : null };
}

module.exports = { RINVIO_DAYS, rinvioUntil, pendingVoid, refundArrived, verifyStatus, keepManual, pendingChecks, logRequestPublic: (...a) => logRequest(...a), settleItaliaManual, rcfg, outcome, matchFixture, settle, fromFootballData, apiError, ensureResults, settleSignals, resultsStatus, resultStats, STAKE };
