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
module.exports = { SAME_SEC, near, nearSql, oldId, scoreSql };
