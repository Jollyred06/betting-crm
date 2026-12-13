'use strict';
/**
 * 🔭 OSSERVATORIO (30/11/2026, Christian: "una banca dati per osservare e imparare").
 * Parte 1: il DIARIO. A fine partita ogni ⭐ / 🅱️ / svago / scalata (giocata o no) riceve un verdetto, guardando il
 * risultato E il valore alla chiusura (la quota presa contro il prezzo giusto di Pinnacle all'ultimo minuto):
 *   ✅ vinta meritata (valore >= 0)      🍀 vinta con fortuna (valore < 0)
 *   🎲 persa per sfortuna (valore >= 0)  ⚠️ persa da evitare (valore < 0), con il perché
 * Solo lettura: non cambia regole ne' puntate. Le lezioni automatiche (parte 2) arriveranno quando il diario e' pieno.
 */
const REAL_SINCE = '2026-11-22T09:30:00Z';   // 5/12: il primo weekend (21-22/11 mattina) erano prove: su 888 c'e' solo la scalata
const n2 = x => (Math.round(Number(x) * 10) / 10).toFixed(1).replace('.', ',').replace(/^(\d)/, '+$1');

/** Puro: il verdetto di una partita chiusa. r: { result, clv, edge, isFav, isDraw, pDraw, marketDir } */
function verdictOf(r) {
  if (r.result !== 'won' && r.result !== 'lost') return null;
  const won = r.result === 'won', clv = r.clv == null || !Number.isFinite(Number(r.clv)) ? null : Number(r.clv);
  const why = [];
  if (clv !== null && clv < 0) why.push(`il mercato si è girato contro (valore alla chiusura ${n2(clv)}%)`);
  if (r.isDraw) why.push('era un pareggio');
  else if (r.isFav === false) why.push('non era la favorita');
  // 13/12 (backup): le ⭐ sopra il 12% non sono quote sbagliate (valore alla chiusura +13,6% su 17, vinte 9 su 8,9 attese): non e' piu' un motivo
  // 2/12 (backup): il rischio pareggio alto (Pinnacle 30%+) non fa perdere le favorite (+37%, stabile nei due periodi): non e' piu' un motivo
  if (r.marketDir === 'contro') why.push('Pinnacle era già contro prima');
  // 13/12 sera (Christian, Jong PSV – De Graafschap: "non dice il motivo"): il perche' manca la chiusura e gli altri motivi che si conoscono.
  // La chiusura e' l'ultima lettura di Pinnacle DOPO il segnale e prima del via: una ⭐ trovata all'ultima lettura prima della partita non ce l'ha.
  if (clv === null) {
    const lead = Number(r.leadMin), late = Number.isFinite(lead) && lead >= 0 && lead < 125;
    const miss = late ? `manca la quota di chiusura: trovata ${Math.round(lead)} minuti prima del via, all'ultima lettura prima della partita (dopo non ce ne sono state)` : 'manca la quota di chiusura (nessuna lettura di Pinnacle dopo il segnale)';
    return { code: won ? 'won' : 'lost', emoji: won ? '✅' : '❔', label: won ? 'vinta' : 'persa (manca la chiusura)', why: [miss, ...why].join(' · ') + ': si giudica solo dal risultato' };
  }
  if (won && clv >= 0) return { code: 'meritata', emoji: '✅', label: 'vinta meritata', why: `scelta giusta: valore alla chiusura ${n2(clv)}%` };
  if (won) return { code: 'fortuna', emoji: '🍀', label: 'vinta con fortuna', why: why.join(' · ') };
  if (clv >= 0) return { code: 'sfortuna', emoji: '🎲', label: 'persa per sfortuna', why: `scelta giusta: valore alla chiusura ${n2(clv)}%${why.length ? ' · ' + why.join(' · ') : ''}` };
  return { code: 'evitare', emoji: '⚠️', label: 'persa da evitare', why: why.join(' · ') };
}

// il database restituisce le date come oggetti Date: confrontate come testo ("Sun Nov 29…") sembravano tutte dopo il 21/11
const isoOf = v => { const t = v instanceof Date ? v.getTime() : Date.parse(String(v || '')); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };
const pDrawOf = r => { const h = Number(r.pin_h), d = Number(r.pin_d), a = Number(r.pin_a); if (!(h > 1 && d > 1 && a > 1)) return null; const s = 1 / h + 1 / d + 1 / a; return 1 / d / s; };

/** Puro: dal materiale grezzo al diario e ai conteggi. */
function buildDiary({ played = [], scalata = [], unplayed = [], all = [] }) {
  const entries = [];
  const add = (kind, r, extra) => { const v = verdictOf(r); if (v) entries.push({ kind, ...extra, ...v, result: r.result, clv: r.clv == null ? null : Number(r.clv) }); };
  for (const r of played) add('giocata', { ...r, pDraw: pDrawOf(r), isDraw: r.selection === 'draw' },
    { at: r.commence_time, home: r.home, away: r.away, selection: r.selection, odd: Number(r.odd), stake: Number(r.stake), book: r.book, tag: r.tag, sid: r.sid == null ? null : Number(r.sid),
      pnl: r.result === 'won' ? Number(r.stake) * (Number(r.odd) - 1) : r.result === 'lost' ? -Number(r.stake) : null, real: isoOf(r.created_at) >= REAL_SINCE });
  for (const r of scalata) add('scalata', { ...r, isFav: true, isDraw: false },
    { at: r.commence_time, home: r.home, away: r.away, selection: r.selection, odd: Number(r.played_odd || r.odd), book: r.book, tag: '🪜', real: true, scalId: r.scal_id == null ? null : Number(r.scal_id) });
  for (const r of unplayed) add('non giocata', { ...r, isDraw: r.selection === 'draw' },
    { at: r.commence_time, home: r.home, away: r.away, selection: r.selection, odd: Number(r.odd), book: r.book, tag: r.tag, sid: r.sid == null ? null : Number(r.sid) });
  entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const count = xs => { const c = { meritata: 0, fortuna: 0, sfortuna: 0, evitare: 0, won: 0, lost: 0 }; for (const e of xs) c[e.code]++; return c; };
  const mine = entries.filter(e => e.kind !== 'non giocata' && e.real), skipped = entries.filter(e => e.kind === 'non giocata');
  // 30/11 (Christian): anche TUTTI i segnali del CRM (banca dati IA), contati a parte: servono alle lezioni, non toccano i tuoi numeri
  const allE = [];
  for (const r of all) { const v = verdictOf({ ...r, isDraw: r.selection === 'draw' }); if (v) allE.push({ kind: 'segnale', at: r.commence_time, home: r.home, away: r.away, selection: r.selection, odd: Number(r.odd), tag: r.tag, sid: r.sid == null ? null : Number(r.sid), ...v }); }
  allE.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const allSince = all.reduce((m, r) => { const t = isoOf(r.commence_time); return t && (!m || t < m) ? t : m; }, '');
  return { mine: count(mine), skipped: count(skipped), since: REAL_SINCE, entries: entries.slice(0, 60), all: count(allE), allN: allE.length, allSince, allEntries: allE.slice(0, 25) };
}

const leadOf = r => { const a = Date.parse(isoOf(r.first_at)), b = Date.parse(isoOf(r.commence_time)); return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / 60000 : null; };
async function getOsservatorio(pool) {
  const CLOSE = `(SELECT s2.closing_fair_prob FROM italia_signals s2 WHERE s2.event_id = X.event_id AND s2.selection = X.selection AND s2.closing_fair_prob IS NOT NULL ORDER BY s2.created_at DESC LIMIT 1)`;
  // 13/12 sera (Christian: "mettimi i link per controllare le partite e inserisco io se ha vinto o perso"): l'id per correggere
  const FIRST = `(SELECT MIN(s3.created_at) FROM italia_signals s3 WHERE s3.event_id = X.event_id AND s3.selection = X.selection)`;
  const played = (await pool.query(`SELECT p.odd, p.stake, p.book, p.created_at, s.id AS sid, ${FIRST.replace(/X\./g, 's.')} AS first_at, s.event_id, s.selection, s.home, s.away, s.commence_time, s.edge_pct AS edge, s.pin_h, s.pin_d, s.pin_a, s.result,
      ${CLOSE.replace(/X\./g, 's.')} AS cf, a.is_fav, a.market_dir, a.canon, a.plan_b, a.svago
    FROM played_bets p JOIN italia_signals s ON s.id = p.signal_id LEFT JOIN ai_db a ON a.event_id = s.event_id AND a.selection = s.selection
    WHERE s.result IN ('won', 'lost') AND p.created_at >= NOW() - INTERVAL '60 days'`)).rows
    .map(r => ({ ...r, clv: r.cf ? (Number(r.odd) * Number(r.cf) - 1) * 100 : null, isFav: r.is_fav == null ? null : !!r.is_fav, marketDir: r.market_dir, leadMin: leadOf(r),
      tag: r.svago ? '🎈' : r.plan_b ? '🅱️' : r.canon ? '⭐' : '' }));
  let scalata = [];
  try {
    scalata = (await pool.query(`SELECT sp.id AS scal_id, sp.event_id, sp.selection, sp.home, sp.away, sp.commence_time, sp.book, sp.odd, sp.played_odd, sp.edge_pct AS edge, sp.result,
        ${CLOSE.replace(/X\./g, 'sp.')} AS cf, ${FIRST.replace(/X\./g, 'sp.')} AS first_at FROM scalata_picks sp WHERE sp.played_odd IS NOT NULL AND sp.result IN ('won', 'lost')`)).rows
      .map(r => ({ ...r, clv: r.cf ? (Number(r.played_odd) * Number(r.cf) - 1) * 100 : null, leadMin: leadOf(r) }));
  } catch (e) { /* facoltativo */ }
  let unplayed = [];
  try {
    unplayed = (await pool.query(`SELECT a.signal_id AS sid, ${FIRST.replace(/X\./g, 'a.')} AS first_at, a.event_id, a.selection, a.home, a.away, a.commence_time, a.book, a.odd, a.edge_pct AS edge, a.is_fav, a.market_dir, a.canon, a.plan_b, a.svago, a.result,
        ${CLOSE.replace(/X\./g, 'a.')} AS cf FROM ai_db a
      WHERE a.source = 'live' AND a.best AND a.result IN ('won', 'lost')
        AND NOT EXISTS (SELECT 1 FROM played_bets p JOIN italia_signals s ON s.id = p.signal_id WHERE s.event_id = a.event_id AND s.selection = a.selection)`)).rows
      .map(r => ({ ...r, clv: r.cf ? (Number(r.odd) * Number(r.cf) - 1) * 100 : null, isFav: !!r.is_fav, marketDir: r.market_dir, leadMin: leadOf(r),
        tag: r.svago ? '🎈' : r.plan_b ? '🅱️' : r.canon ? '⭐' : '' }));
  } catch (e) { /* facoltativo */ }
  let all = [];
  try {
    all = (await pool.query(`SELECT a.signal_id AS sid, a.event_id, a.selection, a.home, a.away, a.commence_time, a.odd, a.edge_pct AS edge, a.is_fav, a.market_dir, a.canon, a.plan_b, a.svago, a.result,
        ${CLOSE.replace(/X\./g, 'a.')} AS cf FROM ai_db a WHERE a.result IN ('won', 'lost')`)).rows
      .map(r => ({ ...r, clv: r.cf ? (Number(r.odd) * Number(r.cf) - 1) * 100 : null, isFav: !!r.is_fav, marketDir: r.market_dir,
        tag: r.svago ? '🎈' : r.plan_b ? '🅱️' : r.canon ? '⭐' : r.selection === 'draw' ? 'X' : !r.is_fav ? 'non fav.' : '' }));
  } catch (e) { /* facoltativo */ }
  return { ...buildDiary({ played, scalata, unplayed, all }), updatedAt: new Date().toISOString() };
}

module.exports = { verdictOf, buildDiary, getOsservatorio, REAL_SINCE, isoOf };
