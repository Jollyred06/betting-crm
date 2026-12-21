/**
 * ✅ 21/12/2026: autocontrollo del server. Le pagine con i soldi ora chiedono la chiave: il server le apre da solo e dice
 * SOLO se vanno bene e in quanto tempo, mai i dati. Risposta tenuta 60 secondi.
 */
const CHECKS = [
  ['/api/tracker/italia', j => (j && Array.isArray(j.recent)) || 'segnali mancanti'],
  ['/api/tracker/played', j => (j && Number.isFinite(j.count)) || 'giocate mancanti'],
  ['/api/tracker/guess', j => { const a = j && j.ai; if (!a) return 'IA mancante';
    if (!a.withCal) return 'IA senza storico'; if (!a.withElo) return 'IA senza forza delle squadre (Elo)';
    const w = Object.values(a.weights || {}), s = w.reduce((x, y) => x + y, 0); if (Math.abs(s - 1) > 1e-6) return 'pesi IA non sommano a 1';
    if (Math.min(...w) < 0.01) return 'un esperto IA e\' spento'; return true; }],
  ['/api/tracker/sicure', j => (j && Array.isArray(j.tiers) && j.tiers.length === 5) || 'le piu\' sicure mancanti'],
  ['/api/tracker/calibration', j => (j && !j.error) || 'storico mancante'],
  ['/api/tracker/backtest', j => (j && !j.error) || 'prova sullo storico mancante'],
  ['/api/tracker/forma-test', j => (j && !!j.verdict) || 'prova della forma mancante'],
  ['/api/tracker/casse-siti', j => (j && Array.isArray(j.books)) || 'casse per sito mancanti'],
  ['/api/tracker/bivio', j => (j && !!j.all) || 'bivio mancante'],
  ['/api/tracker/concordi', j => (j && j.since !== undefined) || 'tutti d\'accordo mancante'],
  ['/api/tracker/scalata', j => (j && !j.error) || 'scalata mancante'],
  ['/api/tracker/decisioni', j => (j && Array.isArray(j.ideas)) || 'decisioni mancanti'],
  ['/api/tracker/pagella', j => (j && !j.error) || 'pagella mancante']
];
function getLocal(path, { port = process.env.PORT || 3000, headers = {} } = {}) {
  return new Promise(resolve => {
    const t0 = Date.now(), r = require('http').get({ host: '127.0.0.1', port, path, headers, timeout: 60000 }, res => {
      const b = []; res.on('data', d => b.push(d)); res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(b).toString()); } catch (e) { /* non json */ } resolve({ code: res.statusCode, ms: Date.now() - t0, json }); });
      res.on('error', () => resolve({ code: 0, ms: Date.now() - t0, json: null }));
    });
    r.on('error', () => resolve({ code: 0, ms: Date.now() - t0, json: null })); r.on('timeout', () => r.destroy(new Error('timeout')));
  });
}
let last = null, busy = null;
/** Una pagina alla volta (il server gratuito ha poca potenza). */
async function run({ get = getLocal, headers = require('./readlock').selfHeaders(), nowMs = Date.now() } = {}) {
  const pages = [];
  for (const [path, test] of CHECKS) {
    const r = await get(path, { headers }); let v = r.code === 200 ? false : `errore ${r.code || 'rete'}`;
    if (!v) { try { v = test(r.json); } catch (e) { v = 'risposta strana'; } }
    pages.push({ path, ok: v === true, ms: r.ms, ...(v === true ? {} : { motivo: v }) });
  }
  // la porta e' davvero chiusa? la stessa pagina senza chiave deve rispondere 401
  const shut = await get('/api/tracker/played', { headers: {} });
  return { at: new Date(nowMs).toISOString(), ok: pages.every(p => p.ok), chiusaSenzaChiave: shut.code === 401, pages };
}
function check() {
  if (last && Date.now() - Date.parse(last.at) < 60000) return Promise.resolve(last);
  if (!busy) busy = run().then(r => { last = r; return r; }).finally(() => { busy = null; });
  return busy;
}
module.exports = { run, check, CHECKS };
