/**
 * 🎰 COLPACCIO DEL WEEKEND (7 dicembre 2026, Christian: "vorrei fare anche delle vincite pazze" → "si strutturiamolo").
 *
 * Una multipla di partite a caso moltiplica il margine del bookmaker; una multipla di sole ⭐ (gia' pagate piu' del dovuto)
 * moltiplica il vantaggio: tre ⭐ a +10% fanno ~+33%. Regole:
 *   - solo sabato e domenica, una al giorno, congelata alla prima proposta (non cambia a ogni lettura);
 *   - 3 ⭐ di GIRONI DIVERSI (una giornata storta di un girone non le affonda tutte), tutte sullo STESSO sito (la multipla si
 *     fa su un sito solo) e ognuna sopra la sua quota minima su quel sito; si sceglie il sito con il vantaggio totale migliore;
 *   - puntata fissa 1 €, tetto 8 € al mese (conto a parte, come lo Svago); mai aumentare dopo una persa.
 */
// 🎰 13/12 sera (Christian: "il colpaccio dobbiamo cambiarlo" -> "si"): da quando c'era non ne era uscito nessuno. Diventa la DOPPIETTA:
// 2 partite tra ⭐ e 🎯 Sicure, OGNI GIORNO, di campionati diversi, sullo stesso sito, le piu' probabili; 1 €; tetto 15 € di PERDITA al mese
// (prima 8 € giocati). Archivio 58 giorni: 27 doppiette, vinte 13 (probabilita' media 38%, quota media 3,2), +14,3 € a 1 €.
const LEGS = 2, STAKE = 1, MONTH_CAP = 15, SINCE2 = '2026-12-13';
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x));
const romeDay = ms => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const isWeekend = ms => ['Sat', 'Sun'].includes(new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'Europe/Rome' }));

/** Puro: la multipla migliore (o null). rows = le ⭐ di Oggi con alt {sito: quota}, min_odd, win_prob. */
function pick(rows, { nowMs = Date.now() } = {}) {
  const stars = rows.filter(r => !r.played && !r.skipped && T(r.commence_time) > nowMs + 10 * 60000 && r.alt && Number(r.min_odd) > 1 && Number(r.win_prob) > 0 && r.selection !== 'draw');
  const books = [...new Set(stars.flatMap(r => Object.keys(r.alt)))];
  let best = null;
  for (const book of books) {
    const ok = stars.map(r => ({ r, odd: Number(r.alt[book]), p: Number(r.win_prob) })).filter(x => x.odd >= Number(x.r.min_odd))
      .sort((a, b) => (b.p - a.p) || (b.p * b.odd - a.p * a.odd));   // 13/12: prima le piu' probabili
    const legs = [], leagues = new Set();
    // 14/12 (Christian: "perche' campionato diverso?" -> "si", togli): basta che siano partite DIVERSE (i siti non accettano due esiti della stessa)
    for (const x of ok) { const ev = String(x.r.event_id); if (leagues.has(ev)) continue; leagues.add(ev); legs.push(x); if (legs.length === LEGS) break; }
    if (legs.length < LEGS) continue;
    const odd = legs.reduce((a, x) => a * x.odd, 1), prob = legs.reduce((a, x) => a * x.p, 1), ev = prob * odd - 1;
    if (ev > 0 && (!best || prob > best.prob + 1e-9 || (Math.abs(prob - best.prob) < 1e-9 && ev > best.ev))) best = { book, odd, prob, ev, legs };   // 13/12: il sito con la doppietta piu' probabile
  }
  if (!best) return null;
  const sign = { home: '1', draw: 'X', away: '2' };
  return { book: best.book, odd: best.odd, prob: best.prob, ev: best.ev, stake: STAKE,
    legs: best.legs.map(({ r, odd, p }) => ({ id: r.id, event_id: r.event_id, selection: r.selection, pick: sign[r.selection], home: r.home, away: r.away, league: r.league, odd, prob: p, min_odd: Number(r.min_odd), commence_time: r.commence_time })) };
}

/** Puro: esito della multipla dagli esiti delle partite. */
function outcome(results) {
  if (results.some(r => r === 'lost')) return 'lost';
  if (results.length && results.every(r => r === 'won')) return 'won';
  return null;
}

let ensured = false;
async function ensure(pool) {
  if (ensured) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS colpaccio (id SERIAL PRIMARY KEY, day TEXT UNIQUE NOT NULL, book TEXT, legs JSONB, odd NUMERIC(10,3), prob NUMERIC(10,6),
    ev NUMERIC(10,4), stake NUMERIC(8,2), created_at TIMESTAMPTZ DEFAULT NOW(), played_stake NUMERIC(8,2), played_at TIMESTAMPTZ, skipped BOOLEAN DEFAULT FALSE)`);
  ensured = true;
}

async function withResults(pool, rows) {
  const ids = [...new Set(rows.flatMap(r => (r.legs || []).map(l => Number(l.id))))];
  const res = ids.length ? new Map((await pool.query('SELECT id, result, result_score FROM italia_signals WHERE id = ANY($1)', [ids])).rows.map(x => [Number(x.id), x])) : new Map();
  return rows.map(r => { const legs = (r.legs || []).map(l => ({ ...l, result: (res.get(Number(l.id)) || {}).result || null, score: (res.get(Number(l.id)) || {}).result_score || null }));
    return { ...r, odd: Number(r.odd), prob: Number(r.prob), ev: Number(r.ev), stake: Number(r.stake), played_stake: r.played_stake == null ? null : Number(r.played_stake), legs, result: outcome(legs.map(l => l.result)) }; });
}

/** In getItalia: la proposta di oggi (congelata), lo storico e quanto resta del tetto del mese. */
async function forItalia(pool, out, { nowMs = Date.now() } = {}) {
  await ensure(pool);
  const day = romeDay(nowMs);
  // 17/12: lo storico parte subito, insieme alla riga di oggi (se oggi si scrive una riga nuova, lo storico si rilegge)
  const histP = pool.query('SELECT * FROM colpaccio ORDER BY day DESC LIMIT 60'); histP.catch(() => {});
  let today = (await pool.query('SELECT * FROM colpaccio WHERE day = $1', [day])).rows[0] || null, wrote = false;
  if (!today) {   // 13/12: ogni giorno, con le ⭐ e le 🎯 Sicure
    const ids = new Set([...(out.best || []), ...(out.sicList || [])]), planB = new Set(out.planB || []);
    const p = pick((out.recent || []).filter(r => ids.has(r.id) && !planB.has(r.id)), { nowMs });
    if (p) wrote = true;
    if (p) today = (await pool.query(`INSERT INTO colpaccio (day, book, legs, odd, prob, ev, stake) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (day) DO NOTHING RETURNING *`,
      [day, p.book, JSON.stringify(p.legs), p.odd, p.prob, p.ev, p.stake])).rows[0] || (await pool.query('SELECT * FROM colpaccio WHERE day = $1', [day])).rows[0];
  }
  const hist = await withResults(pool, (wrote ? await pool.query('SELECT * FROM colpaccio ORDER BY day DESC LIMIT 60') : await histP).rows);
  // 13/12: il tetto conta la PERDITA del mese (perse e giocate ancora aperte meno le vinte), non i soldi giocati
  const month = day.slice(0, 7), mh = hist.filter(h => h.day.slice(0, 7) === month && h.played_stake > 0);
  const usedMonth = Math.max(0, mh.reduce((a, h) => a + (h.result === 'won' ? -(h.odd - 1) * h.played_stake : h.played_stake), 0));
  const played = hist.filter(h => h.played_stake > 0), done = played.filter(h => h.result);
  return { today: today ? hist.find(h => h.day === day) || (await withResults(pool, [today]))[0] : null, capLeft: Math.max(0, MONTH_CAP - usedMonth), cap: MONTH_CAP,
    history: { n: played.length, settled: done.length, won: done.filter(h => h.result === 'won').length,
      pnl: done.reduce((a, h) => a + (h.result === 'won' ? (h.odd - 1) * h.played_stake : -h.played_stake), 0) }, weekend: isWeekend(nowMs) };
}

async function markPlayed(pool, id, stake) {
  await ensure(pool);
  const st = Number(String(stake || STAKE).replace(',', '.'));
  if (!(st > 0 && st <= 5)) return { error: 'puntata non valida (massimo 5 €)' };
  const q = await pool.query('UPDATE colpaccio SET played_stake = $2, played_at = NOW(), skipped = FALSE WHERE id = $1', [Number(id), st]);
  return { ok: q.rowCount === 1 };
}
async function markSkipped(pool, id) {
  await ensure(pool);
  const q = await pool.query('UPDATE colpaccio SET skipped = TRUE WHERE id = $1 AND played_stake IS NULL', [Number(id)]);
  return { ok: q.rowCount === 1 };
}

module.exports = { withResults, pick, outcome, forItalia, markPlayed, markSkipped, isWeekend, LEGS, STAKE, MONTH_CAP };
