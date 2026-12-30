/**
 * ⚖️ 30/12/2026 (Christian: «puoi fare uscire i giudici su tutte le giocate?»): il parere di Pinnacle, 🅢 SBOBet e 🤖 IA Bet su OGNI giocata
 * (⭐ 🎯 🎈 📦 🛡️ 🎰 👑), prima e dopo la partita. Solo da guardare: non cambia ne' le puntate ne' la scelta delle partite.
 * Nessuna richiesta in piu': segnali e partite viste sono gia' nella copia in memoria (sigstore).
 *  - Pinnacle: la prima quota letta nei segnali; se la partita non e' mai stata un segnale, quella delle partite viste (goal_watch).
 *  - IA Bet: dal giorno dopo vale solo il parere calcolato PRIMA della partita; se non c'e', niente parere (niente senno di poi).
 */
const T = x => (x ? new Date(x).getTime() : 0), SIGN = { home: '1', draw: 'X', away: '2' }, FIN = 8 * 3600000;   // fino alla notte IA Bet non ha ancora imparato dalla partita di oggi: il suo parere e' ancora quello di prima

/** Parte pura. e: { event_id, league, home, away, commence_time }; sig: righe dei segnali della partita; w: riga di goal_watch; ia: parere di IA Bet; */
function parereOf(e, sig, w, ia) {
  const G = require('./guess'), L = [...(sig || [])].sort((a, b) => T(a.created_at) - T(b.created_at));
  const f = L.find(r => Number(r.pin_h) > 1) || (w && Number(w.pin_h) > 1 ? w : null), s = L.filter(r => Number(r.sbo_h) > 1).pop();
  const pin = f ? G.guessOf(f.pin_h, f.pin_d, f.pin_a) : null, sbo = s ? G.guessOf(s.sbo_h, s.sbo_d, s.sbo_a) : null;
  const k = ia && ia.known ? { home: ia.h, draw: ia.d, away: ia.a }[ia.pick] : null;
  if (!pin && !sbo && !(k > 0)) return null;
  const r3 = v => Math.round(v * 1000) / 1000;
  return { pin: pin ? { pick: pin.pick, prob: r3(pin.prob) } : null, sbo: sbo ? { pick: sbo.pick, prob: r3(sbo.prob) } : null, iab: k > 0 ? { pick: SIGN[ia.pick], prob: r3(k) } : null };
}
/** 🧭 Singbet e Betfair Exchange (services/oddspapi.js): letti solo per ⭐ 🎯 👑 e solo sul segno proposto. Nel database c'e' il vantaggio %
 *  sulla quota di quel momento: qui torna la probabilita' del segno, cosi' l'app la confronta con la quota presa davvero.
 *  Mappa event_id -> { '1': { sing, bf, odd } }. Poche righe (tetto 230 al mese), tenute un minuto. */
let exAt = 0, exMap = new Map();
async function extra(pool, nowMs = Date.now()) {
  if (nowMs - exAt < 60000) return exMap;
  const pr = (e, o) => (e == null || !(Number(o) > 1) ? null : (1 + Number(e) / 100) / Number(o)), m = new Map();
  const { rows } = await pool.query(`SELECT event_id, selection, odd, sing_edge, bf_edge FROM ai_db WHERE sing_edge IS NOT NULL OR bf_edge IS NOT NULL`);
  for (const r of rows) m.set(r.event_id, { ...(m.get(r.event_id) || {}), [SIGN[r.selection]]: { sing: pr(r.sing_edge, r.odd), bf: pr(r.bf_edge, r.odd), odd: Number(r.odd) } });
  exAt = nowMs; exMap = m; return m;
}
/** list: partite (anche ripetute). Torna { event_id: { pin, sbo, iab } }; mai un errore: senza dati la riga non esce. */
async function pareri(pool, list, { nowMs = Date.now() } = {}) {
  const ev = new Map(); for (const e of list || []) if (e && e.event_id && !ev.has(e.event_id)) ev.set(e.event_id, e);
  const out = {}; if (!ev.size) return out;
  const S = require('./sigstore'), [sig, watch, ex] = await Promise.all([S.all(pool, r => ev.has(r.event_id)), S.watch.all(pool).catch(() => []), extra(pool).catch(() => new Map())]);
  const by = new Map(); for (const r of sig) { if (!by.has(r.event_id)) by.set(r.event_id, []); by.get(r.event_id).push(r); }
  const wb = new Map(); for (const w of watch) if (ev.has(w.event_id)) wb.set(w.event_id, w);
  let IA = null; try { IA = require('./iabet'); } catch (e) { /* senza IA Bet restano gli altri */ }
  for (const [id, e0] of ev) {
    const L = by.get(id) || [], w = wb.get(id), e = { ...(w || {}), ...(L[0] || {}), ...Object.fromEntries(Object.entries(e0).filter(([, v]) => v != null)) };
    let ia = null; try { ia = IA ? (T(e.commence_time) + FIN < nowMs ? IA.before(id) : IA.opinion(e)) : null; } catch (x) { /* non ancora pronta */ }
    const p = parereOf(e, L, w, ia), x = ex.get(id); if (p || x) out[id] = { ...(p || { pin: null, sbo: null, iab: null }), ...(x ? { ex: x } : {}) };
  }
  return out;
}
module.exports = { pareri, parereOf, extra };
