/**
 * ⏱️ MISURE DI VELOCITA' (17/12, Christian: "lo voglio più fluido, che salvi più velocemente e non si rompa").
 * Per ogni rotta /api: quante volte, tempo medio e massimo (solo il lavoro del server, non la rete). In piu' il ritardo del
 * "giro" di Node (se un calcolo pesante blocca tutto, qui si vede) e il tempo di andata e ritorno verso il database.
 * Si legge da /api/tracker/perf. Niente dati personali, niente chiavi.
 */
const routes = new Map(), inflight = new Map(), lagEvents = [];   // 17/12: chi era in corso quando il server si e' bloccato
const keyOf = req => String(req.originalUrl || req.url || '').split('?')[0].replace(/\/\d+(?=\/|$)/g, '/:n');
function middleware(req, res, next) {
  const t0 = process.hrtime.bigint(), tok = {}; inflight.set(tok, `${req.method} ${String(req.originalUrl || '').split('?')[0]}${req.headers['x-refresh'] === '1' ? ' (sottofondo)' : ''}`);
  res.on('close', () => inflight.delete(tok));
  res.on('finish', () => {
    inflight.delete(tok);
    try {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6, k = `${req.method} ${keyOf(req)}`.slice(0, 80);
      const bg = req.headers['x-refresh'] === '1' ? ' (in sottofondo)' : ''; const kk = k + bg; const e = routes.get(kk) || { n: 0, ms: 0, max: 0, slow: 0, err: 0 }; e.n++; e.ms += ms; if (ms > e.max) e.max = ms; if (ms > 2000) e.slow++; if (res.statusCode >= 500) e.err++;
      routes.set(kk, e);
    } catch (e) { /* facoltativo */ }
  });
  next();
}
// ritardo del giro di Node: un timer ogni 500 ms; se arriva in ritardo, qualcosa ha bloccato il server
const lag = { max: 0, sum: 0, n: 0, over100: 0 };
let last = Date.now();
const tick = setInterval(() => { const now = Date.now(), d = Math.max(0, now - last - 500); last = now; lag.n++; lag.sum += d; if (d > lag.max) lag.max = d; if (d > 100) lag.over100++;
  if (d > 300) { lagEvents.push({ at: new Date(now).toISOString(), bloccoMs: d, inCorso: [...new Set(inflight.values())].slice(0, 8) }); if (lagEvents.length > 20) lagEvents.shift(); } }, 500);
if (tick.unref) tick.unref();
async function snapshot(pool) {
  const ping = [];
  for (let i = 0; i < 3; i++) { const t = Date.now(); try { await pool.query('SELECT 1'); ping.push(Date.now() - t); } catch (e) { ping.push(null); } }
  const m = process.memoryUsage();
  // 17/12: dove sta il database (solo la regione, mai l'indirizzo completo): 120 ms a query vuol dire regioni diverse da Render
  let dbRegione = null; try { const h = new URL(process.env.DATABASE_URL || '').hostname; const r = h.match(/aws-\d+-([a-z]+-[a-z]+-\d)\.pooler/); dbRegione = r ? r[1] : /supabase\.co$/.test(h) ? 'diretto (regione non nel nome)' : 'altro'; } catch (e) { /* facoltativo */ }
  return {
    dbPingMs: ping, giroNode: { medioMs: lag.n ? Math.round(lag.sum / lag.n) : 0, maxMs: lag.max, bloccatiOltre100ms: lag.over100, ultimiBlocchi: lagEvents.slice(-10) },
    dbRegione, renderRegione: process.env.RENDER_REGION || process.env.RENDER_SERVICE_REGION || null, memoriaMb: Math.round(m.rss / 1e6), avviatoDaMin: Math.round(process.uptime() / 60),
    rotte: [...routes].map(([k, v]) => ({ rotta: k, n: v.n, medioMs: Math.round(v.ms / v.n), maxMs: Math.round(v.max), oltre2s: v.slow, errori: v.err })).sort((a, b) => b.medioMs * b.n - a.medioMs * a.n).slice(0, 40)
  };
}
/** 21/12 (Christian: «controllo approfondito»): il lavoro di sottofondo (IA Bet, lettura quote) compare tra «in corso» nei blocchi,
 *  cosi' se il server si ferma si vede chi e' stato anche quando nessuno sta aprendo il CRM. */
function track(label, fn) {
  const tok = {}; inflight.set(tok, label);
  let p; try { p = Promise.resolve(fn()); } catch (e) { inflight.delete(tok); return Promise.reject(e); }
  return p.finally(() => inflight.delete(tok));
}
module.exports = { middleware, snapshot, track };
