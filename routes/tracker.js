const express = require('express');
const router = express.Router();
const pool = require('../db/pool');
const view = require('../services/trackerView');

// Sola lettura (come la dashboard): nessuna chiave, nessuna azione che consumi crediti.
router.get('/overview', async (req, res) => {
  try { res.json(await view.getOverview(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/signals', async (req, res) => {
  try { res.json(await view.getSignals(pool, { status: req.query.status, limit: req.query.limit })); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/scans', async (req, res) => {
  try { res.json(await view.getScans(pool, req.query.limit)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// ✅ 21/12: autocontrollo dopo la pubblicazione: apre le pagine chiuse a chiave e dice solo se vanno bene (mai i dati)
router.get('/verifica', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try { res.json(await require('../services/verifica').check()); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/health', async (req, res) => {
  try { res.json(await view.getHealth(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/runs', async (req, res) => {
  try { res.json(await view.getRuns(pool, req.query.limit)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/config', (req, res) => res.json(view.getConfig()));
router.get('/bankroll', async (req, res) => {
  try { res.json(await view.getBankroll(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/strategies', async (req, res) => {
  try { res.json(await view.getStrategies(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/italia', async (req, res) => {
  try { res.json(await require('../services/italia').getItalia(pool, process.env, req.query.s === 'B' ? 'B' : 'I')); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/advice', async (req, res) => {
  try { res.json(await require('../services/advisor').getAdvice(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// Le mie giocate vere: lettura libera, scrittura e cancellazione con la chiave
router.get('/played', async (req, res) => {
  try {
    // 22/12 (Christian: «Fai il punto 2»): le letture partono tutte insieme (prima 6 viaggi in fila verso il database); un errore resta nella sua parte
    const S = require('../services/scalata'), quiet = p => { p.catch(() => {}); return p; };
    const scP = quiet(Promise.all([pool.query(`SELECT id, day, event_id, league, commence_time, home, away, selection, book, odd, played_odd, played_at, result, result_score FROM scalata_picks ORDER BY commence_time, id`), S.getScalataCassa(pool)]));
    const dcP = quiet(pool.query(`SELECT d.*, ${require('../services/samematch').scoreSql('d')} AS score FROM dc_paper d WHERE d.played_stake > 0 ORDER BY d.commence_time DESC`));
    const coP = quiet(pool.query('SELECT * FROM colpaccio WHERE played_stake > 0 ORDER BY day DESC').then(q => require('../services/colpaccio').withResults(pool, q.rows)));
    const pkP = quiet(require('../services/pacchetto').playedRows(pool));
    const out = await require('../services/played').getPlayed(pool);
    // 30/11 (Christian): anche le giocate della scalata, in un elenco a parte (le casse dei siti le contano gia' da scalata_picks)
    try { const [sr, cassa] = await scP;
      out.scalata = require('../services/italia').scalataItems(S.ladder(sr.rows, { ...(cassa || {}), keepAll: true }).steps).reverse(); } catch (e) { out.scalata = []; }
    // 10/12 (Christian: "nelle giocate vuoi inserire anche le doppie chance ecc?"): doppie chance e colpaccio giocati, a parte
    // (non in items: le casse dei siti li contano gia' da dc_paper e colpaccio)
    const NM = { '888sport_it': '888sport', eurobet: 'Eurobet', goldbet: 'Goldbet', snai: 'Snai' }, pnlOf = (res, odd, st) => res === 'won' ? (odd - 1) * st : res === 'lost' ? -st : res === 'void' ? 0 : null;
    try { const D = require('../services/doppia'), rows = (await dcP).rows;
      out.doppie = rows.map(r => { const res = D.resultOf(r.dc, r.score) || (r.manual_result === 'won' || r.manual_result === 'lost' ? r.manual_result : null), odd = Number(r.played_odd), st = Number(r.played_stake);
        return { kind: 'doppia', id: r.id, event_id: r.event_id, league: r.league, home: r.home, away: r.away, dc: r.dc, book: NM[r.book] || r.book, odd, stake: st, at: r.played_at, commence_time: r.commence_time, score: r.score || null, result: res, pnlEur: pnlOf(res, odd, st) }; });
    } catch (e) { out.doppie = []; }
    try { const rows = await coP;
      out.colpaccio = rows.map(r => { const last = Math.max(...(r.legs || []).map(l => Date.parse(l.commence_time)).filter(Number.isFinite)), res = r.result === 'won' || r.result === 'lost' || r.result === 'void' ? r.result : null;
        return { kind: 'colpaccio', id: r.id, legs: (r.legs || []).map(l => ({ event_id: l.event_id, league: l.league, commence_time: l.commence_time, home: l.home, away: l.away, pick: l.pick, result: l.result })), book: NM[r.book] || r.book, odd: r.odd, stake: r.played_stake, at: r.played_at,
          commence_time: Number.isFinite(last) ? new Date(last).toISOString() : r.played_at, result: res, pnlEur: pnlOf(res, r.odd, r.played_stake) }; });
    } catch (e) { out.colpaccio = []; }
    // 📦 17/12: le Svago del pacchetto dei feriali giocate
    try { out.pacchetto = (await pkP).map(r => ({ kind: 'pacchetto', id: r.id, event_id: r.event_id, league: r.league, home: r.home, away: r.away, selection: r.selection, pick: r.pick, book: r.bookName,
      odd: r.played_odd, stake: r.played_stake, at: r.played_at, commence_time: r.commence_time, score: r.score || null, result: r.result,
      pnlEur: r.result === 'won' ? (r.played_odd - 1) * r.played_stake : r.result === 'lost' ? -r.played_stake : r.result === 'void' ? 0 : null })); } catch (e) { out.pacchetto = []; }
    // ⚖️ 30/12 (Christian: «fare uscire i giudici su tutte le giocate»): un parere per partita, usato da Oggi e da Giocate
    try { out.pareri = await require('../services/pareri').pareri(pool, [...(out.items || []), ...out.scalata, ...out.doppie, ...out.pacchetto, ...out.colpaccio.flatMap(x => x.legs)]); } catch (e) { out.pareri = {}; }
    try { out.gradini = await require('../services/gradini').status(pool, out.items); } catch (e) { out.gradini = null; }   // 📈 31/12
    res.json(out);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/played/:signalId', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json({ success: true, ...(await require('../services/played').addPlayed(pool, Number(req.params.signalId), req.body || {})) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
router.delete('/played/:id', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json({ success: true, ...(await require('../services/played').deletePlayed(pool, Number(req.params.id))) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
// Non giocate (con il motivo): scrittura e cancellazione con la chiave
router.post('/skipped/:signalId', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json({ success: true, ...(await require('../services/played').addSkipped(pool, Number(req.params.signalId), req.body || {})) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
router.delete('/skipped/:id', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json({ success: true, ...(await require('../services/played').deleteSkipped(pool, Number(req.params.id))) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
// Segnali I e B per l'analisi settimanale automatica: sola lettura, niente chiavi e niente dati personali (le giocate vere restano fuori)
router.get('/italia-export', async (req, res) => {
  try {
    const I = require('../services/italia');
    const { rows } = await pool.query(`SELECT id, event_id, phase, created_at, league, home, away, commence_time, selection, book, odd, fair_prob, edge_pct, netwin_odd,
      closing_fair_prob, clv_pct, netwin_clv_pct, close_lag_min, strategy, result, result_score FROM italia_signals ORDER BY id`);
    const prim = new Set(I.primaryRows(rows).map(r => r.id));
    const iAll = rows.filter(r => (r.strategy || 'I') === 'I'), iRows = iAll.filter(r => prim.has(r.id));
    const m1 = I.markFinal(iRows), m2 = I.markFinal2(iAll), m3 = I.markFinal3(iRows), m4 = I.markFinal4(iAll);
    const last = (await pool.query(`SELECT at, kind, quota_remaining FROM italia_requests ORDER BY id DESC LIMIT 1`).catch(() => ({ rows: [] }))).rows[0] || null;
    const reqs = (await pool.query(`SELECT to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(*)::int AS n FROM italia_requests WHERE at > NOW() - INTERVAL '8 days' GROUP BY 1 ORDER BY 1`).catch(() => ({ rows: [] }))).rows;
    const results = (await pool.query(`SELECT at, ok, src, note FROM results_requests ORDER BY id DESC LIMIT 2`).catch(() => ({ rows: [] }))).rows;
    res.json({
      at: new Date().toISOString(), quotaRemaining: last ? last.quota_remaining : null, requestsByDay: reqs, lastResults: results,
      // dup = rilettura vicino al calcio d'inizio di un segnale gia' uscito: esclusa da I, B, F e F3, conta solo per la F2
      signals: rows.map(r => ({ ...r, dup: !prim.has(r.id), f: !!(m1.get(r.id) || {}).final, f2: !!(m2.get(r.id) || {}).final, f3: !!(m3.get(r.id) || {}).final, f4: !!(m4.get(r.id) || {}).final }))
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// ⚽ gol: formula, 💥 Valanga e quote Over/Under sulla carta (solo numeri delle partite, niente giocate)
router.get('/goals', async (req, res) => {
  try { res.json(await require('../services/goals').getGoals(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// prova del formato Over/Under di odss: costa UNA richiesta, solo a mano e con la chiave
router.post('/ou-check', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json(await require('../services/goals').ouCheck(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// prova di tennis e basket sulla carta: costa UNA richiesta, solo a mano e con la chiave
router.post('/sport-check', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json(await require('../services/sports').sportCheck(pool, { sport: String(req.query.sport || ''), market: String(req.query.market || 'moneyline') })); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/sports-list', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json(await require('../services/sports').sportsList(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/auto-played', async (req, res) => {
  try { res.json(await require('../services/autoplay').getAuto(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/calibration', async (req, res) => {
  try { res.json(await require('../services/calib').getCalibration(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// scarico dello storico a mano (parte in sottofondo)
router.post('/history-pin', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  const C = require('../services/calib');
  if (C.isRunning()) return res.json({ success: true, avviato: false, motivo: 'Lo scarico e\' gia\' in corso.' });
  try { await C.ensureCalib(pool); res.json({ success: true, avviato: C.startRefresh(pool, {}) }); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/opinion', async (req, res) => {
  try { res.json(await require('../services/opinion').getOpinions(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/guess', async (req, res) => {
  try { { const g = await require('../services/guess').getGuessCached(pool); res.json(g && g.ai ? { ...g, ai: { ...g.ai, own: undefined } } : g); } } catch (err) { res.status(500).json({ error: err.message }); }
});
// ordine delle chiusure per i segnali delle prossime 24 ore (sola lettura)
router.get('/close-plan', async (req, res) => {
  try { res.json(await require('../services/italia').closePlanToday(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🧪 prova del metodo sullo storico (sola lettura, calcolata una volta e salvata)
router.get('/backtest', async (req, res) => {
  try { res.json(await require('../services/backtest').getBacktest(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 😴 prova dei giorni di riposo sullo storico (29/11, solo misura, gratis)
// 🧮 Kelly corretto dai dati (3/12): quanto vantaggio resta alla chiusura in ogni fascia, ricalcolato ogni settimana
router.get('/kelly-cal', async (req, res) => {
  try { res.json(await require('../services/kellycal').getKellyCal(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🏪 valore alla chiusura sito per sito (3/12): solo misura
router.get('/siti-valore', async (req, res) => {
  try { res.json(await require('../services/kellycal').getBookClv(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/riposo-test', async (req, res) => {
  try { res.json(await require('../services/riposo').getRiposoTest(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🏃 prova della forma sullo storico (solo misura, gratis)
router.get('/forma-test', async (req, res) => {
  try { res.json(await require('../services/forma').getFormaTest(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🧪 prova di altri mercati: UNA richiesta odss, solo a mano e con la chiave
router.post('/market-check', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json(await require('../services/markets').marketCheck(pool, String(req.query.market || ''))); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🔒 le piu' sicure: pronostico IA con la fiducia, per indovinare il piu' possibile (non sono giocate di valore)
router.get('/sicure', async (req, res) => {
  try { res.json(await require('../services/sicure').getSicure(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🎢 prova della martingala sui pareggi sullo storico (solo misura)
router.get('/martingala', async (req, res) => {
  try { res.json(await require('../services/martingala').getMartingala(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🪜 scalata (martingala con il freno a 10, da 0,20) e 📈 cassa per Kelly
// 📋 quanti risultati mancano (per giorno e campionato)
router.get('/coverage', async (req, res) => {
  try { res.json(await require('../services/coverage').getCoverage(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/scalata', async (req, res) => {
  try { const S = require('../services/scalata'), [K, sc] = await Promise.all([S.getKelly(pool), S.getScalata(pool)]); res.json({ ...sc, kellyCassa: K ? K.value : null, kelly: K }); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/scalata/:id/played', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const v = await require('../services/scalata').setPlayed(pool, req.params.id, (req.body || {}).odd, (req.body || {}).book || null); res.json({ success: true, ...v }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
router.post('/scalata/:id/result', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { await require('../services/scalata').setResult(pool, req.params.id, (req.body || {}).result, (req.body || {}).score || null); res.json({ success: true }); } catch (err) { res.status(400).json({ error: err.message }); }
});
router.post('/scalata-cassa', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const b = req.body || {}, SC = require('../services/scalata'); const v = b.withdraw ? await SC.withdrawScalata(pool, b.withdraw) : await SC.setScalataCassa(pool, { cassa: b.cassa, withdrawn: b.withdrawn }); res.json({ success: true, ...v }); } catch (err) { res.status(400).json({ error: err.message }); }
});
router.post('/kelly-cassa', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const v = await require('../services/scalata').setKellyCassa(pool, (req.body || {}).cassa); res.json({ success: true, cassa: v }); } catch (err) { res.status(400).json({ error: err.message }); }
});
// 🏦 casse per sito (21/11): saldo di Goldbet, 888sport, Eurobet aggiornato con le giocate
router.get('/casse-siti', async (req, res) => {
  try { res.json(await require('../services/bookcash').getBookCash(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/casse-siti', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const b = req.body || {}; const v = await require('../services/bookcash').setBookCash(pool, b.book, b.saldo, b.versato); res.json({ success: true, ...v }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
// 📶 traffico verso Supabase dall'ultimo avvio (22/11): chi legge quanti dati
router.get('/perf', async (req, res) => { res.setHeader('Cache-Control', 'no-store'); try { res.json({ ...(await require('../services/perf').snapshot(pool)), sentinella: require('../services/errwatch').snapshot(), copiePronte: require('../services/cache').stats ? require('../services/cache').stats() : null }); } catch (e) { res.status(500).json({ error: e.message }); } });
router.get('/db-traffic', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ ...pool.traffic(), copie: require('../services/sigstore').stats() }); });
// 🏀 sonda basket (1/12): al massimo 3 letture in tutto, poi restituisce il risultato salvato
router.get('/sonda-basket', async (req, res) => {
  try { res.json(await require('../services/sonda').probeBasket(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/sonda-basket2', async (req, res) => {
  try { res.json(await require('../services/sonda').probeBasket2(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🏀 basket sulla carta (1/12)
router.get('/basket', async (req, res) => {
  try { res.json(await require('../services/basket').getBasket(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/avvisi-prova', async (req, res) => {
  try { res.json(await require('../services/alerts').test({ pool })); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🔔 notifiche del browser (5/12): chiave pubblica libera, iscrizione con la chiave del CRM
router.get('/push-key', async (req, res) => {
  try { res.json({ publicKey: await require('../services/webpush').publicKey(pool) }); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/push-sub', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json(await require('../services/webpush').subscribe(pool, (req.body || {}).sub, (req.body || {}).label)); } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
// 6/12: toccata una notifica (lo manda il service worker, che non ha la chiave): segna solo l'ora della prima apertura
router.post('/push-open', async (req, res) => {
  try { const A = require('../services/alerts'), b = req.body || {}, r = Array.isArray(b.seen) ? await A.markSeen(pool, b.seen) : await A.markOpened(pool, b.tag); res.status(r.ok ? 200 : 400).json(r); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🔍 6/12: controlla una quota (maggiorate): 1 credito odss, riusato per 20 minuti
router.post('/check-odd', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const r = await require('../services/oddcheck').check(pool, req.body || {}); res.status(r.error && !r.choose ? 400 : 200).json(r); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/check-odd/:id/played', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const r = await require('../services/oddcheck').markPlayed(pool, req.params.id, (req.body || {}).stake); res.status(r.error ? 400 : 200).json(r); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/check-odd', async (req, res) => {
  try { res.json(await require('../services/oddcheck').getChecks(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🛡️ 7/12: svago doppia chance
router.post('/doppia/:id/played', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const r = await require('../services/doppia').markPlayed(pool, req.params.id, (req.body || {}).odd); res.status(r.error ? 400 : 200).json(r); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/doppia/:id/result', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const r = await require('../services/doppia').markResult(pool, req.params.id, (req.body || {}).result); res.status(r.error ? 400 : 200).json(r); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/doppia/:id/skip', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json(await require('../services/doppia').markSkipped(pool, req.params.id)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🎰 7/12: colpaccio del weekend
router.post('/colpaccio/:id/played', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const r = await require('../services/colpaccio').markPlayed(pool, req.params.id, (req.body || {}).stake); res.status(r.error ? 400 : 200).json(r); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/colpaccio/:id/skip', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json(await require('../services/colpaccio').markSkipped(pool, req.params.id)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 📦 17/12: pacchetto dei feriali (Svago migliori dell'ora): giocata, saltata, esito a mano
router.post('/pacchetto/:id/played', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const r = await require('../services/pacchetto').markPlayed(pool, req.params.id, (req.body || {}).odd); res.status(r.error ? 400 : 200).json(r); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/pacchetto/:id/skip', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json(await require('../services/pacchetto').markSkipped(pool, req.params.id)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// ✏️ 18/12 (Christian): risultato scritto a mano su una partita (pacchetto, doppie chance, doppietta); la mattina dopo il controllo con quello ufficiale
// ⚖️ 19/12: i tre giudici (Pinnacle, SBOBet, IA Bet): esame di IA Bet e gruppi delle ⭐ nella banca dati
router.get('/giudici', async (req, res) => {
  try {
    const B = require('../services/iabet'), A = require('../services/aidb'); B.ensure(pool);
    const prof = (await A.summary(pool)).profile || [], want = ['⚖️ ⭐ con tutti e tre d\'accordo', '🤖 ⭐ con IA Bet d\'accordo', '🤖 ⭐ con IA Bet contro', '🅢 ⭐ con SBOBet d\'accordo', '🅢 ⭐ con SBOBet contro', '🧭 ⭐ con Singbet d\'accordo', '🧭 ⭐ con Singbet contro', '🧭 ⭐ con Betfair d\'accordo', '🧭 ⭐ con Betfair contro', '🧭 🎯 e 👑 con Singbet d\'accordo', '🧭 🎯 e 👑 con Singbet contro', '🧭 🎯 e 👑 con Betfair d\'accordo', '🧭 🎯 e 👑 con Betfair contro'];
    const IT = require('../services/italia'), [sbo, sboExam, papi, tiri] = await Promise.all([IT.sboStats(pool).catch(() => null), IT.sboExam(pool).catch(() => null), require('../services/oddspapi').stats(pool).catch(() => null), require('../services/tiri').status(pool).catch(() => null)]);
    res.json({ iaBet: B.status(), tiri, sbo, sboExam, papi, groups: want.map(l => prof.find(g => g.label === l) || { label: l, n: 0, settled: 0, measured: 0 }).map(g => ({ label: g.label, n: g.n, settled: g.settled, roiPct: g.roiPct, avgClvPct: g.avgClvPct, measured: g.measured })) });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// ⚡ 19/12: tenuta delle quote per sito (giocate vs «quota scesa»), per Analisi
router.get('/tenuta', async (req, res) => {
  try { res.json(await require('../services/tenuta').get(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/partita/:eventId/risultato', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const b = req.body || {};
    res.json({ success: true, ...(b.clear ? await require('../services/goals').clearManualScore(pool, req.params.eventId) : await require('../services/goals').setManualScore(pool, req.params.eventId, b.homeGoals, b.awayGoals)) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
// 31/12: il risultato scritto a mano e quello della fonte non combaciano: decide Christian
router.post('/partita/:eventId/decidi', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  const k = (req.body || {}).keep; if (typeof k !== 'boolean') return res.status(400).json({ error: 'Scelta mancante' });
  try { res.json({ success: true, ...(await require('../services/goals').decideScore(pool, req.params.eventId, k)) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
router.post('/pacchetto/:id/result', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { const r = await require('../services/pacchetto').markResult(pool, req.params.id, (req.body || {}).result); res.status(r.error ? 400 : 200).json(r); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🏆 6/12: pagella della settimana
router.get('/pagella', async (req, res) => {
  try { res.json(await require('../services/pagella').getPagella(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🗓️ 6/12: ⭐ in anticipo sulla carta
router.get('/anticipo', async (req, res) => {
  try { res.json(await require('../services/anticipo').getAnticipo(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🔭 Osservatorio, parte 1: il diario delle partite (30/11, solo lettura)
router.get('/osservatorio', async (req, res) => {
  try { res.json(await require('../services/osservatorio').getOsservatorio(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 15/12 (Christian: "possibile che esiste solo Pinnacle?"): quali bookmaker esteri ha il nostro fornitore (Betfair, SBOBet...).
// Solo i nomi, mai la chiave; una lettura sola, poi in memoria per 12 ore.
let odssBooks = null;
// 🔎 21/12 (Christian: «verifica la chiave»): il piano TheStatsAPI (chiave gia' su Render) da' le quote Betfair Exchange?
// Una sola richiesta sull'ultima partita scaricata, risultato tenuto 6 ore. Solo i NOMI dei bookmaker, mai la chiave.
let tsCheck = null;
router.get('/thestats-check', async (req, res) => {
  try {
    if (!process.env.THESTATSAPI_KEY) return res.json({ chiave: false, nota: 'THESTATSAPI_KEY non c\'e\' su Render' });
    if (!tsCheck || Date.now() - tsCheck.at > 6 * 3600e3) {
      const m = (await pool.query(`SELECT match_id, utc_date, home_team, away_team FROM xg_matches ORDER BY utc_date DESC LIMIT 1`).catch(() => ({ rows: [] }))).rows[0];
      if (!m) return res.json({ chiave: true, nota: 'nessuna partita in xg_matches da provare' });
      let out;
      try {
        const j = await require('../services/xgDownloader').makeHttp(process.env.THESTATSAPI_KEY)(`/matches/${m.match_id}/odds`);
        const books = ((j && j.data && j.data.bookmakers) || []).map(b => String(b.bookmaker || b.name || '')).filter(Boolean);
        out = { chiave: true, quote: true, partita: `${m.home_team} – ${m.away_team}`, data: m.utc_date, bookmakers: books,
          betfair: books.some(b => /betfair/i.test(b)), betfairExchange: books.some(b => /betfair.*(exchange|ex\b)|exchange/i.test(b)), pinnacle: books.some(b => /pinnacle/i.test(b)) };
      } catch (e) { out = { chiave: true, quote: false, errore: e.status ? `HTTP ${e.status}` : 'rete', nota: e.status === 401 || e.status === 403 ? 'il piano non include le quote, o la chiave non vale' : '' }; }
      tsCheck = { at: Date.now(), out };
    }
    res.json({ ...tsCheck.out, controllatoAlle: new Date(tsCheck.at).toISOString() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/odss-books', async (req, res) => {
  try {
    if (!odssBooks || Date.now() - odssBooks.at > 12 * 3600e3) {
      const I = require('../services/italia'), c = I.cfg(), axios = require('axios');
      if (!c.key) return res.status(400).json({ error: 'manca la chiave odss' });
      const r = await axios.get('https://odss-api.com/api/v1/bookmakers', { headers: { 'x-api-key': c.key }, timeout: 20000 });
      const d = r.data || {}, list = Array.isArray(d) ? d : (d.bookmakers || d.data || []);
      odssBooks = { at: Date.now(), books: list.map(b => typeof b === 'string' ? { key: b } : { key: b.key, name: b.name || b.title || null, playable_it: b.playable_it, country: b.country || null }) };
    }
    const sharp = /pinnacle|betfair|sbo|sing|crown|matchbook|smarkets|circa|betcris|orbit|ps3838|isn|188/i;
    res.json({ n: odssBooks.books.length, sharp: odssBooks.books.filter(b => sharp.test(b.key + ' ' + (b.name || ''))), books: odssBooks.books });
  } catch (err) { res.status(500).json({ error: (err.response && err.response.status) ? `odss ${err.response.status}` : err.message }); }
});
// ⚡ 17/12 (Christian: "prepara"): le idee pronte da decidere (valore alla chiusura) e le regole nate dai dati; decide sempre Christian
router.get('/decisioni', async (req, res) => {
  try { res.json(await require('../services/decisioni').getDecisioni(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/decisioni/:id/:action', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try {
    if (!['applica', 'lascia', 'annulla'].includes(req.params.action)) return res.status(400).json({ error: 'azione sconosciuta' });
    res.json(await require('../services/decisioni').decide(pool, req.params.id, req.params.action));
  } catch (err) { res.status(400).json({ error: err.message }); }
});
router.get('/aidb', async (req, res) => {
  try { res.json(await require('../services/aidb').getAidb(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/concordi', async (req, res) => {
  try { res.json(await require('../services/concordi').getConcordi(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/bivio', async (req, res) => {
  try { res.json(await require('../services/bivio').getBivio(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/migliori', async (req, res) => {
  try { res.json(await require('../services/migliori').getMigliori(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/sicure-paper', async (req, res) => {
  try { res.json(await require('../services/sicurepaper').getSicurePaper(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/dc-paper', async (req, res) => {
  try { res.json(await require('../services/dcpaper').getDcPaper(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🧠 Cervello: dove si vince e dove si perde, per gruppi (sola lettura)
router.get('/brain', async (req, res) => {
  try { res.json(await require('../services/brain').getBrain(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// 🦸 pagella della squadra: chi e' in forma, chi mettere in campo (solo numeri) e approvazione di Christian (con la chiave)
router.get('/team', async (req, res) => {
  try { res.json(await require('../services/team').getTeam(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.post('/team/:key', async (req, res) => {
  if (!require('../services/auth').authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json({ success: true, ...(await require('../services/team').setMember(pool, req.params.key, !!(req.body && req.body.on), { note: req.body && req.body.note })) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});
// 💳 crediti di tutte le piattaforme (solo numeri)
router.get('/credits', async (req, res) => {
  try { res.json(await require('../services/credits').getCredits(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
// copie automatiche giornaliere: elenco libero (solo date e pesi), file con la chiave
router.get('/backups', async (req, res) => {
  try { res.json({ copie: (await require('../services/backup').listBackups(pool)).map(b => ({ id: b.id, at: b.created_at, giorno: b.day, kb: Math.round(b.bytes / 1024) })) }); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/backups/latest', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Chiave non valida' });
  try {
    const f = await require('../services/backup').getBackupFile(pool, /^\d+$/.test(req.query.id || '') ? Number(req.query.id) : null);
    if (!f) return res.status(404).json({ error: 'Nessuna copia automatica ancora: si salva da sola ogni giorno dopo le 3.' });
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="backup_betting_crm_${f.day}_auto.json.gz"`);
    res.send(f.data);
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// Prova di Highlightly (solo numeri di copertura, nessun dato personale; al massimo una lettura ogni 10 minuti)
router.get('/highlightly-check', async (req, res) => {
  try { res.json(await require('../services/highlightly').check(pool, { day: /^\d{4}-\d{2}-\d{2}$/.test(req.query.day || '') ? req.query.day : null })); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/books', async (req, res) => {
  try { res.json(await require('../services/books').getBooks(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/archive', async (req, res) => {
  try { res.json(await require('../services/italia').getArchive(pool, { before: /^\d{4}-\d{2}-\d{2}$/.test(req.query.before || '') ? req.query.before : null, days: Number(req.query.days) || 7 })); }
  catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/learning', async (req, res) => {
  try { res.json(await require('../services/learner').getLearning(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/training', async (req, res) => {
  try { res.json(await require('../services/training').getTraining(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});
router.get('/milestones', async (req, res) => {
  try { res.json(await require('../services/milestones').getMilestones(pool)); } catch (err) { res.status(500).json({ error: err.message }); }
});

// Verifica della chiave per sbloccare i pulsanti della pagina (la chiave resta nel browser, mai nella pagina).
const { authorized } = require('../services/auth');
router.post('/auth-check', (req, res) => authorized(req) ? res.json({ ok: true }) : res.status(401).json({ ok: false, error: 'Chiave non valida' }));

// Risultato a mano di un segnale ancora in attesa (protetto dalla chiave): chiude il segnale e muove il bankroll come l'esito automatico.
router.post('/signals/:id/result', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try {
    const out = await require('../services/settler').settleManual(pool, Number(req.params.id), req.body && req.body.homeGoals, req.body && req.body.awayGoals);
    let tappe = []; try { tappe = await require('../services/milestones').checkMilestones(pool); } catch (e) { /* tabella non ancora creata */ }
    res.json({ success: true, ...out, tappe });
  }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});

// Risultato a mano di un segnale italiano (strategia I o B), protetto dalla chiave: gol dei 90 minuti, si puo' correggere.
router.post('/italia/:id/result', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json({ success: true, ...(await require('../services/results').settleItaliaManual(pool, Number(req.params.id), req.body && req.body.homeGoals, req.body && req.body.awayGoals, { voided: !!(req.body && req.body.void) })) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});

// ⏸️ 19/12: partita rinviata, il sito ha gia' restituito la puntata: si chiude subito come rimborsata
router.post('/italia/:id/rimborso', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json({ success: true, ...(await require('../services/results').refundArrived(pool, Number(req.params.id))) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});

// 🔍 il risultato scritto a mano era giusto (diverso da quello ufficiale): si tiene e non si ricontrolla
router.post('/italia/:id/keep', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Chiave non valida o mancante' });
  try { res.json({ success: true, ...(await require('../services/results').keepManual(pool, Number(req.params.id))) }); }
  catch (err) { res.status(err.status || 500).json({ error: err.message }); }
});

// Copia di sicurezza di tutti i dati che non si possono riscaricare (protetta dalla chiave).
router.get('/backup.json', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Chiave non valida' });
  try {
    const b = await require('../services/backup').buildBackup(pool);
    // 8 novembre 2026: nel nome anche l'ora di Roma (piu' copie nello stesso giorno non si confondono) e mai dalla cache del telefono
    const hm = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(b.creato)).replace(':', '-');
    const name = `backup_betting_crm_${b.creato.slice(0, 10)}_${hm}.json`;
    res.setHeader('Cache-Control', 'no-store');
    // compressa di base (circa un decimo del peso); ?plain=1 per il file normale
    if (req.query.plain === '1') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      return res.send(Buffer.from(JSON.stringify(b)));
    }
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.gz"`);
    res.send(await require('../services/backup').gzipJson(b, { pauseMs: 2 }));   // 22/12: a pezzi, il CRM intanto risponde
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Esportazione completa dei segnali: protetta dalla chiave (e' un file pesante e serve solo a te).
router.get('/export.csv', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Chiave non valida' });
  try {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="segnali_tracker.csv"');
    res.send(await view.signalsCsv(pool));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
