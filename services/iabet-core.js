'use strict';
/**
 * 🤖 IA BET — il nucleo (19/12/2026, Christian: «fai IA BET intelligentissimo con tutti i dati che abbiamo a disposizione»).
 * Un motore che NON guarda mai le quote: impara solo dalle partite giocate e si aggiorna a ogni risultato.
 * I suoi esperti:
 *  1. Poisson «veloce»: attacco e difesa di ogni squadra, si sposta molto a ogni partita (segue la forma del momento)
 *  2. Poisson «lento»: stessa cosa, si sposta poco (la forza di fondo)
 *     - tutti e due imparano dai gol e, dove ci sono, dai tiri in porta (meno «fortunati» dei gol: dicono prima chi gioca meglio)
 *     - ogni campionato ha la sua media gol in casa e fuori; Dixon-Coles corregge i risultati bassi (0-0, 1-1)
 *  3. Elo: punteggio che sale con le vittorie e scende con le sconfitte, pesato per lo scarto
 *  4. Riposo: giorni dall'ultima partita di ognuna (stanchezza, partite ravvicinate)
 *  5. (19/12 sera, Christian: «metterei anche la posizione in classifica») Classifica ricostruita dai risultati di ogni campionato:
 *     distanza in classifica e MOTIVAZIONE (chi lotta per titolo/promozione o salvezza, pesata sulle giornate che mancano)
 *  6. Forma (punti nelle ultime 5), testa a testa tra le due squadre, coppa o campionato
 *  7. xG (gol attesi) dove ci sono: come i tiri in porta, ma piu' precisi
 * Poi IA Bet impara anche QUANTO fidarsi di ognuno (combinatore logistico, addestrato sul passato e provato sugli ultimi 30 giorni).
 * Parte pura: nessuna lettura dal database (la fa services/iabet.js). Parametri scelti con l'esame del 17/12 (30.000 partite 2019-26).
 */
const P0 = { lr: 0.06, lrSlow: 0.025, wGoal: 0.5, rho: -0.06, lrBase: 0.004, newAtt: -0.12, newDef: -0.12, minGames: 6, eloK: 20, eloHome: 65, eloNew: 1450, restCap: 10 };
const DAY = 86400000;

const GENERIC = new Set('fc cf ac as sc ss ssc ssd asd sd cd ud fk sk afc rc ca club calcio football futbol futebol the de di del la le el il lo los las and if bk ik if sv vfl vfb tsv fsv'.split(' '));
/** Chiave di una squadra dal nome: minuscole, senza accenti e senza sigle generiche («FC Porto» = «Porto»). */
function teamKey(name) {
  const w = String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(x => x && !GENERIC.has(x));
  return w.join(' ') || String(name || '').toLowerCase().trim();
}

// 🧹 26/12: donne, giovanili e riserve spesso arrivano con lo stesso nome dei grandi («Stuttgart»): hanno una scheda a parte, cosi' non
// si mescolano. Le amichevoli e le partite abbinate male (una squadra contro se stessa) non insegnano niente: si saltano.
const OTHER = /\b(u ?-?1[5-9]|u ?-?2[0-3]|women|femminile|fem|feminin[oae]?|femenin[oa]|feminine|frauen|ladies|damallsvenskan|elitettan|toppserien|nwsl|wsl|youth|primavera|reserves?|riserve)\b/i;
const MARK = /\b(u ?\d\d|women|w|ladies|femminile|fem|feminino|femenino|frauen|ii|b|reserves?|res)\b/;
const markKey = (league, key) => (OTHER.test(String(league || '')) && !MARK.test(key) ? key + ' ~' : key);
const keyIn = (league, name) => markKey(league, teamKey(name));
const useless = (league, hk, ak) => hk === ak || /friendl|amichev|test match/i.test(String(league || ''));

function poisson(l, k) { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; }
/** Probabilita' 1 X 2 dai gol attesi (Poisson + Dixon-Coles). */
function probs(lh, la, rho = P0.rho) {
  const N = 10, ph = [], pa = [];
  for (let i = 0; i <= N; i++) { ph.push(poisson(lh, i)); pa.push(poisson(la, i)); }
  let h = 0, d = 0, a = 0;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    let p = ph[i] * pa[j];
    if (i === 0 && j === 0) p *= 1 - lh * la * rho; else if (i === 0 && j === 1) p *= 1 + lh * rho;
    else if (i === 1 && j === 0) p *= 1 + la * rho; else if (i === 1 && j === 1) p *= 1 - rho;
    if (i > j) h += p; else if (i === j) d += p; else a += p;
  }
  const s = h + d + a; return [h / s, d / s, a / s];
}

/** Lo stato che impara: squadre (attacco/difesa veloce e lento, Elo, partite, ultima data) e campionati (medie gol). */
function newState(P = P0) { return { P, teams: new Map(), leagues: new Map(), tables: new Map(), h2h: new Map() }; }
const teamOf = (S, k) => { let t = S.teams.get(k); if (!t) { t = { fa: S.P.newAtt, fd: S.P.newDef, sa: S.P.newAtt, sd: S.P.newDef, elo: S.P.eloNew, n: 0, last: null, form: [] }; S.teams.set(k, t); } return t; };
const leagueOf = (S, l) => { let L = S.leagues.get(l); if (!L) { L = { fbh: Math.log(1.45), fba: Math.log(1.15), sbh: Math.log(1.45), sba: Math.log(1.15), conv: 0.32 }; S.leagues.set(l, L); } return L; };
const peek = (S, k) => S.teams.get(k) || { fa: S.P.newAtt, fd: S.P.newDef, sa: S.P.newAtt, sd: S.P.newDef, elo: S.P.eloNew, n: 0, last: null, form: [] };
const CUP = /\b(?:super)?(cup|coppa|copa|pokal|puchar|coupe|kupa|kupasi|beker|ta[cç]a|cupa|trophy|shield|champions|europa|conference|libertadores|sudamericana)\b/i;
const isCup = L => CUP.test(String(L || '')) || /friendl|amichevol|club friendlies/i.test(String(L || ''));
const SEASON_GAP = 40 * DAY;
/** Quale classifica: i nomi dei campionati cambiano da una fonte all'altra (storico, Pinnacle, Highlightly) e "Premier League"
 *  di Pinnacle non dice il paese. Lo storico ha il nome giusto; per le altre fonti vale il campionato in cui le due squadre
 *  stanno gia' giocando insieme. Coppe e amichevoli: nessuna classifica. */
function compOf(m, h, a) {
  const L = String(m.league || '');
  if (isCup(L)) return null;
  if (L.startsWith('h:')) return L;
  if (h.lg && h.lg === a.lg) return h.lg;
  return L.startsWith('w:') ? null : L;
}
/** Classifica del campionato in corso (si azzera dopo una pausa lunga: nuova stagione). */
function tableOf(S, league, t, create = false) {
  let T0 = S.tables.get(league);
  if (T0 && t - T0.last > SEASON_GAP) { if (!create) return null; T0 = null; }
  if (!T0 && create) { T0 = { last: t, teams: new Map() }; S.tables.set(league, T0); }
  return T0 || null;
}
/** Puro: posizione e motivazione di una squadra nella classifica (0..1 di stagione giocata). */
function standing(T0, k) {
  if (!T0 || T0.teams.size < 6) return null;
  const L = [...T0.teams].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.pts - a.pts || b.gd - a.gd), N = L.length, i = L.findIndex(x => x.key === k);
  if (i < 0) return null;
  const me = L[i], total = 2 * (N - 1), late = Math.max(0, Math.min(1, me.gp / total)), rem = Math.max(0, total - me.gp), d = Math.max(3, 1.5 * rem);
  const top = L[0].pts, promo = L[Math.max(0, Math.round(N * 0.2) - 1)].pts, rel = L[Math.max(0, N - 3)].pts;
  const chase = top - me.pts <= d || promo - me.pts <= d, danger = i >= N / 2 && me.pts - rel <= d;
  return { pos: i / (N - 1), mot: chase || danger ? 1 : 0, late };
}
const peekL = (S, l) => S.leagues.get(l) || { fbh: Math.log(1.45), fba: Math.log(1.15), sbh: Math.log(1.45), sba: Math.log(1.15), conv: 0.32 };

/** Gli esperti prima della partita (non cambia nulla). */
function features(S, m) {
  const P = S.P, h = peek(S, m.hk), a = peek(S, m.ak), L = peekL(S, m.league);
  const f = probs(Math.exp(L.fbh + h.fa - a.fd), Math.exp(L.fba + a.fa - h.fd), P.rho);
  const s = probs(Math.exp(L.sbh + h.sa - a.sd), Math.exp(L.sba + a.sa - h.sd), P.rho);
  const rest = t => (t.last === null ? P.restCap : Math.min(P.restCap, Math.max(0, (m.t - t.last) / DAY)));
  // classifica e motivazione (dalla meta' stagione in poi pesa di piu'), forma, testa a testa, coppa
  const T0 = tableOf(S, compOf(m, h, a), m.t), sh = standing(T0, m.hk), sa = standing(T0, m.ak);
  const pos = sh && sa ? sa.pos - sh.pos : 0, mot = sh && sa ? (sh.mot - sa.mot) * Math.max(sh.late, sa.late) : 0;
  const fm = x => (x.form.length ? x.form.reduce((q, v) => q + v, 0) / x.form.length : 1.35);
  const hk2 = m.hk < m.ak ? m.hk + '|' + m.ak : m.ak + '|' + m.hk, H2 = S.h2h.get(hk2), sign = m.hk < m.ak ? 1 : -1;
  const h2h = H2 && H2.length ? Math.max(-2, Math.min(2, sign * H2.reduce((q, v) => q + v, 0) / H2.length)) * Math.min(1, H2.length / 4) / 2 : 0;
  return { f, s, elo: (h.elo - a.elo + P.eloHome) / 400, rest: (rest(h) - rest(a)) / 7, games: Math.min(h.n, a.n), pos, mot, form: (fm(h) - fm(a)) / 3, h2h, cup: isCup(m.league) ? 1 : 0 };
}
const vec = x => [Math.log(x.f[0] / x.f[1]), Math.log(x.f[2] / x.f[1]), Math.log(x.s[0] / x.s[1]), Math.log(x.s[2] / x.s[1]), x.elo, x.rest, x.pos || 0, x.mot || 0, x.form || 0, x.h2h || 0, x.cup || 0, 1];
const NV = 12;
/** Il combinatore: dai 4 esperti alle probabilita' finali 1 X 2. */
function combine(W, x) {
  if (!W) return x.f;
  const v = vec(x), z0 = W[0].reduce((s, w, i) => s + w * v[i], 0), z2 = W[1].reduce((s, w, i) => s + w * v[i], 0), m = Math.max(z0, 0, z2);
  const e0 = Math.exp(z0 - m), e1 = Math.exp(-m), e2 = Math.exp(z2 - m), S = e0 + e1 + e2;
  return [e0 / S, e1 / S, e2 / S];
}

/** Dopo la partita: impara dal risultato (gol e, se ci sono, tiri in porta). */
function update(S, m) {
  const P = S.P, h = teamOf(S, m.hk), a = teamOf(S, m.ak), L = leagueOf(S, m.league);
  let th = m.hg, ta = m.ag;
  if (m.xgh != null && m.xga != null && m.xgh >= 0 && m.xga >= 0) { th = P.wGoal * m.hg + (1 - P.wGoal) * m.xgh; ta = P.wGoal * m.ag + (1 - P.wGoal) * m.xga; }   // xG: il dato migliore
  else if (m.hst != null && m.ast != null && m.hst >= 0 && m.ast >= 0) {
    if (m.hst + m.ast > 0) L.conv += 0.01 * ((m.hg + m.ag) / Math.max(1, m.hst + m.ast) - L.conv);
    th = P.wGoal * m.hg + (1 - P.wGoal) * m.hst * L.conv; ta = P.wGoal * m.ag + (1 - P.wGoal) * m.ast * L.conv;
  }
  const step = (att, def, base, lr, lrB) => {
    const lh = Math.exp(L[base + 'h'] + h[att] - a[def]), la = Math.exp(L[base + 'a'] + a[att] - h[def]);
    const eh = th - lh, ea = ta - la, sh = 1 / Math.max(0.6, lh), sa = 1 / Math.max(0.6, la);
    h[att] += lr * eh * sh; a[def] -= lr * eh * sh; a[att] += lr * ea * sa; h[def] -= lr * ea * sa;
    L[base + 'h'] += lrB * eh * sh; L[base + 'a'] += lrB * ea * sa;
  };
  step('fa', 'fd', 'fb', P.lr, P.lrBase); step('sa', 'sd', 'sb', P.lrSlow, P.lrBase / 2);
  // Elo pesato per lo scarto
  const e = 1 / (1 + 10 ** (-(h.elo - a.elo + P.eloHome) / 400)), sc = m.hg > m.ag ? 1 : m.hg === m.ag ? 0.5 : 0, gd = Math.abs(m.hg - m.ag), mult = gd <= 1 ? 1 : gd === 2 ? 1.5 : (11 + gd) / 8;
  h.elo += P.eloK * mult * (sc - e); a.elo -= P.eloK * mult * (sc - e);
  h.n++; a.n++; h.last = m.t; a.last = m.t;
  // forma (punti delle ultime 5), classifica del campionato, testa a testa
  const ph = m.hg > m.ag ? 3 : m.hg === m.ag ? 1 : 0, pa = m.hg < m.ag ? 3 : m.hg === m.ag ? 1 : 0;
  h.form.push(ph); a.form.push(pa); if (h.form.length > 5) h.form.shift(); if (a.form.length > 5) a.form.shift();
  const comp = compOf(m, h, a);
  if (comp) {
    h.lg = a.lg = comp;
    const T0 = tableOf(S, comp, m.t, true), row = k => { let r = T0.teams.get(k); if (!r) { r = { pts: 0, gp: 0, gd: 0 }; T0.teams.set(k, r); } return r; };
    const rh = row(m.hk), ra = row(m.ak); rh.pts += ph; ra.pts += pa; rh.gp++; ra.gp++; rh.gd += m.hg - m.ag; ra.gd += m.ag - m.hg; T0.last = m.t;
  }
  const hk2 = m.hk < m.ak ? m.hk + '|' + m.ak : m.ak + '|' + m.hk, gdh = (m.hk < m.ak ? 1 : -1) * (m.hg - m.ag);
  const H2 = S.h2h.get(hk2) || []; H2.push(gdh); if (H2.length > 6) H2.shift(); S.h2h.set(hk2, H2);
}

/** Addestra il combinatore (regressione logistica multinomiale) su esempi {x, o} (o = 0 casa, 1 pareggio, 2 fuori). */
function fitCombiner(samples, iters = 250, lr = 0.5) {
  const W = [[1, ...new Array(NV - 1).fill(0)], [0, 1, ...new Array(NV - 2).fill(0)]];
  if (samples.length < 300) return W;
  const V = samples.map(s => vec(s.x));
  for (let it = 0; it < iters; it++) {
    const G = [new Array(NV).fill(0), new Array(NV).fill(0)];
    for (let k = 0; k < V.length; k++) {
      const v = V[k], o = samples[k].o, z0 = W[0].reduce((s, w, i) => s + w * v[i], 0), z2 = W[1].reduce((s, w, i) => s + w * v[i], 0), m = Math.max(z0, 0, z2);
      const e0 = Math.exp(z0 - m), e1 = Math.exp(-m), e2 = Math.exp(z2 - m), S = e0 + e1 + e2;
      for (let i = 0; i < NV; i++) { G[0][i] += (e0 / S - (o === 0)) * v[i]; G[1][i] += (e2 / S - (o === 2)) * v[i]; }
    }
    for (let j = 0; j < 2; j++) for (let i = 0; i < NV; i++) W[j][i] -= lr * G[j][i] / V.length;
  }
  return W;
}

/**
 * Tutto il lavoro: rows = partite chiuse {t, league, hk, ak, hg, ag, hst?, ast?, ev?, pin?} in qualunque ordine.
 * Restituisce lo stato finale (per prevedere le partite future), il combinatore, le previsioni PRIMA di ogni partita con ev
 * (per l'archivio e per misurare) e l'esame sugli ultimi evalDays giorni (combinatore addestrato solo sul prima).
 */
function build(rows, { P = P0, nowMs = Date.now(), evalDays = 30 } = {}) {
  const S = newState(P), list = rows.filter(m => Number.isFinite(m.t) && m.hk && m.ak && Number.isFinite(m.hg) && Number.isFinite(m.ag)).sort((a, b) => a.t - b.t);
  const cut = nowMs - evalDays * DAY, feats = [];
  for (const m of list) { const x = features(S, m); feats.push({ m, x }); update(S, m); }
  const o = m => (m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2);
  const known = f => f.x.games >= P.minGames;
  const train = feats.filter(f => f.m.t < cut && known(f)).slice(-40000).map(f => ({ x: f.x, o: o(f.m) }));
  const W = fitCombiner(train);
  // esame: ultimi evalDays giorni, partite con quota Pinnacle (solo per il confronto: IA Bet non la usa mai)
  const ev = { n: 0, hitIa: 0, hitPin: 0, llIa: 0, llPin: 0, agree: 0, iaRightWhenDiff: 0, pinRightWhenDiff: 0, coverage: 0, total: 0 };
  const preds = [];
  for (const f of feats) {
    const p = combine(W, f.x), k = known(f);
    if (f.m.ev) preds.push([f.m.ev, { h: +p[0].toFixed(4), d: +p[1].toFixed(4), a: +p[2].toFixed(4), known: k }]);
    if (f.m.t < cut) continue;
    if (f.m.ev) { ev.total++; if (k) ev.coverage++; }   // 21/12: «conosce il X%» solo sulle partite che il CRM vede (con Highlightly ce ne sono migliaia mai viste)
    if (!k || !f.m.pin) continue;
    const out = o(f.m), ia = p.indexOf(Math.max(...p)), pin = f.m.pin.indexOf(Math.max(...f.m.pin));
    ev.n++; if (ia === out) ev.hitIa++; if (pin === out) ev.hitPin++; if (ia === pin) ev.agree++;
    else { if (ia === out) ev.iaRightWhenDiff++; if (pin === out) ev.pinRightWhenDiff++; }
    ev.llIa -= Math.log(Math.max(1e-6, p[out])); ev.llPin -= Math.log(Math.max(1e-6, f.m.pin[out]));
  }
  return { S, W, preds, eval: ev, trained: train.length, matches: list.length };
}

/**
 * 🎯 25/12: i tiri e gli xG letti da Highlightly servono davvero? Due IA Bet uguali, una con e una senza quei dati, sulle stesse partite
 * (previsioni fatte sempre PRIMA di ogni partita): solo quelle dove almeno una squadra aveva gia' dati nuovi. Puro.
 */
function provaTiri(rows, opts, minimo = 200) {
  const mine = rows.filter(r => r.hl); if (mine.length < minimo) return null;
  const from = new Map(); for (const r of mine) for (const k of [r.hk, r.ak]) if (!(from.get(k) <= r.t)) from.set(k, r.t);
  const nowMs = (opts && opts.nowMs) || Date.now(), cut = nowMs - ((opts && opts.evalDays) || 30) * DAY;
  const test = rows.filter(r => r.ev && r.t >= cut && ((from.get(r.hk) < r.t) || (from.get(r.ak) < r.t))); if (!test.length) return null;
  const senza = rows.map(r => (r.hl ? { ...r, ...(r.hlS ? { hst: null, ast: null } : {}), ...(r.hlX ? { xgh: null, xga: null } : {}) } : r)), ids = new Set(test.map(r => r.ev));
  const P = L => new Map(build(L, opts).preds.filter(p => ids.has(p[0]))), A = P(rows), B = P(senza);
  const o = { dati: mine.length, n: 0, con: 0, senza: 0, llCon: 0, llSenza: 0 };
  for (const r of test) {
    const a = A.get(r.ev), b = B.get(r.ev); if (!a || !b || !a.known || !b.known) continue;
    const y = r.hg > r.ag ? 'home' : r.hg === r.ag ? 'draw' : 'away', v = p => Math.max(1e-6, y === 'home' ? p.h : y === 'draw' ? p.d : p.a);
    o.n++; if (pickOf(a) === y) o.con++; if (pickOf(b) === y) o.senza++; o.llCon -= Math.log(v(a)); o.llSenza -= Math.log(v(b));
  }
  return o.n ? o : null;
}

/** Previsione di una partita futura con lo stato finale. */
function predict(S, W, { hk, ak, league, t }) {
  const x = features(S, { hk, ak, league, t }), p = combine(W, x);
  return { h: +p[0].toFixed(4), d: +p[1].toFixed(4), a: +p[2].toFixed(4), known: x.games >= S.P.minGames, games: x.games };
}

/** Stato in forma trasportabile (dal worker al server) e ritorno. */
const pack = S => ({ P: S.P, teams: [...S.teams], leagues: [...S.leagues], tables: [...S.tables].map(([k, v]) => [k, { last: v.last, teams: [...v.teams] }]), h2h: [...S.h2h] });
const unpack = o => ({ P: o.P, teams: new Map(o.teams), leagues: new Map(o.leagues), tables: new Map((o.tables || []).map(([k, v]) => [k, { last: v.last, teams: new Map(v.teams) }])), h2h: new Map(o.h2h || []) });
const pickOf = p => (!p ? null : p.h >= p.d && p.h >= p.a ? 'home' : p.a >= p.d ? 'away' : 'draw');

module.exports = { markKey, keyIn, useless, provaTiri, P0, teamKey, probs, newState, features, update, combine, fitCombiner, build, predict, pack, unpack, pickOf, standing, compOf, isCup };
