/**
 * 🔒 21/12/2026 (Christian: «prepara»): anche per LEGGERE serve la chiave del CRM. Prima chiunque avesse l'indirizzo (che sta nel
 * codice pubblico su GitHub) vedeva saldi, giocate e cassa. Regola: tutto chiuso, tranne l'elenco qui sotto, che non contiene
 * ne' soldi ne' giocate (misure tecniche e statistiche dei segnali): serve ai controlli automatici dopo ogni pubblicazione.
 * Le chiamate del server a se stesso mandano la chiave. Si spegne con READ_LOCK=0 su Render (senza ripubblicare).
 */
const OPEN = new Set(['/status', ...['health', 'scans', 'credits', 'advice', 'perf', 'db-traffic', 'push-key', 'giudici', 'aidb', 'coverage', 'verifica'].map(x => '/tracker/' + x)]);
const isOpen = p => OPEN.has(String(p || '').toLowerCase().replace(/\/+$/, ''));

function middleware({ env = process.env, authorized = require('./auth').authorized } = {}) {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();   // le scritture hanno gia' il loro controllo
    if (env.READ_LOCK === '0' || !env.RUN_SECRET_KEY || isOpen(req.path) || authorized(req)) return next();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(401).json({ error: 'Serve la chiave del CRM' });
  };
}
/** Intestazione per le chiamate del server a se stesso (ripreparazione delle pagine, autocontrollo). */
const selfHeaders = (env = process.env) => (env.RUN_SECRET_KEY ? { 'x-run-key': env.RUN_SECRET_KEY } : {});

module.exports = { middleware, isOpen, selfHeaders, OPEN };
