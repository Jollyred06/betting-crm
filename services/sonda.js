'use strict';
/**
 * 🏀 SONDA BASKET (1/12/2026, Christian: "parti con la sonda sul basket").
 * Domanda: odss-api ha il basket con Pinnacle e i siti di Christian? Su quali campionati, quante partite, quali mercati?
 * Al massimo 3 letture in tutto (si ricordano nel database): la prima volta legge, le volte dopo restituisce il risultato salvato.
 * Non gioca niente e non tocca il calcio.
 */
const axios = require('axios');
const MAX_CALLS = 3;
const norm = b => { const k = String(b || '').toLowerCase().replace(/[^a-z0-9]/g, ''); return k === '888sportit' ? '888sport' : k; };

/** Puro: dal grezzo delle quote al riassunto. */
function summarize(records, myBooks = ['888sport', 'eurobet', 'goldbet', 'snai']) {
  const ev = new Map(), leagues = new Map(), markets = new Map(), books = new Map(), days = new Map();
  for (const r of records || []) {
    const id = r.event_id || r.id || `${r.home}|${r.away}|${r.commence_time}`;
    if (!ev.has(id)) { ev.set(id, r); const l = r.league || r.competition || r.tournament || '?'; leagues.set(l, (leagues.get(l) || 0) + 1);
      const d = String(r.commence_time || r.start_time || '').slice(0, 10); if (d) days.set(d, (days.get(d) || 0) + 1); }
    const m = [r.market, r.scope, r.period].filter(Boolean).join('/') || '?'; markets.set(m, (markets.get(m) || 0) + 1);
    for (const b of r.bookmakers || []) { const k = norm(b.key || b.name); books.set(k, (books.get(k) || 0) + 1); }
  }
  const top = m => [...m.entries()].sort((a, b) => b[1] - a[1]);
  const withPin = [...ev.values()].filter(r => (r.bookmakers || []).some(b => norm(b.key || b.name) === 'pinnacle')).length;
  const withMine = [...ev.values()].filter(r => (r.bookmakers || []).some(b => norm(b.key || b.name) === 'pinnacle') && (r.bookmakers || []).some(b => myBooks.includes(norm(b.key || b.name)))).length;
  return { records: (records || []).length, events: ev.size, withPinnacle: withPin, withPinnacleAndMine: withMine,
    leagues: top(leagues).slice(0, 15), markets: top(markets).slice(0, 10), bookmakers: top(books), days: top(days).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(0, 8),
    sampleKeys: records && records[0] ? Object.keys(records[0]) : [], sampleBook: records && records[0] && records[0].bookmakers ? records[0].bookmakers[0] : null };
}

async function probeBasket(pool, { http = axios, env = process.env } = {}) {
  const I = require('./italia'), C = require('./calib'); await C.ensureCalib(pool);
  const st = (await C.loadState(pool, 'sonda_basket').catch(() => null)) || { calls: 0, tries: [] };
  if (st.result || st.calls >= MAX_CALLS) return { ...st, note: st.result ? 'risultato salvato (nessuna lettura nuova)' : `già fatte ${st.calls} letture: la sonda è chiusa` };
  const c = I.cfg(env); if (!c.key) return { error: 'ODSS_API_KEY mancante su Render' };
  const save = () => C.saveState(pool, 'sonda_basket', st);
  // 1) elenco degli sport, se il servizio lo offre
  let names = ['basket', 'basketball', 'pallacanestro'];
  try {
    st.calls++; const r = await http.get('https://odss-api.com/api/v1/sports', { headers: { 'x-api-key': c.key }, timeout: 30000 });
    const list = r.data && (r.data.sports || r.data.data || r.data); st.sports = Array.isArray(list) ? list.slice(0, 60) : list;
    const flat = JSON.stringify(st.sports || '').match(/"[^"]*bask[^"]*"/gi); if (flat && flat.length) names = [...new Set([...flat.map(x => x.replace(/"/g, '')), ...names])];
  } catch (e) { st.tries.push({ step: 'sports', error: (e.response && e.response.status) + ' ' + e.message }); }
  await save();
  // 2) quote del basket (al massimo le letture che restano)
  for (const s of names) {
    if (st.calls >= MAX_CALLS) break;
    st.calls++;
    try {
      const rec = await I.fetchOdds(pool, c, { sport: s, market: undefined, limit: 2000 }, 'sonda-basket', http);
      st.tries.push({ sport: s, records: rec.length });
      if (rec.length) { st.result = { sport: s, ...summarize(rec), at: new Date().toISOString() }; break; }
    } catch (e) { st.tries.push({ sport: s, error: (e.response && e.response.status) + ' ' + ((e.response && e.response.data && (e.response.data.error || e.response.data.message)) || e.message) }); }
    await save();
  }
  await save();
  return st;
}

/** 1/12, seconda sonda: dalla mappa gratuita di odss (/coverage/matrix) il mercato del basket e' "moneyline" (vincente,
 *  senza pareggio) e lo quotano Pinnacle, 888sport, Eurobet, Goldbet e Snai. UNA sola lettura mirata, poi resta salvata. */
async function probeBasket2(pool, { http = axios, env = process.env } = {}) {
  const I = require('./italia'), C = require('./calib'); await C.ensureCalib(pool);
  const st = (await C.loadState(pool, 'sonda_basket2').catch(() => null)) || { calls: 0 };
  if (st.calls >= 1) return { ...st, note: 'risultato salvato (nessuna lettura nuova)' };
  const c = I.cfg(env); if (!c.key) return { error: 'ODSS_API_KEY mancante su Render' };
  st.calls = 1; await C.saveState(pool, 'sonda_basket2', st);
  try {
    const rec = await I.fetchOdds(pool, c, { sport: 'basket', market: 'moneyline', bookmakers: 'pinnacle,888sport_it,eurobet,goldbet,snai', limit: 2000 }, 'sonda-basket', http);
    st.result = { sport: 'basket', market: 'moneyline', ...summarize(rec), at: new Date().toISOString() };
  } catch (e) { st.error = (e.response && e.response.status) + ' ' + ((e.response && e.response.data && (e.response.data.error || e.response.data.message)) || e.message); }
  await C.saveState(pool, 'sonda_basket2', st);
  return st;
}

module.exports = { summarize, probeBasket, probeBasket2, MAX_CALLS };
