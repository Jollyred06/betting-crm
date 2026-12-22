/**
 * 🏆 PAGELLA DELLA SETTIMANA (6 dicembre 2026, Christian: "dobbiamo fare il meglio del meglio" → "si").
 *
 * Il meglio non si vede dal risultato di un giorno ma da quattro numeri, che dipendono da lui:
 *   1. ⭐ prese in tempo: giocate / proposte (obiettivo 85%)
 *   2. valore alla chiusura delle ⭐ giocate (obiettivo +3%)
 *   3. giocate fuori regola (obiettivo zero)
 *   4. resa delle ⭐ con soldi veri, verso le 100 partite (deve restare positiva)
 * e UNA cosa da migliorare la settimana dopo (la prima che non va, in quest'ordine: fuori regola, prese, chiusura).
 * Settimana = da lunedi' 00:00 a lunedi' 00:00, ora di Roma.
 */
const { romeMidnight } = require('./anticipo');
const REAL_SINCE = '2026-11-22T09:30:00Z';
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x));
const ymdRome = ms => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });

/** Puro: inizio (lunedi' 00:00 Roma) della settimana che contiene nowMs, e di quella prima. */
function weeksOf(nowMs) {
  const today = ymdRome(nowMs), wd = (new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7;
  const mon = new Date(Date.parse(today + 'T12:00:00Z') - wd * 86400000).toISOString().slice(0, 10);
  const prev = new Date(Date.parse(mon + 'T12:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
  return { current: { from: romeMidnight(mon), to: romeMidnight(new Date(Date.parse(mon + 'T12:00:00Z') + 7 * 86400000).toISOString().slice(0, 10)), label: mon },
    last: { from: romeMidnight(prev), to: romeMidnight(mon), label: prev } };
}

const mood = (v, good, ok) => (v === null || v === undefined ? 'nd' : v >= good ? 'ok' : v >= ok ? 'warn' : 'bad');

/**
 * Puro: la pagella di una settimana.
 * proposed: ⭐ proposte [{key, home, away, commence_time}]; playedKeys/skipped: Map key → info; alerts: Map key → {sent, opened, tracked};
 * items: giocate (getPlayed) della settimana; starsAll: ⭐ giocate con soldi veri dall'inizio (per la resa verso 100).
 */
function grade({ proposed, playedKeys, skipped, alerts, items, starsAll }) {
  const n = proposed.length, caught = proposed.filter(p => playedKeys.has(p.key)).length;
  const missed = proposed.filter(p => !playedKeys.has(p.key));
  const dropped = missed.filter(p => skipped.has(p.key)).length, untouched = missed.length - dropped;
  const delays = missed.map(p => alerts.get(p.key)).filter(a => a && a.sent && a.opened).map(a => (T(a.opened) - T(a.sent)) / 60000);
  const delay = delays.length ? delays.reduce((a, b) => a + b, 0) / delays.length : null;
  const catchPct = n ? 100 * caught / n : null;
  const stars = items.filter(x => x.list === 'stelle'), withClv = stars.filter(x => x.clvPct !== null && x.clvPct !== undefined);
  const clv = withClv.length ? withClv.reduce((a, x) => a + Number(x.clvPct), 0) / withClv.length : null;
  const fuori = items.filter(x => x.list === 'fuori'), fuoriPnl = fuori.reduce((a, x) => a + Number(x.pnlEur || 0), 0);
  const done = starsAll.filter(x => x.result === 'won' || x.result === 'lost');
  const staked = done.reduce((a, x) => a + Number(x.stake || 0), 0), pnl = done.reduce((a, x) => a + Number(x.pnlEur || 0), 0);
  const roi = staked ? 100 * pnl / staked : null;
  const week = items.filter(x => x.result === 'won' || x.result === 'lost');
  const marks = [
    { key: 'prese', label: '⭐ prese in tempo', value: n ? `${caught} su ${n}` : 'nessuna ⭐', pct: catchPct, goal: '85%', mood: n ? mood(catchPct, 85, 60) : 'nd' },
    { key: 'chiusura', label: 'Valore alla chiusura (⭐ giocate)', value: clv === null ? '–' : `${clv >= 0 ? '+' : ''}${clv.toFixed(1).replace('.', ',')}%`, pct: clv, goal: '+3%', mood: mood(clv, 3, 0) },
    { key: 'fuori', label: 'Giocate fuori regola', value: String(fuori.length), pct: null, goal: 'zero', mood: fuori.length === 0 ? 'ok' : fuori.length === 1 ? 'warn' : 'bad' },
    { key: 'resa', label: `Resa ⭐ con soldi veri (${done.length}/100)`, value: roi === null ? '–' : `${roi >= 0 ? '+' : ''}${roi.toFixed(1).replace('.', ',')}%`, pct: roi, goal: 'positiva a 100', mood: roi === null ? 'nd' : roi >= 0 ? 'ok' : 'warn' },
  ];
  let todo;
  if (fuori.length) todo = `Hai giocato ${fuori.length} ${fuori.length === 1 ? 'partita' : 'partite'} fuori regola (${fuoriPnl >= 0 ? '+' : ''}${fuoriPnl.toFixed(2).replace('.', ',')} €): gioca solo ⭐, 🎈 e 🪜, anche quando la giornata va storta.`;
  else if (n && catchPct < 85) {
    if (untouched > dropped) todo = `${untouched} ⭐ non le hai né giocate né segnate: appena suona la notifica aprila e parti dalla ①.`;
    else if (delay !== null && delay > 5) todo = `Le ⭐ perse le hai aperte in media ${Math.round(delay)} minuti dopo la notifica, e intanto la quota è scesa: prova ad aprirle entro 5 minuti.`;
    else todo = `${dropped} ⭐ le hai trovate con la quota già scesa${delay !== null ? `, pur aprendole in ${Math.round(delay)} minuti` : ''}: parti sempre dalla ① e lascia per ultime le 🐢.`;
  } else if (clv !== null && clv < 3) todo = 'Il valore alla chiusura è basso: gioca solo se la quota è ancora sopra il minimo, e appena arriva la notifica.';
  else if (!n) todo = 'Nessuna ⭐ questa settimana: niente da migliorare, solo da aspettare.';
  else todo = 'Settimana da manuale: continua così, senza cambiare niente.';
  return { marks, todo, proposed: n, caught, dropped, untouched, delay, clv, fuori: fuori.length, roi, starsDone: done.length,
    week: { n: week.length, won: week.filter(x => x.result === 'won').length, pnl: week.reduce((a, x) => a + Number(x.pnlEur || 0), 0) } };
}

async function weekData(pool, w, played, alerts) {
  // 22/12: le tre letture della settimana partono insieme (prima una dopo l'altra, 6 viaggi in fila per due settimane)
  const propP = pool.query(`SELECT event_id, selection, home, away, commence_time FROM ai_db WHERE source = 'live' AND best AND NOT COALESCE(plan_b, false)
    AND commence_time >= to_timestamp($1::double precision / 1000) AND commence_time < to_timestamp($2::double precision / 1000)`, [w.from, w.to]);
  const keys = async table => new Map((await pool.query(`SELECT s.event_id, s.selection FROM ${table} b JOIN italia_signals s ON s.id = b.signal_id
    WHERE s.commence_time >= to_timestamp($1::double precision / 1000) AND s.commence_time < to_timestamp($2::double precision / 1000)`, [w.from, w.to]).catch(() => ({ rows: [] }))).rows
    .map(r => [`${r.event_id}|${r.selection}`, true]));
  const [propR, playedKeys, skipped] = await Promise.all([propP, keys('played_bets'), keys('skipped_bets')]);
  const prop = propR.rows.map(r => ({ ...r, key: `${r.event_id}|${r.selection}` }));
  const items = played.items.filter(x => T(x.commence_time) >= w.from && T(x.commence_time) < w.to && String(x.at || '') >= REAL_SINCE);
  const starsAll = played.items.filter(x => x.list === 'stelle' && String(x.at || '') >= REAL_SINCE);
  return { label: w.label, ...grade({ proposed: prop, playedKeys, skipped, alerts, items, starsAll }) };
}

async function getPagella(pool, { nowMs = Date.now() } = {}) {
  const W = weeksOf(nowMs);
  const [played, alerts] = await Promise.all([require('./played').getPlayed(pool), require('./alerts').alertTimes(pool)]);
  const [last, current] = await Promise.all([weekData(pool, W.last, played, alerts), weekData(pool, W.current, played, alerts)]);
  return { last, current };
}

module.exports = { weeksOf, grade, getPagella };
