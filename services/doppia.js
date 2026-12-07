/**
 * 🛡️ SVAGO DOPPIA CHANCE (7 dicembre 2026, Christian: "doppie chance da almeno 1,50, ma probabili", 1 €, singole → "si").
 *
 * Il servizio delle quote da' solo l'1X2: la quota di doppia chance del sito si STIMA dalle sue quote 1X2
 * (1 / (1/qA + 1/qB), meno un 2% di margine in piu' che i siti di solito aggiungono). La probabilita' vera e' quella di Pinnacle
 * senza margine (pA + pB). Regola: probabilita' almeno 2 su 3 (66,7% = pareggio esatto a 1,50) E stima almeno 1,50: cosi'
 * sulla carta non e' mai in perdita. Una per partita (la piu' probabile delle tre), sui 4 siti di Christian.
 * Christian controlla la quota VERA sul sito: sotto 1,50 la salta. 1 €, dentro il tetto dello Svago (20 € di perdita al mese).
 */
const MY = ['888sport_it', 'eurobet', 'goldbet', 'snai'];
const NAMES = { '888sport_it': '888sport', eurobet: 'Eurobet', goldbet: 'Goldbet', snai: 'Snai' };
const RULE = { minProb: 2 / 3, minOdd: 1.5, extraMargin: 0.02, perDay: 3, stake: 1, leadMin: 15 };
const DC = { '1X': ['home', 'draw'], X2: ['draw', 'away'], '12': ['home', 'away'] };
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x));

/** Puro: probabilita' vere (Pinnacle senza margine, metodo proporzionale) da quote {home, draw, away}. */
function fairOf(pin) {
  const o = ['home', 'draw', 'away'].map(k => Number(pin && pin[k]));
  if (!o.every(x => x > 1)) return null;
  const s = o.reduce((a, x) => a + 1 / x, 0);
  return { home: 1 / o[0] / s, draw: 1 / o[1] / s, away: 1 / o[2] / s };
}
/** Puro: stima della quota di doppia chance di un sito dalle sue quote 1X2. */
function estDc(q, dc) { const [a, b] = DC[dc].map(k => Number(q && q[k])); if (!(a > 1 && b > 1)) return null; return (1 / (1 / a + 1 / b)) * (1 - RULE.extraMargin); }

/** Puro: dalla lettura (partite unite a Pinnacle) le doppie chance che passano la regola, una per partita. */
function candidates(merged, nowMs = Date.now()) {
  const out = [];
  for (const ev of merged || []) {
    if (!(T(ev.commence_time) > nowMs + RULE.leadMin * 60000)) continue;
    const pinB = (ev.bookmakers || []).find(b => b.key === 'pinnacle'); if (!pinB) continue;
    const trio = o => o && { home: Number(o.HOME || o.home), draw: Number(o.DRAW || o.draw), away: Number(o.AWAY || o.away) };
    const fair = fairOf(trio(pinB.outcomes)); if (!fair) continue;
    let best = null;
    for (const dc of Object.keys(DC)) {
      const prob = DC[dc].reduce((a, k) => a + fair[k], 0);
      if (prob < RULE.minProb) continue;
      for (const b of (ev.bookmakers || []).filter(x => MY.includes(x.key))) {
        const est = estDc(trio(b.outcomes), dc);
        if (!est || est < RULE.minOdd) continue;
        const c = { event_id: ev.event_id, dc, home: ev.home_team, away: ev.away_team, league: ev.league, commence_time: ev.commence_time, book: b.key, est, prob, edge: (prob * est - 1) * 100 };
        if (!best || c.prob > best.prob + 1e-9 || (Math.abs(c.prob - best.prob) < 1e-9 && c.est > best.est)) best = c;
      }
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => b.prob - a.prob);
}

let ensured = false;
async function ensure(pool) {
  if (ensured) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS dc_paper (id SERIAL PRIMARY KEY, event_id TEXT NOT NULL, dc TEXT NOT NULL, home TEXT, away TEXT, league TEXT, commence_time TIMESTAMPTZ,
    book TEXT, est NUMERIC(8,3), prob NUMERIC(8,5), edge NUMERIC(8,3), seen_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(),
    played_odd NUMERIC(8,3), played_stake NUMERIC(8,2), played_at TIMESTAMPTZ, skipped BOOLEAN DEFAULT FALSE, UNIQUE (event_id, dc))`);
  ensured = true;
}

/** A ogni lettura: registra (o aggiorna) le candidate. Niente crediti in piu': usa la lettura gia' fatta. */
async function record(pool, merged, nowMs = Date.now()) {
  const list = candidates(merged, nowMs); if (!list.length) return { doppie: 0 };
  await ensure(pool);
  for (const c of list) {
    await pool.query(`INSERT INTO dc_paper (event_id, dc, home, away, league, commence_time, book, est, prob, edge) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (event_id, dc) DO UPDATE SET book = EXCLUDED.book, est = EXCLUDED.est, prob = EXCLUDED.prob, edge = EXCLUDED.edge, updated_at = NOW() WHERE dc_paper.played_stake IS NULL`,
      [c.event_id, c.dc, c.home, c.away, c.league, c.commence_time, c.book, c.est, c.prob, c.edge]);
  }
  return { doppie: list.length };
}

const outOf = sc => { const m = /^(\d+)-(\d+)$/.exec(String(sc || '')); if (!m) return null; return +m[1] > +m[2] ? 'home' : +m[1] === +m[2] ? 'draw' : 'away'; };
/** Puro: esito di una doppia chance dal risultato. */
function resultOf(dc, score) { const o = outOf(score); return o ? (DC[dc].includes(o) ? 'won' : 'lost') : null; }

/** Per Oggi: le proposte di oggi (max 3, dalla piu' probabile, una per partita), le giocate e il conto. */
async function forItalia(pool, { nowMs = Date.now(), svagoStopped = false, svagoPnlMonth = 0 } = {}) {
  await ensure(pool);
  const rows = (await pool.query(`SELECT d.*, (SELECT w.result_score FROM goal_watch w WHERE w.event_id = d.event_id) AS score FROM dc_paper d
    WHERE d.commence_time > NOW() - INTERVAL '40 days' ORDER BY d.commence_time DESC`).catch(() => pool.query(`SELECT d.*, NULL AS score FROM dc_paper d ORDER BY d.commence_time DESC LIMIT 300`))).rows
    .map(r => ({ ...r, est: Number(r.est), prob: Number(r.prob), edge: Number(r.edge), played_odd: r.played_odd == null ? null : Number(r.played_odd), played_stake: r.played_stake == null ? null : Number(r.played_stake), result: resultOf(r.dc, r.score) }));
  const month = new Date(nowMs).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }).slice(0, 7);
  const played = rows.filter(r => r.played_stake > 0), done = played.filter(r => r.result);
  const pnl = L => L.reduce((a, r) => a + (r.result === 'won' ? (r.played_odd - 1) * r.played_stake : -r.played_stake), 0);
  const pnlMonth = pnl(done.filter(r => new Date(r.played_at || r.commence_time).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }).slice(0, 7) === month));
  const stopped = svagoStopped || svagoPnlMonth + pnlMonth <= -20;
  const seen = new Set(), today = [];
  for (const r of rows.filter(x => T(x.commence_time) > nowMs && !x.played_stake && !x.skipped).sort((a, b) => b.prob - a.prob)) {
    if (seen.has(r.event_id)) continue; seen.add(r.event_id); today.push({ ...r, bookName: NAMES[r.book] || r.book });
    if (today.length >= RULE.perDay) break;
  }
  const paper = rows.filter(r => r.result && T(r.commence_time) < nowMs);
  return { list: stopped ? [] : today, stopped, mine: played.filter(r => !r.result || T(r.commence_time) > nowMs - 86400000).map(r => ({ ...r, bookName: NAMES[r.book] || r.book })),
    stats: { played: played.length, settled: done.length, won: done.filter(r => r.result === 'won').length, pnl: pnl(done), pnlMonth,
      paper: { n: paper.length, won: paper.filter(r => r.result === 'won').length, expected: paper.reduce((a, r) => a + r.prob, 0) } }, rule: RULE };
}

async function markPlayed(pool, id, odd) {
  await ensure(pool);
  const o = Number(String(odd || '').replace(',', '.'));
  if (!(o >= 1.01 && o < 20)) return { error: 'Scrivi la quota trovata sul sito' };
  if (o < RULE.minOdd) return { error: `Sotto ${String(RULE.minOdd).replace('.', ',')}: non giocarla (segna "Non c'era")` };
  const q = await pool.query('UPDATE dc_paper SET played_odd = $2, played_stake = $3, played_at = NOW(), skipped = FALSE WHERE id = $1', [Number(id), o, RULE.stake]);
  return { ok: q.rowCount === 1 };
}
async function markSkipped(pool, id) {
  await ensure(pool);
  const q = await pool.query('UPDATE dc_paper SET skipped = TRUE WHERE id = $1 AND played_stake IS NULL', [Number(id)]);
  return { ok: q.rowCount === 1 };
}

module.exports = { RULE, DC, fairOf, estDc, candidates, resultOf, record, forItalia, markPlayed, markSkipped };
