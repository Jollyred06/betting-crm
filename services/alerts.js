'use strict';
/**
 * 🔔 AVVISI SUL TELEFONO con ntfy (28/11/2026, Christian: niente Telegram per ora).
 * App gratuita ntfy (Android/iPhone), nessun account: ci si iscrive a un "canale" con un nome lungo e segreto, che va messo
 * su Render in NTFY_TOPIC. Quando nella pagina Oggi compare una ⭐ o una 🅱️ nuova (partita non ancora iniziata), arriva
 * UNA notifica per partita (ricordata nel database, quindi niente doppioni dopo un riavvio). Senza NTFY_TOPIC non fa nulla.
 */
const axios = require('axios');
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x)) || 0;   // 22/12: Date.parse su un oggetto Date lo riscrive in testo e lo rilegge (lentissimo)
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
  await pool.query('ALTER TABLE alerts_sent ADD COLUMN IF NOT EXISTS batch TEXT');   // 6/12: piu' segnali in una notifica sola
  // ⏰ 31/12: secondo avviso. kind = 'play' (⭐) / 'sic' / 'svago'; info: dati per il testo; seen_at: ⭐ vista aprendo il CRM senza toccare l'avviso
  await pool.query('ALTER TABLE alerts_sent ADD COLUMN IF NOT EXISTS kind TEXT, ADD COLUMN IF NOT EXISTS info JSONB, ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS seen_at TIMESTAMPTZ');
  ensured = true;
}

const isoOf = x => x == null ? null : x instanceof Date ? x.toISOString() : String(x);
const KEY_RE = /^[^|\s]{1,160}\|(home|draw|away)$/, BATCH_RE = /^batch:[0-9a-z]{4,12}[psc]$/;   // 31/12: anche 'c' (piu' 🎯 insieme: l'apertura non si registrava)
/** Ora di invio e di apertura di ogni notifica, per chiave "event_id|selection". */
async function alertTimes(pool) {
  try { await ensure(pool); return new Map((await pool.query('SELECT key, sent_at, opened_at, track_open FROM alerts_sent')).rows.map(r => [r.key, { sent: isoOf(r.sent_at), opened: isoOf(r.opened_at), tracked: r.track_open === true }])); }
  catch (e) { return new Map(); }
}
/** Toccata la notifica: si segna la prima apertura (solo per notifiche davvero mandate). */
async function markOpened(pool, key) {
  if (typeof key !== 'string' || !(KEY_RE.test(key) || BATCH_RE.test(key))) return { ok: false, error: 'chiave non valida' };
  await ensure(pool);
  const q = BATCH_RE.test(key) ? await pool.query('UPDATE alerts_sent SET opened_at = NOW() WHERE batch = $1 AND opened_at IS NULL', [key])
    : await pool.query('UPDATE alerts_sent SET opened_at = NOW() WHERE key = $1 AND opened_at IS NULL', [key]);
  return { ok: true, updated: q.rowCount };
}

/** ⏰ 31/12: le ⭐ mostrate nel CRM aperto davanti a te: niente secondo avviso (l'ora di apertura dell'avviso resta un'altra cosa). */
async function markSeen(pool, keys) {
  const L = (Array.isArray(keys) ? keys : []).filter(k => typeof k === 'string' && KEY_RE.test(k)).slice(0, 30); if (!L.length) return { ok: false, error: 'chiave non valida' };
  await ensure(pool);
  return { ok: true, updated: (await pool.query('UPDATE alerts_sent SET seen_at = NOW() WHERE key = ANY($1) AND seen_at IS NULL', [L])).rowCount };
}

/** Puro: il testo della notifica per una scheda di getItalia. */
function messageOf(r0, opts = {}) {
  const r = require('./teamIt').itTeams(r0);   // 31/12: Inter, non Internazionale
  const who = r.pick === '1' ? r.home : r.pick === '2' ? r.away : null;
  const pick = `${r.pick} · ${who ? 'vince ' + who : 'pareggio'}`;
  const book = r.play ? r.play.book : r.book, odd = r.play ? r.play.odd : r.odd;
  // 5/12 (Christian): anche il secondo dei suoi siti con la quota ancora sopra il minimo, se c'e' (se il primo l'ha gia' abbassata)
  const minO = Number(r.min_odd) || 0, alt2 = Object.entries(r.alt || {}).filter(([b2, v]) => b2 !== book && Number(v) >= minO && Number(v) > 1).sort((x, y) => Number(y[1]) - Number(x[1]))[0] || null;
  // 8/12: anche le ⭐ trovate a meno di 2 ore dal via sono a 1 € fisso (come sulla scheda)
  const soon = Date.parse(r.commence_time) - Date.parse(r.created_at || r.commence_time) < 2 * 3600000;
  // 13/12 (Christian: "prepara 2"): le ⭐ sopra il 12% non sono piu' a 1 € fisso
  // 16/12: 🕐 presto (piu' di 6 ore al via, finestra dei feriali a 12 ore): 1 € anche per le Sicure, finche' non si misura
  const early = Date.parse(r.commence_time) - (opts.nowMs || Date.now()) > 6 * 3600000;
  // ⚡ 17/12: le regole applicate da Christian in Analisi → Decisioni (tornano a puntata normale)
  const F = require('./decisioni').flag, early1 = early && !(r.sicPick ? F('presto_sic') : F('presto_star')), soon1 = soon && !r.sicPick && !F('late2h');
  const sbo1 = !r.sicPick && !r.svagoPick && !r.planB && F('sbo_contro') && r.sbo_edge != null && Number(r.sbo_edge) < 2;
  // 🌙 19/12: se Christian applica «⭐ serali a 1 €» (Analisi → Decisioni)
  // 🤖 19/12: se Christian applica «⭐ con IA Bet contro a 1 €»
  const iab1 = !r.sicPick && !r.svagoPick && !r.planB && F('iab_contro') && r.judges && r.judges.iab && r.judges.iab.known && r.judges.iab.pick !== ({ home: '1', draw: 'X', away: '2' })[r.selection];
  // 📉 19/12: se Christian applica «⭐ con Pinnacle fermo o contro a 1 €»
  const pin1 = !r.sicPick && !r.svagoPick && !r.planB && F('pin_contro') && r.pinRise != null && Number(r.pinRise) < 1;
  const sera1 = !r.sicPick && !r.svagoPick && !r.planB && F('sera_1e') && Number(new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' }).format(new Date(r.commence_time))) >= 18;
  const stake = r.planB || r.svagoPick || soon1 || early1 || sbo1 || sera1 || iab1 || pin1 ? (early1 ? '1 € (🕐 presto: sotto le 6 ore torna normale)' : '1 €') : 'la puntata è sulla scheda';   // 13/12: il «trovata tardi = 1 €» vale solo per le ⭐
  // ⚡ 19/12: sui siti dove la quota sparisce spesso (Snai, Goldbet) l'avviso dice di giocarla subito
  // ⚠️ 19/12: partita gemella alla stessa ora (caso Hapoel Rishon / Hapoel Afula): controlla l'avversario
  const vs = r.pick === '1' ? r.away : r.pick === '2' ? r.home : null, twinLine = Array.isArray(r.twins) && r.twins.length && vs ? `\n⚠️ Controlla l'avversario: ${vs} (alla stessa ora c'è ${r.twins[0].home} – ${r.twins[0].away})` : '';
  const ts = opts.ten && opts.ten.byName && opts.ten.byName[require('./tenuta').nameOf(book)], fragLine = ts && ts.fragile ? `\n⚡ Giocala subito: su ${ts.name} la quota è scesa ${ts.dropped} volte su ${ts.tries}` : '';
  return {
    title: `${r.svagoPick ? '🎈 Svago' : r.sicPick ? '🎯 Sicura' : r.planB ? '🅱️ Piano B' : '⭐ Da giocare'}: ${r.home} – ${r.away}`,
    message: `${pick} su ${book} a ${n2(odd)} (minimo ${n2(r.min_odd || odd)})${twinLine}${fragLine}${alt2 ? `\noppure ${alt2[0]} a ${n2(alt2[1])}` : ''}\n💶 ${stake} · entro le ${hm(T(r.commence_time) - 30 * 60000)}`,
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
/** Puro: quanto la quota da giocare sta sopra la minima (0,09 = +9%). Piu' e' alto, piu' la ⭐ regge a un ritocco del sito. */
function cushion(r) {
  const odd = Number(r && r.play ? r.play.odd : r && r.odd), mn = Number(r && r.min_odd);
  return odd > 1 && mn > 1 ? odd / mn - 1 : 0;
}
const FRAGILE = 0.04;   // 6/12: sotto il +4% sopra la minima, il 6/12 alle 9 sono scese tutte (0 su 7 giocabili)
const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
/** Puro: UNA notifica per piu' segnali della stessa scansione, in ordine di gioco (dalla piu' robusta). */
function batchMessageOf(rows, { svago = false, sic = false, ten = null } = {}) {
  // ⚡ 19/12 (backup del 18/12): prima le ⭐ dei siti dove la quota sparisce spesso (Snai 55%, Goldbet 47%), poi le altre;
  // dentro ogni gruppo dalla piu' robusta. Su 888sport la quota regge (scesa 13 volte su 106) anche dopo 50 minuti.
  const frag = r => { const s = ten && ten.byName && ten.byName[require('./tenuta').nameOf(r.play ? r.play.book : r.book)]; return s && s.fragile ? 1 : 0; };
  const L = rows.map(x => require('./teamIt').itTeams(x)).sort((a, b) => frag(b) - frag(a) || cushion(b) - cushion(a));
  const first = L[0], who = r => r.pick === '1' ? r.home : r.pick === '2' ? r.away : 'pareggio';
  const n = L.length, label = svago ? '🎈 Svago' : sic ? '🎯 Sicure' : '⭐ Da giocare';
  const sites = [...new Set(L.map(r => r.play ? r.play.book : r.book))];
  const line = (r, i) => `${CIRCLED[i] || (i + 1) + '.'} ${r.pick} ${who(r)} · ${r.play ? r.play.book : r.book} ${n2(r.play ? r.play.odd : r.odd)} (min ${n2(r.min_odd || (r.play ? r.play.odd : r.odd))})${frag(r) ? ' ⚡' : cushion(r) < FRAGILE ? ' 🐢' : ''}`;
  const shown = L.slice(0, 6).map(line);
  if (n > 6) shown.push(`…e altre ${n - 6} nella pagina`);
  return {
    title: `${label}: ${n} ${svago || sic ? 'partite' : 'segnali'}${sites.length === 1 ? ` su ${sites[0]}` : ''} · inizia da ${who(first)}`,
    message: `${shown.join('\n')}\n${sic ? 'Favorite a quota bassa con valore: la puntata è sulla scheda' : svago ? '1 € l\'una, per divertimento' : (L.some(frag) ? 'Prima le ⚡: su quel sito la quota sparisce spesso. Tocca per la lista in ordine' : 'Tocca per la lista in ordine: dalla più sicura alla più fragile (🐢)')}`,
  };
}

/** 🎲 Svago gia' giocato oggi, in € (🎈 🛡️ 📦 🎰): stesso conto della pagina Oggi, massimo 3 € al giorno. Parte pura. */
const FUN_CAP = 3;
function funToday(out, nowMs = Date.now()) {
  const day = x => x ? new Date(x).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }) : '', tdy = day(nowMs), sum = L => (L || []).reduce((a, r) => a + (Number(r.played_stake) || 0), 0), o = out || {};
  const C = o.colpaccio && o.colpaccio.today;
  return (Number(o.svagoBudget && o.svagoBudget.playedToday) || 0) + sum(((o.doppie && o.doppie.mine) || []).filter(r => day(r.played_at) === tdy)) + sum(o.pacchetto && o.pacchetto.today) + (C && day(C.played_at) === tdy ? Number(C.played_stake) || 0 : 0);
}

async function fromItalia(pool, out, { env = process.env, http = axios, nowMs = Date.now(), subs = null } = {}) {
  // 5/12 (Christian, "si"): anche lo 🎈 Svago, ma SENZA suono (solo nella tendina): il suono resta delle ⭐ e 🅱️
  const sv = new Set(Array.isArray(out && out.svagoList) && funToday(out, nowMs) < FUN_CAP - 1e-9 ? out.svagoList : []);   // 1/1/2027: tetto raggiunto = niente avviso (toccandolo non si apriva nulla)
  // 🎯 13/12: anche le Sicure, con il suono come le ⭐ (notifica a parte)
  const sf = new Set(Array.isArray(out && out.sicList) ? out.sicList : []);
  if (!out || ((!Array.isArray(out.best) || !out.best.length) && !sv.size && !sf.size)) return 0;
  if (!env.NTFY_TOPIC && !(subs != null ? subs : await require('./webpush').countSubs(pool))) return 0;   // nessun canale: niente da fare
  await ensure(pool);
  const ids = new Set([...(out.best || []), ...sv, ...sf]), fresh = { play: [], svago: [], sic: [] };
  for (const r of out.recent || []) {
    if (!ids.has(r.id) || r.played || r.skipped || T(r.commence_time) <= nowMs) continue;
    // 28/12 (Christian: «mica escono doppioni?»): gia' 1 € dal pacchetto e questa ⭐ vale 1 € (trovata a meno di 2 ore): niente da aggiungere, niente avviso
    if (Number(r.pkStake) >= 1 && (out.best || []).includes(r.id) && !r.sicPick && T(r.commence_time) - T(r.created_at || r.commence_time) < 2 * 3600000 && !require('./decisioni').flag('late2h')) continue;
    const key = `${r.event_id}|${r.selection}`;
    const kind = (out.best || []).includes(r.id) ? 'play' : sv.has(r.id) ? 'svago' : sf.has(r.id) ? 'sic' : 'play';
    const info = { home: r.home, away: r.away, pick: r.pick, book: r.play ? r.play.book : r.book, min: Number(r.min_odd) || Number(r.play ? r.play.odd : r.odd) || null, ko: isoOf(r.commence_time) };
    const q = await pool.query('INSERT INTO alerts_sent (key, kind, info) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING', [key, kind, JSON.stringify(info)]);
    if (!q.rowCount) continue;
    fresh[kind].push({ r, key });
  }
  // 6/12 (Christian: "me ne escono talmente tante che e' difficile giocarle tutte"): una sola notifica per scansione, in ordine di gioco
  let n = 0;
  for (const [kind, list] of Object.entries(fresh)) {
    if (!list.length) continue;
    const svago = kind === 'svago', sic = kind === 'sic', mute = svago, keys = list.map(x => x.key);
    let msg, tag;
    if (list.length === 1) { msg = messageOf(svago ? { ...list[0].r, svagoPick: true } : sic ? { ...list[0].r, sicPick: true } : list[0].r, { ten: out.tenuta || null }); tag = keys[0]; }
    else {
      msg = batchMessageOf(list.map(x => x.r), { svago, sic, ten: out.tenuta || null });
      tag = `batch:${Math.floor(nowMs / 1000).toString(36)}${svago ? 's' : sic ? 'c' : 'p'}`;
      await pool.query('UPDATE alerts_sent SET batch = $1 WHERE key = ANY($2)', [tag, keys]);
    }
    const res = await push({ ...msg, tag, silent: mute, priority: mute ? 2 : 4 }, { env, http, pool });
    if (res.sent && kind === 'play') remindUntil = Math.max(remindUntil, nowMs + (REMIND.beforeMin + 2) * 60000);
    if (res.sent) n += list.length; else await pool.query('DELETE FROM alerts_sent WHERE key = ANY($1)', [keys]).catch(() => null);   // riprova alla prossima
  }
  return n;
}

/**
 * ⏰ 31/12 (Christian: «Si» al secondo avviso; idea del 7/12). Dal 22/11 sono uscite 71 ⭐ e ne ha giocate meta': 18 perse per la quota scesa,
 * avvisi aperti in media dopo 13 minuti. Se dopo 4 minuti una ⭐ non e' stata aperta, vista nel CRM, giocata o segnata (e non e' iniziata), un
 * solo promemoria con suono per tutte quelle rimaste. Mai dopo 12 minuti, mai due volte, mai per 🎯 🎈. Il server guarda ogni 30 secondi, ma
 * interroga il database solo nei minuti dopo un avviso ⭐ (e dopo un riavvio).
 */
const REMIND = { afterMin: 4, beforeMin: 12 };
let remindUntil = Date.now() + 14 * 60000;
function reminderOf(infos) {
  const IT = require('./teamIt').itTeam, L = infos.map(i => (typeof i === 'string' ? JSON.parse(i) : i) || {}), who = i => (i.pick === '1' ? IT(i.home) : i.pick === '2' ? IT(i.away) : 'pareggio');
  const line = i => `${i.pick || ''} ${who(i)} · ${i.book || ''}${i.min ? ` · solo da ${n2(i.min)}` : ''}`;
  return { title: L.length === 1 ? `⏰ ⭐ ancora da giocare: ${IT(L[0].home)} – ${IT(L[0].away)}` : `⏰ ${L.length} ⭐ ancora da giocare`,
    message: `${L.slice(0, 5).map(line).join('\n')}${L.length > 5 ? `\n…e altre ${L.length - 5}` : ''}\nPiù aspetti, più la quota scende. Se è sotto il minimo, lasciala.` };
}
async function remind(pool, { nowMs = Date.now(), env = process.env, http = axios, force = false } = {}) {
  if (!force && nowMs > remindUntil) return { promemoria: 0 };
  await ensure(pool);
  // segnate prima di mandare, in un colpo solo: mai due volte, anche se due giri partono insieme
  const { rows } = await pool.query(`UPDATE alerts_sent a SET reminded_at = NOW()
    WHERE a.kind = 'play' AND a.opened_at IS NULL AND a.seen_at IS NULL AND a.reminded_at IS NULL
      AND a.sent_at <= to_timestamp($1::double precision / 1000) - INTERVAL '${REMIND.afterMin} minutes'
      AND a.sent_at >= to_timestamp($1::double precision / 1000) - INTERVAL '${REMIND.beforeMin} minutes'
      AND (a.info->>'ko') IS NOT NULL AND (a.info->>'ko')::timestamptz > to_timestamp($1::double precision / 1000)
      AND NOT EXISTS (SELECT 1 FROM italia_signals s JOIN played_bets p ON p.signal_id = s.id WHERE s.event_id || '|' || s.selection = a.key)
      AND NOT EXISTS (SELECT 1 FROM italia_signals s JOIN skipped_bets k ON k.signal_id = s.id WHERE s.event_id || '|' || s.selection = a.key)
    RETURNING a.key, a.batch, a.info`, [nowMs]);
  if (!rows.length) return { promemoria: 0 };
  // stessa etichetta del primo: lo sostituisce nella tendina, suona di nuovo, e toccarlo segna l'apertura
  const res = await push({ ...reminderOf(rows.map(r => r.info)), tag: rows[0].batch || rows[0].key, priority: 4 }, { env, http, pool });
  return { promemoria: rows.length, sent: !!res.sent };
}

let lastTest = 0;
/** Prova: una notifica di test (al massimo una ogni 2 minuti). */
async function test({ env = process.env, http = axios, pool = null } = {}) {
  if (Date.now() - lastTest < 60000) return { configured: !!env.NTFY_TOPIC, sent: false, wait: true };
  lastTest = Date.now();
  return push({ title: '🔔 Prova avvisi Betting CRM', message: 'Funziona! Quando esce una ⭐ o una 🅱️ ti arriva un messaggio come questo.', priority: 3 }, { env, http, pool });
}

module.exports = { funToday, FUN_CAP, REMIND, remind, reminderOf, markSeen, cushion, batchMessageOf, FRAGILE, BATCH_RE, alertTimes, markOpened, KEY_RE, messageOf, push, fromItalia, test };
