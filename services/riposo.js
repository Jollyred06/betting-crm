/**
 * 😴 PROVA DEI GIORNI DI RIPOSO SULLO STORICO (29 novembre 2026, chiesto da Christian: "altri indici che Pinnacle non ha").
 * Domanda: una squadra riposata (6+ giorni) contro una stanca (3 giorni o meno, partita ravvicinata) vince piu' di quanto dice
 * Pinnacle? Per ogni partita, in ordine di tempo, i giorni dall'ultima partita di ciascuna squadra NELLO STORICO (solo campionato:
 * le coppe non ci sono, quindi alcune "stanche" sfuggono). Dopo 14+ giorni (inizio stagione, soste) la squadra non conta.
 * Misura: vinte contro attese (Pinnacle senza margine) e rendimento giocando la riposata alla quota di Pinnacle, nel complesso,
 * nei due periodi (prima e dopo) e tra campionati maggiori e minori. Solo misura: non cambia nessuna regola.
 */
const { noVigPower } = require('./sharpSignals');
const SELS = ['home', 'draw', 'away'];
const MAJOR = new Set(['SA', 'PL', 'BL1', 'PD', 'FL1', 'E0', 'SP1', 'I1', 'D1', 'F1']);   // codici dello storico (SA, PL...) e di football-data.co.uk
const DAY = 86400000;
// 29/11: il database restituisce le date come oggetti Date ("Sun Nov 29 ..."): leggerle come testo le mandava tutte nel 2001
const dayMs = v => { const t = v instanceof Date ? Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()) : Date.parse(String(v).slice(0, 10)); return Number.isFinite(t) ? t : NaN; };
const restClass = d => (d == null || d >= 14 ? null : d <= 3 ? 'corta' : d <= 5 ? 'media' : 'normale');

function newGroup() { return { n: 0, won: 0, exp: 0, ret: 0 }; }
function addTo(g, won, p, odd) { g.n++; g.won += won ? 1 : 0; g.exp += p; g.ret += won ? odd - 1 : -1; }
function outGroup(g) {
  const z = g.n ? (g.won - g.exp) / Math.sqrt(Math.max(1e-9, g.exp * (1 - g.exp / g.n))) : null;
  return { n: g.n, won: g.won, expected: Math.round(g.exp * 10) / 10, z: z == null ? null : Math.round(z * 100) / 100, roiPct: g.n ? Math.round(1000 * g.ret / g.n) / 10 : null };
}

/** Parte pura. rows: {match_date, league, home, away, hg, ag, ph, pd, pa}, in qualunque ordine. */
function riposoTest(rows) {
  // tutte le partite (anche senza quote) servono a contare i giorni di riposo; si misurano solo quelle con le quote di Pinnacle
  const hasOdds = r => SELS.every((k, i) => Number([r.ph, r.pd, r.pa][i]) > 1);
  const list = rows.filter(r => r.hg != null && r.ag != null)
    .map(r => ({ ...r, t: dayMs(r.match_date) })).filter(r => Number.isFinite(r.t)).sort((a, b) => a.t - b.t);
  const mid = list.length ? list[Math.floor(list.length / 2)].t : 0;
  const last = new Map();
  const G = { tutte: newGroup(), casa: newGroup(), trasferta: newGroup(), prima: newGroup(), dopo: newGroup(), maggiori: newGroup(), minori: newGroup(), favorita: newGroup(), sfavorita: newGroup() };
  const both = { 'corta-corta': newGroup(), 'normale-normale': newGroup() };   // controllo: casa con lo stesso riposo
  let matches = 0, measured = 0; const days = {};   // controllo di buon senso: quanti giorni di riposo (di solito 6-8 in campionato)
  for (const r of list) {
    matches++;
    const lk = r.league || '', hk = lk + '|' + r.home, ak = lk + '|' + r.away;
    const dh = last.has(hk) ? Math.round((r.t - last.get(hk)) / DAY) : null, da = last.has(ak) ? Math.round((r.t - last.get(ak)) / DAY) : null;
    last.set(hk, r.t); last.set(ak, r.t);
    for (const d of [dh, da]) if (d != null) { const k = d >= 14 ? '14+' : String(d); days[k] = (days[k] || 0) + 1; }
    if (!hasOdds(r)) continue;
    const ch = restClass(dh), ca = restClass(da); if (!ch || !ca) continue;
    measured++;
    const odds = { home: Number(r.ph), draw: Number(r.pd), away: Number(r.pa) }, p = noVigPower(odds);
    const hg = Number(r.hg), ag = Number(r.ag), out = hg > ag ? 'home' : hg === ag ? 'draw' : 'away';
    if (ch === ca && both[ch + '-' + ca]) addTo(both[ch + '-' + ca], out === 'home', p.home, odds.home);
    const side = ch === 'normale' && ca === 'corta' ? 'home' : ca === 'normale' && ch === 'corta' ? 'away' : null;
    if (!side) continue;
    const won = out === side, pp = p[side], odd = odds[side], fav = pp >= Math.max(p.home, p.away);
    for (const g of [G.tutte, side === 'home' ? G.casa : G.trasferta, r.t < mid ? G.prima : G.dopo, MAJOR.has(lk) ? G.maggiori : G.minori, fav ? G.favorita : G.sfavorita]) addTo(g, won, pp, odd);
  }
  const res = Object.fromEntries(Object.entries(G).map(([k, g]) => [k, outGroup(g)]));
  const t = res.tutte, a = res.prima, b = res.dopo;
  // giudizio: almeno 100 partite, sopra le attese nel complesso (z >= 2) e in tutti e due i periodi
  const verdict = t.n < 100 ? 'pochi' : t.z >= 2 && a.z > 0 && b.z > 0 ? 'aiuta' : t.z > 0 && a.z > 0 && b.z > 0 ? 'quasi' : 'no';
  return { matches, measured, days, riposata: res, controllo: Object.fromEntries(Object.entries(both).map(([k, g]) => [k, outGroup(g)])), verdict };
}

const RT_VERSION = 3;
async function getRiposoTest(pool, { force = false } = {}) {
  const C = require('./calib'); await C.ensureCalib(pool);
  if (!force) { const sv = await C.loadState(pool, 'riposo_test').catch(() => null); if (sv && sv.version === RT_VERSION && !C.isRunning()) return sv; }
  const rows = (await pool.query(`SELECT match_date, league, home, away, hg, ag, ph, pd, pa FROM hist_pin WHERE ph IS NOT NULL`)).rows;
  const val = { ...riposoTest(rows), version: RT_VERSION, updatedAt: new Date().toISOString() };
  if (val.matches && !C.isRunning()) await C.saveState(pool, 'riposo_test', val);
  return val;
}

module.exports = { riposoTest, getRiposoTest, restClass, dayMs };
