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
  await pool.query(`ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS papi_tries INT`);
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

/**
 * Puro: le quote 1X2 di un bookmaker dalla risposta di /odds, con il motivo quando non ci sono (23/12: di Singbet arrivava la voce ma
 * non le quote, e non si capiva perche'). Un sito sospeso o un mercato chiuso non vale: sarebbe un prezzo vecchio.
 */
function readBook(data, book) {
  const B = (data && data.bookmakerOdds) || {};
  const k = Object.keys(B).find(x => x === book) || Object.keys(B).find(x => x.startsWith(book + '+'));
  const b = k && B[k]; if (!b) return { q: null, why: 'non presente' };
  const ms = b.markets || {}, ids = Object.keys(ms), m = ms[MARKET_1X2], no = why => ({ q: null, why, mercati: ids.length, ids: ids.slice(0, 8) });
  if (b.suspended === true || b.bookmakerIsActive === false) return no('sospeso');
  if (!ids.length) return no('nessun mercato');
  if (!m || !m.outcomes) return no('senza 1X2');
  if (m.marketActive === false) return no('1X2 chiuso');
  const px = id => { const o = m.outcomes[id]; const pl = o && o.players && (o.players['0'] || Object.values(o.players)[0]); return pl && pl.active !== false ? Number(pl.price) : NaN; };
  const q = [px(OUT.home), px(OUT.draw), px(OUT.away)];
  return q.every(x => x > 1) ? { q, why: 'ok', mercati: ids.length } : no('quote 1X2 non attive');
}
const quotesOf = (data, book) => readBook(data, book).q;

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

/** La lista delle partite di OddsPapi (1 richiesta), tenuta in memoria 6 ore. Rende { list } oppure { st, msg } se non si legge. */
async function readFixtures(pool, key, nowMs, http) {
  const from = new Date(nowMs - 3600000).toISOString().slice(0, 19) + 'Z', to = new Date(nowMs + 46 * 3600000).toISOString().slice(0, 19) + 'Z';
  try {
    const r = await http.get(`${BASE}/fixtures?sportId=10&hasOdds=true&from=${from}&to=${to}&apiKey=${encodeURIComponent(key)}`, { timeout: 30000 });
    await logReq(pool, 'fixtures', r.status, null);
    const arr = Array.isArray(r.data) ? r.data : (r.data && r.data.data) || [];
    const list = arr.map(f => ({ id: f.fixtureId, p1: f.participant1Name, p2: f.participant2Name, t: Date.parse(f.startTime) })).filter(f => f.id && f.p1 && f.p2 && Number.isFinite(f.t));
    // lista vuota = qualcosa non va dall'altra parte: non si segna niente, si riprova fra 6 ore
    fixCache = { at: nowMs, to: nowMs + 46 * 3600000, list };
    return { list, st: r.status };
  } catch (e) { const st = e.response ? e.response.status : null; await logReq(pool, 'fixtures', st, e.message); return { list: null, st, msg: e.message }; }
}

/**
 * 🧪 23/12 (Christian: «Prepara»): prova della chiave senza aspettare la prima ⭐. Due richieste in tutto: la lista delle partite e le quote
 * di UNA partita nostra. Dice se la chiave va, quante delle nostre partite OddsPapi conosce e se Singbet e Betfair si leggono.
 * Riuscita una volta, non si ripete piu'; se fallisce riprova dopo 6 ore, al massimo 3 volte. Non tocca ⭐, puntate o regole.
 */
const PROVA_KEY = 'papi_prova', PROVA_MAX = 3;
async function probe(pool, { key, nowMs = Date.now(), http = axios, sameTeam } = {}) {
  const C = require('./calib'), old = await C.loadState(pool, PROVA_KEY);
  if (old && (old.ok || old.n >= PROVA_MAX || nowMs - Date.parse(old.at) < FIX_EVERY_MS)) return null;
  if ((await used(pool)) + 2 > MONTH_CAP) return null;
  const out = { at: new Date(nowMs).toISOString(), n: ((old && old.n) || 0) + 1, ok: false };
  const done = async () => { await C.saveState(pool, PROVA_KEY, out); return out; };
  const F = await readFixtures(pool, key, nowMs, http); out.status = F.st;
  if (!F.list) return done();
  out.partite = F.list.length;
  if (!F.list.length) return done();
  const ours = (await pool.query(`SELECT event_id, home, away, commence_time FROM goal_watch WHERE commence_time > $1 AND commence_time < $2 ORDER BY commence_time LIMIT 60`,
    [new Date(nowMs + 600000), new Date(nowMs + AHEAD_H * 3600000)])).rows;
  const ST = sameTeam || require('./italia').sameTeam; let hit = null; out.nostre = ours.length; out.trovate = 0;
  for (const m of ours) { const f = findFixture(F.list, m, ST); if (f) { out.trovate++; hit = hit || f; } await new Promise(r => setImmediate(r)); }
  const f = hit || F.list.find(x => x.t > nowMs + 600000) || F.list[0];
  out.partita = `${f.p1} – ${f.p2}`;
  await wait(600);
  try {
    const r = await http.get(`${BASE}/odds?fixtureId=${encodeURIComponent(f.id)}&bookmakers=${BOOKS.join(',')}&oddsFormat=decimal&apiKey=${encodeURIComponent(key)}`, { timeout: 30000 });
    await logReq(pool, 'odds', r.status, 'prova ' + f.id); out.status = r.status;
    out.sing = !!quotesOf(r.data, 'singbet'); out.bf = !!quotesOf(r.data, 'betfair-ex');
    out.siti = Object.keys((r.data && r.data.bookmakerOdds) || {}).slice(0, 5);   // solo i nomi: serve se il formato e' diverso dal previsto
    out.ok = out.sing || out.bf;
  } catch (e) { out.status = e.response ? e.response.status : null; await logReq(pool, 'odds', out.status, e.message); }
  return done();
}

/**
 * 🧪 23/12 (Christian: «Prepara»): perche' Singbet non si legge? Una volta sola, le quote di 3 partite nostre lontane fra loro, e per
 * ognuna il motivo. 3 richieste (piu' la lista, se non e' gia' in memoria). Parte solo dopo la prova della chiave riuscita.
 */
const SING_KEY = 'papi_prova_sing';
async function probeSing(pool, { key, nowMs = Date.now(), http = axios, sameTeam } = {}) {
  const C = require('./calib'), [old, prova] = await Promise.all([C.loadState(pool, SING_KEY), C.loadState(pool, PROVA_KEY)]);
  if (!prova || !prova.ok) return null;   // prima la chiave deve funzionare
  if (old && (old.list.length || old.n >= PROVA_MAX || nowMs - Date.parse(old.at) < FIX_EVERY_MS)) return null;
  if ((await used(pool)) + 4 > MONTH_CAP) return null;
  const out = { at: new Date(nowMs).toISOString(), n: ((old && old.n) || 0) + 1, list: [] };
  let L = fixCache && nowMs - fixCache.at < FIX_EVERY_MS ? fixCache.list : null;
  if (!L) { const F = await readFixtures(pool, key, nowMs, http); L = F.list; await wait(600); }
  if (L && L.length) {
    const ours = (await pool.query(`SELECT event_id, home, away, league, commence_time FROM goal_watch WHERE commence_time > $1 AND commence_time < $2 ORDER BY commence_time LIMIT 60`,
      [new Date(nowMs + 1200000), new Date(nowMs + 46 * 3600000)])).rows;
    const ST = sameTeam || require('./italia').sameTeam, hits = [];
    for (const m of ours) { const f = findFixture(L, m, ST); if (f) hits.push({ f, m }); await new Promise(r => setImmediate(r)); }
    const pick = [...new Set([0, Math.floor(hits.length / 2), hits.length - 1])].filter(i => hits[i]).map(i => hits[i]);
    for (const { f, m } of pick) {
      try {
        const r = await http.get(`${BASE}/odds?fixtureId=${encodeURIComponent(f.id)}&bookmakers=${BOOKS.join(',')}&oddsFormat=decimal&apiKey=${encodeURIComponent(key)}`, { timeout: 30000 });
        await logReq(pool, 'odds', r.status, 'prova singbet ' + f.id);
        const s = readBook(r.data, 'singbet'), b = readBook(r.data, 'betfair-ex');
        out.list.push({ partita: `${f.p1} – ${f.p2}`, lega: m.league || null, inizio: new Date(f.t).toISOString(), sing: s.why, singMercati: s.mercati || 0, singIds: s.ids || null, bf: b.why });
      } catch (e) { const st = e.response ? e.response.status : null; await logReq(pool, 'odds', st, e.message); if (st === 429 || st === 401 || st === 403) break; }
      await wait(600);
    }
  }
  await C.saveState(pool, SING_KEY, out);
  return out;
}

// 🔁 24/12 (Christian: «Prepara»): una ⭐ senza nessun parere (quota chiusa in quel momento, errore) si richiede UNA seconda volta, alla lettura dopo
const MAX_TRIES = 2, RETRY_MS = 45 * 60000, TRIES = 'COALESCE(papi_tries, CASE WHEN papi_at IS NULL THEN 0 ELSE 1 END)';
/** Puro: restano richieste per le 🎯 e la 👑 senza toglierle alle ⭐? (n = usate nel mese) */
const STAR_DAY = 4;
function spare(n, nowMs) { const d = new Date(nowMs), left = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() - d.getUTCDate() + 1; return MONTH_CAP - n > left * STAR_DAY; }
async function check(pool, { env = process.env, nowMs = Date.now(), http = axios, sameTeam } = {}) {
  const key = env.ODDSPAPI_KEY;
  if (!key) return { quartoGiudice: 'chiave non impostata' };
  if (env.ODDSPAPI_ENABLED === 'false') return { quartoGiudice: 'spento' };
  await ensure(pool);
  // 26/12 (Christian: «vogliamo estenderlo a tutte le partite?» -> «prepara»): anche 🎯 Sicure e 👑, dove si mettono i soldi veri.
  // Le ⭐ vengono prima; le altre solo se avanzano richieste (4 al giorno tenute da parte per le ⭐ fino a fine mese)
  const crown = (await pool.query(`SELECT event_id, selection FROM scalata_picks WHERE result IS NULL AND commence_time > $1`, [new Date(nowMs)]).catch(() => ({ rows: [] }))).rows.filter(r => r.event_id && r.selection).map(r => `${r.event_id}|${r.selection}`);
  const all = (await pool.query(`SELECT event_id, selection, home, away, commence_time, odd, canon FROM ai_db
    WHERE (canon OR sicura OR (event_id || '|' || selection) = ANY($4::text[])) AND commence_time > $1 AND commence_time < $2 AND (papi_at IS NULL OR (sing_edge IS NULL AND bf_edge IS NULL AND ${TRIES} < ${MAX_TRIES} AND papi_at < $3))
    ORDER BY canon DESC NULLS LAST, commence_time LIMIT ${LOOK}`,
  [new Date(nowMs), new Date(nowMs + AHEAD_H * 3600000), new Date(nowMs - RETRY_MS), crown])).rows;
  const altre = all.some(s => s.canon === false || s.canon === null) ? spare(await used(pool), nowMs) : true, stars = all.filter(s => altre || (s.canon !== false && s.canon !== null));
  if (!stars.length) {
    const p = await probe(pool, { key, nowMs, http, sameTeam });
    if (!p) { const s = await probeSing(pool, { key, nowMs, http, sameTeam }); if (s) return { quartoGiudice: `prova Singbet: letto su ${s.list.filter(x => x.sing === 'ok').length} di ${s.list.length}` }; }
    return { quartoGiudice: p ? `prova della chiave: ${p.ok ? 'riuscita' : 'non riuscita (' + (p.status || 'rete') + ')'}` : 'niente da controllare' };
  }
  let n = await used(pool);
  if (n >= MONTH_CAP) return { quartoGiudice: `richieste del mese finite (${n})` };
  const ST = sameTeam || require('./italia').sameTeam;
  // lista delle partite (solo quelle dove Singbet o Betfair hanno quote), al massimo ogni 6 ore
  const maxT = Math.max(...stars.map(s => Date.parse(s.commence_time)));
  if (!fixCache || nowMs - fixCache.at > FIX_EVERY_MS || fixCache.to < maxT) {
    const F = await readFixtures(pool, key, nowMs, http); n++;
    if (!F.list) return { quartoGiudice: `lista partite non letta (${F.st || 'rete'})` };
    if (!F.list.length) return { quartoGiudice: 'lista partite vuota: riprovo piu\' tardi' };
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
      const sr = readBook(r.data, 'singbet'), br = readBook(r.data, 'betfair-ex'), sq = sr.q, bq = br.q;
      const se = edgeVs(s.odd, s.selection, sq), be = edgeVs(s.odd, s.selection, bq);
      if (se != null || be != null) priced++;
      await pool.query(`UPDATE ai_db SET papi_tries = ${TRIES} + 1, papi_at = NOW(), sing_edge = $3, bf_edge = $4, papi_note = $5 WHERE event_id = $1 AND selection = $2`,
        [s.event_id, s.selection, se, be, `Singbet ${sr.why} · Betfair ${br.why}`]);
    } catch (e) {
      const st = e.response ? e.response.status : null; await logReq(pool, 'odds', st, e.message);
      if (st === 429) break;   // troppe richieste: si riprova al giro dopo
      await pool.query(`UPDATE ai_db SET papi_tries = ${TRIES} + 1, papi_at = NOW(), papi_note = $3 WHERE event_id = $1 AND selection = $2`, [s.event_id, s.selection, `errore ${st || 'rete'}`]);
    }
    await wait(400);
  }
  return { quartoGiudice: `${stars.length} partite (⭐ 🎯 👑): trovate ${found}, con quote ${priced} · richieste del mese ${n}` };
}

/** Per Analisi: quante ⭐ controllate, su quante c'erano Singbet/Betfair, richieste usate nel mese. */
async function stats(pool, { env = process.env } = {}) {
  if (!env.ODDSPAPI_KEY) return { attivo: false };
  await ensure(pool);
  const r = (await pool.query(`SELECT COUNT(*) FILTER (WHERE papi_at IS NOT NULL)::int AS checked,
      COUNT(*) FILTER (WHERE papi_note = 'partita non trovata' AND commence_time < NOW())::int AS notfound,
      COUNT(*) FILTER (WHERE sing_edge IS NOT NULL)::int AS sing, COUNT(*) FILTER (WHERE bf_edge IS NOT NULL)::int AS bf,
      COUNT(*) FILTER (WHERE papi_at IS NOT NULL AND canon)::int AS stelle,
      MIN(papi_at) AS since FROM ai_db WHERE canon OR papi_note IS NOT NULL`)).rows[0];
  const last = (await pool.query(`SELECT at, kind, status, note FROM papi_requests ORDER BY id DESC LIMIT 1`)).rows[0] || null;
  // perche' mancano (senza nomi di partite: questa pagina si legge anche senza chiave)
  const vuote = (await pool.query(`SELECT papi_note AS note, papi_at AS at, ${TRIES} AS tries FROM ai_db WHERE papi_at IS NOT NULL AND sing_edge IS NULL AND bf_edge IS NULL ORDER BY papi_at DESC LIMIT 3`).catch(() => ({ rows: [] }))).rows;
  const prova = await require('./calib').loadState(pool, PROVA_KEY).catch(() => null);
  const provaSing = await require('./calib').loadState(pool, SING_KEY).catch(() => null);
  return { attivo: true, provaSing, prova, vuote, ...r, used: await used(pool), cap: MONTH_CAP, last };
}

module.exports = { spare, probe, probeSing, readBook, check, stats, edgeVs, quotesOf, findFixture, MONTH_CAP, BOOKS };
