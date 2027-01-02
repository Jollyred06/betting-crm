/**
 * 🪜 SCALATA e 📈 CASSA KELLY (21 novembre 2026, chiesto da Christian).
 *
 * 22/11/2026 (deciso con Christian): la scalata passa dalla MARTINGALA al D'ALEMBERT CON TETTO. Rimescolando 1.000 volte l'ordine
 * delle stesse 1.750 giocate dello storico, la martingala con freno a 10 e cassa 250 svuotava la cassa nel 44% dei casi (10 perse di
 * fila capitano ~3 volte in 14 anni: lo storico senza freni era fortuna). D'Alembert: puntata = gradino x n, dopo una persa n+1,
 * dopo una vinta n-1 (minimo 1), TETTO 30 (con 0,20 al massimo 6 euro). Cassa 250: finita 1-4 volte su 1.000, utile tipico +776 euro,
 * ATTENZIONE (22/11): con ~42% di vinte la puntata sale piano e resta il 92% del tempo tra i gradini 20 e 30 (al tetto il 26%): in pratica
 * e' una salita fino a 4-6 euro fissi. Se le quote vere fossero piu' basse del 4%: cassa finita 2,4%, dell'8%: 25,6% (da sorvegliare),
 * 5% peggiore +622. Gradino = cassa / 1.250 (0,20 con 250), ricalcolato quando si torna a 1. Quote 2-3,50 (sotto 2 rende meno).
 * Sotto e' la descrizione originale (martingala), tenuta per la storia.
 * Obiettivo dichiarato: "perdere pochi soldi e aumentare il profitto".
 *
 * SCALATA — una giocata al giorno, partenza 0,20 euro, raddoppio dopo ogni persa, FRENO A 10 (perdita massima 204,60 euro),
 * poi si riparte da 0,20. Sullo storico (14 stagioni, cassa 500): +701 euro, 2 anni in perdita su 14, serie peggiore 10.
 * La partita del giorno e' scelta per perdere il meno possibile: solo giocate PAGATE PIU' DEL GIUSTO (almeno +2%) su un sito
 * dove si puo' giocare, quota 2,00-3,50 (sotto 2 il raddoppio non recupera), e tra queste la PIU' PROBABILE, con un piccolo
 * premio se e' anche il favorito (pronostico IA d'accordo: valore +4,6% contro +3,0%), in casa (+6,9% sullo storico),
 * campionato serio e quota ferma. La giocata del giorno si fissa alla prima scansione che la trova e non cambia piu'.
 *
 * CASSA KELLY — la cassa che Christian dichiara (salvata nel database): la puntata di ogni ⭐ = cassa x 1/4 Kelly, massimo 2%.
 */
// 22/11 (Christian: anche 888sport ha il minimo di 1 €): si parte da 1 € e si sale di 0,20 € (STEP = 20% della partenza) fino a 5 € (21 gradini)
// 23/11 (Christian: si parte sempre da 1 €, scegli tu la scala): passi da 0,50 € -> 1; 1,50; 2; 2,50; 3; 3,50; 4; 4,50; 5 € (tetto).
// Sulle 542 partite vere: +241 € (+0,20: +208); quote 4% peggiori +141 €; rimescolate: tipico +112 €, 1 volta su 10 sotto +66 €,
// cassa sotto 100 € 1,1 volte su 100. Serie storta fino al tetto: 22 € persi.
// 26/11 sera (deciso con Christian): niente decimali (888sport accetta solo euro interi) -> PAROLI 1-2-4, resta a 4 finche' vinci.
// Sulle 89 partite della scalata (16/10-25/11): +55 €, calo peggiore -26 €, quote -4% +46 €; rimescolate (quote -2%): tipico +24 €,
// calo oltre 40 € 0 volte su 3.000 (D'Alembert 1-5: tipico +60 € ma calo oltre 40 € 28 volte su 100, calo -76 €).
// Con 150 € sui siti si valuta la piatta 3 € (tipico +41 €, calo -49 €). STEP resta per compatibilita'.
const PAROLI = [1, 2, 4];
// 👑 13/12 sera (Christian: "la piu' sicura di oggi con la serie Paroli", "2-4-8 cosi' aumentiamo la cassa in modo sostenibile"):
// dalle partite che iniziano da adesso, partenza fissa 2 € -> 2, 4, 8; dopo 3 vinte di fila SI INCASSA e si riparte da 2 (prima restava a 4
// finche' vinceva); una partita al giorno, la piu' probabile. Archivio (48 giorni, la piu' sicura di ogni giorno): +34,5 €, calo peggiore -17 €
// (resta a 4: +11 €, calo -24 €); 30 giorni con le probabilita' di Pinnacle: tipico +7 €, 1 volta su 10 calo -30 €.
const P2 = { since: '2026-12-13T19:30:00Z', base: 2 };
// 13/12 sera (Christian: "la scalata non fermarla ma trova partite ottimali che vincono sempre, tanto facciamo la scalata aumentando gli euro"):
// favorita a quota 1,40-1,80 con valore dal 3% (le stesse delle 🎯 Sicure). Simulazione sull'archivio, Paroli 1-2-4 una alla volta:
// 73 giocate, vinte 68% (prima 46%), +15 € (prima +58 €: si vince piu' spesso ma si guadagna meno per vinta), calo peggiore -12 € (prima -13 €).
// 20/12 sera (Christian: «le regole per la più sicura di oggi?» -> «prepara»): fino a 2,00. Prova dal 22/11, la piu' probabile del giorno:
// 1,40-1,80 = 12 giorni su 28 (feriali 4 su 19), vinte 75%, resa +17%; 1,40-2,00 = 17 su 28 (feriali 8 su 19), vinte 71%, resa +17%
const BASE = 1, STEP = 0.5, STOP = PAROLI.length, MIN_ODD = 1.4, MAX_ODD = 2.0,   // 22/11 sera: 2-4; 13/12 sera: 1,40-1,80; 20/12 sera: 1,40-2,00
    MIN_EDGE = 3,   // 13/12 sera: dal 3% (prima 5%)   // 6/12 (Christian, "si"): dal 5% come le ⭐ (banca dati: vantaggio 3-5% = +0% su 161 partite)   // 24/11 (Christian: regole piu' morbide): sui suoi siti, quota 2-4, dal 3% = 7,7 partite al giorno, +5,0% alla chiusura (dal 5%: 4,2 e +6,4%)
    SINCE = '2026-11-22T00:00:00Z';
// 26/12 (Christian: «possibile che non esce più una partita per la scalata?»): la 👑 usava di nascosto il filtro delle vecchie Migliori
// (margine di Pinnacle fino all'8%), che scartava quasi tutti i campionati minori: 5 partite in 29 giorni. Ora 12% come ⭐ e 🎯: 14 in 29
// giorni. Le 117 partite tra 8 e 12%: vinte 62% (attese 62%), resa +3,8%, valore alla chiusura +4,6%. Le altre regole non cambiano.
const MAX_PIN_MARGIN = 12, MAX_EDGE = 15, AGAINST = 1;   // oltre il 15% di vantaggio e' quasi sempre un errore del feed (come ⭐ e 🎯)
const PICK = { home: '1', draw: 'X', away: '2' };
// puntata minima per sito (21/11, verificati da Christian): sotto 1 euro si puo' giocare solo su 888sport
const BOOK_MIN = { eurobet: 1, goldbet: 1, '888sport_it': 1, snai: 1 };   // 22/11: anche 888sport da 1 €; 23/11 Snai da 1 €
const minOf = k => (BOOK_MIN[k] === undefined ? 1 : BOOK_MIN[k]);
const T = x => new Date(x).getTime();
const ROME_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayOf = t => ROME_DAY.format(new Date(t));
let ready = false;
async function ensure(pool) {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS scalata_picks (id SERIAL PRIMARY KEY, day TEXT NOT NULL UNIQUE, event_id TEXT NOT NULL, selection TEXT NOT NULL,
    league TEXT, home TEXT, away TEXT, commence_time TIMESTAMPTZ, prob NUMERIC(8,5), book TEXT, odd NUMERIC(8,3), edge_pct NUMERIC(8,3), score NUMERIC(8,3), reasons JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), result TEXT, result_score TEXT, settled_at TIMESTAMPTZ)`);
  // 21/11: le quote di tutti i miei siti, per giocare dove la puntata minima lo permette (Eurobet 1 euro, Goldbet 0,10)
  await pool.query(`ALTER TABLE scalata_picks ADD COLUMN IF NOT EXISTS quotes JSONB`);
  // 21/11 sera: piu' giocate nello stesso giorno, una dopo l'altra (non piu' una al giorno); 'manual' = esito segnato da Christian
  await pool.query(`ALTER TABLE scalata_picks DROP CONSTRAINT IF EXISTS scalata_picks_day_key`);
  await pool.query(`ALTER TABLE scalata_picks ADD COLUMN IF NOT EXISTS manual BOOLEAN NOT NULL DEFAULT FALSE`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS scalata_picks_ev_sel ON scalata_picks (event_id, selection)`);
  // 22/11: la quota a cui Christian ha giocato davvero (puo' essere diversa da quella proposta): il saldo si calcola con questa
  await pool.query(`ALTER TABLE scalata_picks ADD COLUMN IF NOT EXISTS played_odd NUMERIC(8,3)`);
  await pool.query(`ALTER TABLE scalata_picks ADD COLUMN IF NOT EXISTS signal_book TEXT`);   // 18/12: il sito proposto, se Christian gioca altrove
  await pool.query(`ALTER TABLE scalata_picks ADD COLUMN IF NOT EXISTS played_at TIMESTAMPTZ`);
  await pool.query(`ALTER TABLE scalata_picks ADD COLUMN IF NOT EXISTS warn TEXT`);   // 26/12: mercato girato contro
  await pool.query(`ALTER TABLE scalata_picks ADD COLUMN IF NOT EXISTS auto_skip BOOLEAN NOT NULL DEFAULT FALSE`);
  ready = true;
}

/** Punteggio della scalata: probabilita' prima di tutto (meno serie storte), poi i premi. */
function ladderScore(x) {
  const fav = x.isFav ? 2 : 0;
  return 100 * x.prob + fav + (x.isHome ? 1 : 0) + (x.isMajor ? 1 : 0) + (x.movedPts !== null && x.movedPts !== undefined && Math.abs(x.movedPts) < 2 ? 1 : 0) + Math.min(x.edgePct, 8) / 4;
}
/** Parte pura: le candidate di una lettura (riusa le candidate delle Migliori, che hanno gia' fiducia, valore e quadro).
 *  stake (21/11): la puntata del gradino; si tengono solo i siti che la accettano, e quota e valore sono quelli del sito migliore
 *  tra questi (ai gradini 1-3, sotto 1 euro, solo 888sport). */
function pickScalata(cands, stake = 0) {
  const out = [];
  for (const x of cands || []) {
    let odd = x.odd, book = x.book;
    if (stake > 0) { const ok = Object.entries(x.quotes || {}).filter(([k]) => minOf(k) <= stake + 1e-9).sort((a, b) => b[1] - a[1]); if (!ok.length) continue; [book, odd] = ok[0]; }
    const edgePct = (odd * x.prob - 1) * 100;
    if (odd < MIN_ODD || odd >= MAX_ODD || edgePct < MIN_EDGE || edgePct > MAX_EDGE) continue;
    // 25/11 (Christian): solo l'esito favorito. Sui suoi siti, quota 2-4, dal 3%: favorite vinte 42%, utile +3,6%, +5,3% alla chiusura;
    // non favorite vinte 30%, utile -0,9% (pareggi -9,7%). Nella scalata ogni persa fa salire la puntata: meno perse di fila.
    if (!x.isFav) continue;
    // 29/11 (Christian): mai il pareggio, come nel canone (archivio: pareggi favoriti -12% su 22, altre favorite +9% su 163)
    if (x.selection === 'draw') continue;
    const y = { ...x, book, odd, edgePct }; out.push({ ...y, score: ladderScore(y) });
  }
  return out.sort((a, b) => b.score - a.score);
}
function reasonsOf(x) {
  const r = [`vince il ${Math.round(100 * x.prob)}%`, `paga +${x.edgePct.toFixed(1).replace('.', ',')}% più del giusto`];
  if (x.isFav) r.push('⭐ favorita per Pinnacle');   // 20/12 sera: non piu' «IA d'accordo» (era la vecchia IA) if (x.isHome) r.push('in casa'); if (x.isMajor) r.push('campionato serio');
  if (x.movedPts !== null && x.movedPts !== undefined && Math.abs(x.movedPts) < 2) r.push('quota ferma');
  return r;
}

/** Dopo ogni scansione: se per un giorno non c'e' ancora la giocata, si fissa la migliore candidata di quel giorno. */
let lastRead = null;   // l'ultima lettura delle quote (per scegliere subito la prossima dopo un esito segnato a mano)
async function record(pool, merged, books, nowMs = Date.now()) {
  if (nowMs < T(SINCE)) return 0;
  if (merged && merged.length) lastRead = { merged, books, at: nowMs };
  await ensure(pool);
  const M = require('./migliori');
  const ids = [...new Set((merged || []).map(r => r.event_id))], firstPin = new Map();
  if (ids.length) for (const f of (await pool.query(`SELECT DISTINCT ON (event_id) event_id, pin_h, pin_d, pin_a FROM pin_history WHERE event_id = ANY($1) ORDER BY event_id, at`, [ids]).catch(() => ({ rows: [] }))).rows) firstPin.set(f.event_id, f);
  // candidate: tutte le giocate di valore (le Migliori chiedono almeno il 50%, la scalata no: quota 2-3,50 = 29-50%)
  const cands = M.pickMigliori(merged, books, nowMs, firstPin, { minProb: 0.25, maxMargin: MAX_PIN_MARGIN });
  // la scalata va in ordine: finche' la giocata precedente non ha il risultato non si sceglie la prossima (la puntata dipende da li')
  // Piu' giocate nello stesso giorno (21/11 sera): appena la precedente ha l'esito (automatico o segnato a mano) si sceglie la
  // prossima, tra le partite che iniziano da 30 minuti a 12 ore da adesso, mai una gia' usata.
  const all = (await pool.query(`SELECT id, day, event_id, selection, commence_time, prob, odd, played_odd, result FROM scalata_picks ORDER BY commence_time, id`)).rows;
  if (all.some(r => !['won', 'lost', 'skip', 'void'].includes(r.result))) { await watchMarket(pool, all, merged); return 0; }
  const C = await getScalataCassa(pool), stake = ladder(all, { ...(C || {}), nowMs }).nextStake, used = new Set(all.map(r => r.event_id));
  // 👑 13/12 sera: una al giorno (la piu' sicura di oggi): un giorno con una partita giocata o in corso non ne riceve un'altra
  const daysTaken = nowMs >= T(P2.since) ? new Set(all.filter(r => ['won', 'lost'].includes(r.result) || (r.result == null && Number(r.played_odd) > 1)).map(r => r.day || dayOf(r.commence_time))) : new Set();
  // 22/11: ogni partita in un solo metodo. 23/11: le ⭐ ora sono le stesse partite buone (vantaggio dal 5%), quindi la scalata
  // sceglie per prima e la sua partita esce dalla lista Kelly (scalEv in italia.js); qui si saltano solo quelle gia' giocate con Kelly.
  let stars = new Set(); try { stars = new Set((await pool.query(`SELECT s.event_id FROM played_bets p JOIN italia_signals s ON s.id = p.signal_id WHERE s.commence_time > NOW() - INTERVAL '1 day'`)).rows.map(r => r.event_id)); } catch (e) { /* facoltativo */ }
  // 26/12: e quelle gia' giocate dal pacchetto o come doppia chance
  for (const t of ['pacchetto', 'dc_paper']) { try { for (const r of (await pool.query(`SELECT event_id FROM ${t} WHERE played_stake > 0 AND commence_time > NOW() - INTERVAL '1 day'`)).rows) stars.add(r.event_id); } catch (e) { /* tabella non ancora creata */ } }
  const x = pickScalata(cands, stake).find(c => !used.has(c.event_id) && !stars.has(c.event_id) && !daysTaken.has(dayOf(c.commence_time)) && T(c.commence_time) >= nowMs + 30 * 60000 && T(c.commence_time) <= nowMs + 12 * 3600000);
  if (!x || await totalStop(pool)) return 0;
  const r = await pool.query(`INSERT INTO scalata_picks (day, event_id, selection, league, home, away, commence_time, prob, book, odd, edge_pct, score, reasons, quotes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (event_id, selection) DO NOTHING`,
    [dayOf(x.commence_time), x.event_id, x.selection, x.league, x.home, x.away, x.commence_time, x.prob, x.book, x.odd, x.edgePct, x.score, JSON.stringify(reasonsOf(x)), JSON.stringify(x.quotes || {})]);
  return r.rowCount;
}
/** 26/12: lo stop totale della cassa (40% sotto il massimo) ferma anche la 👑: niente scelta e niente notifica. 29/12 (Christian: «prepara»): anche i
 *  freni del giorno e della settimana. Il gradino non si perde: alla ripresa la puntata e' quella di prima. */
async function totalStop(pool) {
  try { return !!(await require('./bookcash').getBookCash(pool)).pausa; } catch (e) { return false; }
}
/** 26/12: «mai se il mercato si e' girato contro» anche per la 👑. La scelta resta (potresti averla gia' giocata), ma la scheda avvisa. */
async function watchMarket(pool, all, merged) {
  const r = all.find(x => x.result == null && x.played_odd == null), ev = r && (merged || []).find(e => e.event_id === r.event_id); if (!ev) return;
  const I = require('./italia'), pinB = (ev.bookmakers || []).find(b => b.key === 'pinnacle'), pin = pinB && I.trio(pinB.outcomes); if (!pin || !(Number(r.prob) > 0)) return;
  const mv = 100 * (require('./sharpSignals').noVigPower(pin)[r.selection] - Number(r.prob));
  await pool.query(`UPDATE scalata_picks SET warn = $2 WHERE id = $1`, [r.id, mv <= -AGAINST ? 'contro' : null]).catch(() => {});
}
/** 26/12: quanto c'e' in gioco adesso con la 👑 (giocata e non finita), per il tetto del giorno. */
async function openStake(pool) {
  await ensure(pool);
  const [q, C] = await Promise.all([pool.query(`SELECT id, day, commence_time, odd, played_odd, result FROM scalata_picks ORDER BY commence_time, id`), getScalataCassa(pool)]);
  return ladder(q.rows, { ...(C || {}), keepAll: true }).steps.filter(x => x.open && Number(x.played_odd) > 1).reduce((a, x) => a + (Number(x.stake) || 0), 0);
}
/** Puro: la quota minima della 👑 (vantaggio dal 3%), mai sopra la quota proposta. */
const minOddOf = (prob, odd) => Math.min(Math.ceil(100 * (1 + MIN_EDGE / 100) / Number(prob) - 1e-9) / 100, Number(odd));
/** Puro: 🔔 26/12 l'avviso della 👑. Una partita scelta dalla 👑 esce dalle liste ⭐ e 🎯, quindi prima non avvisava nessuno. */
function pickMessage(r0, stake, bookName) {
  const r = require('./teamIt').itTeams(r0);
  const it = v => Number(v).toFixed(2).replace('.', ','), who = r.selection === 'home' ? r.home : r.away;
  const sn = require('./alerts').shortName;   // 2/1/2027: 3 righe come le ⭐
  return { title: `👑 ${sn(who)} · ${bookName} ${it(r.odd)}`, message: `${PICK[r.selection]} · ${r.home} – ${r.away}\n${stake} € · non sotto ${it(minOddOf(r.prob, r.odd))}` };
}
/** Dopo una lettura che ha scelto la 👑: una notifica sola, con il suono come le ⭐. Mai un errore verso la lettura. */
async function notifyPick(pool, { nowMs = Date.now(), push = (m, o) => require('./alerts').push(m, o) } = {}) {
  const rows = (await pool.query(`SELECT id, day, event_id, selection, home, away, commence_time, prob, book, odd, played_odd, result FROM scalata_picks ORDER BY commence_time, id`)).rows;
  const r = rows.find(x => x.result == null && x.played_odd == null && T(x.commence_time) > nowMs); if (!r) return false;
  const C = await getScalataCassa(pool), L = ladder(rows.filter(x => x !== r), { ...(C || {}), nowMs });
  const m = pickMessage(r, L.nextStake, (require('./italia').BOOK_NAMES || {})[r.book] || r.book);
  await push({ ...m, tags: ['crown'], tag: `${r.event_id}|${r.selection}` }, { pool }); return true;
}
/**
 * 22/11 (Christian: "spesso non riesco a guardarle"): UN'ORA dopo l'inizio, la partita della scalata che non hai segnato con
 * "Ho giocato a quota" diventa da sola NON GIOCATA (non conta: stesso gradino) e si passa alla prossima. Prima il risultato
 * arrivava lo stesso e contava come giocata. Se l'avevi giocata, scrivi la quota fino a fine giornata: torna in gioco.
 */
const AUTO_SKIP_MS = 3600000;
async function autoSkip(pool, nowMs = Date.now()) {
  await ensure(pool);
  const r = await pool.query(`UPDATE scalata_picks SET result = 'skip', auto_skip = TRUE, settled_at = NOW()
    WHERE result IS NULL AND played_odd IS NULL AND commence_time < to_timestamp($1::double precision / 1000) RETURNING id`, [nowMs - AUTO_SKIP_MS]);
  if (r.rowCount && lastRead && nowMs - lastRead.at < 3 * 3600000) { try { await record(pool, lastRead.merged, lastRead.books, nowMs); } catch (e) { /* alla prossima scansione */ } }
  return r.rowCount;
}
/** 22/11: "l'ho giocata a 1,96": quota vera della giocata (serve al saldo della scalata). */
async function setPlayed(pool, id, odd, book = null) {
  const o = Number(String(odd).replace(',', '.'));
  // 18/12 (Christian: «questa l'ho giocata alla Snai»): il sito dove ha giocato davvero (conta per la cassa di quel sito); il proposto resta in signal_book
  const bk = typeof book === 'string' && book.trim() && book.trim().length <= 40 ? book.trim() : null;
  if (!(o > 1 && o < 50)) { const e = new Error('Scrivi la quota a cui hai giocato, per esempio 1,96'); e.status = 400; throw e; }
  await ensure(pool);
  // se era stata segnata da sola come non giocata, torna in gioco (il risultato lo prende dai risultati automatici o lo segni tu)
  const r = await pool.query(`UPDATE scalata_picks SET played_odd = $2, played_at = NOW(), result = CASE WHEN auto_skip THEN NULL ELSE result END,
    result_score = CASE WHEN auto_skip THEN NULL ELSE result_score END, settled_at = CASE WHEN auto_skip THEN NULL ELSE settled_at END, auto_skip = FALSE,
    signal_book = CASE WHEN $3::text IS NOT NULL AND $3::text <> book THEN COALESCE(signal_book, book) ELSE signal_book END, book = COALESCE($3::text, book) WHERE id = $1 RETURNING id`, [Number(id), o, bk]);
  if (!r.rowCount) { const e = new Error('Giocata della scalata non trovata'); e.status = 404; throw e; }
  return { played_odd: o, book: bk };
}
/** Esito segnato a mano da Christian (per non aspettare i risultati automatici): vale subito per il calcolo della scalata. */
async function setResult(pool, id, result, score = null) {
  // 'skip' (21/11): non giocata -> non conta nella scalata (stesso gradino, stessa puntata) e se ne propone un'altra
  // 'void' (12/12, Christian: Al-Saqer – Al-Zulfi rinviata): rinviata o rimborsata -> non conta, stesso gradino, la puntata torna sul sito
  if (!['won', 'lost', 'skip', 'void', 'open'].includes(result)) throw new Error('Esito non valido (vinta, persa, rinviata o non giocata)');
  // 'open' (12/12): riapre una rinviata segnata per sbaglio (sul sito la schedina e' ancora in corso)
  if (result === 'open') { const o = await pool.query(`UPDATE scalata_picks SET result = NULL, result_score = NULL, manual = FALSE, settled_at = NULL WHERE id = $1 AND result = 'void' RETURNING id`, [Number(id)]);
    if (!o.rows.length) throw new Error('Si riapre solo una giocata segnata come rinviata'); return { id: Number(id), result: null }; }
  await ensure(pool);
  // vinta o persa segnata a mano = giocata (alla quota proposta se non hai scritto la tua)
  const r = await pool.query(`UPDATE scalata_picks SET result = $2, result_score = $3, manual = TRUE, auto_skip = FALSE, settled_at = NOW(),
    played_odd = CASE WHEN $2 IN ('won', 'lost') THEN COALESCE(played_odd, odd) ELSE played_odd END WHERE id = $1 RETURNING id`, [Number(id), result, score]);
  if (!r.rowCount) throw new Error('Giocata della scalata non trovata');
  // la prossima subito, con le quote dell'ultima scansione (se non piu' vecchie di 3 ore); altrimenti alla scansione successiva
  if (lastRead && Date.now() - lastRead.at < 3 * 3600000) { try { await record(pool, lastRead.merged, lastRead.books); } catch (e) { /* alla prossima scansione */ } }
  return true;
}
/**
 * 16/12 (Al-Saqer – Al-Zulfi: rinviata a lunedi', poi giocata 0-3 e vinta): riaprire la giocata della scalata non toccava i segnali
 * della stessa partita, che restavano "rinviata" e fuori dalle statistiche. Si allineano solo se la scalata e' chiusa vinta/persa E il
 * punteggio della partita dice la stessa cosa; mai le partite giocate come ⭐ (li' un sito puo' aver rimborsato davvero).
 */
async function alignVoid(pool) {
  const M = require('./migliori');
  const rows = (await pool.query(`SELECT i.id, i.selection, g.result_score, s.selection AS scal_sel, s.result AS scal_res FROM italia_signals i
    JOIN scalata_picks s ON s.event_id = i.event_id AND s.result IN ('won', 'lost') AND s.played_odd IS NOT NULL
    JOIN goal_watch g ON g.event_id = i.event_id AND g.result_score ~ '^[0-9]+-[0-9]+$' AND (g.result_src IS DISTINCT FROM 'mano' OR g.verify IS NOT NULL)
    WHERE i.result = 'void' AND NOT EXISTS (SELECT 1 FROM played_bets p JOIN italia_signals x ON x.id = p.signal_id WHERE x.event_id = i.event_id)`)).rows;
  let n = 0;
  for (const r of rows) {
    if (M.resultOf(r.scal_sel, r.result_score) !== r.scal_res) continue;   // non combaciano: si lascia decidere a Christian
    await pool.query(`UPDATE italia_signals SET result = $2, result_score = $3, settled_at = NOW(), result_src = 'scalata', verify = NULL WHERE id = $1 AND result = 'void'`,
      [r.id, M.resultOf(r.selection, r.result_score), r.result_score]);
    n++;
  }
  return n;
}
async function settle(pool) {
  await ensure(pool);
  const M = require('./migliori');
  await autoSkip(pool);
  // 22/11: si chiudono da sole solo le giocate segnate come giocate (le altre diventano "non giocate" un'ora dopo l'inizio)
  const rows = (await pool.query(`SELECT s.id, s.selection, g.result_score FROM scalata_picks s JOIN goal_watch g ON g.event_id = s.event_id AND ${require('./samematch').nearSql('g.commence_time', 's.commence_time')} WHERE s.result IS NULL AND s.played_odd IS NOT NULL AND g.result_score ~ '^[0-9]+-[0-9]+$' AND (g.result_src IS DISTINCT FROM 'mano' OR g.verify IS NOT NULL)`)).rows;
  for (const r of rows) await pool.query(`UPDATE scalata_picks SET result = $2, result_score = $3, settled_at = NOW() WHERE id = $1`, [r.id, M.resultOf(r.selection, r.result_score), r.result_score]);
  try { await alignVoid(pool); } catch (e) { console.warn('scalata, segnali rinviati:', e.message); }
  return rows.length;
}

/** Parte pura: la scalata giocata per giocata (dal 26/11 Paroli 1-2-4) e la puntata di adesso. */
/** cassa (21/11 sera, deciso con Christian): la partenza di ogni giro = cassa della scalata / 1.250, arrotondata in giu' a 0,10
 *  (minimo 0,10). Cassa della scalata = quella dichiarata - i ritiri + il saldo della scalata. Senza cassa: partenza fissa 0,20. */
// partenza = cassa / 250 (con 250 € -> 1 €, con 500 € -> 2 €), mai sotto 1 € (minimo dei siti); tetto = 5 volte la partenza (2% della cassa)
const baseFor = c => Math.max(1, Math.floor(c / 250 + 1e-9));   // 26/11: euro interi (250 € -> 1, 500 € -> 2)
const stakeAt = (base, k) => Math.max(1, Math.round(base * PAROLI[Math.min(Math.max(1, k), PAROLI.length) - 1]));
function ladder(rows, { base = BASE, stop = STOP, cassa = null, withdrawn = 0, lastLevel = 0, keepAll = false, nowMs = null } = {}) {
  // 22/11: D'Alembert con tetto. k = numero di gradini (1..stop); stake = gradino x k
  const adaptive = Number(cassa) > 0, bankAt = p => Number(cassa) - Number(withdrawn || 0) + p;
  if (adaptive) base = baseFor(bankAt(0));
  const key = r => `${r.commence_time ? new Date(r.commence_time).toISOString() : r.day}|${String(r.id || 0).padStart(9, '0')}`;
  const list = [...rows].sort((a, b) => key(a).localeCompare(key(b))); let k = 1, lost = 0, pnl = 0, staked = 0, stops = 0, cycles = 0, maxK = 1, waiting = false;
  const steps = []; let p2 = false;
  const toP2 = () => { if (!p2) { p2 = true; k = 1; base = P2.base; } };   // 👑 13/12: dalla prima partita nuova si riparte da 2 €
  for (const r of list) {
    if (r.result === 'skip') continue;   // non giocata: non conta
    if (T(r.commence_time || r.day) >= T(P2.since)) toP2();
    if (r.result === 'void') { if (keepAll) steps.push({ ...r, step: k, stake: stakeAt(base, k), pnl: 0 }); continue; }   // rinviata/rimborsata: non conta, ma per la cassa del sito la puntata torna
    const stake = stakeAt(base, k), odd = Number(r.played_odd) > 1 ? Number(r.played_odd) : Number(r.odd), res = r.result;   // 22/11: la quota giocata davvero
    if (res !== 'won' && res !== 'lost') { steps.push({ ...r, step: k, stake, open: true }); waiting = true; continue; }
    staked += stake;
    // 26/11 Paroli: vinta -> gradino dopo (1 -> 2 -> 4, poi resta a 4 finche' vinci); persa -> si torna a 1
    if (res === 'won') { const win = stake * (odd - 1); pnl += win; steps.push({ ...r, step: k, stake, pnl: win });
      if (p2 && k >= stop) { steps[steps.length - 1].cycleEnd = 'incassata'; stops++; k = 1; }   // 👑 13/12: 3 vinte di fila -> si incassa, si riparte da 2
      else { if (k >= stop) { steps[steps.length - 1].cycleEnd = 'tetto'; stops++; } k = Math.min(stop, k + 1); } maxK = Math.max(maxK, k); }
    else { pnl -= stake; steps.push({ ...r, step: k, stake, pnl: -stake }); if (k > 1) { steps[steps.length - 1].cycleEnd = 'persa'; cycles++; } k = 1; if (adaptive && !p2) base = baseFor(bankAt(pnl)); }
  }
  if (!p2 && nowMs !== null && nowMs >= T(P2.since) && !waiting) toP2();   // la prossima scelta e' gia' con le regole nuove
  const cassaNow = adaptive ? bankAt(pnl) : null;
  return { method: 'paroli', cashout: p2, base, stop, maxStake: stakeAt(base, stop), maxLoss: stakeAt(base, stop), step: k, nextStake: stakeAt(base, k), lostInCycle: lost, pnl, staked, cycles, stops, maxStep: maxK, waiting,
    cassa: adaptive ? Number(cassa) : null, withdrawn: Number(withdrawn || 0), cassaNow,
    // ritiro del capitale: appena la cassa della scalata raddoppia, si ritira la cassa iniziale (una volta)
    // 21/11 sera: dopo il primo ritiro, ogni volta che la cassa raddoppia ancora (rispetto a dopo l'ultimo ritiro) si ritira meta' del guadagno
    withdrawAlert: !adaptive ? 0 : !Number(withdrawn) ? (cassaNow >= 2 * Number(cassa) ? Number(cassa) : 0)
      : (Number(lastLevel) > 0 && cassaNow >= 2 * Number(lastLevel) ? Math.floor((cassaNow - Number(lastLevel)) / 2) : 0),
    firstWithdraw: adaptive && !Number(withdrawn), lastLevel: Number(lastLevel) || null,
    steps: keepAll ? steps : steps.slice(-15).reverse() };   // keepAll: tutti i gradini, in ordine (per le casse dei siti)
}
async function getScalata(pool, { nowMs = Date.now() } = {}) {
  const cassaP = getScalataCassa(pool);   // 22/12: parte subito, insieme al resto (non fallisce mai: al peggio null)
  await ensure(pool);
  try { await autoSkip(pool, nowMs); } catch (e) { /* facoltativo */ }
  // 2/1/2027: le giocate segnate a mano portano il nome del sito («888sport»), che tra le chiavi di odss e' quello estero: qui e' sempre il suo
  const BN = { ...(require('./italia').BOOK_NAMES || {}), '888sport': '888sport' };
  const rows = (await pool.query(`SELECT id, day, event_id, selection, league, home, away, commence_time, prob, book, odd, edge_pct, reasons, quotes, result, result_score, manual, played_odd, played_at, auto_skip, warn FROM scalata_picks ORDER BY commence_time, id`)).rows
    .map(r => ({ ...r, prob: Number(r.prob), odd: Number(r.odd), edgePct: Number(r.edge_pct), minOdd: minOddOf(r.prob, r.odd), pick: PICK[r.selection], bookKey: r.book, book: BN[r.book] || r.book,
      quotes: Object.entries(r.quotes || {}).map(([k, q]) => ({ key: k, book: BN[k] || k, odd: Number(q), edgePct: (Number(q) * Number(r.prob) - 1) * 100 })).sort((a, b) => b.odd - a.odd) }));
  const C = await cassaP, L = ladder(rows, { ...(C || {}), nowMs }), next = rows.find(r => !['won', 'lost', 'skip', 'void'].includes(r.result));   // la giocata in corso (una alla volta)
  // ⚖️ 26/12: i pareri dei giudici anche sulla 👑 (dal segnale della stessa partita, dalla copia in memoria: nessuna lettura in piu')
  // 30/12: anche se la partita non e' un segnale, e anche dopo averla giocata (services/pareri.js)
  let pareri = {}; try { pareri = await require('./pareri').pareri(pool, [next, ...(L.steps || [])], { nowMs }); if (next && pareri[next.event_id]) next.judges = pareri[next.event_id]; } catch (e) { /* facoltativo */ }
  // 22/11: le partite segnate da sole come non giocate oggi (per scrivere la quota se invece l'avevi giocata)
  const dayR = ms => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }), today = dayR(nowMs);
  const autoSkipped = rows.filter(r => r.auto_skip && r.result === 'skip' && dayR(T(r.commence_time)) === today).map(r => ({ id: r.id, home: r.home, away: r.away, pick: r.pick, odd: r.odd, commence_time: r.commence_time }));
  // 12/12: le rinviate degli ultimi 7 giorni, per riaprirle se sul sito la schedina e' ancora in corso
  const voided = rows.filter(r => r.result === 'void' && T(r.commence_time) > nowMs - 7 * 86400000).map(r => ({ id: r.id, home: r.home, away: r.away, pick: r.pick, commence_time: r.commence_time }));
  return { since: SINCE, rules: { base: BASE, stop: STOP, minOdd: MIN_ODD, maxOdd: MAX_ODD, minEdge: MIN_EDGE }, ...L, next: next || null, pareri, autoSkipped, voided, autoSkipMin: AUTO_SKIP_MS / 60000 };
}

/** 🪜 la cassa della scalata (dichiarata da Christian) e i ritiri. */
async function getScalataCassa(pool) { try { const v = await require('./calib').loadState(pool, 'scalata_cassa'); return v && Number(v.cassa) > 0 ? { cassa: Number(v.cassa), withdrawn: Number(v.withdrawn || 0), lastLevel: Number(v.lastLevel || 0) } : null; } catch (e) { return null; } }
/** Ritiro fatto (21/11): somma il ritirato e fissa il livello da cui misurare il prossimo raddoppio. */
async function withdrawScalata(pool, amount) {
  const a = Number(amount); if (!(a > 0)) throw new Error('Importo del ritiro non valido');
  const cur = await getScalataCassa(pool); if (!cur) throw new Error('Prima scrivi la cassa della scalata');
  const rows = (await pool.query(`SELECT id, day, commence_time, odd, played_odd, result FROM scalata_picks ORDER BY commence_time, id`)).rows;
  const now = ladder(rows, cur).cassaNow, withdrawn = cur.withdrawn + a, lastLevel = now - a;
  await require('./calib').saveState(pool, 'scalata_cassa', { cassa: cur.cassa, withdrawn, lastLevel, at: new Date().toISOString() });
  return { cassa: cur.cassa, withdrawn, lastLevel };
}
async function setScalataCassa(pool, { cassa, withdrawn } = {}) {
  const C = require('./calib'); await C.ensureCalib(pool); const cur = (await getScalataCassa(pool)) || { cassa: 0, withdrawn: 0 };
  const next = { cassa: cassa === undefined || cassa === null ? cur.cassa : Number(cassa), withdrawn: withdrawn === undefined || withdrawn === null ? cur.withdrawn : Number(withdrawn) };
  if (!(next.cassa >= 10 && next.cassa <= 1e6) || !(next.withdrawn >= 0)) throw new Error('Cassa non valida (da 10 a 1.000.000 euro)');
  await C.saveState(pool, 'scalata_cassa', { ...next, lastLevel: cur.lastLevel || 0, at: new Date().toISOString() }); return next;
}
/** 📈 la cassa per Kelly, dichiarata da Christian (null = usa il saldo del budget). */
async function getKellyCassa(pool) { try { const v = await require('./calib').loadState(pool, 'kelly_cassa'); return v && Number(v.value) > 0 ? Number(v.value) : null; } catch (e) { return null; } }
/** 21/11 sera: la cassa Kelly si aggiorna da sola = quella scritta + il saldo delle giocate vere (Svago escluso) segnate dopo. */
function kellyNowOf(declared, at, items) {
  const t0 = Date.parse(at || 0) || 0; let pnl = 0, n = 0;
  for (const x of items || []) { if (x.list === 'svago' || !(x.result === 'won' || x.result === 'lost' || x.result === 'void')) continue; if (Date.parse(x.at) < t0) continue; pnl += Number(x.pnlEur) || 0; n++; }
  return { value: declared, now: declared + pnl, pnl, n };
}
async function getKelly(pool) {
  try { const [v, P] = await Promise.all([require('./calib').loadState(pool, 'kelly_cassa'), require('./played').getPlayed(pool).catch(() => null)]); if (!(v && Number(v.value) > 0)) return null;
    return { ...kellyNowOf(Number(v.value), v.at, P && P.items), at: v.at }; } catch (e) { return null; }
}
async function setKellyCassa(pool, value) {
  const v = Number(value); if (!(v >= 10 && v <= 1e6)) throw new Error('Cassa non valida (da 10 a 1.000.000 euro)');
  await require('./calib').ensureCalib(pool); await require('./calib').saveState(pool, 'kelly_cassa', { value: v, at: new Date().toISOString() }); return v;
}

module.exports = { openStake, totalStop, watchMarket, minOddOf, MAX_PIN_MARGIN, pickMessage, notifyPick, alignVoid, autoSkip, setPlayed, kellyNowOf, getKelly, withdrawScalata, baseFor, getScalataCassa, setScalataCassa, BOOK_MIN, minOf, ladderScore, pickScalata, reasonsOf, record, settle, setResult, ladder, getScalata, getKellyCassa, setKellyCassa, BASE, STEP, STOP, SINCE, stakeAt, PAROLI };
