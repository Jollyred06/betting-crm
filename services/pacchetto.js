/**
 * 📦 PACCHETTO DEI FERIALI (17/12, Christian: "nei giorni feriali dammi le 2 migliori svago, le 2 migliori doppia chance e la
 * doppietta" -> 2 + 2 + 1, "pacchetto delle 9", con le migliorie -> "prepara").
 *
 * Nei feriali le ⭐ quasi non escono. Dal lunedi' al venerdi', alla prima lettura (le 9) il CRM sceglie:
 *   - 🎈 2 "Svago migliori dell'ora": la favorita di Pinnacle (mai il pareggio), quota 1,60-3,50 sui 4 siti, al massimo il 3% sotto
 *     la quota giusta (puo' anche essere sopra); 1 € l'una;
 *   - 🛡️ 2 doppie chance (services/doppia.js, nei feriali 2 al giorno invece di 1);
 *   - 🎰 1 doppietta (services/colpaccio.js): se non ci sono ⭐ o Sicure, con le 2 partite piu' probabili di questa lista.
 * Se alle 9 manca qualcosa, si completa alle letture dopo. Nel weekend non c'e': restano solo le migliori, con valore vero.
 * Come si sceglie (dai dati): prima le partite dove Pinnacle ha il margine piu' basso (sotto il 5%: quota giusta piu' affidabile,
 * +41% su 126 segnali), poi il vantaggio, poi Pinnacle che si e' mosso verso la scelta. Mai due partite della stessa partita, dello
 * stesso campionato o della stessa ora; possibilmente tutto sullo stesso sito (quello con piu' partite e con saldo).
 * Conto a parte e stop a -10 € al mese (svago + doppie chance + doppietta dei feriali). Non e' un guadagno: costa in media ~3%.
 */
const MY = ['888sport_it', 'eurobet', 'goldbet', 'snai'];
const NAMES = { '888sport_it': '888sport', eurobet: 'Eurobet', goldbet: 'Goldbet', snai: 'Snai' };
const RULE = { svago: 2, minOdd: 1.6, maxOdd: 3.5, floorPct: -3, thinMargin: 5, stake: 1, monthStop: -10, leadMin: 30, aheadHours: 12.5 };
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x));
const ROME_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' }), ROME_WD = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', weekday: 'short' });
const ROME_H = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false });
const romeDay = ms => ROME_DAY.format(new Date(ms));
const isWeekday = ms => !['Sat', 'Sun'].includes(ROME_WD.format(new Date(ms)));
const koHour = t => Number(ROME_H.format(new Date(t))) % 24;
const trio = o => { if (!o) return null; const h = Number(o.HOME || o.home), d = Number(o.DRAW || o.draw), a = Number(o.AWAY || o.away); return h > 1 && d > 1 && a > 1 ? { home: h, draw: d, away: a } : null; };
const SIGN = { home: '1', draw: 'X', away: '2' };

/** Puro: le candidate (una per partita, il sito che paga di piu'). rise: event_id -> punti di probabilita' guadagnati dalla prima lettura. */
function candidates(merged, nowMs = Date.now(), { rise = null, preferBook = null } = {}) {
  const { noVigPower } = require('./sharpSignals');
  const out = [];
  for (const ev of merged || []) {
    const t = T(ev.commence_time);
    if (!(t > nowMs + RULE.leadMin * 60000 && t < nowMs + RULE.aheadHours * 3600000)) continue;
    const pinB = (ev.bookmakers || []).find(b => b.key === 'pinnacle'), pin = pinB && trio(pinB.outcomes); if (!pin) continue;
    const fair = noVigPower(pin), sel = ['home', 'draw', 'away'].reduce((a, b) => (fair[b] > fair[a] ? b : a), 'home');
    if (sel === 'draw') continue;
    const p = fair[sel], margin = (1 / pin.home + 1 / pin.draw + 1 / pin.away - 1) * 100;
    let best = null;
    for (const b of (ev.bookmakers || []).filter(x => MY.includes(x.key))) {
      if (b.last_update && nowMs - T(b.last_update) > 90 * 60000) continue;   // quota del sito troppo vecchia
      const q = trio(b.outcomes); if (!q) continue;
      const odd = q[sel], edge = (odd * p - 1) * 100;
      if (!(odd >= RULE.minOdd && odd <= RULE.maxOdd) || edge < RULE.floorPct) continue;
      const c = { event_id: ev.event_id, league: ev.league, home: ev.home_team, away: ev.away_team, commence_time: ev.commence_time, selection: sel, pick: SIGN[sel],
        book: b.key, bookName: NAMES[b.key] || b.key, odd, prob: p, edge, margin, minOdd: Math.ceil(100 * (1 + RULE.floorPct / 100) / p - 1e-9) / 100,
        rise: rise && rise.has(ev.event_id) ? rise.get(ev.event_id) : null };
      // il sito preferito vince a parita' (tutto il pacchetto su un sito solo, quando si puo')
      if (!best || c.odd > best.odd + 1e-9 || (Math.abs(c.odd - best.odd) < 1e-9 && c.book === preferBook)) best = c;
    }
    if (best) out.push(best);
  }
  return out.sort(rank);
}
/** Ordine: margine di Pinnacle basso prima, poi il vantaggio, poi Pinnacle in movimento verso la scelta. */
function rank(a, b) {
  const ta = a.margin < RULE.thinMargin ? 0 : 1, tb = b.margin < RULE.thinMargin ? 0 : 1;
  if (ta !== tb) return ta - tb;
  if (Math.abs(a.edge - b.edge) > 0.25) return b.edge - a.edge;
  return (b.rise || 0) - (a.rise || 0);
}
/** Puro: il sito del pacchetto = quello con piu' candidate (tra i siti con saldo sufficiente, se noto). */
function bookOf(cands, saldi = null, need = 5) {
  const n = {}; for (const c of cands) for (const k of [c.book]) n[k] = (n[k] || 0) + 1;
  const ok = Object.keys(n).filter(k => !saldi || saldi[k] === undefined || saldi[k] >= need);
  return ok.sort((a, b) => n[b] - n[a])[0] || null;
}
/** Puro: sceglie fino a `need` partite: diverse per partita, campionato e ora dalle gia' prese (used). */
function choose(cands, need, used = [], { book = null } = {}) {
  const ev = new Set(used.map(u => u.event_id)), lg = new Set(used.map(u => String(u.league || '').toLowerCase())), hr = new Set(used.map(u => romeDay(T(u.commence_time)) + koHour(u.commence_time)));
  const out = [], take = list => { for (const c of list) {
    if (out.length >= need) break;
    const h = romeDay(T(c.commence_time)) + koHour(c.commence_time), l = String(c.league || '').toLowerCase();
    if (ev.has(c.event_id) || lg.has(l) || hr.has(h)) continue;
    out.push(c); ev.add(c.event_id); lg.add(l); hr.add(h);
  } };
  if (book) take(cands.filter(c => c.book === book));   // prima sul sito del pacchetto
  take(cands);
  return out;
}

/**
 * 23/12 (Christian: «Aggiustami questa cosa delle doppie partite»): Cascada – Levels usciva due volte, come 🎈 segnale e nel pacchetto,
 * con due notifiche e due tasti «giocata» → due giocate per una sola. La stessa partita con lo stesso esito e' UNA proposta:
 * vale quella del segnale (misurata alla chiusura). Se risulta segnata da tutte e due le parti sullo stesso sito e con la stessa
 * puntata, conta una volta sola in giocate, saldi e conto del mese. Nel database non si cancella niente.
 */
const SIG_COL = `(SELECT json_agg(json_build_object('book', b.book, 'stake', b.stake, 'odd', b.odd, 'at', b.created_at)) FROM played_bets b JOIN italia_signals s ON s.id = b.signal_id WHERE s.event_id = p.event_id AND s.selection = p.selection AND ${require('./samematch').nearSql('s.commence_time', 'p.commence_time')}) AS sig_bets`;
const bk = x => { const k = String(x || '').toLowerCase().replace(/[^a-z0-9]/g, ''); return k === '888sportit' ? '888sport' : k; };
/** Puro: la riga del pacchetto e' la stessa giocata gia' segnata sul segnale? */
const isDup = r => Number(r.played_stake) > 0 && (r.sig_bets || []).some(b => bk(b.book) === bk(r.book) && Math.abs(Number(b.stake) - Number(r.played_stake)) < 0.005
  // 25/12: e segnate insieme (stessa quota, entro mezz'ora). Chi aggiunge 1 € piu' tardi sulla ⭐ ha fatto due giocate vere
  && (b.odd == null || Math.abs(Number(b.odd) - Number(r.played_odd)) < 0.005) && (!b.at || !r.played_at || Math.abs(Date.parse(b.at) - Date.parse(r.played_at)) < 30 * 60000));
/** Puro: toglie dal pacchetto di oggi le partite che Oggi mostra gia' come segnale (da giocare, giocate o scartate). */
function mergeSignals(K, recent, shownIds, scalEv = null) {   // scalEv 26/12: le partite della 👑
  if (!K) return K;
  const ids = new Set(shownIds || []), keys = new Set((recent || []).filter(r => ids.has(r.id) || r.played || r.skipped).map(r => `${r.event_id}|${r.selection}`));
  const today = K.today.filter(x => x.played_stake > 0 ? !x.dup : !keys.has(`${x.event_id}|${x.selection}`) && !(scalEv && scalEv.has(x.event_id)));
  return { ...K, today, giaSegnali: K.today.length - today.length };
}

let ensured = false;
async function ensure(pool) {
  if (ensured) return;
  await require('./played').ensurePlayed(pool);
  await pool.query(`CREATE TABLE IF NOT EXISTS pacchetto (id SERIAL PRIMARY KEY, day TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'svago', event_id TEXT NOT NULL,
    selection TEXT, league TEXT, home TEXT, away TEXT, commence_time TIMESTAMPTZ, book TEXT, odd NUMERIC(8,3), min_odd NUMERIC(8,3), prob NUMERIC(8,5),
    edge NUMERIC(8,3), margin NUMERIC(8,3), created_at TIMESTAMPTZ DEFAULT NOW(), played_odd NUMERIC(8,3), played_stake NUMERIC(8,2), played_at TIMESTAMPTZ,
    skipped BOOLEAN DEFAULT FALSE, manual_result TEXT, UNIQUE (day, event_id))`);
  ensured = true;
}
const outOf = sc => { const m = /^(\d+)-(\d+)$/.exec(String(sc || '')); if (!m) return null; return +m[1] > +m[2] ? 'home' : +m[1] === +m[2] ? 'draw' : 'away'; };
const resultOf = (sel, score) => { const o = outOf(score); return o ? (o === sel ? 'won' : 'lost') : null; };

/** Conto del mese del pacchetto: svago del pacchetto + doppie chance e doppietta giocate nei feriali. Parte che legge. */
async function monthPnl(pool, nowMs = Date.now()) {
  const month = romeDay(nowMs).slice(0, 7), pnl = (res, odd, st) => (res === 'won' ? (Number(odd) - 1) * Number(st) : res === 'lost' ? -Number(st) : 0);
  // 18/12 (Christian: "più veloce nei salvataggi"): le tre letture partono insieme (prima una dopo l'altra: ~0,5 s in più a ogni calcolo di Oggi)
  const [pk, dc, cp] = await Promise.all([
    pool.query(`SELECT p.*, ${SIG_COL}, ${require('./samematch').scoreSql('p')} AS score FROM pacchetto p WHERE p.played_stake > 0 AND p.day LIKE $1`, [month + '%']).then(x => x.rows).catch(() => []),
    pool.query(`SELECT d.*, ${require('./samematch').scoreSql('d')} AS score FROM dc_paper d WHERE d.played_stake > 0 AND d.played_at >= date_trunc('month', NOW())`).then(x => x.rows).catch(() => []),
    pool.query(`SELECT * FROM colpaccio WHERE played_stake > 0 AND day LIKE $1`, [month + '%']).then(x => require('./colpaccio').withResults(pool, x.rows)).catch(() => [])]);
  let tot = 0;
  for (const r of pk) if (!isDup(r)) tot += pnl(r.manual_result || resultOf(r.selection, r.score), r.played_odd, r.played_stake);
  const D = require('./doppia');
  for (const r of dc) if (isWeekday(T(r.played_at))) tot += pnl(r.manual_result === 'won' || r.manual_result === 'lost' ? r.manual_result : D.resultOf(r.dc, r.score), r.played_odd, r.played_stake);
  for (const r of cp) if (isWeekday(Date.parse(r.day + 'T12:00:00Z'))) tot += pnl(r.result, r.odd, r.played_stake);
  return Math.round(tot * 100) / 100;
}

/** Alla lettura (feriali): sceglie le Svago del pacchetto che mancano e tiene le candidate per la doppietta. Niente crediti in piu'. */
async function record(pool, merged, nowMs = Date.now(), { push = (m, o) => require('./alerts').push(m, o), already = null } = {}) {   // already: partite che escono gia' come segnale (avvisate da li')
  if (!isWeekday(nowMs)) return { pacchetto: 'weekend' };
  await ensure(pool);
  const day = romeDay(nowMs), C = require('./calib');
  if ((await monthPnl(pool, nowMs)) <= RULE.monthStop) return { pacchetto: 'stop del mese' };
  const have = (await pool.query(`SELECT * FROM pacchetto WHERE day = $1`, [day])).rows;
  // Pinnacle che si muove verso la scelta: prima quota letta della partita contro quella di adesso
  let rise = null; try {
    const ids = (merged || []).map(e => e.event_id), fp = await require('./sigstore').firstPinOf(pool, ids), { noVigPower } = require('./sharpSignals'); rise = new Map();
    for (const ev of merged || []) { const f = fp.get(ev.event_id), pinB = (ev.bookmakers || []).find(b => b.key === 'pinnacle'), now = pinB && trio(pinB.outcomes);
      if (f && now && Number(f.pin_h) > 1) { const a = noVigPower({ home: Number(f.pin_h), draw: Number(f.pin_d), away: Number(f.pin_a) }), b = noVigPower(now), s = ['home', 'away'].reduce((x, y) => (b[y] > b[x] ? y : x), 'home');
        rise.set(ev.event_id, (b[s] - a[s]) * 100); } }
  } catch (e) { rise = null; }
  let saldi = null; try { const st = await C.loadState(pool, 'book_cash'); if (st && st.books) { saldi = {}; for (const [k, v] of Object.entries(st.books)) saldi[k] = Number(v.saldo); } } catch (e) { /* senza saldi */ }
  const pre = candidates(merged, nowMs, { rise });
  const book = (have[0] && have[0].book) || bookOf(pre, saldi);
  const cands = candidates(merged, nowMs, { rise, preferBook: book });
  // le candidate restano per la doppietta dei feriali (colpaccio) e per escludere le stesse partite dalle doppie chance
  try { await C.saveState(pool, 'pacchetto_cand', { day, at: new Date(nowMs).toISOString(), book, list: cands.slice(0, 40) }); } catch (e) { /* facoltativo */ }
  const need = RULE.svago - have.length; if (need <= 0) return { pacchetto: 'completo' };
  const pick = choose(cands, need, have, { book });
  const added = [];
  for (const c of pick) {
    const r = await pool.query(`INSERT INTO pacchetto (day, kind, event_id, selection, league, home, away, commence_time, book, odd, min_odd, prob, edge, margin)
      VALUES ($1,'svago',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (day, event_id) DO NOTHING RETURNING id`,
      [day, c.event_id, c.selection, c.league, c.home, c.away, c.commence_time, c.book, c.odd, c.minOdd, c.prob, c.edge, c.margin]);
    if (r.rows[0]) added.push(c);
  }
  const say = already ? added.filter(c => !already(c)) : added;
  if (say.length && push) {
    // una notifica sola, senza suono (come lo Svago): sul telefono e nel browser
    const hm = t => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
    const message = say.map(require('./teamIt').itTeams).map(c => `🎈 ${c.home} – ${c.away} ${hm(c.commence_time)}: ${c.pick} su ${c.bookName} da ${c.minOdd.toFixed(2).replace('.', ',')} · 1 €`).join('\n') + '\nDoppie chance e doppietta di oggi: in Oggi, Piccole a 1 €';
    try { await push({ title: '📦 Pacchetto dei feriali', message, tag: 'pacchetto:' + day + ':' + have.length, silent: true, priority: 2 }, { pool }); } catch (e) { /* avviso facoltativo */ }
  }
  return { pacchetto: added.length };
}

/** Per Oggi: le Svago del pacchetto di oggi (da giocare e giocate), il conto e lo stop. */
async function forItalia(pool, { nowMs = Date.now() } = {}) {
  await ensure(pool);
  // 18/12: le righe, il conto del mese e la scelta del sito partono insieme
  const [rowsRaw, mp, cand] = await Promise.all([
    pool.query(`SELECT p.*, ${SIG_COL}, ${require('./samematch').scoreSql('p')} AS score FROM pacchetto p WHERE p.day >= $1 ORDER BY p.commence_time`, [romeDay(nowMs - 40 * 86400000)]),
    monthPnl(pool, nowMs), require('./calib').loadState(pool, 'pacchetto_cand').catch(() => null)]);
  const rows = rowsRaw.rows.map(fix);
  const day = romeDay(nowMs), month = day.slice(0, 7), played = rows.filter(r => r.played_stake > 0 && !r.dup), done = played.filter(r => r.result === 'won' || r.result === 'lost');
  const pnlOf = L => Math.round(L.reduce((a, r) => a + (r.result === 'won' ? (r.played_odd - 1) * r.played_stake : -r.played_stake), 0) * 100) / 100;
  return { weekday: isWeekday(nowMs), today: rows.filter(r => r.day === day), mine: played.filter(r => !r.result || T(r.commence_time) > nowMs - 86400000),
    stats: { played: played.length, settled: done.length, won: done.filter(r => r.result === 'won').length, pnl: pnlOf(done), monthPnl: mp },
    stopped: mp <= RULE.monthStop, book: cand && cand.day === day ? cand.book : null, rule: RULE };
}
function fix(r) {
  const n = v => (v == null ? null : Number(v));
  const result = r.manual_result === 'won' || r.manual_result === 'lost' || r.manual_result === 'void' ? r.manual_result : resultOf(r.selection, r.score);
  const { sig_bets: sb, ...x } = r; void sb;
  return { ...x, dup: isDup(r), odd: n(r.odd), min_odd: n(r.min_odd), prob: n(r.prob), edge: n(r.edge), margin: n(r.margin), played_odd: n(r.played_odd), played_stake: n(r.played_stake),
    result, pick: SIGN[r.selection], bookName: NAMES[r.book] || r.book, kind: 'pacchetto' };
}

async function markPlayed(pool, id, odd) {
  await ensure(pool);
  const o = Number(String(odd || '').replace(',', '.'));
  if (!(o >= 1.01 && o < 50)) return { error: 'Scrivi la quota trovata sul sito' };
  const r = (await pool.query('SELECT min_odd FROM pacchetto WHERE id = $1', [Number(id)])).rows[0];
  if (!r) return { error: 'Partita non trovata' };
  if (o < Number(r.min_odd)) return { error: `Quota sotto la minima ${String(Number(r.min_odd).toFixed(2)).replace('.', ',')}: meglio saltarla` };
  await pool.query('UPDATE pacchetto SET played_odd = $2, played_stake = $3, played_at = NOW(), skipped = FALSE WHERE id = $1', [Number(id), o, RULE.stake]);
  return { ok: true };
}
async function markSkipped(pool, id) { await ensure(pool); await pool.query('UPDATE pacchetto SET skipped = TRUE WHERE id = $1 AND played_stake IS NULL', [Number(id)]); return { ok: true }; }
async function markResult(pool, id, res) {
  await ensure(pool);
  if (!['won', 'lost', 'void', 'open'].includes(res)) return { error: 'esito non valido' };
  await pool.query('UPDATE pacchetto SET manual_result = $2 WHERE id = $1', [Number(id), res === 'open' ? null : res]);
  return { ok: true };
}
/** Per i saldi dei siti e per Giocate: le giocate del pacchetto. */
async function playedRows(pool) {
  await ensure(pool);
  return (await pool.query(`SELECT p.*, ${SIG_COL}, ${require('./samematch').scoreSql('p')} AS score FROM pacchetto p WHERE p.played_stake > 0 ORDER BY p.commence_time DESC`)).rows.map(fix).filter(r => !r.dup);
}

module.exports = { isDup, mergeSignals, RULE, MY, isWeekday, candidates, rank, bookOf, choose, record, forItalia, markPlayed, markSkipped, markResult, playedRows, monthPnl, resultOf, ensure };
