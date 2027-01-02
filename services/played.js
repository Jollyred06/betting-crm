const FIRST_RULES = '2026-11-23';   // 4/12: le giocate vere prima di questa data (21-22/11) erano prima delle regole ⭐/🅱️/🎈
/**
 * LE MIE GIOCATE VERE: per ogni segnale giocato si annotano bookmaker, quota presa e puntata.
 * Il CRM poi misura da solo:
 *   - valore della quota PRESA contro la chiusura di Pinnacle (la stessa misura dei segnali)
 *   - quanto la quota presa differisce da quella del segnale (se le quote sono davvero prendibili)
 *   - vinte, perse e saldo, quando arriva il risultato
 */
const PLAYABLE = { snai: 'Snai', '888sport_it': '888sport', netwin: 'Netwin', goldbet: 'Goldbet', eurobet: 'Eurobet', sisal: 'Sisal' };
const num = v => (v === null || v === undefined || v === '' ? null : Number(v));

let ready = false;
async function ensurePlayed(pool) {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS played_bets (
    id SERIAL PRIMARY KEY, signal_id INT NOT NULL, book TEXT NOT NULL, odd NUMERIC(8,3) NOT NULL, stake NUMERIC(8,2) NOT NULL,
    note TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await pool.query(`CREATE INDEX IF NOT EXISTS played_bets_signal ON played_bets (signal_id)`);
  ready = true;
}

/** Controlla i dati scritti a mano. Restituisce un messaggio d'errore o null. */
function validate({ book, odd, stake }) {
  if (!book || String(book).trim().length < 2) return 'Scegli il bookmaker.';
  if (!(Number(odd) > 1 && Number(odd) < 100)) return 'Scrivi la quota presa (per esempio 2,10).';
  if (!(Number(stake) > 0 && Number(stake) <= 1000)) return 'Scrivi la puntata (per esempio 2).';
  return null;
}

async function addPlayed(pool, signalId, body = {}) {
  await ensurePlayed(pool);
  const b = { book: String(body.book || '').trim(), odd: Number(String(body.odd).replace(',', '.')), stake: Number(String(body.stake ?? 1).replace(',', '.')) };   // 24/11: 1 € (il minimo dei siti, quello che Christian gioca)
  const err = validate(b);
  if (err) { const e = new Error(err); e.status = 400; throw e; }
  const s = (await pool.query(`SELECT id FROM italia_signals WHERE id = $1`, [signalId])).rows[0];
  if (!s) { const e = new Error('Segnale non trovato.'); e.status = 404; throw e; }
  // doppio tocco su "Ho giocato" (26 ottobre 2026: Real Esteli - Managua registrata due volte a 3 secondi): una sola giocata per segnale
  const dup = (await pool.query(`SELECT id FROM played_bets WHERE signal_id = $1 ORDER BY id LIMIT 1`, [signalId])).rows[0];
  if (dup) return { id: dup.id, giaRegistrata: true };
  const r = await pool.query(`INSERT INTO played_bets (signal_id, book, odd, stake, note) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [signalId, b.book.slice(0, 40), b.odd, b.stake, body.note ? String(body.note).slice(0, 200) : null]);
  return { id: r.rows[0].id };
}

async function deletePlayed(pool, id) {
  await ensurePlayed(pool);
  const r = await pool.query(`DELETE FROM played_bets WHERE id = $1`, [id]);
  return { deleted: r.rowCount };
}

/** Riepilogo puro (testabile) di righe giocata + segnale. */
function summarize(rows, minEdgePct = 2, nowMs = Date.now()) {
  const R = require('./results');
  const items = rows.map(r0 => {
    // ⏸️ 19/12: rinviata e ancora nei 3 giorni del recupero -> aperta (i soldi restano fuori dalla cassa, come sul sito)
    const wait = R.pendingVoid(r0, nowMs), r = wait ? { ...r0, result: null } : r0;
    const odd = num(r.odd), stake = num(r.stake), fairClose = num(r.closing_fair_prob), fairAtSignal = num(r.fair_prob), sigOdd = num(r.signal_odd);
    const minOdd = fairAtSignal ? Math.ceil((1 + minEdgePct / 100) / fairAtSignal * 100) / 100 : null;
    const clv = fairClose ? (odd * fairClose - 1) * 100 : null;
    const pnl = r.result === 'won' ? stake * (odd - 1) : r.result === 'lost' ? -stake : null;
    return {
      id: r.id, signalId: r.signal_id, event_id: r.event_id, league: r.league, at: r.created_at, home: r.home, away: r.away, selection: r.selection, commence_time: r.commence_time,
      book: r.book, odd, stake, signalOdd: sigOdd, signalBook: PLAYABLE[r.signal_book] || r.signal_book, minOdd,
      okMin: minOdd ? odd >= minOdd - 1e-9 : null, slipPct: sigOdd ? (odd / sigOdd - 1) * 100 : null,
      clvPct: clv, expectedEur: clv === null ? null : stake * clv / 100, result: r.result || null, score: r.result_score || null, pnlEur: pnl,
      rinvio: wait ? new Date(R.rinvioUntil(r.commence_time)).toISOString() : null
    };
  });
  const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0);
  const measured = items.filter(x => x.clvPct !== null), settled = items.filter(x => x.pnlEur !== null);
  return {
    count: items.length, staked: sum(items, x => x.stake),
    measured: measured.length, avgClvPct: measured.length ? sum(measured, x => x.clvPct) / measured.length : null,
    positivePct: measured.length ? 100 * measured.filter(x => x.clvPct > 0).length / measured.length : null,
    expectedEur: sum(measured, x => x.expectedEur),
    settled: settled.length, won: settled.filter(x => x.result === 'won').length, pnlEur: sum(settled, x => x.pnlEur),
    okMinPct: items.filter(x => x.okMin !== null).length ? 100 * items.filter(x => x.okMin).length / items.filter(x => x.okMin !== null).length : null,
    avgSlipPct: items.filter(x => x.slipPct !== null).length ? sum(items, x => x.slipPct) / items.filter(x => x.slipPct !== null).length : null,
    byBook: [...new Set(items.map(x => x.book))].map(b => { const g = items.filter(x => x.book === b); return { book: b, count: g.length, staked: sum(g, x => x.stake), pnlEur: sum(g, x => x.pnlEur) }; }),
    items: items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  };
}

// ------------------------------------------------------------------------------------------- non giocate (1° novembre 2026)
/**
 * Segnali che si volevano giocare ma non si e' riusciti: senza questo dato i numeri sembrano migliori della realta'.
 * Motivi: quota scesa sotto la minima, partita non trovata sul sito, nessun tempo per giocarla.
 */
const SKIP_REASONS = { quota: 'quota scesa', trovata: 'partita non trovata', tempo: 'non avevo tempo', sito: 'il sito non la accetta' };
let skipReady = false;
async function ensureSkipped(pool) {
  if (skipReady) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS skipped_bets (id SERIAL PRIMARY KEY, signal_id INT NOT NULL, reason TEXT NOT NULL, book TEXT, odd_seen NUMERIC(8,3), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await pool.query(`CREATE INDEX IF NOT EXISTS skipped_bets_signal ON skipped_bets (signal_id)`);
  skipReady = true;
}
async function addSkipped(pool, signalId, body = {}) {
  await ensureSkipped(pool);
  const reason = String(body.reason || '');
  if (!SKIP_REASONS[reason]) { const e = new Error('Scegli il motivo.'); e.status = 400; throw e; }
  const s = (await pool.query(`SELECT id FROM italia_signals WHERE id = $1`, [signalId])).rows[0];
  if (!s) { const e = new Error('Segnale non trovato.'); e.status = 404; throw e; }
  // 24/11: doppio tocco o nuovo tentativo dopo un errore di rete: una sola "non giocata" per segnale
  const dup = (await pool.query(`SELECT id FROM skipped_bets WHERE signal_id = $1 ORDER BY id LIMIT 1`, [signalId])).rows[0];
  if (dup) return { id: dup.id, giaRegistrata: true };
  const odd = Number(String(body.odd || '').replace(',', '.'));
  const r = await pool.query(`INSERT INTO skipped_bets (signal_id, reason, book, odd_seen) VALUES ($1,$2,$3,$4) RETURNING id`,
    [signalId, reason, body.book ? String(body.book).slice(0, 40) : null, odd > 1 && odd < 100 ? odd : null]);
  return { id: r.rows[0].id };
}
async function deleteSkipped(pool, id) { await ensureSkipped(pool); return { deleted: (await pool.query(`DELETE FROM skipped_bets WHERE id = $1`, [id])).rowCount }; }
async function skippedSignalIds(pool) {
  // 5/12 (Christian: "non c'e' tracciabilita' di quello che segnalo"): anche quando, su quale sito e a che quota
  try { await ensureSkipped(pool); return new Map((await pool.query(`SELECT id, signal_id, reason, book, odd_seen, created_at FROM skipped_bets ORDER BY id`)).rows.map(r => [Number(r.signal_id), { id: Number(r.id), reason: r.reason, label: SKIP_REASONS[r.reason] || r.reason, book: r.book || null, odd: r.odd_seen == null ? null : Number(r.odd_seen), at: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at }])); }
  catch (e) { return new Map(); }
}

// 17/12 (Christian: "più fluido"): /italia, i saldi dei siti e /played chiedevano le giocate nello stesso momento e ognuno rifaceva
// tutte le letture. Ora chi arriva mentre un calcolo e' gia' in corso usa quello (niente copie: appena finito, il prossimo ricalcola)
let playedFly = null;
// ognuno riceve la sua copia (chi la usa puo' segnarci sopra, es. svago/sicura in /italia, senza toccare gli altri)
const copyPlayed = o => (o && typeof o === 'object' ? { ...o, items: Array.isArray(o.items) ? o.items.map(x => ({ ...x })) : o.items } : o);
function getPlayed(pool) {
  if (playedFly && playedFly.pool === pool) return playedFly.p.then(copyPlayed);
  const p = getPlayedCalc(pool).finally(() => { if (playedFly && playedFly.p === p) playedFly = null; });
  playedFly = { pool, p };
  return p.then(copyPlayed);
}
async function getPlayedCalc(pool) {
  await ensurePlayed(pool);
  // 17/12: le non giocate partono subito, in parallelo alla lista delle giocate (prima erano l'ultima lettura in fila)
  // 📉 26/12: giocate e non giocate: dal database arrivano solo le righe cambiate (services/delta.js)
  const D = require('./delta');
  const skP = ensureSkipped(pool).then(() => D.read(pool, 'skipped', { base: `SELECT k.*, s.home, s.away, s.selection, s.commence_time, s.clv_pct, s.league, s.book AS signal_book FROM skipped_bets k JOIN italia_signals s ON s.id = k.signal_id`,
    ids: `SELECT k.id FROM skipped_bets k JOIN italia_signals s ON s.id = k.signal_id ORDER BY k.created_at DESC, k.id DESC LIMIT 500` })).then(rows => ({ rows }));
  skP.catch(() => {});
  // 22/12: anche la copia dei segnali si aggiorna intanto (una lettura sola per i due usi sotto, prima due copie e un viaggio in fila)
  const sigP = require('./sigstore').rows(pool, { strategy: 'I' }).then(all => ({ all, mo: require('./italia').markOceani(all) }));
  sigP.catch(() => {});
  const rows = await D.read(pool, 'played', { ids: `SELECT p.id FROM played_bets p JOIN italia_signals s ON s.id = p.signal_id ORDER BY p.created_at DESC, p.id DESC LIMIT 500`, base:
    `SELECT p.*, s.home, s.away, s.selection, s.commence_time, s.odd AS signal_odd, s.book AS signal_book, s.fair_prob, s.result, s.result_score,
       s.event_id, s.league, s.edge_pct, s.pin_h, s.pin_d, s.pin_a, s.verify,
       -- 8 novembre 2026: se la riga giocata non ha la chiusura, si prende quella di un'altra lettura della stessa partita e scelta
       COALESCE(s.closing_fair_prob, (SELECT x.closing_fair_prob FROM italia_signals x WHERE x.event_id = s.event_id AND x.selection = s.selection AND x.closing_fair_prob IS NOT NULL ORDER BY x.created_at DESC LIMIT 1)) AS closing_fair_prob
     FROM played_bets p JOIN italia_signals s ON s.id = p.signal_id` });
  const out = summarize(rows);
  // 🎯 IL TUO VALORE (8 novembre 2026): la quota che hai preso tu contro la chiusura di Pinnacle, con la forchetta e un giudizio
  try {
    const m = out.items.filter(x => x.clvPct !== null), n = m.length;
    const mean = n ? m.reduce((a, x) => a + x.clvPct, 0) / n : null;
    const sd = n > 1 ? Math.sqrt(m.reduce((a, x) => a + (x.clvPct - mean) ** 2, 0) / (n - 1)) : null;
    const ci = n >= 5 && sd !== null ? [mean - 1.96 * sd / Math.sqrt(n), mean + 1.96 * sd / Math.sqrt(n)] : null;
    const jlIds = new Set(); { const { all, mo } = await sigP, key = r => r.event_id + '|' + r.selection;
      const jlKeys = new Set(all.filter(r => (mo.get(r.id) || {}).final).map(key)); for (const r of rows) if (jlKeys.has(r.event_id + '|' + r.selection)) jlIds.add(r.id); }
    const part = list => { const k = list.filter(x => x.clvPct !== null); return { measured: k.length, avgClvPct: k.length ? k.reduce((a, x) => a + x.clvPct, 0) / k.length : null }; };
    const verdict = n < 20 ? 'wait' : ci && ci[0] > 0 ? 'good' : mean < 0 ? 'bad' : 'wait';
    const sorted = [...m].sort((a, b) => b.clvPct - a.clvPct), pick = x => ({ home: x.home, away: x.away, selection: x.selection, book: x.book, odd: x.odd, clvPct: x.clvPct });
    out.myValue = { measured: n, avgClvPct: mean, clvCi95: ci, positivePct: out.positivePct, verdict, need: Math.max(0, 20 - n),
      jl: part(out.items.filter(x => jlIds.has(x.id))), other: part(out.items.filter(x => !jlIds.has(x.id))),
      best: sorted.slice(0, 3).map(pick), worst: sorted.slice(-3).reverse().map(pick) };
  } catch (e) { out.myValue = null; }
  // 18/11/2026: dove hai giocato. ⭐ = Justice League, Prova o Coppe; 🎈 Svago; ⚠️ fuori lista (nei dati perdono circa il 9%)
  try {
    const I = require('./italia');
    const key = r => r.event_id + '|' + r.selection;
    const byId = new Map(rows.map(r => [Number(r.id), r]));
    // 4/12 (Christian: "fai ordine"): ogni giocata va nel tipo che aveva nella banca dati (⭐ canone, 🅱️ piano B, 🎈 svago).
    // Il primo weekend dei soldi veri (21-22/11) era prima delle regole: riga a parte, non giudica le regole. Prima ⭐ mescolava
    // le liste vecchie (Justice League, Prova, Coppe) e il primo weekend: sembrava -1% quando le ⭐ vere erano in attivo.
    let flags = new Map();
    try { await require('./aidb').ensure(pool); } catch (e) { /* la colonna sicura (13/12) prima della lettura */ }
    try { const keys = [...new Set(rows.map(r => key(r)))]; if (keys.length) flags = new Map((await pool.query(`SELECT event_id, selection, canon, plan_b, best, svago, sicura FROM ai_db WHERE (event_id || '|' || selection) = ANY($1)`, [keys])).rows.map(f => [key(f), f])); } catch (e) { /* facoltativo */ }
    const groupOf = x => { const r = byId.get(Number(x.id)); if (!r) return 'fuori';
      // il database da' created_at come oggetto Date: come testo ("Sat Nov 21...") il confronto con '2026-11-23' era sbagliato
      const atIso = x.at instanceof Date ? x.at.toISOString() : String(x.at || '');
      if (atIso < FIRST_RULES) return 'primo';
      const f = flags.get(key(r)) || {};
      // 19/12 (Christian: «le 🅱️ di oggi?»): dal 6/12 il piano B e' solo sulla carta (plan_b senza best): le 🎈 che ne hanno i criteri restano 🎈.
      // Prima finivano in «Piano B» (8 giocate su 13 dopo lo stop), come gia' corretto per l'archivio (kindOfArchive)
      if (f.canon) return 'stelle'; if (f.plan_b && f.best) return 'pianoB'; if (f.sicura) return 'sicure'; if (f.svago) return 'svago';   // 🎯 13/12: le Sicure prima dello Svago
      const sg = { strategy: 'I', league: r.league, selection: r.selection, odd: Number(r.signal_odd), edge_pct: r.edge_pct, pin_h: r.pin_h, pin_d: r.pin_d, pin_a: r.pin_a, commence_time: r.commence_time, play: { odd: Number(x.odd) } };
      return I.isSvago(sg) ? 'svago' : 'fuori'; };
    const acc = () => ({ n: 0, settled: 0, pnl: 0, staked: 0 }), lists = { stelle: acc(), pianoB: acc(), svago: acc(), sicure: acc(), primo: acc(), fuori: acc() };
    for (const x of out.items) { const g = lists[groupOf(x)]; x.list = Object.keys(lists).find(k => lists[k] === g); g.n++; if (x.pnlEur !== null) { g.settled++; g.pnl += x.pnlEur; g.staked += Number(x.stake) || 0; } }
    for (const g of Object.values(lists)) g.roiPct = g.staked ? 100 * g.pnl / g.staked : null;
    out.lists = lists;
  } catch (e) { out.lists = null; }
  try {
    const sk = (await skP).rows;
    const by = {}; for (const r of sk) by[r.reason] = (by[r.reason] || 0) + 1;
    // quota di giocabilita': delle giocate tentate, quante sono riuscite. 6/12: solo soldi veri (prima contava anche le 81 prove
    // di novembre e diceva "riuscite 70%", ma erano 40 giocate su 92 tentate, il 43%)
    const REAL = Date.parse('2026-11-22T09:30:00Z'), atMs = x => (x instanceof Date ? x.getTime() : Date.parse(x));
    const realPlayed = (out.items || []).filter(x => atMs(x.at) >= REAL).length, realSk = sk.filter(r => atMs(r.created_at) >= REAL).length;
    // ⛔ 2/1/2027 (888sport: «puntata massima 0,00 €»): quante volte ogni sito non ha accettato, negli ultimi 30 giorni, e in quali campionati
    const bl = {}; for (const r of sk) if (r.reason === 'sito' && Date.now() - atMs(r.created_at) < 30 * 86400000) { const b = r.book || r.signal_book || '?', g = bl[b] = bl[b] || { book: b, n: 0, leagues: [] }; g.n++; if (r.league && !g.leagues.includes(r.league)) g.leagues.push(r.league); }
    out.blocked = Object.values(bl).sort((a, b) => b.n - a.n);
    out.skipped = { count: sk.length, byReason: Object.entries(by).map(([k, n]) => ({ reason: k, label: SKIP_REASONS[k] || k, n })),
      playablePct: realPlayed + realSk ? 100 * realPlayed / (realPlayed + realSk) : null, realPlayed, realSkipped: realSk,
      items: sk.slice(0, 20).map(r => ({ id: r.id, signalId: r.signal_id, at: r.created_at, home: r.home, away: r.away, selection: r.selection, reason: r.reason, label: SKIP_REASONS[r.reason] || r.reason, clvPct: r.clv_pct !== null ? Number(r.clv_pct) : null })) };
  } catch (e) { out.skipped = { count: 0, byReason: [], playablePct: null, items: [] }; }
  return out;
}

/** Id dei segnali gia' giocati (per segnarli nell'app). */
async function playedSignalIds(pool) {
  try { await ensurePlayed(pool); return new Map((await pool.query(`SELECT signal_id, book, odd, stake, created_at FROM played_bets ORDER BY id`)).rows.map(r => [Number(r.signal_id), { book: r.book, odd: Number(r.odd), stake: r.stake == null ? null : Number(r.stake), at: r.created_at instanceof Date ? r.created_at.toISOString() : (r.created_at || null) }])); }
  catch (e) { return new Map(); }
}

module.exports = { SKIP_REASONS, ensureSkipped, addSkipped, deleteSkipped, skippedSignalIds, PLAYABLE, ensurePlayed, validate, addPlayed, deletePlayed, summarize, getPlayed, playedSignalIds };
