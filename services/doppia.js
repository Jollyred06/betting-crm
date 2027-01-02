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
// 13/12 sera (Christian: "le doppie chance non stanno uscendo, scendiamo a 1,40?" -> "si"): quota da 1,40, ma mai sotto il pareggio:
// la quota deve valere almeno 1 / probabilita' (a 1,40 serve il 71%, a 1,45 il 69%, da 1,50 i 2 su 3 di prima). In 6 giorni ne erano uscite 2.
// 15/12 (Christian: "abbassiamo le doppie chance a 1,30?" -> "prepara"): da 1,30, sempre mai sotto 1 / probabilita' (a 1,30 serve il 77%)
// 16/12 (Christian: "non escono neanche le doppie chance" -> "si prepara"): si accetta fino al 3% sotto la quota giusta (svago:
// in media 3 centesimi per euro giocato), ma UNA al giorno, la piu' probabile: circa 1 € al mese di costo
const RULE = { minProb: 2 / 3, minOdd: 1.3, extraMargin: 0.02, tolerance: 0.03, perDay: 1, stake: 1, leadMin: 15 };
/** Puro: la quota minima da giocare sul sito (dal 16/12 fino al 3% sotto la quota giusta). */
const minOddOf = prob => Math.max(RULE.minOdd, Math.ceil(100 * (1 - RULE.tolerance) / Number(prob) - 1e-9) / 100);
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
        if (!est || est < minOddOf(prob)) continue;   // 16/12: da 1,30 e fino al 3% sotto 1 / probabilita'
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
  // 9/12 (Christian: "posso anche mettere il risultato senza aspettare"): esito scritto a mano quando il risultato non arriva da solo
  await pool.query(`ALTER TABLE dc_paper ADD COLUMN IF NOT EXISTS manual_result TEXT`).catch(() => {});
  ensured = true;
  try { await fixLask(pool); } catch (e) { /* facoltativo */ }
}

/**
 * 9/12 (Christian, schedina Eurobet: LASK Linz - Fenerbahce 1X a 1,60, ore 21:00, Champions League): il CRM l'aveva legata alla
 * partita delle Under 19 (Youth League, 13:30) che il sito delle quote chiama anch'essa "Champions League". Una volta sola: la
 * giocata passa alla partita dei grandi delle 21 (se il CRM l'ha letta), cosi' il risultato giusto la chiude.
 */
async function fixLask(pool) {
  const YOUTH = 'b3f48ef2f7ba2488';
  const d = (await pool.query(`SELECT id, home, away, dc FROM dc_paper WHERE event_id = $1 AND played_odd IS NOT NULL`, [YOUTH])).rows[0];
  if (!d) return;
  const w = (await pool.query(`SELECT event_id, commence_time FROM goal_watch WHERE event_id <> $1 AND lower(home) = lower($2) AND lower(away) = lower($3)
    AND commence_time BETWEEN '2026-12-09T18:30:00Z' AND '2026-12-09T21:30:00Z' ORDER BY commence_time LIMIT 1`, [YOUTH, d.home, d.away])).rows[0];
  if (w) {
    await pool.query(`DELETE FROM dc_paper WHERE event_id = $1 AND dc = $2 AND played_odd IS NULL`, [w.event_id, d.dc]);
    await pool.query(`UPDATE dc_paper SET event_id = $2, commence_time = $3, updated_at = NOW() WHERE id = $1`, [d.id, w.event_id, w.commence_time]);
  } else {
    // la partita dei grandi non e' tra quelle lette: almeno l'ora giusta e niente risultato delle Under 19
    await pool.query(`UPDATE dc_paper SET event_id = $2, commence_time = '2026-12-09T20:00:00Z', updated_at = NOW() WHERE id = $1`, [d.id, 'manuale:lask-fenerbahce-2026-12-09']);
  }
}

/** Puro: le partite con le stesse squadre due volte nella stessa lettura (es. grandi e Under 19 chiamate uguali): ambigue, si saltano. */
function ambiguous(merged) {
  const key = ev => String(ev.home_team || '').toLowerCase().trim() + '|' + String(ev.away_team || '').toLowerCase().trim();
  const n = {}; for (const ev of merged || []) n[key(ev)] = (n[key(ev)] || 0) + 1;
  return new Set(Object.keys(n).filter(k => n[k] > 1));
}

/** A ogni lettura: registra (o aggiorna) le candidate. Niente crediti in piu': usa la lettura gia' fatta. */
async function record(pool, merged, nowMs = Date.now(), all = merged) {
  // 9/12: niente doppie su partite ambigue (stesse squadre due volte: grandi e giovanili con lo stesso nome)
  const amb = ambiguous(all), k = ev => String(ev.home_team || '').toLowerCase().trim() + '|' + String(ev.away_team || '').toLowerCase().trim();
  const list = candidates((merged || []).filter(ev => !amb.has(k(ev))), nowMs);
  // 26/12: l'ora di questa lettura: le proposte che non passano piu' la regola non si mostrano (forItalia)
  try { await require('./calib').saveState(pool, 'dc_last', { at: nowMs }); } catch (e) { /* facoltativo */ }
  if (!list.length) return { doppie: 0 };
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

/** Per Oggi: le proposte di oggi (max RULE.perDay, dal 16/12 una, dalla piu' probabile, una per partita), le giocate e il conto. */
/** Le righe della doppia chance (22/12: /italia le chiede subito, insieme alle altre letture, invece che in fila dopo le schede). */
async function readRows(pool) {
  await ensure(pool);
  return (await pool.query(`SELECT d.*, ${require('./samematch').scoreSql('d')} AS score FROM dc_paper d
    WHERE d.commence_time > NOW() - INTERVAL '40 days' ORDER BY d.commence_time DESC`).catch(() => pool.query(`SELECT d.*, NULL AS score FROM dc_paper d ORDER BY d.commence_time DESC LIMIT 300`))).rows;
}
async function forItalia(pool, { nowMs = Date.now(), svagoStopped = false, svagoPnlMonth = 0, perDay = RULE.perDay, exclude = null, pre = null } = {}) {   // 17/12: nei feriali 2 (pacchetto), mai le partite del pacchetto
  const [raw, last] = await Promise.all([pre ? pre.then(x => x || readRows(pool)) : readRows(pool), require('./calib').loadState(pool, 'dc_last').catch(() => null)]);
  const rows = raw
    .map(r => ({ ...r, est: Number(r.est), prob: Number(r.prob), edge: Number(r.edge), played_odd: r.played_odd == null ? null : Number(r.played_odd), played_stake: r.played_stake == null ? null : Number(r.played_stake), result: r.manual_result === 'void' ? 'void' : resultOf(r.dc, r.score) || (r.manual_result === 'won' || r.manual_result === 'lost' ? r.manual_result : null) }));
  const month = new Date(nowMs).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }).slice(0, 7);
  const played = rows.filter(r => r.played_stake > 0), done = played.filter(r => r.result && r.result !== 'void');
  const pnl = L => L.reduce((a, r) => a + (r.result === 'won' ? (r.played_odd - 1) * r.played_stake : r.result === 'void' ? 0 : -r.played_stake), 0);
  const pnlMonth = pnl(done.filter(r => new Date(r.played_at || r.commence_time).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }).slice(0, 7) === month));
  const stopped = svagoStopped || svagoPnlMonth + pnlMonth <= -20;
  // 17/12: il numero del giorno conta anche quelle gia' giocate oggi (prima, giocata una, ne compariva subito un'altra)
  const dayOf = t => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }), todayD = dayOf(nowMs);
  const left = Math.max(0, perDay - played.filter(r => r.played_at && dayOf(r.played_at) === todayD).length);
  const seen = new Set(), today = [];
  const conferma = x => !(last && Number(last.at) > 0) || !x.updated_at || T(x.updated_at) >= Number(last.at) - 5 * 60000;   // vista anche nell'ultima lettura
  for (const r of (left ? rows : []).filter(x => T(x.commence_time) > nowMs && conferma(x) && !x.played_stake && !x.skipped).sort((a, b) => b.prob - a.prob)) {
    if (seen.has(r.event_id) || (exclude && exclude.has(r.event_id))) continue; seen.add(r.event_id); today.push({ ...r, bookName: NAMES[r.book] || r.book });
    if (today.length >= left) break;
  }
  const paper = rows.filter(r => r.result && r.result !== 'void' && T(r.commence_time) < nowMs);
  return { list: stopped ? [] : today, stopped, mine: played.filter(r => !r.result || T(r.commence_time) > nowMs - 86400000).map(r => ({ ...r, bookName: NAMES[r.book] || r.book })),
    perDay, stats: { played: played.length, settled: done.length, won: done.filter(r => r.result === 'won').length, pnl: pnl(done), pnlMonth,
      paper: { n: paper.length, won: paper.filter(r => r.result === 'won').length, expected: paper.reduce((a, r) => a + r.prob, 0) } }, rule: RULE };
}

async function markPlayed(pool, id, odd) {
  await ensure(pool);
  const o = Number(String(odd || '').replace(',', '.'));
  if (!(o >= 1.01 && o < 20)) return { error: 'Scrivi la quota trovata sul sito' };
  let mn = RULE.minOdd; try { const r = (await pool.query('SELECT prob FROM dc_paper WHERE id = $1', [Number(id)])).rows[0]; if (r && Number(r.prob) > 0) mn = minOddOf(r.prob); } catch (e) { /* facoltativo */ }
  if (o < mn - 1e-9) return { error: `Sotto ${mn.toFixed(2).replace('.', ',')}: non giocarla (segna "Non c'era")` };
  const q = await pool.query('UPDATE dc_paper SET played_odd = $2, played_stake = $3, played_at = NOW(), skipped = FALSE WHERE id = $1', [Number(id), o, RULE.stake]);
  return { ok: q.rowCount === 1 };
}
async function markSkipped(pool, id) {
  await ensure(pool);
  const q = await pool.query('UPDATE dc_paper SET skipped = TRUE WHERE id = $1 AND played_stake IS NULL', [Number(id)]);
  return { ok: q.rowCount === 1 };
}

/** 9/12: esito scritto a mano (solo giocate gia' iniziate da almeno 90 minuti e senza risultato). */
async function markResult(pool, id, result) {
  await ensure(pool);
  if (result !== 'won' && result !== 'lost' && result !== 'void') return { error: 'Esito non valido' };   // void 12/12: rinviata o rimborsata
  const q = await pool.query(`UPDATE dc_paper SET manual_result = $2, updated_at = NOW() WHERE id = $1 AND played_stake IS NOT NULL AND ($2 = 'void' OR commence_time < NOW() - INTERVAL '90 minutes')`, [Number(id), result]);
  return q.rowCount === 1 ? { ok: true } : { error: 'Non ancora finita o non giocata' };
}

module.exports = { NAMES, readRows, minOddOf, markResult, ambiguous, RULE, DC, fairOf, estDc, candidates, resultOf, record, forItalia, markPlayed, markSkipped };
