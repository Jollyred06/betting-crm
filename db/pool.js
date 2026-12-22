const { Pool } = require('pg');
require('dotenv').config();

// 17/12 (Christian: "più fluido, che salvi più velocemente e non si rompa"): limiti espliciti. Una connessione che non arriva in
// 10 secondi o una query che non risponde in 90 si fermano con un errore (prima potevano restare appese e bloccare la pagina).
// Niente statement_timeout lato server: il pooler di Supabase rifiuta i parametri di avvio sconosciuti;
// keepAlive tiene vive le connessioni verso Supabase (meno riconnessioni lente).
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('supabase') ? { rejectUnauthorized: false } : false,
  max: Number(process.env.PG_POOL_MAX) || 10, idleTimeoutMillis: 60000,
  // 22/12 (Christian: «le Analisi ci mettono 5 secondi»): aprire una connessione costa ~0,7 s (contro 0,12 s di una richiesta) e dopo un
  // minuto di calma si chiudevano tutte: chi riapriva il CRM ne aspettava dieci insieme. Quattro restano sempre pronte
  // (non di piu': durante una pubblicazione il server vecchio e il nuovo convivono e Supabase gratuito ne accetta 15).
  min: 4, connectionTimeoutMillis: 10000, keepAlive: true,
  query_timeout: 90000
});
// una connessione caduta (Supabase che chiude le inattive) non deve far cadere il server
if (typeof pool.on === 'function') pool.on('error', e => console.warn('database: connessione persa, se ne apre un\'altra:', e.message));

/**
 * 📶 CONTATORE DEL TRAFFICO (22/11/2026). Supabase gratuito: 5 GB al mese di dati letti; a novembre 13 GB. Ogni lettura si conta
 * (stima dei byte dalle prime righe) per tipo di query, cosi' si vede chi consuma: /api/tracker/db-traffic.
 */
const meter = { since: Date.now(), total: 0, queries: 0, ms: 0, by: new Map() };   // 17/12: anche i tempi (ms) per query
const keyOf = sql => String(sql || '').replace(/\s+/g, ' ').trim().slice(0, 110);
function sizeOf(rows) {
  if (!Array.isArray(rows) || !rows.length) return 60;
  const k = Math.min(rows.length, 40); let s = 0;
  try { s = JSON.stringify(rows.slice(0, k)).length; } catch (e) { s = 200 * k; }
  return Math.round(s / k * rows.length) + 60;
}
const raw = pool.query.bind(pool);
pool.query = function (text, params, cb) {
  const sql = typeof text === 'string' ? text : (text && text.text);
  const t0 = Date.now(), at = new Error(), p = raw(text, params, cb);   // at: da dove parte la richiesta (per la sentinella)
  if (p && typeof p.then === 'function') p.then(r => { try {
    const b = sizeOf(r && r.rows), k = keyOf(sql), ms = Date.now() - t0; meter.total += b; meter.queries++; meter.ms += ms;
    const e = meter.by.get(k) || { n: 0, bytes: 0, ms: 0, max: 0 }; e.n++; e.bytes += b; e.ms += ms; if (ms > e.max) e.max = ms; meter.by.set(k, e);
  } catch (e) { /* facoltativo */ } }, err => { try { require('../services/errwatch').record(err, sql, at.stack); } catch (e) { /* facoltativo */ } });   // 🚨 21/12: errori nascosti
  return p;
};
pool.traffic = () => {
  const h = (Date.now() - meter.since) / 3600000;
  return { since: new Date(meter.since).toISOString(), hours: Math.round(h * 10) / 10, mb: Math.round(meter.total / 1e4) / 100, mbPerDay: h > 0.05 ? Math.round(meter.total / 1e6 / h * 24) : null, queries: meter.queries,
    top: [...meter.by].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 25).map(([sql, v]) => ({ sql, n: v.n, mb: Math.round(v.bytes / 1e4) / 100 })),
    // 17/12: le query che fanno aspettare di piu' (tempo totale) e la media per query
    avgMs: meter.queries ? Math.round(meter.ms / meter.queries) : null,
    slow: [...meter.by].sort((a, b) => b[1].ms - a[1].ms).slice(0, 25).map(([sql, v]) => ({ sql, n: v.n, avgMs: Math.round(v.ms / v.n), maxMs: v.max, totS: Math.round(v.ms / 100) / 10 })) };
};

module.exports = pool;
