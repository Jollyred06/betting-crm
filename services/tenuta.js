'use strict';
/**
 * ⚡ TENUTA DELLE QUOTE PER SITO (19/12/2026, Christian: «prepara» dopo l'analisi del backup del 18/12).
 * Dalle giocate vere: quante volte, aprendo il sito, la quota era ancora buona (giocata) e quante era gia' scesa
 * («🚫 Non c'era», motivo quota). Il backup del 18/12: 888sport scesa 13 volte su 106, Snai 24 su 44, Goldbet 7 su 15.
 * Un sito con almeno MIN_TRIES tentativi e piu' del FRAGILE_PCT di quote scese e' «fragile»: le sue ⭐ si giocano per prime
 * e, se la quota su 888sport (o su un altro sito che regge) e' sopra la minima, la scheda la propone come riserva.
 */
const MIN_TRIES = 10, FRAGILE_PCT = 30, WINDOW_DAYS = 120, TTL = 10 * 60000;
const NAME = { '888sport_it': '888sport', '888sport': '888sport', snai: 'Snai', goldbet: 'Goldbet', eurobet: 'Eurobet', netwin: 'Netwin', sisal: 'Sisal', sbobet: 'SBOBet' };
const nameOf = b => NAME[String(b || '').toLowerCase()] || String(b || '');

/** Puro: dalle righe (sito, giocate, scese) al quadro per sito. */
function summarize(rows) {
  const by = {};
  for (const r of rows) {
    const n = nameOf(r.book), o = by[n] = by[n] || { name: n, played: 0, dropped: 0 };
    o.played += Number(r.played) || 0; o.dropped += Number(r.dropped) || 0;
  }
  const sites = Object.values(by).map(o => {
    const tries = o.played + o.dropped, pct = tries ? Math.round(100 * o.dropped / tries) : null;
    return { ...o, tries, pct, fragile: tries >= MIN_TRIES && pct !== null && pct >= FRAGILE_PCT, solid: tries >= MIN_TRIES && pct !== null && pct < FRAGILE_PCT };
  }).sort((a, b) => b.tries - a.tries);
  return { sites, byName: Object.fromEntries(sites.map(s => [s.name, s])), rule: { minTries: MIN_TRIES, fragilePct: FRAGILE_PCT, days: WINDOW_DAYS } };
}

let memo = null, memoAt = 0;
async function get(pool, { nowMs = Date.now() } = {}) {
  if (memo && nowMs - memoAt < TTL) return memo;
  const q = `SELECT b AS book, SUM(p)::int AS played, SUM(d)::int AS dropped FROM (
      SELECT lower(s.book) b, 1 p, 0 d FROM played_bets x JOIN italia_signals s ON s.id = x.signal_id WHERE x.created_at > NOW() - make_interval(days => $1)
      UNION ALL
      SELECT lower(s.book), 0, 1 FROM skipped_bets k JOIN italia_signals s ON s.id = k.signal_id WHERE k.reason = 'quota' AND k.created_at > NOW() - make_interval(days => $1)
    ) t GROUP BY b`;
  memo = summarize((await pool.query(q, [WINDOW_DAYS])).rows); memoAt = nowMs;
  return memo;
}

module.exports = { get, summarize, nameOf, MIN_TRIES, FRAGILE_PCT };
