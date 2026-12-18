'use strict';
/**
 * ⚠️ PARTITE GEMELLE (19/12/2026, Christian: «prepara 4», dopo il caso del 18/12: ⭐ su Hapoel Rishon Lezion – Maccabi Kiryat Gat,
 * giocata per sbaglio Hapoel Afula – Maccabi Achi Nazareth: stesso campionato, stessa ora, due «Hapoel» e due «Maccabi»).
 * Per ogni scheda da giocare: c'e' un'altra partita entro un'ora con una squadra dal nome simile (una parola in comune di almeno
 * 4 lettere)? Allora la scheda dice di controllare l'avversario. Parte pura + lettura dalla copia in memoria di goal_watch.
 */
const STOP = new Set('club calcio football futbol sport sports team'.split(' '));
const words = t => new Set(String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w)));
const shares = (a, b) => { const A = words(a); for (const w of words(b)) if (A.has(w)) return true; return false; };

/** Puro: le altre partite (entro winMin minuti) con una squadra dal nome simile a una delle due della scheda. */
function twinsOf(r, matches, winMin = 60) {
  const t = Date.parse(r.commence_time); if (!Number.isFinite(t)) return [];
  const out = [];
  for (const m of matches || []) {
    if (!m || m.event_id === r.event_id) continue;
    const mt = Date.parse(m.commence_time); if (!Number.isFinite(mt) || Math.abs(mt - t) > winMin * 60000) continue;
    if (String(m.home) === String(r.home) && String(m.away) === String(r.away)) continue;   // stessa partita con un altro id
    if (shares(r.home, m.home) || shares(r.home, m.away) || shares(r.away, m.home) || shares(r.away, m.away)) out.push({ home: m.home, away: m.away, commence_time: m.commence_time, league: m.league || null });
  }
  return out.slice(0, 3);
}

/** Aggiunge r.twins alle schede da giocare (⭐, 🎯, 🎈, 🅱️). Non blocca mai la pagina. */
async function mark(pool, out) {
  try {
    const ids = new Set([...(out.best || []), ...(out.sicList || []), ...(out.svagoList || []), ...(out.planB || [])].map(Number));
    const rows = (out.recent || []).filter(r => ids.has(Number(r.id)) && Date.parse(r.commence_time) > Date.now() - 3 * 3600000);
    if (!rows.length) return 0;
    const lo = Math.min(...rows.map(r => Date.parse(r.commence_time))) - 2 * 3600000, hi = Math.max(...rows.map(r => Date.parse(r.commence_time))) + 2 * 3600000;
    const all = (await require('./sigstore').watch.all(pool)).filter(m => { const t = Date.parse(m.commence_time); return t >= lo && t <= hi; });
    let n = 0;
    for (const r of rows) { const tw = twinsOf(r, all); if (tw.length) { r.twins = tw; n++; } }
    return n;
  } catch (e) { return 0; }
}

module.exports = { twinsOf, mark, words };
