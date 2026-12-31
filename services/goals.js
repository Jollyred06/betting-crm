/**
 * ⚽ GOL (1° novembre 2026). Regole fissate oggi alle 16:30 (ora italiana), PRIMA di vedere le partite successive.
 *
 * Il "filo" trovato su 393 partite chiuse (backup del 1° novembre): la probabilita' di pareggio di Pinnacle dice quanti gol ci saranno.
 *   gol attesi ≈ 6,21 − 12,52 × probabilita' del pareggio   (trovata su meta' partite, regge sull'altra meta')
 *
 * Due prove sulla carta, NON si giocano:
 *  💥 VALANGA: pareggio sotto il 22% e mercato sottile (margine Pinnacle dall'8%), niente coppe. All'indietro: 33 partite,
 *     4,06 gol di media, Over 2,5 al 79%, Over 3,5 al 61%. Nei mercati liquidi la stessa X alta non porta gol (2,44).
 *  ⭐ GOL: Over/Under 2,5 di un sito italiano sopra il prezzo giusto della Over/Under di Pinnacle (vantaggio 4–15%, entro 3 ore).
 *
 * Parte 1, gia' attiva e gratis: ogni scansione salva il prezzo 1X2 di Pinnacle di TUTTE le partite viste (goal_watch);
 * il risultato arriva da Highlightly (stesse pagine gia' lette) o dai segnali. Cosi' Valanga e formula si misurano da subito.
 * Parte 2, spenta (OU_ENABLED): le quote Over/Under dei siti, una richiesta odss in piu' a scansione. Si accende dal 12 novembre.
 */
const FORMULA = { a: 6.21, b: 12.52 };
const RULES = { since: '2026-11-01T15:30:00Z' };
const VALANGA = { maxDrawProb: 0.22, minMarginPct: 8, lines: [1.5, 2.5, 3.5] };
const GSTAR = { line: 2.5, minEdge: 4, maxEdge: 15, maxLeadHours: 3, minOdd: 1.3 };
// i numeri trovati all'indietro, per confronto con quelli che arrivano da oggi
const REFERENCE = { valanga: { n: 33, goals: 4.06, over: { 1.5: 91, 2.5: 79, 3.5: 61 } }, all: { n: 393, goals: 2.79, over: { 1.5: 74, 2.5: 50, 3.5: 31 } } };

// ------------------------------------------------------------------------------------------- parte pura (testata)
function fair1x2(h, d, a) {
  const o = [h, d, a].map(Number);
  if (!o.every(v => v > 1)) return null;
  const inv = o.map(v => 1 / v), s = inv.reduce((x, y) => x + y, 0);
  return { home: inv[0] / s, draw: inv[1] / s, away: inv[2] / s, marginPct: (s - 1) * 100 };
}
const expGoals = pDraw => Math.max(0.5, FORMULA.a - FORMULA.b * pDraw);
function isValanga(league, f) {
  return !!f && f.draw < VALANGA.maxDrawProb && f.marginPct >= VALANGA.minMarginPct && !require('./italia').isCup(league);
}
/** Prezzo giusto di due esiti (Over/Under) senza margine, metodo power come per l'1X2. */
function noVig2(o1, o2) {
  const a = Number(o1), b = Number(o2);
  if (!(a > 1 && b > 1)) return null;
  let lo = 0.5, hi = 3;
  for (let i = 0; i < 60; i++) { const k = (lo + hi) / 2, s = (1 / a) ** k + (1 / b) ** k; if (s > 1) lo = k; else hi = k; }
  const k = (lo + hi) / 2;
  return [(1 / a) ** k, (1 / b) ** k];
}
const goalsOf = sc => { const m = /^(\d+)\s*-\s*(\d+)$/.exec(String(sc || '')); return m ? Number(m[1]) + Number(m[2]) : null; };
const sideWon = (side, line, goals) => (goals === null ? null : side === 'over' ? goals > line : goals < line);

/**
 * Righe Over/Under del feed, in forma unica. Il formato preciso di odss si conferma con la prova (ou-check) il 12 novembre:
 * qui si accettano i nomi piu' comuni per il mercato, la linea e i due esiti.
 */
function lineOf(r) {
  for (const k of ['line', 'handicap', 'points', 'total', 'value', 'param']) if (r[k] !== undefined && r[k] !== null && !isNaN(Number(r[k]))) return Number(r[k]);
  const m = /(\d+)[._,](\d)/.exec(String(r.market || '')); return m ? Number(`${m[1]}.${m[2]}`) : null;
}
function ouPair(outcomes) {
  if (!outcomes) return null;
  const get = re => { for (const [k, v] of Object.entries(outcomes)) if (re.test(k)) return Number(v); return null; };
  const over = get(/^(over|o|over_?\d.*)$/i), under = get(/^(under|u|under_?\d.*)$/i);
  return over > 1 && under > 1 ? { over, under } : null;
}
function parseTotals(records) {
  const out = new Map();
  for (const r of records || []) {
    if (!r || !/over|under|total|goal|ou/i.test(String(r.market || ''))) continue;
    if ((r.scope || 'match') !== 'match' || (r.period || 'full_time') !== 'full_time' || (r.state || 'prematch') !== 'prematch') continue;
    const line = lineOf(r);
    if (!(line > 0)) continue;
    const ev = out.get(r.event_id) || { event_id: r.event_id, league: r.league, home: r.home_team, away: r.away_team, commence_time: r.commence_time, lines: {} };
    for (const b of r.bookmakers || []) {
      const p = ouPair(b.outcomes);
      if (!p) continue;
      (ev.lines[line] = ev.lines[line] || {})[b.key] = p;
    }
    out.set(r.event_id, ev);
  }
  return out;
}

/** Candidati sulla carta da una lettura Over/Under. pin1x2 = Map event_id -> {league, fair} dall'1X2 della stessa scansione. */
function findGoalSignals(totals, books, pin1x2, nowMs = Date.now()) {
  const out = [];
  for (const ev of totals.values()) {
    const lead = (Date.parse(ev.commence_time) - nowMs) / 3600000;
    if (!(lead > 0)) continue;
    // ⭐ GOL: valore contro la Over/Under di Pinnacle
    const L = ev.lines[GSTAR.line] || {}, pin = L.pinnacle, fair = pin && noVig2(pin.over, pin.under);
    if (fair && lead <= GSTAR.maxLeadHours) {
      for (const side of ['over', 'under']) {
        const p = side === 'over' ? fair[0] : fair[1];
        let best = null;
        for (const b of books) { const q = L[b] && L[b][side]; if (q >= GSTAR.minOdd && (!best || q > best.odd)) best = { book: b, odd: q }; }
        if (!best) continue;
        const edge = (best.odd * p - 1) * 100;
        if (edge >= GSTAR.minEdge && edge <= GSTAR.maxEdge) out.push({ strategy: 'G', ev, line: GSTAR.line, side, ...best, fair_prob: p, edge_pct: edge, pin });
      }
    }
    // 💥 VALANGA: tutte le partite che rispettano la regola, Over alla miglior quota italiana (si misura anche senza vantaggio)
    const x = pin1x2.get(ev.event_id);
    if (x && isValanga(x.league || ev.league, x.fair)) {
      for (const line of VALANGA.lines) {
        const LL = ev.lines[line] || {}, pp = LL.pinnacle, ff = pp && noVig2(pp.over, pp.under);
        let best = null;
        for (const b of books) { const q = LL[b] && LL[b].over; if (q > 1 && (!best || q > best.odd)) best = { book: b, odd: q }; }
        if (best) out.push({ strategy: 'V', ev, line, side: 'over', ...best, fair_prob: ff ? ff[0] : null, edge_pct: ff ? (best.odd * ff[0] - 1) * 100 : null, pin: pp || null });
      }
    }
  }
  return out;
}

/** Il miglior prezzo dei siti italiani contro Pinnacle senza margine, per ogni partita/linea/lato (anche con vantaggio negativo). Solo linee 1,5 / 2,5 / 3,5. */
const EDGE_LINES = [1.5, 2.5, 3.5];
function ouEdges(totals, books, nowMs = Date.now()) {
  const out = [];
  for (const ev of totals.values()) {
    if (!(Date.parse(ev.commence_time) > nowMs)) continue;
    for (const line of EDGE_LINES) {
      const L = ev.lines[line] || {}, pin = L.pinnacle, fair = pin && noVig2(pin.over, pin.under);
      if (!fair) continue;
      for (const side of ['over', 'under']) {
        const p = side === 'over' ? fair[0] : fair[1];
        let best = null;
        for (const b of books) { const q = L[b] && L[b][side]; if (q > 1 && (!best || q > best.odd)) best = { book: b, odd: q }; }
        if (best) out.push({ ev, line, side, ...best, fair_prob: p, edge_pct: (best.odd * p - 1) * 100, pin });
      }
    }
  }
  return out;
}
async function saveEdges(pool, rows) {
  let n = 0;
  for (const x of rows) {
    await pool.query(`INSERT INTO goal_edges (event_id, line, side, league, home, away, commence_time, book, odd, fair_prob, edge_pct, pin_over, pin_under)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      ON CONFLICT (event_id, line, side) DO UPDATE SET n_reads = goal_edges.n_reads + 1, last_seen = NOW(),
        book = CASE WHEN EXCLUDED.edge_pct > goal_edges.edge_pct THEN EXCLUDED.book ELSE goal_edges.book END,
        odd = CASE WHEN EXCLUDED.edge_pct > goal_edges.edge_pct THEN EXCLUDED.odd ELSE goal_edges.odd END,
        fair_prob = CASE WHEN EXCLUDED.edge_pct > goal_edges.edge_pct THEN EXCLUDED.fair_prob ELSE goal_edges.fair_prob END,
        pin_over = CASE WHEN EXCLUDED.edge_pct > goal_edges.edge_pct THEN EXCLUDED.pin_over ELSE goal_edges.pin_over END,
        pin_under = CASE WHEN EXCLUDED.edge_pct > goal_edges.edge_pct THEN EXCLUDED.pin_under ELSE goal_edges.pin_under END,
        edge_pct = GREATEST(EXCLUDED.edge_pct, goal_edges.edge_pct)`,
      [x.ev.event_id, x.line, x.side, x.ev.league, x.ev.home, x.ev.away, x.ev.commence_time, x.book, x.odd, x.fair_prob, x.edge_pct, x.pin && x.pin.over, x.pin && x.pin.under]);
    n++;
  }
  return n;
}

/** Riepilogo di righe con gol: quante, media, % Over sulle linee. */
function overStats(goalsList) {
  const g = goalsList.filter(v => v !== null && v !== undefined), n = g.length;
  const pct = L => (n ? 100 * g.filter(v => v > L).length / n : null);
  return { n, goals: n ? g.reduce((a, b) => a + b, 0) / n : null, over: { 1.5: pct(1.5), 2.5: pct(2.5), 3.5: pct(3.5) } };
}

// ------------------------------------------------------------------------------------------- database
let ready = false;
async function ensureGoals(pool) {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS goal_watch (event_id TEXT PRIMARY KEY, league TEXT, home TEXT, away TEXT, commence_time TIMESTAMPTZ,
    pin_h NUMERIC(8,3), pin_d NUMERIC(8,3), pin_a NUMERIC(8,3), margin_pct NUMERIC(6,2), draw_prob NUMERIC(6,4), exp_goals NUMERIC(5,2), valanga BOOLEAN,
    first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), result_score TEXT, goals INT, settled_at TIMESTAMPTZ)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS goal_signals (id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), strategy TEXT, event_id TEXT, league TEXT, home TEXT, away TEXT,
    commence_time TIMESTAMPTZ, line NUMERIC(4,1), side TEXT, book TEXT, odd NUMERIC(8,3), fair_prob NUMERIC(6,4), edge_pct NUMERIC(7,2), pin_over NUMERIC(8,3), pin_under NUMERIC(8,3),
    result TEXT, goals INT, settled_at TIMESTAMPTZ, UNIQUE (event_id, strategy, line, side))`);
  // ⚡ 8 novembre 2026: la storia delle quote di Pinnacle (una riga solo quando cambiano), per Quicksilver
  await pool.query(`CREATE TABLE IF NOT EXISTS pin_history (id SERIAL PRIMARY KEY, event_id TEXT NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT NOW(), pin_h NUMERIC(8,3), pin_d NUMERIC(8,3), pin_a NUMERIC(8,3))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS pin_history_event ON pin_history (event_id, at)`);
  // 13 novembre 2026: il MIGLIOR vantaggio visto per ogni partita/linea/lato (anche negativo) sulle Over/Under, per capire quanto siamo vicini al valore. Una riga per partita, non per lettura.
  await pool.query(`CREATE TABLE IF NOT EXISTS goal_edges (event_id TEXT NOT NULL, line NUMERIC(4,1) NOT NULL, side TEXT NOT NULL, league TEXT, home TEXT, away TEXT, commence_time TIMESTAMPTZ,
    book TEXT, odd NUMERIC(8,3), fair_prob NUMERIC(6,4), edge_pct NUMERIC(7,2), pin_over NUMERIC(8,3), pin_under NUMERIC(8,3), n_reads INT NOT NULL DEFAULT 1,
    first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (event_id, line, side))`);
  // ✏️ 18/12 (Christian: «scrivo io il risultato e domani mattina fa il confronto»): risultato scritto a mano, poi controllato con quello ufficiale
  await pool.query(`ALTER TABLE goal_watch ADD COLUMN IF NOT EXISTS result_src TEXT`);
  await pool.query(`ALTER TABLE goal_watch ADD COLUMN IF NOT EXISTS verify JSONB`);
  ready = true;
  try { await fixMakeni(pool); } catch (e) { console.warn('correzione Makeni – Trident:', e.message); }
}
/** 31/12, una volta sola: Makeni All Stars – Trident del 30/12 e' finita 1-2 (Christian aveva ragione), la fonte diceva 1-1. */
async function fixMakeni(pool) {
  const C = require('./calib'), K = 'fix_makeni_3012'; await C.ensureCalib(pool);
  if (await C.loadState(pool, K)) return;
  const rows = (await pool.query(`SELECT event_id FROM goal_watch WHERE home ILIKE 'Makeni%' AND away ILIKE 'Trident%' AND commence_time >= '2026-12-30T00:00:00Z' AND commence_time < '2026-12-31T00:00:00Z'
    AND verify->>'mine' = '1-2' AND verify->>'official' = '1-1' AND verify->>'status' IN ('diff', 'corretto')`)).rows;
  for (const r of rows) await decideScore(pool, r.event_id, true);
  await C.saveState(pool, K, { at: new Date().toISOString(), partite: rows.length });
}

/** Dalla scansione 1X2 (righe gia' unite con Pinnacle): salva il prezzo di ogni partita. Nessuna richiesta in piu'. */
async function watch(pool, merged, trio, nowMs = Date.now()) {
  await ensureGoals(pool);
  let n = 0;
  const done = new Map(((await pool.query(`SELECT event_id, commence_time FROM goal_watch WHERE event_id = ANY($1::text[]) AND result_score IS NOT NULL`, [(merged || []).map(r => r.event_id)])).rows || []).map(x => [x.event_id, x.commence_time]));
  for (const r of merged || []) {
    if (!(Date.parse(r.commence_time) > nowMs)) continue;
    const b = (r.bookmakers || []).find(x => x.key === 'pinnacle'), q = b && trio(b.outcomes), f = q && fair1x2(q.home, q.draw, q.away);
    if (!f) continue;
    try {   // storia: una riga se il prezzo di Pinnacle e' cambiato dall'ultima lettura (o e' la prima)
      const last = (await pool.query(`SELECT pin_h, pin_d, pin_a FROM pin_history WHERE event_id = $1 ORDER BY at DESC LIMIT 1`, [r.event_id])).rows[0];
      if (!last || Number(last.pin_h) !== Number(q.home) || Number(last.pin_d) !== Number(q.draw) || Number(last.pin_a) !== Number(q.away))
        await pool.query(`INSERT INTO pin_history (event_id, at, pin_h, pin_d, pin_a) VALUES ($1, to_timestamp($2::double precision / 1000), $3, $4, $5)`, [r.event_id, nowMs, q.home, q.draw, q.away]);
    } catch (e) { /* la storia e' facoltativa */ }
    // 24/12: stesso codice ma un'altra partita (rivincita dopo giorni): la vecchia si conserva con la sua data, la nuova parte senza risultato
    if (done.has(r.event_id) && !require('./samematch').near(done.get(r.event_id), r.commence_time) && Date.parse(r.commence_time) > Date.parse(done.get(r.event_id)))
      await pool.query(`UPDATE goal_watch g SET event_id = ${require('./samematch').oldId('g')} WHERE g.event_id = $1 AND g.result_score IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM goal_watch o WHERE o.event_id = ${require('./samematch').oldId('g')})`, [r.event_id]);
    await pool.query(`INSERT INTO goal_watch (event_id, league, home, away, commence_time, pin_h, pin_d, pin_a, margin_pct, draw_prob, exp_goals, valanga)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (event_id) DO UPDATE SET league=$2, home=$3, away=$4, commence_time=$5, pin_h=$6, pin_d=$7, pin_a=$8, margin_pct=$9, draw_prob=$10, exp_goals=$11, valanga=$12, updated_at=NOW()
      WHERE goal_watch.result_score IS NULL`,
      [r.event_id, r.league, r.home_team, r.away_team, r.commence_time, q.home, q.draw, q.away, f.marginPct, f.draw, expGoals(f.draw), isValanga(r.league, f)]);
    n++;
  }
  return n;
}

/** Risultati: dai segnali gia' chiusi (stessa partita) e poi le righe Over/Under sulla carta. */
async function settleGoals(pool) {
  await ensureGoals(pool);
  await pool.query(`UPDATE goal_watch g SET result_score = s.result_score, goals = split_part(s.result_score, '-', 1)::int + split_part(s.result_score, '-', 2)::int, settled_at = NOW(),
      result_src = CASE WHEN s.result_src = 'mano' THEN 'mano' ELSE g.result_src END   -- 25/12: scritto a mano resta «a mano», finche' non lo conferma quello ufficiale
    FROM italia_signals s WHERE s.event_id = g.event_id AND ${require('./samematch').nearSql('s.commence_time', 'g.commence_time')} AND g.result_score IS NULL AND s.result_score ~ '^[0-9]+-[0-9]+$'`);
  await pool.query(`UPDATE goal_signals x SET goals = g.goals, settled_at = NOW(),
      result = CASE WHEN (x.side = 'over' AND g.goals > x.line) OR (x.side = 'under' AND g.goals < x.line) THEN 'won' ELSE 'lost' END
    FROM goal_watch g WHERE g.event_id = x.event_id AND ${require('./samematch').nearSql('g.commence_time', 'x.commence_time')} AND x.result IS NULL AND g.goals IS NOT NULL AND (g.result_src IS DISTINCT FROM 'mano' OR g.verify IS NOT NULL)`);
}

/** Partite viste e ancora senza risultato (per Highlightly, che legge comunque tutto il giorno). */
async function pendingWatch(pool, nowMs) {
  try {
    await ensureGoals(pool);
    // ✏️ 18/12: anche quelle scritte a mano, finche' non sono controllate con il risultato ufficiale
    return (await pool.query(`SELECT event_id, league, home, away, commence_time, result_src FROM goal_watch WHERE (result_score IS NULL OR (result_src = 'mano' AND verify IS NULL))
      AND commence_time < to_timestamp($1::double precision / 1000) - INTERVAL '150 minutes' AND commence_time > to_timestamp($1::double precision / 1000) - INTERVAL '3 days'`, [nowMs])).rows;
  } catch (e) { return []; }
}
/** ✏️ Risultato scritto a mano: vale subito per pacchetto, doppie chance e doppietta (leggono goal_watch); il controllo arriva con quello ufficiale. */
async function setManualScore(pool, eventId, homeGoals, awayGoals) {
  const ok = v => Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 30 && String(v).trim() !== '';
  if (!ok(homeGoals) || !ok(awayGoals)) { const e = new Error('Scrivi i gol di tutte e due le squadre, per esempio 2 e 1'); e.status = 400; throw e; }
  await ensureGoals(pool);
  const sc = `${Number(homeGoals)}-${Number(awayGoals)}`;
  const r = await pool.query(`UPDATE goal_watch SET result_score = $2, goals = $3, settled_at = NOW(), result_src = 'mano', verify = NULL
    WHERE event_id = $1 AND (result_score IS NULL OR result_src = 'mano') RETURNING event_id`, [String(eventId), sc, goalsOf(sc)]);
  if (!r.rowCount) {
    const x = (await pool.query(`SELECT result_score FROM goal_watch WHERE event_id = $1`, [String(eventId)])).rows[0];
    const e = new Error(x ? `C'è già il risultato ufficiale: ${x.result_score}` : 'Partita non trovata'); e.status = x ? 409 : 404; throw e;
  }
  await copyToSignals(pool, eventId, Number(homeGoals), Number(awayGoals));
  await realign(pool, eventId, sc);
  return { score: sc };
}
/**
 * ✏️ 25/12 (Christian, Kouba: «il risultato l'ho già scritto!»): un risultato scritto a mano vale per TUTTE le giocate sulla stessa partita,
 * da qualunque scheda lo scrivi. Qui dal pacchetto (o doppia chance) ai segnali; il contrario lo fa results.settleItaliaManual.
 * Non tocca mai un risultato ufficiale, ne' la rivincita con lo stesso codice.
 */
async function copyToSignals(pool, eventId, h, a) {
  const w = (await pool.query(`SELECT commence_time FROM goal_watch WHERE event_id = $1`, [String(eventId)])).rows[0]; if (!w) return 0;
  const M = require('./samematch'), R = require('./results'); await R.ensureResults(pool);
  const rows = (await pool.query(`SELECT id, selection, commence_time FROM italia_signals WHERE event_id = $1 AND (result IS NULL OR result_src = 'mano') AND commence_time < NOW()`, [String(eventId)])).rows.filter(r => M.near(r.commence_time, w.commence_time));
  for (const r of rows) await pool.query(`UPDATE italia_signals SET result = $2, result_score = $3, settled_at = NOW(), result_src = 'mano', verify = NULL WHERE id = $1`, [r.id, R.outcome(r.selection, h, a), `${h}-${a}`]);
  return rows.length;
}
/** Dai segnali alle partite viste (pacchetto, doppie chance, doppietta): stesso punteggio, solo se li' manca o era gia' a mano. */
async function copyFromSignal(pool, eventId, commence, h, a) {
  await ensureGoals(pool);
  const q = await pool.query(`UPDATE goal_watch SET result_score = $2, goals = $3, settled_at = NOW(), result_src = 'mano', verify = NULL
    WHERE event_id = $1 AND (result_score IS NULL OR result_src = 'mano') AND ${require('./samematch').nearSql('commence_time', '$4::timestamptz')}`, [String(eventId), `${h}-${a}`, h + a, commence]);
  if (q.rowCount) await realign(pool, eventId, `${h}-${a}`);
  return q.rowCount;
}
/** Toglie il risultato scritto a mano (solo se ancora a mano). */
async function clearManualScore(pool, eventId) {
  await ensureGoals(pool);
  await pool.query(`UPDATE goal_watch SET result_score = NULL, goals = NULL, settled_at = NULL, result_src = NULL, verify = NULL WHERE event_id = $1 AND result_src = 'mano'`, [String(eventId)]);
  // 25/12: toglierlo vale per tutte le giocate della partita (se no la lettura dopo lo ricopierebbe dai segnali)
  await pool.query(`UPDATE italia_signals s SET result = NULL, result_score = NULL, settled_at = NULL, result_src = NULL, verify = NULL FROM goal_watch g
    WHERE g.event_id = $1 AND g.result_score IS NULL AND s.event_id = g.event_id AND ${require('./samematch').nearSql('s.commence_time', 'g.commence_time')} AND s.result_src = 'mano' AND s.verify IS NULL AND s.result IN ('won', 'lost')`, [String(eventId)]);
  return { ok: true };
}
/**
 * 31/12: le strategie copiano il risultato quando chiudono la giocata: se poi il punteggio cambia, si riallineano (solo righe gia' chiuse
 * vinta/persa con un punteggio diverso, stessa partita). Pacchetto, doppie chance e doppietta leggono goal_watch e non ne hanno bisogno.
 */
const COPIES = ['bivio_paper', 'sicure_paper', 'concordi_paper', 'migliori_paper', 'ai_db', 'scalata_picks', 'dc_signals'];
async function realign(pool, eventId, sc) {
  const m = /^(\d+)-(\d+)$/.exec(String(sc)); if (!m) return 0;
  const h = +m[1], a = +m[2], sign = h > a ? '1' : h === a ? 'X' : '2', side = { 1: 'home', X: 'draw', 2: 'away' }[sign];
  const near = require('./samematch').nearSql('x.commence_time', 'g.commence_time'); let n = 0;
  for (const t of COPIES) {
    try {   // una tabella puo' non esserci ancora
      const won = t === 'dc_signals' ? `POSITION($3 IN x.selection) > 0` : `x.selection = $3`;
      n += (await pool.query(`UPDATE ${t} x SET result = CASE WHEN ${won} THEN 'won' ELSE 'lost' END, result_score = $2 FROM goal_watch g
        WHERE g.event_id = $1 AND x.event_id = g.event_id AND ${near} AND x.result IN ('won', 'lost') AND x.result_score ~ '^[0-9]+-[0-9]+$' AND x.result_score <> $2`,
        [String(eventId), String(sc), t === 'dc_signals' ? sign : side])).rowCount || 0;
    } catch (e) { if (e.code !== '42P01') console.warn(`riallineo ${t}:`, e.message); }
  }
  try { n += (await pool.query(`UPDATE goal_signals x SET goals = g.goals, result = CASE WHEN (x.side = 'over' AND g.goals > x.line) OR (x.side = 'under' AND g.goals < x.line) THEN 'won' ELSE 'lost' END
      FROM goal_watch g WHERE g.event_id = $1 AND x.event_id = g.event_id AND ${near} AND x.result IN ('won', 'lost') AND x.goals <> g.goals`, [String(eventId)])).rowCount || 0;
  } catch (e) { console.warn('riallineo goal_signals:', e.message); }
  if (n) { try { require('./aidb').forgetRows(); } catch (e) { /* facoltativo */ } }
  return n;
}
/**
 * 31/12 (Christian, Makeni – Trident: aveva scritto 1-2, giusto, e la fonte lo aveva cambiato in 1-1): quando i due punteggi non
 * combaciano decide lui. keepMine = true: resta il suo e non si ricontrolla piu'; false: vale quello della fonte.
 */
async function decideScore(pool, eventId, keepMine) {
  await ensureGoals(pool);
  const w = (await pool.query(`SELECT commence_time, verify FROM goal_watch WHERE event_id = $1`, [String(eventId)])).rows[0], v = w && w.verify;
  if (!v || !['diff', 'corretto'].includes(v.status)) { const e = new Error('Questo risultato è già stato deciso.'); e.status = 409; throw e; }
  const sc = keepMine ? v.mine : v.official, g = goalsOf(sc); if (g === null) { const e = new Error('Punteggio non valido'); e.status = 400; throw e; }
  const src = keepMine ? 'mano' : (v.src || 'hl'), done = JSON.stringify({ ...v, status: keepMine ? 'kept' : 'usato', keptAt: new Date().toISOString() });
  await pool.query(`UPDATE goal_watch SET result_score = $2, goals = $3, result_src = $4, verify = $5 WHERE event_id = $1`, [String(eventId), sc, g, src, done]);
  const M = require('./samematch'), R = require('./results'); await R.ensureResults(pool);
  const [h, a] = sc.split('-').map(Number);
  // le rinviate/rimborsate non si toccano
  const rows = (await pool.query(`SELECT id, selection, commence_time FROM italia_signals WHERE event_id = $1 AND (result IS NULL OR result IN ('won', 'lost', 'notfound'))`, [String(eventId)])).rows.filter(r => M.near(r.commence_time, w.commence_time));
  for (const r of rows) await pool.query(`UPDATE italia_signals SET result = $2, result_score = $3, settled_at = COALESCE(settled_at, NOW()), result_src = $4, verify = $5 WHERE id = $1`, [r.id, R.outcome(r.selection, h, a), sc, src, done]);
  await realign(pool, eventId, sc);
  return { score: sc, kept: !!keepMine };
}
/** Risultato ufficiale arrivato: se c'era quello a mano lo controlla (uguale: ok; diverso: 31/12 resta il suo e si chiede a lui), altrimenti lo scrive. */
async function officialScore(pool, eventId, sc, src = 'hl', nowMs = Date.now()) {
  const g = goalsOf(sc); if (g === null) return null;
  const w = (await pool.query(`SELECT result_score, result_src, verify FROM goal_watch WHERE event_id = $1`, [String(eventId)])).rows[0];
  if (w && w.result_src === 'mano' && !w.verify) {
    const same = String(w.result_score) === String(sc), at = new Date(nowMs).toISOString();
    if (same) await pool.query(`UPDATE goal_watch SET verify = $2 WHERE event_id = $1`, [String(eventId), JSON.stringify({ status: 'ok', official: sc, src, at })]);
    else await pool.query(`UPDATE goal_watch SET verify = $2 WHERE event_id = $1`, [String(eventId), JSON.stringify({ status: 'diff', mine: w.result_score, official: sc, src, at })]);
    return same ? 'ok' : 'diff';
  }
  await pool.query(`UPDATE goal_watch SET result_score = $2, goals = $3, settled_at = NOW(), result_src = $4 WHERE event_id = $1 AND result_score IS NULL`, [String(eventId), sc, g, src]);
  return 'nuovo';
}
/** Le partite con il risultato scritto a mano, non ancora controllato (ultimi 3 giorni). */
async function manualIds(pool) {
  try { await ensureGoals(pool); return (await pool.query(`SELECT event_id FROM goal_watch WHERE result_src = 'mano' AND verify IS NULL AND commence_time > NOW() - INTERVAL '3 days'`)).rows.map(r => r.event_id); }
  catch (e) { return []; }
}
/** Le partite con il risultato scritto a mano diverso da quello della fonte, da decidere (piu' quelle corrette da sole prima del 31/12, per 36 ore). */
async function recentCorrections(pool, nowMs = Date.now()) {
  try { await ensureGoals(pool);
    return (await pool.query(`SELECT event_id, home, away, commence_time, verify FROM goal_watch WHERE verify->>'status' = 'diff'
      OR (verify->>'status' = 'corretto' AND (verify->>'at')::timestamptz > to_timestamp($1::double precision / 1000) - INTERVAL '36 hours')`, [nowMs])).rows
      .map(r => ({ event_id: r.event_id, home: r.home, away: r.away, commence_time: r.commence_time, mine: r.verify.mine, official: r.verify.official, src: r.verify.src, old: r.verify.status === 'corretto' }));
  } catch (e) { return []; }
}
async function setWatchScore(pool, eventId, sc) {
  const g = goalsOf(sc);
  if (g === null) return;
  await pool.query(`UPDATE goal_watch SET result_score = $2, goals = $3, settled_at = NOW() WHERE event_id = $1 AND result_score IS NULL`, [eventId, sc, g]);
}

/**
 * 💥 THOR IN ANTICIPO (4 novembre 2026): prima del 12 le quote Over/Under si chiedono SOLO per le partite Valanga in arrivo
 * (entro 3 ore), una richiesta per gruppo, una volta per partita: circa 1-2 richieste al giorno, dentro il margine del piano odss.
 * Il nome del mercato Over/Under di odss non e' documentato: si prova 'over_under', poi 'totals', 'ou', 'goals';
 * un nome che torna vuoto non si riprova.
 */
const OU_MARKETS = ['ou', 'over_under', 'totals', 'goals'];   // 'ou' e' quello giusto (trovato il 4 novembre)
const THOR_PER_DAY = 2;   // 6 novembre 2026: da 3 a 2, il credito in piu' va alle chiusure delle ⭐
async function valangaOdds(pool, c, { nowMs = Date.now(), http } = {}) {
  if (c.ouEnabled) return { thor: 'ci pensa la lettura completa' };
  // 16 novembre 2026: Over/Under spento e archiviato. Questa lettura di riserva (solo le partite Valanga) costava ancora
  // fino a THOR_PER_DAY richieste al giorno senza comparire nel piano crediti: ora parte solo con VALANGA_ENABLED=true.
  if (String(process.env.VALANGA_ENABLED || '').trim().toLowerCase() !== 'true') return { thor: 'spenta (Over/Under archiviato)' };
  await ensureGoals(pool);
  await pool.query(`ALTER TABLE goal_watch ADD COLUMN IF NOT EXISTS ou_tried_at TIMESTAMPTZ`);
  const ev = (await pool.query(`SELECT * FROM goal_watch WHERE valanga AND ou_tried_at IS NULL AND event_id NOT LIKE 'oa:%'
    AND commence_time BETWEEN to_timestamp($1::double precision / 1000) + INTERVAL '15 minutes' AND to_timestamp($1::double precision / 1000) + INTERVAL '3 hours'`, [nowMs])).rows;
  if (!ev.length) return { thor: 'nessuna Valanga in arrivo' };
  const I = require('./italia');
  // 5 novembre 2026: al massimo THOR_PER_DAY richieste al giorno, per non togliere controlli alle ⭐ e alle chiusure
  const today = (await pool.query(`SELECT COUNT(*)::int AS n FROM italia_requests WHERE kind = 'ou_valanga' AND at >= date_trunc('day', NOW())`)).rows[0].n;
  if (today >= THOR_PER_DAY) return { thor: `tetto di oggi raggiunto (${THOR_PER_DAY})` };
  const rem = (await pool.query(`SELECT quota_remaining FROM italia_requests WHERE quota_remaining IS NOT NULL ORDER BY id DESC LIMIT 1`)).rows[0];
  if (rem) { const plan = await I.planOf(pool, c, Number(rem.quota_remaining), nowMs); if (Number(rem.quota_remaining) <= plan.reserve + 5) return { thor: 'richieste odss da tenere per le chiusure' }; }
  const failed = new Set((await pool.query(`SELECT note FROM italia_requests WHERE kind = 'ou_valanga' AND note LIKE 'ou:%:0'`)).rows.map(r => r.note.split(':')[1]));
  const market = OU_MARKETS.find(m => !failed.has(m));
  if (!market) return { thor: 'mercato Over/Under non trovato su odss' };
  const books = [...new Set([...c.myBooks, ...c.books])];
  await pool.query(`UPDATE goal_watch SET ou_tried_at = NOW() WHERE event_id = ANY($1)`, [ev.map(r => r.event_id)]);   // una volta sola, anche se va male
  let records;
  try { records = await I.fetchOdds(pool, c, { market, event_id: ev.map(r => r.event_id).join(','), bookmakers: ['pinnacle', ...books].join(',') }, 'ou_valanga', http); }
  catch (e) { await pool.query(`UPDATE italia_requests SET note = $1 WHERE id = (SELECT MAX(id) FROM italia_requests WHERE kind = 'ou_valanga')`, [`ou:${market}:0`]); return { thor: 'errore', mercato: market, errore: e.message }; }
  const totals = parseTotals(records);
  await pool.query(`UPDATE italia_requests SET note = $1 WHERE id = (SELECT MAX(id) FROM italia_requests WHERE kind = 'ou_valanga')`, [`ou:${market}:${totals.size}`]);
  const pin1x2 = new Map(ev.map(r => [r.event_id, { league: r.league, fair: fair1x2(r.pin_h, r.pin_d, r.pin_a) }]));
  const found = findGoalSignals(totals, books, pin1x2, nowMs);
  let nuovi = 0;
  for (const x of found) {
    const r = await pool.query(`INSERT INTO goal_signals (strategy, event_id, league, home, away, commence_time, line, side, book, odd, fair_prob, edge_pct, pin_over, pin_under)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (event_id, strategy, line, side) DO NOTHING`,
      [x.strategy, x.ev.event_id, x.ev.league, x.ev.home, x.ev.away, x.ev.commence_time, x.line, x.side, x.book, x.odd, x.fair_prob, x.edge_pct, x.pin && x.pin.over, x.pin && x.pin.under]);
    nuovi += r.rowCount;
  }
  return { thor: 'letta', mercato: market, partite: ev.length, conQuote: totals.size, nuoviGol: nuovi };
}

/** Parte 2 (spenta finche' OU_ENABLED non e' 'true'): una richiesta Over/Under per scansione, sugli stessi orari. */
async function scanTotals(pool, c, { nowMs = Date.now(), http, merged = [], trio } = {}) {
  if (!c.ouEnabled) return { gol: 'spenti' };
  await ensureGoals(pool);
  const I = require('./italia');
  const books = [...new Set([...c.myBooks, ...c.books])];
  const records = await I.fetchOdds(pool, c, {
    market: c.ouMarket, bookmakers: ['pinnacle', ...books].join(','),
    content: 'match',   // 14 novembre 2026 (documentazione odss): solo righe di incontro, senza player props; la risposta arrivava al tetto di 5000 quote
    commence_from: new Date(nowMs + c.minLeadMin * 60000).toISOString(), commence_to: new Date(nowMs + c.windowHours * 3600000).toISOString()
  }, 'scan_ou', http);
  const pin1x2 = new Map();
  for (const r of merged) { const b = (r.bookmakers || []).find(x => x.key === 'pinnacle'), q = b && trio(b.outcomes); if (q) pin1x2.set(r.event_id, { league: r.league, fair: fair1x2(q.home, q.draw, q.away) }); }
  const totals = parseTotals(records), found = findGoalSignals(totals, books, pin1x2, nowMs);
  let nuovi = 0;
  for (const s of found) {
    const r = await pool.query(`INSERT INTO goal_signals (strategy, event_id, league, home, away, commence_time, line, side, book, odd, fair_prob, edge_pct, pin_over, pin_under)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (event_id, strategy, line, side) DO NOTHING`,
      [s.strategy, s.ev.event_id, s.ev.league, s.ev.home, s.ev.away, s.ev.commence_time, s.line, s.side, s.book, s.odd, s.fair_prob, s.edge_pct, s.pin && s.pin.over, s.pin && s.pin.under]);
    nuovi += r.rowCount;
  }
  let viste = 0;
  try { viste = await saveEdges(pool, ouEdges(totals, books, nowMs)); } catch (e) { /* facoltativo: non deve mai rompere la scansione */ }
  return { gol: 'fatta', righeOU: records.length, partiteOU: totals.size, nuoviGol: nuovi, vantaggiSalvati: viste };
}

/** Prova manuale del formato Over/Under di odss (costa UNA richiesta): quali mercati e campi arrivano. */
async function ouCheck(pool, env = process.env, { http, nowMs = Date.now() } = {}) {
  const I = require('./italia'), c = I.cfg(env);
  if (!c.key) return { ok: false, motivo: 'ODSS_API_KEY non impostata' };
  const records = await I.fetchOdds(pool, c, { market: c.ouMarket, bookmakers: 'pinnacle,snai,888sport_it',
    commence_from: new Date(nowMs + 15 * 60000).toISOString(), commence_to: new Date(nowMs + 12 * 3600000).toISOString() }, 'ou_check', http);
  const markets = {};
  for (const r of records) markets[r.market] = (markets[r.market] || 0) + 1;
  const sample = records[0] ? { campi: Object.keys(records[0]), market: records[0].market, linea: lineOf(records[0]), esiti: records[0].bookmakers && records[0].bookmakers[0] && Object.keys(records[0].bookmakers[0].outcomes || {}) } : null;
  const parsed = parseTotals(records);
  return { ok: true, mercatoChiesto: c.ouMarket, righe: records.length, mercati: markets, esempio: sample, partiteLette: parsed.size,
    linee: [...new Set([...parsed.values()].flatMap(e => Object.keys(e.lines)))].sort() };
}

async function getGoals(pool, env = process.env) {
  await ensureGoals(pool);
  try { await settleGoals(pool); } catch (e) { /* facoltativo */ }
  const c = require('./italia').cfg(env);
  // 22/11: dalla copia in memoria di goal_watch (traffico Supabase)
  const w = (await require('./sigstore').watch.all(pool)).filter(r => new Date(r.first_seen).getTime() >= new Date(RULES.since).getTime()).sort((a, b) => new Date(b.commence_time) - new Date(a.commence_time));
  const done = w.filter(r => r.goals !== null);
  const band = (lo, hi) => { const s = done.filter(r => r.exp_goals !== null && Number(r.exp_goals) >= lo && Number(r.exp_goals) < hi); return { lo, hi, ...overStats(s.map(r => r.goals)) }; };
  const val = w.filter(r => r.valanga);
  const sig = (await pool.query(`SELECT strategy, line, side, odd, edge_pct, result FROM goal_signals WHERE created_at >= $1`, [RULES.since])).rows;
  const sstat = list => { const s = list.filter(r => r.result); const pnl = s.reduce((a, r) => a + (r.result === 'won' ? 2 * (Number(r.odd) - 1) : -2), 0);
    return { signals: list.length, settled: s.length, won: s.filter(r => r.result === 'won').length, pnlEur: pnl }; };
  let pinOU = null;
  try { pinOU = await require('./ouPinnacle').getPinOU(pool); } catch (e) { /* facoltativo */ }
  return {
    pinOU,
    rules: { since: RULES.since, formula: FORMULA, valanga: VALANGA, gstar: GSTAR }, reference: REFERENCE,
    watched: w.length, settled: done.length, all: overStats(done.map(r => r.goals)),
    formula: [band(0, 2.5), band(2.5, 3), band(3, 99)],
    valanga: { matches: val.length, ...overStats(val.filter(r => r.goals !== null).map(r => r.goals)),
      next: val.filter(r => r.goals === null).slice(0, 5).map(r => ({ match: `${r.home} – ${r.away}`, league: r.league, commence_time: r.commence_time, expGoals: Number(r.exp_goals) })) },
    odds: { enabled: c.ouEnabled, market: c.ouMarket, G: sstat(sig.filter(r => r.strategy === 'G')),
      V: [1.5, 2.5, 3.5].map(L => ({ line: L, ...sstat(sig.filter(r => r.strategy === 'V' && Number(r.line) === L)) })) }
  };
}

module.exports = { ouEdges, saveEdges, valangaOdds, OU_MARKETS, FORMULA, RULES, VALANGA, GSTAR, REFERENCE, fair1x2, expGoals, isValanga, noVig2, goalsOf, sideWon, parseTotals, findGoalSignals, overStats,
  ensureGoals, watch, settleGoals, pendingWatch, setWatchScore, setManualScore, copyToSignals, copyFromSignal, clearManualScore, officialScore, decideScore, realign, recentCorrections, manualIds, scanTotals, ouCheck, getGoals };
