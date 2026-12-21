/**
 * 🧭 21/12 (Christian: «ok fatto», chiave ODDSPAPI_KEY su Render): quarto giudice IN PROVA, solo misura.
 * OddsPapi (piano gratuito: 250 richieste al mese) dà le quote di Singbet (bookmaker asiatico «furbo», come Pinnacle)
 * e di Betfair Exchange (il mercato vero). Per ogni ⭐ il CRM chiede una volta le loro quote e salva quanto vale la
 * nostra quota contro di loro (senza margine). Nessuna puntata e nessuna regola cambia: dopo 2-3 settimane si guarda
 * su quante ⭐ ci sono davvero e se le ⭐ «confermate» hanno piu' valore (⚡ Decisioni).
 *
 * Conto delle richieste: una lista delle partite ogni 6 ore (solo quelle con Singbet o Betfair) + una richiesta per ⭐.
 * Tetto di sicurezza: 230 al mese (sotto le 250 gratuite); oltre, si ferma fino al mese dopo.
 */
const axios = require('axios');

const BASE = 'https://api.oddspapi.io/v4';
const BOOKS = ['singbet', 'betfair-ex'];
const MONTH_CAP = 230;
const FIX_EVERY_MS = 6 * 3600000;
const AHEAD_H = 12;          // si controllano le ⭐ che iniziano entro 12 ore
const PER_RUN = 6;           // al massimo 6 richieste di quote per giro
const LOOK = 30;             // ⭐ guardate per giro (abbinarle alla lista non costa richieste)
const MARKET_1X2 = '101';    // Full Time Result; esiti 101 = 1, 102 = X, 103 = 2
const OUT = { home: '101', draw: '102', away: '103' };

let fixCache = null;         // { at, to, list: [{ id, p1, p2, t }] }
let ensured = false;

async function ensure(pool) {
  if (ensured) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS papi_requests (id SERIAL PRIMARY KEY, at TIMESTAMPTZ DEFAULT NOW(), kind TEXT, status INTEGER, note TEXT)`);
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS sing_edge NUMERIC');   // vantaggio % della nostra quota contro Singbet senza margine
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS bf_edge NUMERIC');     // ... contro Betfair Exchange
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS papi_at TIMESTAMPTZ');
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS papi_note TEXT');
  ensured = true;
}

/** Puro: vantaggio % di `odd` sull'esito `sel` contro le tre quote h/d/a senza margine (null se mancano). */
function edgeVs(odd, sel, q) {
  if (!Array.isArray(q)) return null;
  const [h, d, a] = q.map(Number);
  if (!(h > 1 && d > 1 && a > 1) || !(Number(odd) > 1)) return null;
  const s = 1 / h + 1 / d + 1 / a, p = { home: 1 / h, draw: 1 / d, away: 1 / a }[sel];
  if (p == null) return null;
  return Math.round((Number(odd) * (p / s) - 1) * 1000) / 10;
}

/** Puro: le quote 1X2 [1, X, 2] di un bookmaker dalla risposta di /odds (chiave «singbet» o «singbet+qualcosa»), o null. */
function quotesOf(data, book) {
  const B = (data && data.bookmakerOdds) || {};
  const k = Object.keys(B).find(x => x === book || x.startsWith(book + '+'));
  const m = k && B[k] && B[k].markets && B[k].markets[MARKET_1X2];
  if (!m || !m.outcomes) return null;
  const px = id => { const o = m.outcomes[id]; const pl = o && o.players && (o.players['0'] || Object.values(o.players)[0]); return pl && pl.active !== false ? Number(pl.price) : NaN; };
  const q = [px(OUT.home), px(OUT.draw), px(OUT.away)];
  return q.every(x => x > 1) ? q : null;
}

/** Puro: la partita di OddsPapi che corrisponde alla nostra (stessi nomi, inizio entro 3 ore), o null se nessuna o piu' d'una. */
function findFixture(list, row, sameTeam) {
  const t = Date.parse(row.commence_time);
  const c = (list || []).filter(f => Math.abs(f.t - t) < 3 * 3600000 && sameTeam(row.home, f.p1) && sameTeam(row.away, f.p2));
  return c.length === 1 ? c[0] : null;
}

async function used(pool) {
  return (await pool.query(`SELECT COUNT(*)::int AS n FROM papi_requests WHERE at >= date_trunc('month', NOW())`)).rows[0].n;
}
async function logReq(pool, kind, status, note) {
  await pool.query('INSERT INTO papi_requests (kind, status, note) VALUES ($1,$2,$3)', [kind, status, note ? String(note).slice(0, 200) : null]).catch(() => {});
}
const wait = ms => new Promise(r => setTimeout(r, ms));

async function check(pool, { env = process.env, nowMs = Date.now(), http = axios, sameTeam } = {}) {
  const key = env.ODDSPAPI_KEY;
  if (!key) return { quartoGiudice: 'chiave non impostata' };
  if (env.ODDSPAPI_ENABLED === 'false') return { quartoGiudice: 'spento' };
  await ensure(pool);
  const stars = (await pool.query(`SELECT event_id, selection, home, away, commence_time, odd FROM ai_db
    WHERE canon AND papi_at IS NULL AND commence_time > $1 AND commence_time < $2 ORDER BY commence_time LIMIT ${LOOK}`,
  [new Date(nowMs), new Date(nowMs + AHEAD_H * 3600000)])).rows;
  if (!stars.length) return { quartoGiudice: 'niente da controllare' };
  let n = await used(pool);
  if (n >= MONTH_CAP) return { quartoGiudice: `richieste del mese finite (${n})` };
  const ST = sameTeam || require('./italia').sameTeam;
  // lista delle partite (solo quelle dove Singbet o Betfair hanno quote), al massimo ogni 6 ore
  const maxT = Math.max(...stars.map(s => Date.parse(s.commence_time)));
  if (!fixCache || nowMs - fixCache.at > FIX_EVERY_MS || fixCache.to < maxT) {
    const from = new Date(nowMs - 3600000).toISOString().slice(0, 19) + 'Z', to = new Date(nowMs + 46 * 3600000).toISOString().slice(0, 19) + 'Z';
    try {
      const r = await http.get(`${BASE}/fixtures?sportId=10&hasOdds=true&from=${from}&to=${to}&apiKey=${encodeURIComponent(key)}`, { timeout: 30000 });
      n++; await logReq(pool, 'fixtures', r.status, null);
      const arr = Array.isArray(r.data) ? r.data : (r.data && r.data.data) || [];
      const list = arr.map(f => ({ id: f.fixtureId, p1: f.participant1Name, p2: f.participant2Name, t: Date.parse(f.startTime) })).filter(f => f.id && f.p1 && f.p2 && Number.isFinite(f.t));
      // lista vuota = qualcosa non va dall'altra parte: non si segna niente, si riprova fra 6 ore
      fixCache = { at: nowMs, to: nowMs + 46 * 3600000, list };
      if (!list.length) return { quartoGiudice: 'lista partite vuota: riprovo piu\' tardi' };
    } catch (e) {
      const st = e.response ? e.response.status : null; await logReq(pool, 'fixtures', st, e.message);
      return { quartoGiudice: `lista partite non letta (${st || 'rete'})` };
    }
    await wait(600);
  }
  let found = 0, priced = 0, asked = 0;
  for (const s of stars) {
    const f = findFixture(fixCache.list, s, ST);
    // non trovata: si segna ma NON si chiude (papi_at resta vuoto): si riprova a ogni giro sulla lista gia' scaricata, senza spendere richieste
    if (!f) { await pool.query(`UPDATE ai_db SET papi_note = 'partita non trovata' WHERE event_id = $1 AND selection = $2`, [s.event_id, s.selection]); continue; }
    found++;
    if (n >= MONTH_CAP || asked >= PER_RUN) break;
    asked++;
    try {
      const r = await http.get(`${BASE}/odds?fixtureId=${encodeURIComponent(f.id)}&bookmakers=${BOOKS.join(',')}&oddsFormat=decimal&apiKey=${encodeURIComponent(key)}`, { timeout: 30000 });
      n++; await logReq(pool, 'odds', r.status, f.id);
      const sq = quotesOf(r.data, 'singbet'), bq = quotesOf(r.data, 'betfair-ex');
      const se = edgeVs(s.odd, s.selection, sq), be = edgeVs(s.odd, s.selection, bq);
      if (se != null || be != null) priced++;
      await pool.query(`UPDATE ai_db SET papi_at = NOW(), sing_edge = $3, bf_edge = $4, papi_note = $5 WHERE event_id = $1 AND selection = $2`,
        [s.event_id, s.selection, se, be, se == null && be == null ? 'senza quote' : 'ok']);
    } catch (e) {
      const st = e.response ? e.response.status : null; await logReq(pool, 'odds', st, e.message);
      if (st === 429) break;   // troppe richieste: si riprova al giro dopo
      await pool.query(`UPDATE ai_db SET papi_at = NOW(), papi_note = $3 WHERE event_id = $1 AND selection = $2`, [s.event_id, s.selection, `errore ${st || 'rete'}`]);
    }
    await wait(400);
  }
  return { quartoGiudice: `${stars.length} ⭐: trovate ${found}, con quote ${priced} · richieste del mese ${n}` };
}

/** Per Analisi: quante ⭐ controllate, su quante c'erano Singbet/Betfair, richieste usate nel mese. */
async function stats(pool, { env = process.env } = {}) {
  if (!env.ODDSPAPI_KEY) return { attivo: false };
  await ensure(pool);
  const r = (await pool.query(`SELECT COUNT(*) FILTER (WHERE papi_at IS NOT NULL)::int AS checked,
      COUNT(*) FILTER (WHERE papi_note = 'partita non trovata' AND commence_time < NOW())::int AS notfound,
      COUNT(*) FILTER (WHERE sing_edge IS NOT NULL)::int AS sing, COUNT(*) FILTER (WHERE bf_edge IS NOT NULL)::int AS bf,
      MIN(papi_at) AS since FROM ai_db WHERE canon`)).rows[0];
  const last = (await pool.query(`SELECT at, kind, status, note FROM papi_requests ORDER BY id DESC LIMIT 1`)).rows[0] || null;
  return { attivo: true, ...r, used: await used(pool), cap: MONTH_CAP, last };
}

module.exports = { check, stats, edgeVs, quotesOf, findFixture, MONTH_CAP, BOOKS };
