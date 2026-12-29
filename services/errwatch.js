/**
 * 🚨 21/12/2026 (Christian: «prepara»): sentinella degli errori nascosti. In ~160 punti del CRM un errore non ferma il lavoro (giusto:
 * una parte che manca non deve bloccare il resto), ma cosi' un guasto puo' restare invisibile per giorni (IA Bet senza Highlightly,
 * 19-21/12). Ogni richiesta al database che fallisce passa di qui (db/pool.js), anche se poi il codice la ignora.
 *  - errori di scrittura della richiesta o di dati (codici 42, 22, 23): avviso dalla prima volta, per 24 ore;
 *  - connessioni cadute (Supabase che si sveglia, rete): normali ogni tanto, avviso solo da 10 in un'ora.
 * Solo in memoria: niente letture ne' scritture in piu'. Mai i dati: solo il punto del codice, il codice d'errore e il testo della richiesta.
 */
const DAY = 86400000, HOUR = 3600000, MAX = 60, LINK_MAX = 10;
// innocui: la tabella/colonna c'e' gia', doppione atteso, richiesta annullata
const HARMLESS = new Set(['42P07', '42701', '42710', '23505', '57014']);
const seen = new Map();   // punto|codice -> { where, code, msg, sql, n, first, last }
let links = [];

const isHard = code => /^(42|22|23)/.test(String(code || ''));
function whereOf(stack) {
  const l = String(stack || '').split('\n').find(x => /\/(services|routes|server)[./]/.test(x) && !/errwatch|node_modules|db\/pool/.test(x));
  const m = l && l.match(/((?:services|routes)\/[\w.-]+|server\.js):(\d+)/); return m ? `${m[1]}:${m[2]}` : 'punto non trovato';
}
// 🕐 29/12: le richieste non riuscite con l'ora, il tipo e il punto (le ultime 40 raggruppate per minuto): cosi' si vede con cosa coincidono
let log = [];
const kindOf = (err, code) => { const m = String((err && err.message) || ''); return /timeout exceeded when trying to connect/i.test(m) ? 'connessione non arrivata in 10 s' : /query read timeout/i.test(m) ? 'risposta non arrivata in 90 s'
  : /terminated|closed|ended/i.test(m) ? 'connessione caduta' : /max client|too many|remaining connection/i.test(m) ? 'troppe connessioni' : code ? 'codice ' + code : 'altro'; };   // mai il messaggio intero: potrebbe contenere un dato
function note(err, code, where, nowMs) {
  const at = new Date(Math.floor(nowMs / 60000) * 60000).toISOString(), kind = kindOf(err, code), x = log.find(l => l.at === at && l.kind === kind && l.where === where);
  if (x) x.n++; else { log.push({ at, kind, where, n: 1 }); log = log.slice(-40); }
}
function record(err, sql, stack, nowMs = Date.now()) {
  try {
    const code = (err && err.code) || null; if (HARMLESS.has(code)) return;
    if (!isHard(code)) { links.push(nowMs); links = links.filter(t => nowMs - t < HOUR).slice(-500); note(err, code, whereOf(stack), nowMs); return; }
    const where = whereOf(stack), k = where + '|' + code, x = seen.get(k) || { where, code, n: 0, first: nowMs };
    // il messaggio solo per gli errori di scrittura (nomi di tabelle e colonne); negli altri potrebbe esserci un dato
    x.msg = /^42/.test(code) ? String(err.message || '').slice(0, 140) : 'dato non accettato'; x.sql = String(sql || '').replace(/\s+/g, ' ').trim().slice(0, 110); x.n++; x.last = nowMs;
    seen.delete(k); seen.set(k, x); if (seen.size > MAX) seen.delete(seen.keys().next().value);
  } catch (e) { /* la sentinella non deve mai creare problemi */ }
}
const list = (nowMs = Date.now()) => [...seen.values()].filter(x => nowMs - x.last < DAY).sort((a, b) => b.last - a.last);
/** Gli avvisi per lo stato del CRM (in alto in Oggi e in Altro). */
function alerts(nowMs = Date.now()) {
  const out = [], L = list(nowMs), lk = links.filter(t => nowMs - t < HOUR).length;
  if (L.length) out.push({ level: 'warn', title: 'C\'è un errore nascosto', text: `${L.length === 1 ? 'Un punto del CRM non legge' : `${L.length} punti del CRM non leggono`} i suoi dati: ${L.slice(0, 3).map(x => `${x.where} (${x.code})`).join(', ')}${L.length > 3 ? '…' : ''}. Il resto funziona: mandami lo screenshot.` });
  if (lk >= LINK_MAX) out.push({ level: 'warn', title: 'Database lento a rispondere', text: `${lk} richieste non riuscite nell'ultima ora. Di solito passa da solo: se resta, mandami lo screenshot.` });
  try { const f = require('./iabet').status().fontiFerme; if (f.length) out.push({ level: 'warn', title: 'IA Bet impara con meno dati', text: `Non riesce a leggere: ${f.join(', ')}. Il resto del CRM funziona: mandami lo screenshot.` }); } catch (e) { /* facoltativo */ }
  return out;
}
const snapshot = (nowMs = Date.now()) => ({ errori: list(nowMs).map(x => ({ ...x, first: new Date(x.first).toISOString(), last: new Date(x.last).toISOString() })), connessioniUltimaOra: links.filter(t => nowMs - t < HOUR).length, connessioni: log.filter(l => nowMs - Date.parse(l.at) < 2 * DAY) });
const reset = () => { seen.clear(); links = []; log = []; };
module.exports = { record, list, alerts, snapshot, whereOf, reset };
