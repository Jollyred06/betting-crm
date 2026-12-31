'use strict';
/**
 * 🧬 BANCA DATI IA (28/11/2026, richiesta di Christian): una scheda per ogni partita che il CRM vede (una per esito proposto),
 * con la "fotografia" al momento del segnale (quota, vantaggio, Pinnacle, IA, accordo, favorita, mercato, ore prima, coppa,
 * canone / piano B / svago) e poi il risultato e il valore alla chiusura. Serve a capire come sono fatte le partite BUONE
 * (valore alla chiusura positivo) e OTTIME (buone e vinte), per insegnare all'IA e scegliere le prossime regole.
 * Non cambia nessuna puntata: solo raccolta e lettura. Lo storico prima del 28/11 viene ricostruito dai segnali (senza IA,
 * perché il pronostico dell'IA di allora non era salvato).
 */
// 7/12: un solo nome per sito (il feed scrive la chiave, le schede il nome)
const BOOK_KEYS = { snai: 'snai', '888sport': '888sport_it', '888sport_it': '888sport_it', eurobet: 'eurobet', goldbet: 'goldbet', netwin: 'netwin' };
function bookKey(b) { const k = String(b || '').toLowerCase().trim(); return BOOK_KEYS[k] || k || null; }
const T = x => (x instanceof Date ? x.getTime() : Date.parse(x)) || 0;   // 22/12: Date.parse su un oggetto Date lo riscrive in testo e lo rilegge (lentissimo)
const PICK = { home: '1', draw: 'X', away: '2' };
const SEL = { 1: 'home', X: 'draw', 2: 'away' };

let ensured = false; const seen = new Set();
async function ensure(pool) {
  if (ensured) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS ai_db (
    id SERIAL PRIMARY KEY, event_id TEXT NOT NULL, selection TEXT NOT NULL, signal_id INTEGER, source TEXT DEFAULT 'live',
    league TEXT, home TEXT, away TEXT, commence_time TIMESTAMPTZ, seen_at TIMESTAMPTZ DEFAULT NOW(), hours_before NUMERIC,
    book TEXT, odd NUMERIC, min_odd NUMERIC, edge_pct NUMERIC, win_prob NUMERIC, pin_pick TEXT, ai_pick TEXT, ai_prob NUMERIC,
    is_fav BOOLEAN, is_draw BOOLEAN, agree_ai BOOLEAN, agree_pin BOOLEAN, cup BOOLEAN, market_dir TEXT, my_books INTEGER,
    canon BOOLEAN, plan_b BOOLEAN, best BOOLEAN, svago BOOLEAN, result TEXT, result_score TEXT, settled_at TIMESTAMPTZ,
    UNIQUE (event_id, selection))`);
  // 29/11 (Christian: "mettilo anche adesso"): quanti siti italiani pagano sopra il prezzo giusto di Pinnacle al momento del segnale
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS books_above INTEGER');
  // 13/12 (Christian: "prepara 3"): 📉 Pinnacle in calo prima del segnale (punti di probabilita' guadagnati nelle 6 ore prima). Solo misura.
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS pin_rise NUMERIC');
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS sfav BOOLEAN');   // 🐺 13/12: Sfavorite (spente la sera stessa, colonna lasciata)
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS sicura BOOLEAN');   // 🎯 13/12 sera: risponde alla regola delle Sicure
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS pin_rise_done BOOLEAN');
  await pool.query('ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS sbo_edge NUMERIC');   // 🅢 15/12: vantaggio della quota italiana contro SBOBet (senza margine)
  // 5/12 (Christian: "aggiungi dati alla banca dati IA"): la quota c'era ancora alla chiusura sui suoi siti? giocata o no (e perche')?
  // giorno, ora e livello del campionato. Solo misure: nessuna regola le usa.
  for (const col of ['close_ok BOOLEAN', 'played BOOLEAN', 'played_stake NUMERIC', 'skip_reason TEXT', 'weekday SMALLINT', 'ko_hour SMALLINT', 'major BOOLEAN'])
    await pool.query(`ALTER TABLE ai_db ADD COLUMN IF NOT EXISTS ${col}`);
  ensured = true;
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM ai_db');
  if (!rows[0].n) await backfill(pool).catch(e => console.warn('aidb backfill:', e.message));
}

const favOf = (h, d, a) => { h = Number(h); d = Number(d); a = Number(a); if (!(h > 1 && d > 1 && a > 1)) return null; return h <= d && h <= a ? 'home' : a <= d ? 'away' : 'draw'; };
const cupRe = /cup|copa|coppa|pokal|ta[cç]a|coupe|trophy|shield|beker|kupa/i;

/** Storico: la prima lettura di ogni segnale (strategia I) diventa una scheda, senza IA. Una sola volta, a tabella vuota. */
async function backfill(pool) {
  const { rows } = await pool.query(`SELECT DISTINCT ON (event_id, selection) id, event_id, selection, league, home, away, commence_time, created_at,
      book, odd, NULL::numeric AS min_odd, edge_pct, fair_prob, pin_h, pin_d, pin_a FROM italia_signals WHERE strategy = 'I' AND pin_h IS NOT NULL ORDER BY event_id, selection, created_at`);
  for (const r of rows) {
    const fav = favOf(r.pin_h, r.pin_d, r.pin_a);
    await pool.query(`INSERT INTO ai_db (event_id, selection, signal_id, source, league, home, away, commence_time, seen_at, hours_before, book, odd, min_odd, edge_pct, win_prob, pin_pick, is_fav, is_draw, agree_pin, cup, canon)
      VALUES ($1,$2,$3,'storico',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT (event_id, selection) DO NOTHING`,
      [r.event_id, r.selection, r.id, r.league, r.home, r.away, r.commence_time, r.created_at, (T(r.commence_time) - T(r.created_at)) / 36e5, r.book, r.odd, r.min_odd, r.edge_pct, r.fair_prob,
        fav ? PICK[fav] : null, fav === r.selection, r.selection === 'draw', fav === r.selection, cupRe.test(r.league || ''),
        fav === r.selection && r.selection !== 'draw' && Number(r.odd) <= 3 && Number(r.edge_pct) >= 5]);
  }
  return rows.length;
}

/** Puro: la fotografia di una scheda di getItalia. */
function snapshot(r, { best = new Set(), cup = false, nowMs = Date.now() } = {}) {
  const g = r.guess || {}, ai = g.ai || null, odd = r.play ? Number(r.play.odd) : Number(r.odd), sel = r.selection || SEL[r.pick];
  return { event_id: r.event_id, selection: sel, signal_id: r.id, league: r.league, home: r.home, away: r.away, commence_time: r.commence_time,
    hours_before: (T(r.commence_time) - nowMs) / 36e5, book: bookKey(r.play ? r.play.book : r.book), odd, min_odd: r.min_odd == null ? null : Number(r.min_odd),
    edge_pct: r.edge_pct == null ? null : Number(r.edge_pct), win_prob: r.win_prob == null ? null : Number(r.win_prob), pin_pick: g.pick || null,
    ai_pick: ai ? ai.pick : null, ai_prob: ai ? ai.prob : null, is_fav: g.pick ? g.pick === r.pick : null, is_draw: r.pick === 'X',
    agree_ai: ai ? ai.pick === r.pick : null, agree_pin: g.pick ? g.pick === r.pick : null, cup: !!cup, market_dir: r.market ? r.market.dir || null : null,
    my_books: r.alt ? Object.keys(r.alt).length : null, canon: !!(g.pick && g.pick === r.pick && r.pick !== 'X' && odd <= 3 && Number(r.edge_pct) >= 5),
    plan_b: !!(r.planB || r.planBPaper), best: best.has(r.id), svago: !!r.svago, sicura: !!r.sicura };
}

/** Registra le schede nuove (una volta per partita ed esito, prima del calcio d'inizio). Non blocca mai la pagina. */
async function record(pool, items, { best = [], cupOf = () => false, nowMs = Date.now() } = {}) {
  await ensure(pool); const bs = new Set(best); let n = 0;
  for (const r of items || []) {
    if (!r || !r.event_id || !r.guess || T(r.commence_time) <= nowMs) continue;
    const k = r.event_id + '|' + (r.selection || SEL[r.pick]); if (seen.has(k)) continue;
    const s = snapshot(r, { best: bs, cup: cupOf(r), nowMs }), cols = Object.keys(s);
    const q = await pool.query(`INSERT INTO ai_db (${cols.join(',')}) VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')})
      ON CONFLICT (event_id, selection) DO UPDATE SET best = ai_db.best OR EXCLUDED.best, plan_b = ai_db.plan_b OR EXCLUDED.plan_b, svago = ai_db.svago OR EXCLUDED.svago, sicura = ai_db.sicura OR EXCLUDED.sicura,
        ai_pick = COALESCE(ai_db.ai_pick, EXCLUDED.ai_pick), ai_prob = COALESCE(ai_db.ai_prob, EXCLUDED.ai_prob), agree_ai = COALESCE(ai_db.agree_ai, EXCLUDED.agree_ai)`, cols.map(c => s[c]));
    seen.add(k); n += q.rowCount;
  }
  return n;
}

/** Puro: quanti siti (tra quelli letti nel segnale) pagano l'esito sopra il prezzo giusto di Pinnacle (senza margine). */
function booksAbove(quotes, selection, pin) {
  const i = { home: 0, draw: 1, away: 2 }[selection], q = typeof quotes === 'string' ? (() => { try { return JSON.parse(quotes); } catch (e) { return null; } })() : quotes;
  const h = Number(pin.h), d = Number(pin.d), a = Number(pin.a);
  if (i === undefined || !q || !(h > 1 && d > 1 && a > 1)) return null;
  const p = require('./sharpSignals').noVigPower({ home: h, draw: d, away: a }), pp = [p.home, p.draw, p.away][i];
  return Object.values(q).filter(v => Array.isArray(v) && Number(v[i]) * pp > 1).length;
}

const resultOf = (sel, score) => { const m = /^(\d+)-(\d+)$/.exec(String(score || '')); if (!m) return null; const o = +m[1] > +m[2] ? 'home' : +m[1] === +m[2] ? 'draw' : 'away'; return o === sel ? 'won' : 'lost'; };

/** Puro: scarto del valore alla chiusura e della resa, valore alla chiusura nella prima e nella seconda meta' (in ordine di tempo). */
function spread(clvs, rets, clvByTime) {
  const sd = a => { if (a.length < 2) return null; const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };
  const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null, h = Math.floor(clvByTime.length / 2);
  return { clvSd: sd(clvs), roiSd: sd(rets), clvHalf1: mean(clvByTime.slice(0, h)), clvHalf2: mean(clvByTime.slice(h)), half1N: h, half2N: clvByTime.length - h };
}

/** Puro: profilo delle partite buone (valore alla chiusura > 0) e ottime (buone e vinte), per caratteristica. */
/** only (26/12): fa solo i gruppi con quei nomi (⚡ Decisioni ne guarda uno per regola: prima li contava tutti ogni volta). */
function summarize(rows, { only = null } = {}) {
  const all = rows.map(r => ({ ...r, odd: Number(r.odd), edge: Number(r.edge_pct), p: Number(r.win_prob) || null, clv: r.clv_pct == null ? null : Number(r.clv_pct), h: Number(r.hours_before), ba: r.books_above == null ? null : Number(r.books_above), pr: r.pin_rise == null ? null : Number(r.pin_rise), sb: r.sbo_edge == null ? null : Number(r.sbo_edge), sbNew: T(r.seen_at) >= T(SBO.since), iab: r.iab_pick || null, sboPick: r.sbo_pick || null }));
  // 7/12 (Christian, "si"): quante ⭐ dello stesso girone nello stesso giorno. Il 15/11 e il 6/12 (Serie D girone I, 5 e 8 ⭐):
  // dalla 4ª in poi 5 vinte su 13 (6,4 attese), -17%. Se Pinnacle sbaglia un girone, sbagliano tutte: si misura verso le 100.
  const isStar = r => r.is_fav === true && !r.is_draw && r.edge >= 5 && r.odd >= 1.6 && r.odd <= 3;
  const koFmt = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' }), koRome = r => Number(koFmt.format(new Date(r.commence_time)));
  for (const r of all) r.bk = bookKey(r.book);   // 7/12: "Snai" e "snai" erano due siti diversi nei conti
  const byGroup = {};
  for (const r of all) if (isStar(r)) { const k = `${new Date(r.commence_time).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })}|${r.league}`; (byGroup[k] = byGroup[k] || []).push(r); }
  for (const g of Object.values(byGroup)) g.sort((a, b) => b.edge - a.edge).forEach((r, i) => { r.grRank = i + 1; });
  const done = all.filter(r => r.result === 'won' || r.result === 'lost');
  const grp = (label, f) => {
    const a = all.filter(f), d = done.filter(f), c = a.filter(r => r.clv !== null), w = d.filter(r => r.result === 'won').length;
    const good = c.filter(r => r.clv > 0), top = d.filter(r => r.clv !== null && r.clv > 0 && r.result === 'won');
    const pnl = d.reduce((s, r) => s + (r.result === 'won' ? r.odd - 1 : -1), 0);
    return { label, n: a.length, settled: d.length, won: w, expected: d.reduce((s, r) => s + (r.p || 0), 0), roiPct: d.length ? 100 * pnl / d.length : null,
      measured: c.length, avgClvPct: c.length ? c.reduce((s, r) => s + r.clv, 0) / c.length : null, goodPct: c.length ? 100 * good.length / c.length : null,
      topPct: d.length ? 100 * top.length / d.length : null,
      // 29/11: come si muove Pinnacle dopo il segnale (valore alla chiusura meno vantaggio al segnale, in punti): sotto zero = il vantaggio si restringe
      movePts: c.length ? c.reduce((s, r) => s + (r.clv - r.edge), 0) / c.length : null,
      // ⚡ 17/12 (Christian: "prepara"): quanto e' sicuro il valore alla chiusura (scarto, due meta' nel tempo) e quanto oscilla la resa,
      // per decidere quando un'idea e' pronta (services/decisioni.js) invece di aspettare sempre 100 partite
      ...spread(c.map(r => r.clv), d.map(r => (r.result === 'won' ? r.odd - 1 : -1) * 100), c.slice().sort((x, y) => T(x.seen_at) - T(y.seen_at)).map(r => r.clv)) };
  };
  const groups = [
    ['Tutte', () => true],
    ['⭐ Canone (favorita, no X, vantaggio 5%+, quota ≤3)', r => r.canon],
    // 30/11 (Christian): il piano B si misura su TUTTI i segnali che rispondono alla regola (non solo quelli mostrati dal 28/11)
    ['🅱️ Piano B', r => r.plan_b || (r.is_fav === true && !r.is_draw && r.edge >= 3 && r.edge < 5 && r.odd >= 1.6 && r.odd <= 3)], ['🎈 Svago', r => r.svago],
    ['Favorita di Pinnacle', r => r.is_fav === true], ['Non favorita', r => r.is_fav === false && !r.is_draw], ['Pareggio', r => r.is_draw],
    ['🤝 IA e Pinnacle d\'accordo', r => r.agree_ai === true && r.agree_pin === true], ['Solo IA d\'accordo', r => r.agree_ai === true && r.agree_pin === false],
    ['Solo Pinnacle d\'accordo', r => r.agree_ai === false && r.agree_pin === true], ['Nessuno d\'accordo', r => r.agree_ai === false && r.agree_pin === false],
    ['Quota 1,60–2', r => r.odd >= 1.6 && r.odd < 2], ['Quota 2–3', r => r.odd >= 2 && r.odd <= 3], ['Quota 3–4', r => r.odd > 3 && r.odd <= 4], ['Quota oltre 4', r => r.odd > 4],
    ['Vantaggio 2–5%', r => r.edge >= 2 && r.edge < 5], ['Vantaggio 5–8%', r => r.edge >= 5 && r.edge < 8], ['Vantaggio 8–12%', r => r.edge >= 8 && r.edge < 12], ['Vantaggio 12%+', r => r.edge >= 12],
    ['📈 Mercato a favore', r => r.market_dir === 'con'], ['📉 Mercato contro', r => r.market_dir === 'contro'],
    ['Meno di 6 ore prima', r => r.h < 6], ['6–24 ore prima', r => r.h >= 6 && r.h < 24], ['Più di 24 ore prima', r => r.h >= 24],
    ['🏆 Coppe', r => r.cup], ['Campionati', r => !r.cup],
    // 2/12 (backup di Christian): favorite a quota 2,50-3 +31% su 91, stabile nei due periodi: si misura verso le 100
    ['⭐ Favorita a quota 2,50–3', r => r.is_fav === true && !r.is_draw && r.edge >= 3 && r.odd >= 2.5 && r.odd <= 3],
    // 5/12 (backup): la proposta e' dare piu' peso SOLO alle favorite 8-12% (quota 1,60-3, mai pareggio): "Vantaggio 8-12%" contava
    // anche pareggi e sfavorite (93 contro 35 favorite). Si misura questa, verso le 100
    ['⭐ Favorita 8–12%', r => r.is_fav === true && !r.is_draw && r.edge >= 8 && r.edge < 12 && r.odd >= 1.6 && r.odd <= 3],
    // ⚡ 17/12: il confronto per le ⭐ 8-12%: le ⭐ normali (vantaggio 5-8%)
    ['⭐ Favorita 5–8%', r => r.is_fav === true && !r.is_draw && r.edge >= 5 && r.edge < 8 && r.odd >= 1.6 && r.odd <= 3],
    // 7/12: la 4ª ⭐ e oltre dello stesso girone nello stesso giorno (in ordine di vantaggio), contro le prime 3
    ['⭐ 4ª e oltre dello stesso girone', r => r.grRank >= 4], ['⭐ Prime 3 del girone', r => r.grRank >= 1 && r.grRank <= 3],
    // 7/12 (Christian, "si"): quando la ⭐ e' trovata (meno di 2 ore dal via: 13 vinte su 37, 18,4 attese, -21%) e su che sito
    ['⭐ trovata a meno di 2 ore dal via', r => isStar(r) && r.h < 2], ['⭐ trovata da 2 ore in su', r => isStar(r) && r.h >= 2],
    ['⭐ su 888sport', r => isStar(r) && r.bk === '888sport_it'], ['⭐ su Snai', r => isStar(r) && r.bk === 'snai'],
    ['⭐ su Eurobet', r => isStar(r) && r.bk === 'eurobet'], ['⭐ su Goldbet', r => isStar(r) && r.bk === 'goldbet'],
    // 5/12: i dati nuovi (si leggono nella tabella della Banca dati IA)
    ['⏱️ Quota ancora buona alla chiusura', r => r.close_ok === true],
    ['⏱️ Quota già scesa alla chiusura', r => r.close_ok === false],
    ['✍️ Giocate da te', r => r.played === true],
    ['🚫 Non giocate: quota scesa', r => r.skip_reason === 'quota'],
    ['📅 Weekend', r => Number(r.weekday) >= 6],
    ['📅 Feriali', r => Number(r.weekday) >= 1 && Number(r.weekday) <= 5],
    ['🏟️ Campionati principali', r => r.major === true],
    ['🏟️ Serie minori', r => r.major === false],
    // 13/12 (Christian: "prepara 3"): Pinnacle aveva gia' alzato la nostra scelta di almeno 1 punto nelle 6 ore prima (niente pareggi). A 400 si decide.
    // 🎯 13/12 sera (Christian): le Sicure dal giorno del gruppo (sulla carta, tutte quelle che rispondono alla regola) e la stessa regola su tutto l'archivio
    ['🎯 Sicure', r => r.sicura === true], ['🎯 Sicure (regola su tutto l\'archivio)', r => r.is_fav === true && !r.is_draw && r.odd >= 1.4 && r.odd < 1.8 && r.edge >= 3],
    // 15/12: nel Cervello sotto 1,50 i segnali vincevano meno del previsto (23 su 29,9 attese): le Sicure divise in due fasce
    ['🎯 Sicure a quota 1,40–1,50', r => r.is_fav === true && !r.is_draw && r.odd >= 1.4 && r.odd < 1.5 && r.edge >= 3],
    ['🎯 Sicure a quota 1,50–1,80', r => r.is_fav === true && !r.is_draw && r.odd >= 1.5 && r.odd < 1.8 && r.edge >= 3],
    // 15/12 (Christian: "2"): lo storico dice che le favorite in casa vincono piu' di quanto dice Pinnacle: casa contro trasferta
    ['🎯 Sicure in casa', r => r.is_fav === true && !r.is_draw && r.selection === 'home' && r.odd >= 1.4 && r.odd < 1.8 && r.edge >= 3],
    ['🎯 Sicure in trasferta', r => r.is_fav === true && !r.is_draw && r.selection === 'away' && r.odd >= 1.4 && r.odd < 1.8 && r.edge >= 3],
    ['⭐ in casa', r => isStar(r) && r.selection === 'home'], ['⭐ in trasferta', r => isStar(r) && r.selection === 'away'],
    // 🅢 15/12 (Christian: "si"): SBOBet come secondo giudice delle ⭐. D'accordo = anche contro SBOBet la quota vale almeno il 2% in piu'
    ['🅢 ⭐ con SBOBet d\'accordo', r => isStar(r) && r.sb !== null && r.sb >= SBO.agree], ['🅢 ⭐ con SBOBet contro', r => isStar(r) && r.sb !== null && r.sb < SBO.agree],
    ['🅢 ⭐ senza SBOBet', r => isStar(r) && r.sbNew && r.sb === null],
    // 🕐 16/12: finestra dei feriali a 12 ore. ⭐ e Sicure viste a piu' di 6 ore dal via: a 1 € finche' non si misura
    // 🌙 19/12 (backup del 18/12: dalle 18 −3% su 35, valore alla chiusura +4,6% contro +6,8%): in prova in ⚡ Decisioni
    ['🌙 ⭐ calcio d\'inizio dalle 18', r => isStar(r) && koRome(r) >= 18], ['☀️ ⭐ calcio d\'inizio prima delle 18', r => isStar(r) && koRome(r) < 18],
    // ⚖️ 19/12: i tre giudici (Pinnacle e' gia' d'accordo per definizione: le ⭐ sono sul suo favorito)
    // 🤖 20/12 (Christian: «prepara»): IA Bet su TUTTE le partite (le 4 righe della IA vecchia restano nei dati per «Già decise», non in tabella)
    ['🤖 IA Bet d\'accordo', r => r.iab != null && r.iab === r.selection], ['🤖 IA Bet contro', r => r.iab != null && r.iab !== r.selection],
    // 🧭 21/12 (Christian: «ok fatto»): quarto giudice in prova (OddsPapi): la nostra quota vale anche contro Singbet / Betfair Exchange?
    ['🧭 ⭐ con Singbet d\'accordo', r => r.canon && r.sing_edge != null && Number(r.sing_edge) >= 0], ['🧭 ⭐ con Singbet contro', r => r.canon && r.sing_edge != null && Number(r.sing_edge) < 0],
    ['🧭 🎯 e 👑 con Singbet d\'accordo', r => !r.canon && r.sing_edge != null && Number(r.sing_edge) >= 0], ['🧭 🎯 e 👑 con Singbet contro', r => !r.canon && r.sing_edge != null && Number(r.sing_edge) < 0],
    ['🧭 🎯 e 👑 con Betfair d\'accordo', r => !r.canon && r.bf_edge != null && Number(r.bf_edge) >= 0], ['🧭 🎯 e 👑 con Betfair contro', r => !r.canon && r.bf_edge != null && Number(r.bf_edge) < 0],
    ['🧭 ⭐ con Betfair d\'accordo', r => r.canon && r.bf_edge != null && Number(r.bf_edge) >= 0], ['🧭 ⭐ con Betfair contro', r => r.canon && r.bf_edge != null && Number(r.bf_edge) < 0],
    ['🤖 ⭐ con IA Bet d\'accordo', r => isStar(r) && r.iab === r.selection], ['🤖 ⭐ con IA Bet contro', r => isStar(r) && r.iab != null && r.iab !== r.selection],
    ['⚖️ ⭐ con tutti e tre d\'accordo', r => isStar(r) && r.iab === r.selection && r.sboPick === r.selection],
    // 🎈 19/12 sera: le due prove sulle Svago (⚡ Decisioni)
    ['🎈 Svago con vantaggio sotto il 3%', r => r.svago && r.edge < 3], ['🎈 Svago a quota sotto 2,20', r => r.svago && r.odd < 2.2],
    ['🕐 ⭐ presto (6–12 ore)', r => isStar(r) && r.h > 6 && r.h <= 12.5], ['🕐 🎯 Sicure presto (6–12 ore)', r => r.sicura === true && r.h > 6 && r.h <= 12.5],
    ['📉 Pinnacle in calo', r => !r.is_draw && r.pr !== null && r.pr >= 1], ['📉 Pinnacle fermo o contro', r => !r.is_draw && r.pr !== null && r.pr < 1],
    ['📉 ⭐ con Pinnacle in calo', r => isStar(r) && r.pr !== null && r.pr >= 1],
    // 📶 20/12 (Christian: «anche la selezione riusciamo a migliorarla?»): le ⭐ per fascia di vantaggio, per puntare in proporzione
    ['⭐ con vantaggio 5–6%', r => isStar(r) && r.edge < 6], ['⭐ con vantaggio 12% e oltre', r => isStar(r) && r.edge >= 12], ['📉 ⭐ con Pinnacle fermo o contro', r => isStar(r) && r.pr !== null && r.pr < 1],
    ['👥 5+ siti sopra Pinnacle', r => r.ba !== null && r.ba >= 5], ['👤 1–2 siti sopra Pinnacle', r => r.ba !== null && r.ba >= 1 && r.ba <= 2],
  ];
  const profile = groups.filter(([l]) => !only || only.has(l)).map(([l, f]) => grp(l, f)).filter(g => g.n > 0);
  if (only) return { profile };
  // identikit: come sono fatte le ottime rispetto a tutte (solo partite chiuse e misurate)
  const meas = done.filter(r => r.clv !== null), tops = meas.filter(r => r.clv > 0 && r.result === 'won');
  const share = (a, f) => a.length ? 100 * a.filter(f).length / a.length : null, avg = (a, f) => a.length ? a.reduce((s, r) => s + f(r), 0) / a.length : null;
  const ident = (f, l) => ({ label: l, top: share(tops, f), all: share(meas, f) });
  const identikit = tops.length ? [
    ident(r => r.is_fav === true && !r.is_draw, 'favorita (non pareggio)'), ...(meas.some(r => r.agree_ai !== null) ? [{ label: 'IA e Pinnacle d\'accordo (dal 28/11)', top: share(tops.filter(r => r.agree_ai !== null), r => r.agree_ai && r.agree_pin), all: share(meas.filter(r => r.agree_ai !== null), r => r.agree_ai && r.agree_pin) }] : []),
    ident(r => r.odd >= 2 && r.odd <= 3, 'quota 2–3'), ident(r => r.edge >= 8 && r.edge < 12, 'vantaggio 8–12%'), ident(r => r.h < 6, 'meno di 6 ore prima'), ident(r => r.cup, 'coppa'),
    { label: 'quota media', top: avg(tops, r => r.odd), all: avg(meas, r => r.odd), num: true }, { label: 'vantaggio medio %', top: avg(tops, r => r.edge), all: avg(meas, r => r.edge), num: true },
  ] : [];
  return { since: all.reduce((m, r) => !m || T(r.seen_at) < T(m) ? r.seen_at : m, null), n: all.length, live: all.filter(r => r.source === 'live').length, settled: done.length,
    measured: meas.length, ottime: tops.length, profile, identikit };
}

/**
 * 💪 7/12 (Christian: "puntare di piu' dove si puo'"): la fascia "⭐ Favorita a quota 2,50–3" (stesso filtro di In osservazione)
 * diventa +25% di puntata quando e' confermata: almeno 100 partite chiuse, resa e valore alla chiusura positivi. Si attiva da sola.
 */
const BOOST = { label: '⭐ Favorita a quota 2,50–3', minSettled: 100, factor: 1.25 };
let boostMemo = null;
function boostFrom(g) {
  const active = !!(g && g.settled >= BOOST.minSettled && g.roiPct > 0 && (g.avgClvPct === null || g.avgClvPct > 0));
  return { active, factor: BOOST.factor, settled: g ? g.settled : 0, need: BOOST.minSettled, roiPct: g ? g.roiPct : null, clvPct: g ? g.avgClvPct : null };
}
async function boost2530(pool, { nowMs = Date.now() } = {}) {
  if (boostMemo && nowMs - boostMemo.at < 3600000) return boostMemo.v;
  const rows = (await pool.query(`SELECT a.*, (SELECT s2.clv_pct FROM italia_signals s2 WHERE s2.event_id = a.event_id AND s2.selection = a.selection AND s2.clv_pct IS NOT NULL ORDER BY s2.created_at LIMIT 1) AS clv_pct
    FROM ai_db a WHERE a.is_fav AND NOT a.is_draw AND a.edge_pct >= 3 AND a.odd >= 2.5 AND a.odd <= 3`)).rows;
  const v = boostFrom((summarize(rows).profile || []).find(x => x.label === BOOST.label));
  boostMemo = { at: nowMs, v };
  return v;
}

/** 17/12 (Christian: "che salvi più velocemente"): tante righe in UNA query (prima una query per riga: con 120 ms a viaggio verso
 *  Supabase, 50 risultati nuovi = 6 secondi). cols: [[nome, tipo sql]], rows: [[id, v1, v2...]]. */
async function setMany(pool, cols, rows, extraSet = '') {
  for (let i = 0; i < rows.length; i += 1000) {
    const part = rows.slice(i, i + 1000), arrs = [part.map(r => Number(r[0])), ...cols.map((_, j) => part.map(r => r[j + 1]))];
    await pool.query(`UPDATE ai_db a SET ${cols.map(([c]) => `${c} = v.${c}`).join(', ')}${extraSet} FROM unnest($1::int[], ${cols.map(([, t], j) => `$${j + 2}::${t}[]`).join(', ')}) AS v(id, ${cols.map(([c]) => c).join(', ')}) WHERE a.id = v.id`, arrs);
  }
}
async function getAidb(pool0) {
  await ensure(pool0);
  // 21/12: se un aggiornamento qui sotto cambia davvero delle righe, la copia in memoria si butta
  const pool = { query: async (...a) => { const r = await pool0.query(...a); if (/^\s*UPDATE/i.test(String(a[0])) && r && r.rowCount) forgetRows(); return r; } };
  // 17/12 (Christian: "più fluido"): i lavori di aggiornamento indipendenti partono insieme (prima 10 viaggi in fila verso il database)
  await Promise.all([
    (async () => {
      // risultati: dalle partite viste (goal_watch), come Bivio e Tutti d'accordo; poi quelli già scritti nei segnali
      const open = (await pool.query(`SELECT a.id, a.selection, g.result_score FROM ai_db a JOIN goal_watch g ON g.event_id = a.event_id AND ${require('./samematch').nearSql('g.commence_time', 'a.commence_time')} WHERE a.result IS NULL AND g.result_score ~ '^[0-9]+-[0-9]+$' AND (g.result_src IS DISTINCT FROM 'mano' OR g.verify IS NOT NULL)`)).rows;
      if (open.length) await setMany(pool, [['result', 'text'], ['result_score', 'text']], open.map(r => [r.id, resultOf(r.selection, r.result_score), r.result_score]), ', settled_at = NOW()');
      await pool.query(`UPDATE ai_db a SET result = s.result, result_score = s.result_score, settled_at = NOW() FROM italia_signals s
        WHERE a.result IS NULL AND s.id = a.signal_id AND s.result IN ('won','lost','void')`).catch(() => null);
      // 1/12 (Christian: Odense-Nordsjaelland corretto da 0-1 a 2-1 nei segnali, ma qui restava 0-1): se un risultato viene CORRETTO
      // nei segnali, la banca dati IA (e quindi Osservatorio e In osservazione) si allinea. Vale l'ultimo risultato scritto per quella partita.
      await pool.query(`UPDATE ai_db a SET result = s.result, result_score = s.result_score, settled_at = NOW()
        FROM (SELECT DISTINCT ON (d.id) d.id AS aid, i.result, i.result_score FROM ai_db d JOIN italia_signals i ON i.event_id = d.event_id AND i.selection = d.selection AND ${require('./samematch').nearSql('i.commence_time', 'd.commence_time')}
              WHERE i.result IN ('won','lost','void') AND i.result_score IS NOT NULL ORDER BY d.id, i.updated_at DESC NULLS LAST, i.settled_at DESC NULLS LAST, i.id DESC) s
        WHERE s.aid = a.id AND a.result IS NOT NULL AND s.result_score IS DISTINCT FROM a.result_score`).catch(e => console.warn('aidb correzioni:', e.message));
    })().catch(e => console.warn('aidb risultati:', e.message)),
    // 29/11: "siti sopra Pinnacle" per le schede che non l'hanno ancora (dalla prima lettura del segnale con le quote), una volta sola
    (async () => {
      const miss = (await pool.query(`SELECT a.id, a.selection, s.quotes, s.pin_h, s.pin_d, s.pin_a FROM ai_db a JOIN LATERAL (SELECT quotes, pin_h, pin_d, pin_a FROM italia_signals s
        WHERE s.event_id = a.event_id AND s.selection = a.selection AND s.quotes IS NOT NULL AND s.pin_h IS NOT NULL ORDER BY s.created_at LIMIT 1) s ON true WHERE a.books_above IS NULL LIMIT 3000`)).rows;
      const up = []; for (const m of miss) { const n = booksAbove(m.quotes, m.selection, { h: m.pin_h, d: m.pin_d, a: m.pin_a }); if (n !== null) up.push([m.id, n]); }
      if (up.length) await setMany(pool, [['books_above', 'int']], up);
    })().catch(e => console.warn('aidb siti sopra:', e.message)),
    fillExtra(pool).catch(e => console.warn('aidb dati in piu:', e.message)),
    fillPinRise(pool).catch(e => console.warn('aidb pinnacle in calo:', e.message)),
    fillSbo(pool).catch(e => console.warn('aidb sbobet:', e.message))
  ]);
  return summary(pool0);
}
// ⚡ 26/12 (Christian: «Analisi e' un po' lenta»): Banca dati, Decisioni e Giudici rifacevano ognuna lo stesso conto (~100 gruppi) sulle
// stesse righe. Ora si fa una volta per ogni lettura delle righe e si butta insieme a loro. Chi lo riceve non lo modifica.
function summary(pool) {
  rawRows(pool); const m = rowsMemo;
  if (!m.sum) { m.sum = loadRows(pool).then(rows => summarize(rows)); m.sum.catch(() => { m.sum = null; }); }
  return m.sum;
}
/** Le righe della banca dati con il valore alla chiusura (anche per le decisioni, che le guardano dalla data di una regola in poi). */
// 📉 21/12 (Christian: «prepara»): Banca dati, Decisioni e Giudici rileggevano ognuna la stessa tabella (~1 MB a volta, su un limite di
// 5 GB al mese). Ora una lettura sola per 2 minuti; si butta a ogni salvataggio e quando la lettura delle quote porta novita'.
const ROWS_MS = 2 * 60000;
let rowsMemo = null;   // { at, pool, p }
function forgetRows() { rowsMemo = null; }
require('./cache').onClear(forgetRows);
// 📉 26/12: dal database arrivano solo le righe cambiate (services/delta.js)
const readRows = pool => require('./delta').read(pool, 'ai_db', { ids: 'SELECT id FROM ai_db ORDER BY commence_time DESC, id DESC LIMIT 20000', base: `SELECT a.*, (SELECT s2.clv_pct FROM italia_signals s2 WHERE s2.event_id = a.event_id AND s2.selection = a.selection AND s2.clv_pct IS NOT NULL ORDER BY s2.created_at LIMIT 1) AS clv_pct,
      (SELECT json_build_array(s3.sbo_h, s3.sbo_d, s3.sbo_a) FROM italia_signals s3 WHERE s3.event_id = a.event_id AND s3.sbo_h IS NOT NULL ORDER BY s3.created_at LIMIT 1) AS sbo3
    FROM ai_db a` });
function rawRows(pool) {
  if (rowsMemo && rowsMemo.pool === pool && Date.now() - rowsMemo.at < ROWS_MS) return rowsMemo.p;
  const m = { at: Date.now(), pool, p: readRows(pool) }; rowsMemo = m;
  m.p.catch(() => { if (rowsMemo === m) rowsMemo = null; });   // un errore non resta in memoria
  return m.p;
}
async function loadRows(pool) {
  const rows = (await rawRows(pool)).map(r => ({ ...r }));   // ognuno la sua copia: chi la usa ci scrive sopra
  // ⚖️ 19/12: il parere di 🤖 IA Bet (calcolato prima della partita) e il favorito di SBOBet, per i gruppi dei tre giudici
  let B = null; try { B = require('./iabet'); } catch (e) { /* facoltativo */ }
  const GS = require('./guess'), SEL = { '1': 'home', X: 'draw', '2': 'away' };
  for (const r of rows) {
    try { const o = B && B.opinion(r); r.iab_pick = o && o.known ? o.pick : null; } catch (e) { r.iab_pick = null; }
    const s = Array.isArray(r.sbo3) ? GS.guessOf(r.sbo3[0], r.sbo3[1], r.sbo3[2]) : null; r.sbo_pick = s ? SEL[s.pick] : null;
  }
  return rows;
}

/** 🅢 15/12: SBOBet secondo giudice. Puro: vantaggio % della quota contro SBOBet senza margine, oppure null. */
const SBO = { since: '2026-12-15T22:30:00Z', agree: 2 };
function sboEdge(odd, selection, h, d, a) {
  h = Number(h); d = Number(d); a = Number(a); const o = Number(odd), i = { home: 'home', draw: 'draw', away: 'away' }[selection];
  if (!i || !(o > 1) || !(h > 1 && d > 1 && a > 1)) return null;
  const p = require('./sharpSignals').noVigPower({ home: h, draw: d, away: a })[i];
  return (o * p - 1) * 100;
}
async function fillSbo(pool) {
  const rows = (await pool.query(`SELECT a.id, a.selection, a.odd, s.sbo_h, s.sbo_d, s.sbo_a FROM ai_db a JOIN LATERAL (SELECT sbo_h, sbo_d, sbo_a FROM italia_signals s
    WHERE s.event_id = a.event_id AND s.selection = a.selection AND s.sbo_h IS NOT NULL ORDER BY s.created_at LIMIT 1) s ON true WHERE a.sbo_edge IS NULL AND a.seen_at >= $1 LIMIT 2000`, [SBO.since])).rows;
  const up = []; for (const r of rows) { const e = sboEdge(r.odd, r.selection, r.sbo_h, r.sbo_d, r.sbo_a); if (e !== null) up.push([r.id, e]); }
  if (up.length) await setMany(pool, [['sbo_edge', 'numeric']], up);
}
const MY = ['888sport_it', 'eurobet', 'goldbet', 'snai'], IDX = { home: 0, draw: 1, away: 2 };
/** Puro: sui siti di Christian la quota era ancora almeno al minimo alla chiusura? null se non misurata. */
function closeOk(closeQuotes, selection, minOdd) {
  const q = typeof closeQuotes === 'string' ? (() => { try { return JSON.parse(closeQuotes); } catch (e) { return null; } })() : closeQuotes;
  const i = IDX[selection], m = Number(minOdd); if (!q || i === undefined || !(m > 1)) return null;
  const v = MY.map(b => q[b] && Number(q[b][i])).filter(x => x > 1); if (!v.length) return null;
  return Math.max(...v) >= m - 1e-9;
}
const MAJOR_RE = '^(Serie A|Serie B|Premier League|Championship|La ?Liga|LaLiga|Segunda|Bundesliga|2\\. Bundesliga|Ligue 1|Ligue 2|Eredivisie|Primeira Liga|Champions League|Europa League|Conference League)';
/** 📉 13/12: "Pinnacle in calo" per le schede gia' iniziate che non l'hanno (dalla prima uscita del segnale e dalla storia di Pinnacle). Una volta sola. */
async function fillPinRise(pool, { nowMs = Date.now() } = {}) {
  const miss = (await pool.query(`SELECT a.id, a.event_id, a.selection, s.created_at FROM ai_db a JOIN LATERAL (SELECT created_at FROM italia_signals s
    WHERE s.event_id = a.event_id AND s.selection = a.selection ORDER BY s.created_at LIMIT 1) s ON true
    WHERE a.pin_rise_done IS NOT TRUE AND a.commence_time < to_timestamp($1::double precision / 1000) LIMIT 3000`, [nowMs])).rows;
  if (!miss.length) return 0;
  const I = require('./italia'), hist = await I.pinHistory(pool, [...new Set(miss.map(m => m.event_id))]);
  if (miss.length) await setMany(pool, [['pin_rise', 'numeric']], miss.map(m => { const v = I.quickRise(m, hist); return [m.id, v === null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10]; }), ', pin_rise_done = TRUE');
  return miss.length;
}
const noClose = new Map();
async function fillExtra(pool) {
  // giorno (1 = lunedi'), ora del calcio d'inizio (ora italiana), campionato principale o no: una volta sola
  await pool.query(`UPDATE ai_db SET weekday = EXTRACT(ISODOW FROM commence_time AT TIME ZONE 'Europe/Rome'), ko_hour = EXTRACT(HOUR FROM commence_time AT TIME ZONE 'Europe/Rome'),
    major = (league ~* '${MAJOR_RE}') WHERE weekday IS NULL AND commence_time IS NOT NULL`);
  // giocata (con la puntata) o non giocata (con il motivo): sempre allineate, anche dopo una cancellazione
  await pool.query(`UPDATE ai_db a SET played = (x.stake IS NOT NULL), played_stake = x.stake, skip_reason = x.reason
    FROM (SELECT a2.id, (SELECT p.stake FROM played_bets p JOIN italia_signals s ON s.id = p.signal_id WHERE s.event_id = a2.event_id AND s.selection = a2.selection ORDER BY p.id LIMIT 1) AS stake,
                 (SELECT k.reason FROM skipped_bets k JOIN italia_signals s ON s.id = k.signal_id WHERE s.event_id = a2.event_id AND s.selection = a2.selection ORDER BY k.id LIMIT 1) AS reason
          FROM ai_db a2 WHERE a2.commence_time > NOW() - INTERVAL '60 days') x
    WHERE x.id = a.id AND (a.played IS DISTINCT FROM (x.stake IS NOT NULL) OR a.played_stake IS DISTINCT FROM x.stake OR a.skip_reason IS DISTINCT FROM x.reason)`).catch(e => console.warn('aidb giocate:', e.message));
  // la quota c'era ancora alla chiusura? (dalle quote lette alla chiusura), una volta sola
  const miss = (await pool.query(`SELECT a.id, a.selection, a.min_odd, s.close_quotes, left(md5(s.close_quotes::text), 16) AS h FROM ai_db a JOIN LATERAL (SELECT close_quotes FROM italia_signals s
    WHERE s.event_id = a.event_id AND s.selection = a.selection AND s.close_quotes IS NOT NULL ORDER BY s.created_at DESC LIMIT 1) s ON true WHERE a.close_ok IS NULL
    AND NOT EXISTS (SELECT 1 FROM unnest($1::int[], $2::text[]) AS k(i, h) WHERE k.i = a.id AND k.h = left(md5(s.close_quotes::text), 16)) LIMIT 3000`, [[...noClose.keys()], [...noClose.values()]])).rows;
  // 26/12: chiusure senza i siti di Christian: si guardano una volta, poi solo se cambiano (si rileggevano a ogni calcolo)
  const up = []; for (const m of miss) { const ok = closeOk(m.close_quotes, m.selection, m.min_odd); if (ok !== null) up.push([m.id, ok]); else if (m.h) noClose.set(Number(m.id), m.h); }
  if (up.length) await setMany(pool, [['close_ok', 'boolean']], up);
}

module.exports = { summary, spread, loadRows, sboEdge, SBO, fillPinRise, boost2530, boostFrom, BOOST, bookKey, ensure, backfill, snapshot, record, summarize, getAidb, resultOf, booksAbove, closeOk, forgetRows };
