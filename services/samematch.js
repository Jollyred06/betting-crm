/**
 * 24/12 (Christian: «Hai scritto 1-0, per Highlightly è 1-2» su Alajuelense – Cartagines): la fonte delle quote da' lo STESSO codice
 * (event_id) a due partite diverse se si rigioca fra le stesse squadre nello stesso stadio (24/11: 1-2, 24/12: 1-0). Il risultato della
 * nuova finiva anche sulla vecchia e viceversa. Regola: stesso codice E inizio a meno di 3 giorni e mezzo = stessa partita (i siti
 * tengono valide le rinviate fino a 3 giorni); piu' lontane = un'altra partita.
 */
const SAME_SEC = 84 * 3600;
const near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) < SAME_SEC * 1000;
/** SQL: le due colonne orario appartengono alla stessa partita. */
const nearSql = (a, b) => `ABS(EXTRACT(EPOCH FROM (${a} - ${b}))) < ${SAME_SEC}`;
/** SQL: codice con cui si conserva in goal_watch la partita vecchia quando arriva la rivincita. */
const oldId = x => `${x}.event_id || '@' || to_char(${x}.commence_time AT TIME ZONE 'UTC', 'YYYY-MM-DD')`;
/** SQL: il risultato (goal_watch) della partita della riga `x`, mai quello di un'altra con lo stesso codice. */
const scoreSql = x => `(SELECT w.result_score FROM goal_watch w WHERE w.event_id IN (${x}.event_id, ${oldId(x)}) AND ${nearSql('w.commence_time', `${x}.commence_time`)} ORDER BY w.result_score IS NULL LIMIT 1)`;
/**
 * 26/12 (Christian: «prepara»): la rivincita con lo stesso codice restava bloccata: ⭐, 👑, 🛡️ e banca dati tengono una riga per codice.
 * Ora si riconosce appena arrivano le quote e prende un codice suo (codice~data), sempre lo stesso a ogni lettura: per il resto del CRM
 * e' una partita nuova. Verso la fonte si usa sempre il codice originale (feedId). Solo se la partita vecchia e' gia' cominciata.
 */
const feedId = id => String(id == null ? '' : id).replace(/~\d{8}$/, '');
/** Puro: known = righe {event_id, commence_time} gia' viste con quei codici (anche quelle con ~data). */
function mapRematches(records, known, nowMs = Date.now()) {
  const by = new Map(); for (const k of known || []) { const f = feedId(k.event_id); if (!by.has(f)) by.set(f, []); by.get(f).push(k); }
  return (records || []).map(r => {
    const L = by.get(String(r.event_id)); if (!L || !Number.isFinite(Date.parse(r.commence_time))) return r;
    const same = L.find(k => near(k.commence_time, r.commence_time)); if (same) return same.event_id === r.event_id ? r : { ...r, event_id: same.event_id };
    if (!L.every(k => Date.parse(k.commence_time) < Math.min(nowMs, Date.parse(r.commence_time)))) return r;   // spostata, non una rivincita
    return { ...r, event_id: `${r.event_id}~${new Date(r.commence_time).toISOString().slice(0, 10).replace(/-/g, '')}` };
  });
}
async function splitRematches(pool, records, nowMs = Date.now()) {
  const ids = [...new Set((records || []).map(r => r && r.event_id).filter(Boolean).map(String))]; if (!ids.length) return records;
  try { return mapRematches(records, ((await pool.query(`SELECT event_id, commence_time FROM goal_watch WHERE split_part(event_id, '~', 1) = ANY($1::text[])`, [ids])) || {}).rows || [], nowMs); }
  catch (e) { return records; }   // facoltativo: al peggio come prima
}
module.exports = { feedId, mapRematches, splitRematches, SAME_SEC, near, nearSql, oldId, scoreSql };
