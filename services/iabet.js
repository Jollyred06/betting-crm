'use strict';
/**
 * 🤖 IA BET (19/12/2026) — il terzo giudice, indipendente da Pinnacle e da qualunque quota.
 * Impara da: lo storico dei campionati (hist_pin: risultati e tiri in porta, ultime 6 stagioni) + tutte le partite che il CRM
 * ha visto chiudersi (goal_watch: ~100 al giorno, anche i campionati minori; quelle scritte a mano solo dopo il controllo).
 * Dal 19/12 sera anche: classifica e motivazione (ricostruite dai risultati), forma, testa a testa, coppa/campionato, xG (xg_matches).
 * Si riaddestra da sola ogni 3 ore in un thread a parte (services/iabet-worker.js); a ogni risultato nuovo la forza delle
 * squadre si sposta. Le quote di Pinnacle si usano SOLO per l'esame (chi indovina di piu' negli ultimi 30 giorni), mai per prevedere.
 */
const C = require('./iabet-core');
const REBUILD_MS = 36 * 3600000, NIGHT_MIN = 12 * 3600000, INC_MS = 3600000, HIST_TTL = 24 * 3600000, EVAL_DAYS = 30, SNAP_KEY = 'iabet_snap', SNAP_V = 2;   // 21/12: v2 = con le partite di Highlightly; uno stato piu' vecchio si riaddestra subito
// Traffico verso Supabase (11/11: limite di banda sforato): l'addestramento completo legge lo storico UNA volta al giorno e salva
// lo stato (~350 KB compressi); dopo un riavvio si riparte dallo stato salvato e ogni ora si impara SOLO dalle partite nuove.
let st = { ready: false, building: false, at: 0, S: null, W: null, preds: new Map(), eval: null, trained: 0, matches: 0, error: null, linked: 0 };
let histCache = null, histAt = 0, allCache = new Map(), allMaxDay = null;
// ⚠️ 21/12 (Christian: «prepara»): dal 19/12 la lettura delle partite di Highlightly falliva (mancava un AS nella richiesta) e l'errore
// spariva in silenzio: IA Bet imparava senza 1 partita su 7. Ora ogni fonte che non risponde si segna e compare nello stato del CRM.
const srcErr = new Map();
const srcFail = (name, e) => { srcErr.set(name, String((e && e.message) || e).slice(0, 160)); console.warn(`IA Bet, fonte ${name}:`, e && e.message); };
const srcOk = name => srcErr.delete(name);
/** 🤖 Tutte le partite chiuse lette da Highlightly (iab_results): in memoria, si scaricano solo i giorni nuovi. */
async function allRows(pool) {
  try {
    await require('./highlightly').ensureAll(pool);
    const q = allMaxDay ? await pool.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, league, home, away, hg, ag, kickoff, hst, ast, hxg, axg FROM iab_results WHERE day >= $1::date - 1`, [allMaxDay])
      : await pool.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, league, home, away, hg, ag, kickoff, hst, ast, hxg, axg FROM iab_results WHERE day >= (NOW() - INTERVAL '120 days')::date`);
    for (const r of q.rows) { allCache.set(`${r.day}|${r.home}|${r.away}`, r); if (!allMaxDay || r.day > allMaxDay) allMaxDay = r.day; }
    srcOk('Highlightly');
  } catch (e) { srcFail('Highlightly', e); }
  return [...allCache.values()];
}
/** 🎯 25/12: tiri e xG appena letti (services/tiri.js) dentro la copia in memoria: li usa il prossimo addestramento completo. */
function noteStats(m, s) { const r = allCache.get(`${m.day}|${m.home}|${m.away}`); if (r) Object.assign(r, { hst: s.hst, ast: s.ast, hxg: s.hxg, axg: s.axg }); }
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x));
const fairOf = (h, d, a) => { h = Number(h); d = Number(d); a = Number(a); if (!(h > 1 && d > 1 && a > 1)) return null; const s = 1 / h + 1 / d + 1 / a; return [1 / h / s, 1 / d / s, 1 / a / s]; };

async function histRows(pool, nowMs) {
  if (histCache && nowMs - histAt < HIST_TTL) return histCache;
  let rows;
  try { rows = (await pool.query(`SELECT league, match_date, home, away, hg, ag, hst, ast FROM hist_pin WHERE match_date >= (NOW() - INTERVAL '4 years')::date`)).rows; }
  catch (e) { rows = (await pool.query(`SELECT league, match_date, home, away, hg, ag FROM hist_pin WHERE match_date >= (NOW() - INTERVAL '4 years')::date`).then(x => { srcOk('storico'); return x; }, e2 => { srcFail('storico', e2); return { rows: [] }; })).rows; }
  histCache = rows; histAt = nowMs; return rows;
}

/** 🎯 Gol attesi (xG) dei campionati principali, gia' scaricati dal CRM (xg_matches). */
let xgCache = null, xgAt = 0;
async function xgRows(pool, nowMs) {
  if (xgCache && nowMs - xgAt < HIST_TTL) return xgCache;
  const r = await pool.query(`SELECT utc_date, home_team, away_team, xg_home, xg_away FROM xg_matches WHERE xg_home IS NOT NULL AND xg_away IS NOT NULL AND utc_date >= NOW() - INTERVAL '4 years'`).then(x => { srcOk('xG'); return x; }, e => { srcFail('xG', e); return { rows: [] }; });
  xgCache = r.rows; xgAt = nowMs; return xgCache;
}
/** Puro: aggiunge xgh/xga alle righe che trovano la stessa partita (stesso giorno ±1, stesse squadre). */
function attachXg(rows, xg, sameTeam) {
  const idx = new Map(), D = t => Math.floor(t / 86400000), tok = n => [...new Set(C.teamKey(n).split(' ').filter(w => w.length >= 3).map(w => w.slice(0, 3)))];
  for (const x of xg) { const d = D(T(x.utc_date)); for (const w of tok(x.home_team)) for (const k of [-1, 0, 1]) { const key = (d + k) + '|' + w; if (!idx.has(key)) idx.set(key, new Set()); idx.get(key).add(x); } }
  let n = 0; const memo = new Map(), same = (a, b) => { const k = a + '\u0001' + b; let v = memo.get(k); if (v === undefined) { v = !!sameTeam(a, b); memo.set(k, v); } return v; };
  for (const r of rows) {
    const nm = r.names; delete r.names; if (!nm || !xg.length) continue;
    const cand = new Set(), d = D(r.t); for (const w of tok(nm[0])) for (const x of idx.get(d + '|' + w) || []) cand.add(x);
    const c = [...cand].filter(x => same(nm[0], x.home_team) && same(nm[1], x.away_team));
    if (c.length === 1 && r.xgh == null) { r.xgh = Number(c[0].xg_home); r.xga = Number(c[0].xg_away); n++; }
  }
  return n;
}

/** Puro: i nomi dello storico (football-data) collegati a quelli delle partite viste (Pinnacle), solo se il collegamento e' unico. */
function linkNames(histNames, watchNames, sameTeam) {
  const idx = new Map(), tok = n => C.teamKey(n).split(' ').filter(w => w.length >= 4);
  for (const w of watchNames) for (const t of tok(w)) { if (!idx.has(t)) idx.set(t, new Set()); idx.get(t).add(w); }
  const out = new Map();
  for (const h of histNames) {
    const cand = new Set(); for (const t of tok(h)) for (const w of idx.get(t) || []) cand.add(w);
    const ok = [...cand].filter(w => sameTeam(h, w)), keys = [...new Set(ok.map(C.teamKey))];
    out.set(h, keys.length === 1 ? keys[0] : 'h:' + C.teamKey(h));
  }
  return out;
}

/** Puro: le righe per l'addestramento (storico + partite viste chiuse, senza doppioni). */
function trainingRows(hist, watch, sameTeam, all = [], xg = []) {
  const W = watch.filter(w => /^\d+-\d+$/.test(String(w.result_score || '')) && !(w.result_src === 'mano' && !w.verify));
  const link = linkNames([...new Set(hist.flatMap(r => [r.home, r.away]))], [...new Set(W.flatMap(w => [w.home, w.away]))], sameTeam);
  const rows = [], seen = new Map(), dk = (hk, ak, t) => `${hk}|${ak}|${Math.floor(t / 86400000)}`;
  for (const w of W) {
    const t = T(w.commence_time), [hg, ag] = String(w.result_score).split('-').map(Number), hk = C.keyIn(w.league, w.home), ak = C.keyIn(w.league, w.away); if (C.useless(w.league, hk, ak)) continue;
    const row = { t, league: 'w:' + (w.league || ''), hk, ak, hg, ag, ev: w.event_id, pin: fairOf(w.pin_h, w.pin_d, w.pin_a), names: [w.home, w.away] }; rows.push(row);
    for (const d of [-1, 0, 1]) seen.set(dk(hk, ak, t + d * 86400000), row);
  }
  // 🎯 25/12: la stessa partita arriva da due fonti e se ne tiene una; prima, con la copia scartata, sparivano anche i suoi tiri in porta.
  // Ora passano alla riga tenuta, solo se il risultato e' lo stesso (altrimenti non e' sicuro che sia la stessa partita)
  const give = (o, x) => { if (!o || o.hg !== x.hg || o.ag !== x.ag) return; if (o.hst == null && x.hst != null && x.ast != null) { o.hst = x.hst; o.ast = x.ast; if (x.hl) { o.hl = 1; o.hlS = 1; } } if (o.xgh == null && x.xgh != null && x.xga != null) { o.xgh = x.xgh; o.xga = x.xga; o.hl = 1; o.hlX = 1; } };
  const nn = v => (v == null ? null : Number(v));
  let linked = 0;
  for (const r of hist) {
    const t = T(r.match_date) + 15 * 3600000, hk = link.get(r.home), ak = link.get(r.away);
    if (!hk || !ak || hk === ak) continue;
    const old = seen.get(dk(hk, ak, t)); if (old) { give(old, { hg: Number(r.hg), ag: Number(r.ag), hst: nn(r.hst), ast: nn(r.ast) }); continue; }
    if (!hk.startsWith('h:') || !ak.startsWith('h:')) linked++;
    rows.push({ t, league: 'h:' + r.league, hk, ak, hg: Number(r.hg), ag: Number(r.ag), hst: r.hst == null ? null : Number(r.hst), ast: r.ast == null ? null : Number(r.ast), names: [r.home, r.away] });
  }
  // 🤖 tutte le partite del giorno lette da Highlightly (nomi quasi uguali a Pinnacle: chiave dal nome, collegamento solo se unico)
  const linkA = linkNames([...new Set(all.flatMap(r => [r.home, r.away]))], [...new Set(W.flatMap(w => [w.home, w.away]))], sameTeam);
  let extra = 0;
  for (const r of all) {
    const t = r.kickoff ? T(r.kickoff) : T(r.day) + 15 * 3600000, la = linkA.get(r.home), lb = linkA.get(r.away);
    const hk = C.markKey(r.league, la && !la.startsWith('h:') ? la : C.teamKey(r.home)), ak = C.markKey(r.league, lb && !lb.startsWith('h:') ? lb : C.teamKey(r.away)); if (C.useless(r.league, hk, ak)) continue;
    const s = { hg: Number(r.hg), ag: Number(r.ag), hst: nn(r.hst), ast: nn(r.ast), xgh: nn(r.hxg), xga: nn(r.axg), hl: 1 }, old = seen.get(dk(hk, ak, t));
    if (old) { give(old, s); continue; }
    const row = { t, league: 'r:' + (r.league || ''), hk, ak, hg: s.hg, ag: s.ag, names: [r.home, r.away] }; give(row, s);
    for (const d of [-1, 0, 1]) seen.set(dk(hk, ak, t + d * 86400000), row);
    rows.push(row); extra++;
  }
  const withXg = attachXg(rows, xg, sameTeam);
  return { rows, linked, extra, withXg, withShots: rows.filter(r => r.hst != null).length };
}

function runWorker(rows, nowMs) {
  return new Promise((resolve, reject) => {
    const { Worker } = require('worker_threads');
    const w = new Worker(require('path').join(__dirname, 'iabet-worker.js'), { workerData: { rows, nowMs, evalDays: EVAL_DAYS } });
    w.once('message', m => (m && m.ok ? resolve(m) : reject(new Error((m && m.error) || 'worker'))));
    w.once('error', reject);
  });
}

async function rebuild(pool, { nowMs = Date.now() } = {}) {
  if (st.building || (st.failAt && nowMs - st.failAt < 10 * 60000)) return st;   // dopo un errore si riprova fra 10 minuti
  st.building = true;
  try {
    const I = require('./italia'), [hist, watch, all, xg] = await Promise.all([histRows(pool, nowMs), require('./sigstore').watch.all(pool), allRows(pool), xgRows(pool, nowMs)]);
    const { rows, linked, extra, withXg, withShots } = trainingRows(hist, watch, I.sameTeam, all, xg);
    const r = await runWorker(rows, nowMs);
    st = { ...st, ready: true, at: nowMs, incAt: nowMs, snapAt: null, S: C.unpack(r.state), W: r.W, preds: new Map(r.preds), eval: r.eval, trained: r.trained, matches: r.matches, error: null, linked, extra, withXg, withShots, prova: r.prova || null,
      allDone: new Set(all.map(x => `${x.day}|${x.home}|${x.away}`)) };
    saveSnap(pool).catch(() => {});
  } catch (e) { st.error = e.message; st.failAt = nowMs; }
  finally { st.building = false; }
  return st;
}
// ---- stato salvato e apprendimento incrementale
async function saveSnap(pool) {
  const round = (k, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
  const val = require('zlib').gzipSync(JSON.stringify({ v: SNAP_V, at: st.at, state: C.pack(st.S), W: st.W, preds: [...st.preds], eval: st.eval, trained: st.trained, matches: st.matches, linked: st.linked, extra: st.extra, withXg: st.withXg, withShots: st.withShots, prova: st.prova }, round)).toString('base64');
  await require('./calib').ensureCalib(pool);
  await pool.query(`INSERT INTO calib_state (key, val) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET val = EXCLUDED.val`, [SNAP_KEY, val]);
}
async function loadSnap(pool) {
  try {
    await require('./calib').ensureCalib(pool);
    const row = (await pool.query(`SELECT val FROM calib_state WHERE key = $1`, [SNAP_KEY])).rows[0]; if (!row) return false;
    const o = JSON.parse(require('zlib').gunzipSync(Buffer.from(row.val, 'base64')).toString());
    // 21/12: snapAt = fin dove arriva lo stato salvato. Prima, dopo ogni riavvio, si rimparavano le partite degli ultimi 2 giorni
    // (gia' dentro lo stato): lavoro inutile che bloccava il server e contava quelle partite due volte
    st = { ...st, ready: true, at: o.v === SNAP_V ? o.at : 0, snapAt: o.at, incAt: 0, S: C.unpack(o.state), W: o.W, preds: new Map(o.preds), eval: o.eval, trained: o.trained, matches: o.matches, linked: o.linked, extra: o.extra, withXg: o.withXg, withShots: o.withShots, prova: o.prova || null, allDone: new Set() };
    return true;
  } catch (e) { return false; }
}
/** Ogni ora: impara solo dalle partite chiuse che non conosce ancora (in memoria; dal database solo i giorni nuovi di Highlightly). */
async function incremental(pool, { nowMs = Date.now() } = {}) {
  if (!st.ready || st.building) return 0;
  st.building = true; let n = 0;
  try {
    const watch = await require('./sigstore').watch.all(pool), all = await allRows(pool);
    const fresh = watch.filter(w => w.event_id && !st.preds.has(w.event_id) && /^\d+-\d+$/.test(String(w.result_score || '')) && !(w.result_src === 'mano' && !w.verify) && T(w.commence_time) < nowMs);
    // 21/12: una partita puo' arrivare da due fonti (Pinnacle e Highlightly) con nomi un po' diversi: si impara UNA volta sola.
    //  - di Highlightly: se il CRM la segue anche da Pinnacle la porta l'altra fonte (qui si salta);
    //  - di Pinnacle: se l'addestramento completo l'aveva gia' imparata da Highlightly, niente ripasso e niente parere (lo saprebbe gia')
    const same = require('./italia').sameTeam, H3 = 3 * 3600000, from = st.at - 3 * 86400000;
    const recentW = watch.filter(w => T(w.commence_time) > from), recentA = all.filter(r => r.kickoff && T(r.kickoff) > from);
    const twin = (list, t, home, away, tOf) => list.some(x => Math.abs(tOf(x) - t) < H3 && same(x.home, home) && same(x.away, away));
    const gia = new Set(fresh.filter(w => { const t = T(w.commence_time); return t < st.at && twin(recentA, t, w.home, w.away, x => T(x.kickoff)); }).map(w => w.event_id));
    for (const id of gia) st.preds.set(id, { h: 0, d: 0, a: 0, known: false });
    const rows = fresh.filter(w => !gia.has(w.event_id)).map(w => { const [hg, ag] = String(w.result_score).split('-').map(Number); return { t: T(w.commence_time), league: 'w:' + (w.league || ''), hk: C.keyIn(w.league, w.home), ak: C.keyIn(w.league, w.away), hg, ag, ev: w.event_id }; }).filter(r => !C.useless(r.league, r.hk, r.ak));
    const seen = new Set(rows.map(r => `${r.hk}|${r.ak}|${Math.floor(r.t / 86400000)}`));
    if (!st.allDone) st.allDone = new Set();
    const lastDay = new Date(st.at - 2 * 86400000).toISOString().slice(0, 10);
    for (const r of all) {
      const k = `${r.day}|${r.home}|${r.away}`; if (st.allDone.has(k) || r.day < lastDay) continue; st.allDone.add(k);
      const t = r.kickoff ? T(r.kickoff) : T(r.day) + 15 * 3600000, hk = C.keyIn(r.league, r.home), ak = C.keyIn(r.league, r.away); if (C.useless(r.league, hk, ak)) continue;
      if (st.snapAt && t < st.snapAt) continue;   // 21/12: gia' imparata nello stato salvato
      if (seen.has(`${hk}|${ak}|${Math.floor(t / 86400000)}`) || twin(recentW, t, r.home, r.away, x => T(x.commence_time))) continue;
      rows.push({ t, league: 'r:' + (r.league || ''), hk, ak, hg: Number(r.hg), ag: Number(r.ag) });
    }
    rows.sort((a, b) => a.t - b.t);
    for (const m of rows) { const x = C.features(st.S, m); if (m.ev) { const p = C.combine(st.W, x); st.preds.set(m.ev, { h: +p[0].toFixed(4), d: +p[1].toFixed(4), a: +p[2].toFixed(4), known: x.games >= st.S.P.minGames }); } C.update(st.S, m); n++; }
    st.incAt = nowMs; st.matches += n;
  } catch (e) { st.error = e.message; }
  finally { st.building = false; }
  return n;
}
/** 🌙 29/12: l'addestramento completo si fa di notte (fra le 3 e le 5, ora italiana), chiamato dal giro automatico. Prima partiva «24 ore dopo
 *  l'ultimo»: il 29/12 alle 8:37, mentre si apriva il CRM, e insieme alle pagine impegnava il server. Di giorno resta solo la riserva: se una
 *  notte salta (server fermo), dopo 36 ore parte comunque. */
const nightHour = ms => { const h = Number(new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' }).format(new Date(ms))); return h >= 3 && h < 5; };
const nightDue = (at, nowMs) => nightHour(nowMs) && nowMs - (at || 0) > NIGHT_MIN;
async function night(pool, { nowMs = Date.now() } = {}) {
  if (!nightHour(nowMs) || st.building || loading) return false;
  if (!st.ready) { ensure(pool, { nowMs }); return false; }   // prima si carica lo stato salvato: al giro dopo si decide
  if (!nightDue(st.at, nowMs)) return false;
  await require('./perf').track('IA Bet: addestramento completo', () => rebuild(pool, { nowMs })); return true;
}
/** Non blocca mai: all'avvio lo stato salvato; ogni ora le partite nuove; una volta al giorno l'addestramento completo. */
let loading = null;
function ensure(pool, { nowMs = Date.now() } = {}) {
  if (st.building || loading) return st.ready;
  const tr = (l, f) => require('./perf').track(l, f);   // 21/12: il lavoro di IA Bet si vede nelle misure del server
  if (!st.ready) { loading = tr('IA Bet: caricamento', () => loadSnap(pool)).then(ok => { loading = null; if (!ok || nowMs - st.at > REBUILD_MS) return tr('IA Bet: addestramento completo', () => rebuild(pool, { nowMs })); return tr('IA Bet: partite nuove', () => incremental(pool, { nowMs })); }).catch(() => { loading = null; }); return false; }
  if (nowMs - st.at > REBUILD_MS) tr('IA Bet: addestramento completo', () => rebuild(pool, { nowMs })).catch(() => {});
  else if (nowMs - (st.incAt || 0) > INC_MS) tr('IA Bet: partite nuove', () => incremental(pool, { nowMs })).catch(() => {});
  return st.ready;
}

/** Il parere di IA Bet su una partita: prima della partita (se gia' chiusa, quello calcolato prima del risultato). */
function opinion(r) {
  if (!st.ready || !r) return null;
  const p = (r.event_id && st.preds.get(r.event_id)) || C.predict(st.S, st.W, { hk: C.keyIn(r.league, r.home), ak: C.keyIn(r.league, r.away), league: 'w:' + (r.league || ''), t: T(r.commence_time) });
  return { ...p, pick: C.pickOf(p) };
}

/** 30/12: solo il parere calcolato prima della partita (per le giocate finite): se non c'e', null. */
function before(id) { const p = st.ready ? st.preds.get(id) : null; return p && p.known ? { ...p, pick: C.pickOf(p) } : null; }

function status() {
  const e = st.eval || {};
  return { ready: st.ready, building: st.building, at: st.at ? new Date(st.at).toISOString() : null, error: st.error, matches: st.matches, trained: st.trained, linked: st.linked, extra: st.extra || 0, withXg: st.withXg || 0, withShots: st.withShots || 0, prova: st.prova || null, fontiFerme: [...srcErr.keys()],
    exam: e.n ? { days: EVAL_DAYS, n: e.n, iaPct: Math.round(1000 * e.hitIa / e.n) / 10, pinPct: Math.round(1000 * e.hitPin / e.n) / 10, agreePct: Math.round(100 * e.agree / e.n),
      iaRightWhenDiff: e.iaRightWhenDiff, pinRightWhenDiff: e.pinRightWhenDiff, coveragePct: e.total ? Math.round(100 * e.coverage / e.total) : null } : null };
}

/** Per non riempire il database: una squadra «interessa» se il CRM la vede da Pinnacle (goal_watch). Indice in memoria, ogni ora. */
let relIdx = null, relAt = 0;
async function relevantFn(pool) {
  if (!relIdx || Date.now() - relAt > 3600000) {
    const idx = new Map(), watch = await require('./sigstore').watch.all(pool);
    for (const w of watch) for (const n of [w.home, w.away]) for (const t of C.teamKey(n).split(' ').filter(x => x.length >= 4)) { if (!idx.has(t)) idx.set(t, new Set()); idx.get(t).add(n); }
    relIdx = idx; relAt = Date.now();
  }
  const I = require('./italia'), idx = relIdx;
  return name => { for (const t of C.teamKey(name).split(' ').filter(x => x.length >= 4)) for (const w of idx.get(t) || []) if (I.sameTeam(name, w)) return true; return false; };
}
module.exports = { night, nightDue, noteStats, relevantFn, ensure, rebuild, incremental, opinion, before, status, linkNames, trainingRows, attachXg, loadSnap, saveSnap, _state: () => st, _src: { srcFail, srcOk } };
