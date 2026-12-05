'use strict';
/**
 * 🔔 AVVISI SUL TELEFONO con ntfy (28/11/2026, Christian: niente Telegram per ora).
 * App gratuita ntfy (Android/iPhone), nessun account: ci si iscrive a un "canale" con un nome lungo e segreto, che va messo
 * su Render in NTFY_TOPIC. Quando nella pagina Oggi compare una ⭐ o una 🅱️ nuova (partita non ancora iniziata), arriva
 * UNA notifica per partita (ricordata nel database, quindi niente doppioni dopo un riavvio). Senza NTFY_TOPIC non fa nulla.
 */
const axios = require('axios');
const T = x => Date.parse(x) || 0;
const PICK_TXT = { home: 'vince la squadra di casa', draw: 'pareggio', away: 'vince la squadra ospite' };
const hm = ms => new Date(ms).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
const n2 = x => Number(x).toFixed(2).replace('.', ',');

let ensured = false;
async function ensure(pool) {
  if (ensured) return;
  await pool.query('CREATE TABLE IF NOT EXISTS alerts_sent (key TEXT PRIMARY KEY, sent_at TIMESTAMPTZ DEFAULT NOW())');
  // 6/12 (Christian, "non ricordo" se le notifiche delle ⭐ erano arrivate): quando tocca la notifica si segna l'ora
  await pool.query('ALTER TABLE alerts_sent ADD COLUMN IF NOT EXISTS opened_at TIMESTAMPTZ');
  // le notifiche di prima restano senza (NULL): per quelle l'apertura non si sa, non e' "non aperta"
  await pool.query('ALTER TABLE alerts_sent ADD COLUMN IF NOT EXISTS track_open BOOLEAN');
  await pool.query('ALTER TABLE alerts_sent ALTER COLUMN track_open SET DEFAULT TRUE');
  ensured = true;
}

const isoOf = x => x == null ? null : x instanceof Date ? x.toISOString() : String(x);
const KEY_RE = /^[^|\s]{1,160}\|(home|draw|away)$/;
/** Ora di invio e di apertura di ogni notifica, per chiave "event_id|selection". */
async function alertTimes(pool) {
  try { await ensure(pool); return new Map((await pool.query('SELECT key, sent_at, opened_at, track_open FROM alerts_sent')).rows.map(r => [r.key, { sent: isoOf(r.sent_at), opened: isoOf(r.opened_at), tracked: r.track_open === true }])); }
  catch (e) { return new Map(); }
}
/** Toccata la notifica: si segna la prima apertura (solo per notifiche davvero mandate). */
async function markOpened(pool, key) {
  if (typeof key !== 'string' || !KEY_RE.test(key)) return { ok: false, error: 'chiave non valida' };
  await ensure(pool);
  const q = await pool.query('UPDATE alerts_sent SET opened_at = NOW() WHERE key = $1 AND opened_at IS NULL', [key]);
  return { ok: true, updated: q.rowCount };
}

/** Puro: il testo della notifica per una scheda di getItalia. */
function messageOf(r) {
  const who = r.pick === '1' ? r.home : r.pick === '2' ? r.away : null;
  const pick = `${r.pick} · ${who ? 'vince ' + who : 'pareggio'}`;
  const book = r.play ? r.play.book : r.book, odd = r.play ? r.play.odd : r.odd;
  // 5/12 (Christian): anche il secondo dei suoi siti con la quota ancora sopra il minimo, se c'e' (se il primo l'ha gia' abbassata)
  const minO = Number(r.min_odd) || 0, alt2 = Object.entries(r.alt || {}).filter(([b2, v]) => b2 !== book && Number(v) >= minO && Number(v) > 1).sort((x, y) => Number(y[1]) - Number(x[1]))[0] || null;
  const stake = r.planB || r.svagoPick || Number(r.edge_pct) > 12 ? '1 €' : 'la puntata è sulla scheda';
  return {
    title: `${r.svagoPick ? '🎈 Svago' : r.planB ? '🅱️ Piano B' : '⭐ Da giocare'}: ${r.home} – ${r.away}`,
    message: `${pick} su ${book} a ${n2(odd)} (minimo ${n2(r.min_odd || odd)})${alt2 ? `\noppure ${alt2[0]} a ${n2(alt2[1])}` : ''}\n💶 ${stake} · entro le ${hm(T(r.commence_time) - 30 * 60000)}`,
  };
}

// 5/12: prima le notifiche del browser (gratis, iscrizione dalla pagina), poi ntfy se configurato. Basta che arrivi una delle due.
async function push(msg, { env = process.env, http = axios, pool = null, webpush = null } = {}) {
  let browser = null;
  if (pool) { try { browser = await (webpush || require('./webpush')).sendAll(pool, { title: msg.title, message: msg.message, click: msg.click, tag: msg.tag, silent: !!msg.silent }); } catch (e) { browser = { sent: 0, error: e.message }; } }
  const nt = await pushNtfy(msg, { env, http });
  const sent = !!(nt.sent || (browser && browser.sent > 0));
  return { ...nt, configured: !!(nt.configured || (browser && browser.configured)), sent, ntfy: nt, browser };
}
async function pushNtfy({ title, message, click, tags = [], priority = 4 }, { env = process.env, http = axios } = {}) {
  const topic = env.NTFY_TOPIC; if (!topic) return { configured: false, sent: false };
  try {
    // 5/12: ntfy.sh rispondeva 429 (troppe richieste) all'indirizzo di Render, che e' condiviso con tante altre app: con un account
    // gratuito ntfy.sh e il suo token (NTFY_TOKEN su Render) il limite e' quello dell'account, non dell'indirizzo condiviso
    const headers = env.NTFY_TOKEN ? { Authorization: 'Bearer ' + env.NTFY_TOKEN } : {};
    await http.post(env.NTFY_URL || 'https://ntfy.sh/', { topic, title, message, tags, priority, click: click || env.APP_URL || 'https://betting-crm.onrender.com/' }, { timeout: 10000, headers });
    return { configured: true, sent: true, token: !!env.NTFY_TOKEN };
  } catch (e) {
    // 5/12: anche il motivo scritto da ntfy (es. limite raggiunto, token non valido) e se il token c'e' (mai il token stesso)
    const why = e.response && e.response.data ? (e.response.data.error || JSON.stringify(e.response.data)).toString().slice(0, 200) : null;
    console.warn('ntfy:', e.message, why || ''); return { configured: true, sent: false, error: e.message, motivo: why, token: !!env.NTFY_TOKEN };
  }
}

/** Dopo ogni calcolo della pagina Oggi: una notifica per ogni ⭐/🅱️ nuova. Non blocca mai la pagina. */
async function fromItalia(pool, out, { env = process.env, http = axios, nowMs = Date.now(), subs = null } = {}) {
  // 5/12 (Christian, "si"): anche lo 🎈 Svago, ma SENZA suono (solo nella tendina): il suono resta delle ⭐ e 🅱️
  const sv = new Set(Array.isArray(out && out.svagoList) ? out.svagoList : []);
  if (!out || ((!Array.isArray(out.best) || !out.best.length) && !sv.size)) return 0;
  if (!env.NTFY_TOPIC && !(subs != null ? subs : await require('./webpush').countSubs(pool))) return 0;   // nessun canale: niente da fare
  await ensure(pool);
  const ids = new Set([...(out.best || []), ...sv]); let n = 0;
  for (const r of out.recent || []) {
    if (!ids.has(r.id) || r.played || r.skipped || T(r.commence_time) <= nowMs) continue;
    const key = `${r.event_id}|${r.selection}`;
    const q = await pool.query('INSERT INTO alerts_sent (key) VALUES ($1) ON CONFLICT (key) DO NOTHING', [key]);
    if (!q.rowCount) continue;
    const svago = sv.has(r.id) && !(out.best || []).includes(r.id);
    const res = await push({ ...messageOf(svago ? { ...r, svagoPick: true } : r), tag: key, silent: svago, priority: svago ? 2 : 4 }, { env, http, pool });
    if (res.sent) n++; else await pool.query('DELETE FROM alerts_sent WHERE key = $1', [key]).catch(() => null);   // riprova alla prossima
  }
  return n;
}

let lastTest = 0;
/** Prova: una notifica di test (al massimo una ogni 2 minuti). */
async function test({ env = process.env, http = axios, pool = null } = {}) {
  if (Date.now() - lastTest < 60000) return { configured: !!env.NTFY_TOPIC, sent: false, wait: true };
  lastTest = Date.now();
  return push({ title: '🔔 Prova avvisi Betting CRM', message: 'Funziona! Quando esce una ⭐ o una 🅱️ ti arriva un messaggio come questo.', priority: 3 }, { env, http, pool });
}

module.exports = { alertTimes, markOpened, KEY_RE, messageOf, push, fromItalia, test };
