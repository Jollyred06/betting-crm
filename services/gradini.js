'use strict';
/**
 * 📈 31/12/2026 (Christian: «vogliamo aumentare le scommesse e gestire diversamente il bankroll?» → «Si»): le puntate salgono a gradini, con
 * regole scritte prima, non perche' va bene in quel momento. Qui si misura solo a che punto siamo e si avvisa UNA volta quando un gradino e'
 * raggiunto: le puntate NON cambiano da sole, decide Christian. (Simulazione del 31/12: alzare adesso rende poco di piu' e fa ballare molto la cassa.)
 *  1. ⭐ dal 2% al 3% della cassa: 100 ⭐ giocate davvero e valore alla chiusura medio di almeno +4%
 *  2. 🎈 e 🛡️ da 1 a 2 €: cassa vera (saldi dei siti + in gioco) di almeno 220 €. Il 📦 resta a 1 € (nessun vantaggio misurato)
 * FATTI: gradini gia' applicati (si scrive qui quando Christian lo decide): spariscono dalla pagina.
 */
const STARS = 100, CLV = 4, CASH = 220, FATTI = [];
const SINCE = '2026-11-22T09:30:00Z';   // soldi veri, come nell'app (REAL_SINCE)

/** Puro. items: giocate sui segnali ({ signalId, at, clvPct }); starIds: Set dei segnali ⭐. */
function starsOf(items, starIds) {
  const L = (items || []).filter(x => starIds.has(Number(x.signalId)) && Date.parse(x.at) >= Date.parse(SINCE)), c = L.map(x => x.clvPct).filter(v => v != null && Number.isFinite(Number(v))).map(Number);
  return { stars: L.length, clv: c.length ? Math.round(10 * c.reduce((a, b) => a + b, 0) / c.length) / 10 : null, clvN: c.length };
}
/** Puro: i gradini con lo stato. */
function stepsOf({ stars = 0, clv = null, cash = null } = {}) {
  return [
    { id: 'star3', title: 'le ⭐ dal 2% al 3% della cassa', ok: stars >= STARS && clv != null && clv >= CLV, wait: stars >= STARS && !(clv != null && clv >= CLV) },
    { id: 'small2', title: '🎈 e 🛡️ da 1 a 2 €', ok: cash != null && cash >= CASH, wait: false },
  ].filter(s => !FATTI.includes(s.id));
}
async function starIds(pool) { return new Set((await pool.query('SELECT signal_id FROM ai_db WHERE canon AND played AND signal_id IS NOT NULL')).rows.map(r => Number(r.signal_id))); }
async function status(pool, items) { return { ...starsOf(items, await starIds(pool)), need: { stars: STARS, clv: CLV, cash: CASH }, fatti: FATTI }; }

/** Un solo avviso per gradino, controllato al massimo una volta al giorno (dopo una lettura). */
async function notify(pool, { nowMs = Date.now(), push = (m, o) => require('./alerts').push(m, o) } = {}) {
  const C = require('./calib'); await C.ensureCalib(pool);
  const st = (await C.loadState(pool, 'gradini')) || {}, day = new Date(nowMs).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  if (st.day === day) return 0;
  const [P, B] = await Promise.all([require('./played').getPlayed(pool), require('./bookcash').getBookCash(pool, { nowMs })]);
  const s = await status(pool, P.items), cash = B && B.deposited != null && B.realPnl != null ? B.deposited + B.realPnl : null; let n = 0; st.sent = st.sent || {};
  for (const g of stepsOf({ ...s, cash })) if (g.ok && !st.sent[g.id]) {
    const r = await push({ title: '📈 Gradino raggiunto', message: `Si può passare: ${g.title}.\nLe puntate non cambiano da sole: se vuoi, dimmelo in chat e lo faccio.`, tag: 'gradino-' + g.id }, { pool }).catch(() => null);
    if (r && r.sent) { st.sent[g.id] = nowMs; n++; }
  }
  st.day = day; await C.saveState(pool, 'gradini', st); return n;
}
module.exports = { STARS, CLV, CASH, FATTI, starsOf, stepsOf, status, notify };
