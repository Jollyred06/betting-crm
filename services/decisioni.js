'use strict';
/**
 * ⚡ DECISIONI (17/12/2026, Christian: "prepara" — potenziare Banca dati IA, Osservatorio e In osservazione).
 * 1) Le idee si decidono sul VALORE ALLA CHIUSURA (quota presa contro il prezzo giusto di Pinnacle all'ultimo minuto), che si stabilizza
 *    in 30-50 partite, invece di aspettare 100 partite di vinte/perse (che su poche partite sono quasi tutte caso).
 *    Pronta = abbastanza partite misurate E la fascia di sicurezza al 95% tutta sopra (o tutta sotto) la soglia.
 *    Due controlli: la prima e la seconda meta' nel tempo dicono la stessa cosa; la resa non va nettamente contro. Altrimenti si aspetta.
 * 2) Quando un'idea e' pronta arriva UNA notifica; in Analisi: ✅ Applica / ❌ Lascia com'e'. Non cambia niente da sola: decide Christian.
 * 3) Ogni decisione resta scritta (📜 Regole nate dai dati) e si controlla anche dopo: se una regola applicata smette di reggere, avviso.
 */
const Z = 1.96, ZR = 1.645, KEY = 'decisioni', KEY_SENT = 'decisioni_avvisi', NOTIFY_EVERY = 3 * 3600000, WATCH_MIN = 20;

/** Le idee in prova. group = gruppo della Banca dati IA; thr = soglia del valore alla chiusura (%); minN = partite misurate minime. */
const IDEAS = [
  { id: 'fav812', ic: '💪', title: '⭐ Favorita 8–12%', group: '⭐ Favorita 8–12%', thr: 5, minN: 40, now: 'puntata normale',
    question: 'il vantaggio dell\'8–12% resta vero alla chiusura (almeno il 5%)?',
    yes: { text: 'Le ⭐ con vantaggio 8–12% puntano il 25% in più', flag: 'fav812' }, no: { text: 'Nessun aumento: alla chiusura valgono come le ⭐ normali' } },
  { id: 'late2h', ic: '⏱️', title: '⭐ trovate a meno di 2 ore dal via', group: '⭐ trovata a meno di 2 ore dal via', thr: 0, minN: 30, now: '1 €',
    question: 'dal 28/12: hanno valore anche se trovate tardi?',
    yes: { text: 'Tornano a puntata normale', flag: 'late2h' }, no: { text: 'Restano a 1 €: confermato' } },
  { id: 'girone4', ic: '🔁', title: '4ª ⭐ dello stesso girone', group: '⭐ 4ª e oltre dello stesso girone', thr: 0, minN: 20, now: '1 €',
    question: 'dalla 4ª dello stesso girone il valore c\'è ancora?',
    yes: { text: 'Tornano a puntata normale', flag: 'girone4' }, no: { text: 'Restano a 1 €: confermato' } },
  { id: 'presto', ic: '🕐', title: '⭐ presto (6–12 ore prima)', group: '🕐 ⭐ presto (6–12 ore)', thr: 0, minN: 30, now: '1 €',
    question: 'le ⭐ viste a più di 6 ore dal via hanno valore?',
    yes: { text: 'Tornano a puntata normale', flag: 'presto_star' }, no: { text: 'Restano a 1 €: confermato' } },
  { id: 'prestoSic', ic: '🕐', title: '🎯 Sicure presto (6–12 ore prima)', group: '🕐 🎯 Sicure presto (6–12 ore)', thr: 0, minN: 30, now: '1 €',
    question: 'le Sicure viste a più di 6 ore dal via hanno valore?',
    yes: { text: 'Tornano a puntata normale', flag: 'presto_sic' }, no: { text: 'Restano a 1 €: confermato' } },
  { id: 'sera', ic: '🌙', title: '⭐ con calcio d\'inizio dalle 18', group: '🌙 ⭐ calcio d\'inizio dalle 18', thr: 0, minN: 30, now: 'puntata normale',
    question: 'le ⭐ serali hanno valore come le altre?',
    yes: { text: 'Nessun cambio: le ⭐ serali hanno valore' }, no: { text: 'Le ⭐ con calcio d\'inizio dalle 18 vanno a 1 €', flag: 'sera_1e' } },
  { id: 'iabContro', ic: '🤖', title: '⭐ con IA Bet contro', group: '🤖 ⭐ con IA Bet contro', thr: 0, minN: 30, now: 'puntata normale',
    question: 'quando IA Bet (senza quote) non è d\'accordo, la ⭐ ha ancora valore?',
    yes: { text: 'Nessun cambio: IA Bet contro non toglie valore' }, no: { text: 'Quando IA Bet è contro, la ⭐ va a 1 €', flag: 'iab_contro' } },
  { id: 'treAccordo', ic: '⚖️', title: '⭐ con tutti e tre d\'accordo', group: '⚖️ ⭐ con tutti e tre d\'accordo', thr: 5, minN: 30, now: 'puntata normale',
    question: 'con Pinnacle, SBOBet e IA Bet d\'accordo il valore vero sale (almeno il 5%)?',
    yes: { text: 'Le ⭐ con tutti e tre i giudici d\'accordo puntano il 25% in più', flag: 'tre_accordo' }, no: { text: 'Nessun aumento: l\'accordo dei tre non aggiunge valore' } },
  { id: 'sic140', ic: '🎯', title: 'Sicure a quota 1,40–1,50', group: '🎯 Sicure a quota 1,40–1,50', thr: 0, minN: 30, now: 'si giocano',
    question: 'sotto 1,50 c\'è valore?',
    yes: { text: 'Restano: le Sicure partono da 1,40' }, no: { text: 'Le Sicure partono da 1,50', flag: 'sic150' } },
  { id: 'sboContro', ic: '🅢', title: '⭐ con SBOBet contro', group: '🅢 ⭐ con SBOBet contro', thr: 0, minN: 30, now: 'puntata normale',
    question: 'quando SBOBet non è d\'accordo, la ⭐ ha ancora valore?',
    yes: { text: 'Nessun cambio: SBOBet non serve come filtro' }, no: { text: 'Quando SBOBet è contro, la ⭐ va a 1 €', flag: 'sbo_contro' } },
  // 🎈 19/12 sera (Christian: «dalle partite di oggi... calibrare meglio la scelta»; backup del 19/12): svago con vantaggio sotto il 3%
  // −7% su 79 (vinte 39, attese 44), a quota sotto 2,20 −6% su 154; ma il valore alla chiusura resta positivo (+1,4% / +1,9%): si misura, non si toglie a mano
  { id: 'svago3', ic: '🎈', title: '🎈 Svago con vantaggio sotto il 3%', group: '🎈 Svago con vantaggio sotto il 3%', thr: 0, minN: 40, now: 'si giocano a 1 €',
    question: 'sotto il 3% di vantaggio le 🎈 hanno valore vero?',
    yes: { text: 'Nessun cambio: le 🎈 sotto il 3% hanno valore' }, no: { text: 'Le 🎈 partono dal 3% di vantaggio', flag: 'svago_3' } },
  { id: 'svago220', ic: '🎈', title: '🎈 Svago a quota sotto 2,20', group: '🎈 Svago a quota sotto 2,20', thr: 0, minN: 40, now: 'si giocano a 1 €',
    question: 'sotto quota 2,20 le 🎈 hanno valore vero?',
    yes: { text: 'Nessun cambio: le 🎈 sotto 2,20 hanno valore' }, no: { text: 'Le 🎈 partono da quota 2,20', flag: 'svago_220' } },
  // 📉 19/12 sera (Christian: «nessuna miglioria da proporre?» -> «prepara»): Pinnacle in calo sulla nostra scelta +3,9% alla chiusura su 107,
  // fermo o contro +1,4% su 23. Se i professionisti non confermano, forse ha ragione il sito: si misura sulle ⭐
  { id: 'pinContro', ic: '📉', title: '⭐ con Pinnacle fermo o contro', group: '📉 ⭐ con Pinnacle fermo o contro', thr: 0, minN: 30, now: 'puntata normale',
    question: 'se Pinnacle non sta abbassando la quota della nostra scelta, la ⭐ ha ancora valore?',
    yes: { text: 'Nessun cambio: le ⭐ valgono anche senza Pinnacle in calo' }, no: { text: 'Quando Pinnacle è fermo o contro, la ⭐ va a 1 €', flag: 'pin_contro' } },
  // 📶 20/12 (Christian: «anche la selezione...» -> «prepara»): ⭐ al 5–6% +2,4% alla chiusura su 55, al 6–8% +7,5%, dall'8% +8,9%:
  // si punta in proporzione al valore. Soglia +5%: sotto, la ⭐ va all'1% della cassa; sopra il 12%, se regge, al 2,5%
  { id: 'vant56', ic: '📶', title: '⭐ con vantaggio 5–6%', group: '⭐ con vantaggio 5–6%', thr: 5, minN: 40, now: '2% della cassa',
    question: 'le ⭐ con vantaggio 5–6% valgono alla chiusura almeno +5% come le altre?',
    yes: { text: 'Nessun cambio: anche al 5–6% valgono come le altre ⭐' }, no: { text: 'Le ⭐ con vantaggio 5–6% puntano l\'1% della cassa', flag: 'vant56' } },
  { id: 'vant12', ic: '📶', title: '⭐ con vantaggio 12% e oltre', group: '⭐ con vantaggio 12% e oltre', thr: 5, minN: 30, now: '2% della cassa',
    question: 'le ⭐ con vantaggio dal 12% valgono alla chiusura sicuramente più di +5%?',
    yes: { text: 'Le ⭐ con vantaggio dal 12% puntano il 25% in più', flag: 'vant12' }, no: { text: 'Nessun aumento: dal 12% valgono come le altre ⭐' } },
];

/** 📜 Le regole nate dai dati prima di questa pagina (dai commenti nel codice e dalle decisioni prese con Christian). */
const STORIA = [
  { at: '2026-11-25', ic: '⭐', title: 'Le ⭐ solo sul favorito di Pinnacle', nums: 'prova a ritroso: favorito +6,4% di valore alla chiusura, non favorito +4,1%' },
  { at: '2026-12-02', ic: '🔭', title: 'Il pareggio probabile non è un motivo per scartare', nums: 'favorite con pareggio al 30%+: resa +37%, stabile nei due periodi' },
  { at: '2026-12-06', ic: '🅱️', title: 'Piano B fermato', nums: '+0% su 161 partite: vince quanto dice Pinnacle' },
  { at: '2026-12-07', ic: '💪', title: 'Fascia 2,50–3: +25% quando confermata', nums: 'resa +31% su 91, stabile nei due periodi: si attiva da sola a 100 partite' },
  { at: '2026-12-08', ic: '⏱️', title: '⭐ trovate a meno di 2 ore e 4ª dello stesso girone a 1 €', nums: 'meno di 2 ore −23% su 38 (le altre +34% su 108); dalla 4ª del girone −41% su 7' },
  { at: '2026-12-13', ic: '🔭', title: 'Vantaggio sopra il 12% a puntata normale', nums: 'non sono quote sbagliate: valore alla chiusura +13,6% su 17' },
  { at: '2026-12-13', ic: '🎯', title: 'Nascono le 🎯 Sicure', nums: 'la regola su tutto l\'archivio: favorita a quota 1,40–1,80 con valore, resa positiva' },
  { at: '2026-12-15', ic: '🤝', title: 'IA e Pinnacle d\'accordo: nessuna regola', nums: 'a 100 partite l\'IA non aggiunge niente a Pinnacle' },
  { at: '2026-12-17', ic: '🧠', title: 'Motore indipendente da Pinnacle: non serve', nums: 'esame su 9.676 partite 2023-26: indovina 52,6% contro 54,3% di Pinnacle, unito a Pinnacle pesa zero' },
  { at: '2026-12-28', ic: '⏱️', title: '⭐ trovate a meno di 2 ore: di nuovo a 1 €', nums: '17 vinte su 48, attese 24: resa −24% (le altre +27% su 140), male sia prima sia dopo il 21/11. Si rimisurano da zero' },
];

/** ↩️ 28/12 (Christian: «Fai 1»): regole riaperte a mano. La decisione presa PRIMA di questa data non vale piu' (resta scritta nella storia)
 *  e la misura riparte da zero con le partite viste da qui in poi: senza, la proposta di prima tornerebbe subito con i numeri vecchi.
 *  late2h: le ⭐ trovate a meno di 2 ore tornano a 1 €. */
const RESTART = { late2h: '2026-12-28T21:40:00.000Z' };
const liveDecision = (decided, id) => { const d = (decided || {})[id]; return d && !(RESTART[id] && String(d.at) < RESTART[id]) ? d : null; };

const r1 = x => (x == null || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 10) / 10);

/** Puro: lo stato di un'idea dal suo gruppo della Banca dati IA. */
function judge(idea, g) {
  const base = { n: g ? g.measured || 0 : 0, minN: idea.minN, thr: idea.thr, settled: g ? g.settled || 0 : 0, clv: g ? r1(g.avgClvPct) : null, roi: g ? r1(g.roiPct) : null };
  if (!g || !g.measured || g.clvSd == null || !(g.measured >= 2)) return { ...base, state: 'raccolta', verdict: null, progress: 0, lo: null, hi: null };
  const n = g.measured, se = g.clvSd / Math.sqrt(n), m = g.avgClvPct, lo = m - Z * se, hi = m + Z * se, z = se > 0 ? (m - idea.thr) / se : 0;
  const fill = Math.min(1, n / idea.minN), sure = Math.min(1, Math.abs(z) / Z), progress = Math.min(fill, sure);
  const out = { ...base, lo: r1(lo), hi: r1(hi), progress, verdict: null, state: 'raccolta', wait: null };
  if (n < idea.minN || (lo <= idea.thr && hi >= idea.thr)) return out;
  const v = lo > idea.thr ? 'si' : 'no', sign = v === 'si' ? 1 : -1;
  // controllo 1: le due meta' nel tempo dicono la stessa cosa
  if (g.half1N >= 8 && g.half2N >= 8 && ((g.clvHalf1 - idea.thr) * sign <= 0 || (g.clvHalf2 - idea.thr) * sign <= 0))
    return { ...out, state: 'attendi', verdict: v, wait: `le due metà non sono d'accordo (${fmt(g.clvHalf1)} e ${fmt(g.clvHalf2)})` };
  // controllo 2: la resa non va nettamente contro
  const roiZ = g.roiSd > 0 && g.settled >= 2 ? g.roiPct / (g.roiSd / Math.sqrt(g.settled)) : 0;
  if ((v === 'si' && roiZ < -ZR) || (v === 'no' && roiZ > ZR)) return { ...out, state: 'attendi', verdict: v, wait: `la resa va contro (${fmt(g.roiPct, 0)} su ${g.settled})` };
  return { ...out, state: 'pronta', verdict: v, progress: 1 };
}
const fmt = (x, d = 1) => (x == null ? '–' : (x > 0 ? '+' : '') + Number(x).toFixed(d).replace('.', ',') + '%');

/** Puro: il quadro completo. profile = gruppi di tutta la banca dati; since(id) = gruppi dalla data della decisione (per il controllo dopo). */
function build(profile, decided = {}, sinceProfile = {}, fresh = {}) {
  const gOf = (p, l) => (p || []).find(x => x.label === l) || null;
  const ideas = IDEAS.map(idea => {
    const j = judge(idea, gOf(fresh[idea.id] || profile, idea.group)), d = liveDecision(decided, idea.id);
    const proposal = j.verdict ? idea[j.verdict === 'si' ? 'yes' : 'no'] : null;
    let state = j.state, alarm = null;
    if (d) {
      state = d.stato;
      // dopo la decisione: con le partite nuove la regola regge ancora?
      const after = judge({ ...idea, minN: WATCH_MIN }, gOf(sinceProfile[idea.id], idea.group));
      if (d.stato === 'applicata' && after.n >= WATCH_MIN && after.verdict && after.verdict !== d.verdict && after.state !== 'raccolta')
        alarm = `dal ${d.at.slice(8, 10)}/${d.at.slice(5, 7)}: valore alla chiusura ${fmt(after.clv)} su ${after.n}, ora dice il contrario`;
    }
    return { id: idea.id, ic: idea.ic, title: idea.title, question: idea.question, now: idea.now, ...j, state, proposal: proposal ? proposal.text : null,
      flag: proposal && proposal.flag ? proposal.flag : null, decided: d, alarm };
  });
  const flags = {}, flagsAt = {};
  for (const [id, d] of Object.entries(decided)) if (d && d.stato === 'applicata' && d.flag && liveDecision(decided, id)) { flags[d.flag] = true; flagsAt[d.flag] = d.at; }
  const storia = [...STORIA, ...Object.entries(decided).filter(([, d]) => d && d.stato).map(([id, d]) => {
    const idea = IDEAS.find(x => x.id === id) || { ic: '⚡', title: id };
    return { at: d.at.slice(0, 10), ic: idea.ic, title: d.stato === 'applicata' ? d.text : `${idea.title}: lasciata com'era`, nums: d.nums, nuova: true, id };
  })].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return { ideas, flags, flagsAt, storia };
}

// --- stato salvato e interruttori (letti in modo sincrono da italia.js e alerts.js) ---
let FL = {}, FA = {}, flAt = 0;
function flag(name) { return !!FL[name]; }
/** Da quando vale un interruttore (ms), per le regole che non devono riscrivere il passato. */
function flagSince(name) { return FL[name] && FA[name] ? Date.parse(FA[name]) : null; }
async function loadDecided(pool) { await require('./calib').ensureCalib(pool); return (await require('./calib').loadState(pool, KEY)) || {}; }
async function refresh(pool, { nowMs = Date.now(), force = false } = {}) {
  if (!force && nowMs - flAt < 5 * 60000) return FL;
  try { const d = await loadDecided(pool); const b = build([], d); FL = b.flags; FA = b.flagsAt; flAt = nowMs; } catch (e) { /* restano gli ultimi */ }
  return FL;
}

async function profiles(pool, decided) {
  const A = require('./aidb'), { profile } = await A.summary(pool);
  const old = Object.entries(decided).filter(([id, d]) => d && d.at && liveDecision(decided, id)), rows = await A.loadRows(pool);
  const since = {}, fresh = {};
  for (const [id, at] of Object.entries(RESTART)) { const t = Date.parse(at), idea = IDEAS.find(x => x.id === id); if (idea) fresh[id] = A.summarize(rows.filter(r => Date.parse(r.seen_at) >= t), { only: new Set([idea.group]) }).profile; }
  for (const [id, d] of old) { const t = Date.parse(d.at), idea = IDEAS.find(x => x.id === id); since[id] = idea ? A.summarize(rows.filter(r => Date.parse(r.seen_at) >= t), { only: new Set([idea.group]) }).profile : []; }
  return { profile, since, fresh };
}

async function getDecisioni(pool) {
  const decided = await loadDecided(pool), { profile, since, fresh } = await profiles(pool, decided), out = build(profile, decided, since, fresh);
  FL = out.flags; FA = out.flagsAt || {}; flAt = Date.now();
  return out;
}

/** Applica / lascia / annulla. Applica e lascia solo su un'idea pronta (i numeri del momento restano scritti). */
async function decide(pool, id, action, { nowMs = Date.now() } = {}) {
  const idea = IDEAS.find(x => x.id === id); if (!idea) throw new Error('idea sconosciuta');
  const decided = await loadDecided(pool);
  if (action === 'annulla') { delete decided[id]; }
  else {
    const cur = (await getDecisioni(pool)).ideas.find(x => x.id === id);
    if (!cur || cur.decided || cur.state !== 'pronta') throw new Error('questa idea non è pronta');
    const p = idea[cur.verdict === 'si' ? 'yes' : 'no'];
    decided[id] = { stato: action === 'applica' ? 'applicata' : 'lasciata', verdict: cur.verdict, at: new Date(nowMs).toISOString(), text: p.text, flag: action === 'applica' && p.flag ? p.flag : null,
      nums: `valore alla chiusura ${fmt(cur.clv)} su ${cur.n} (fascia ${fmt(cur.lo)} … ${fmt(cur.hi)}) · resa ${fmt(cur.roi, 0)} su ${cur.settled}` };
  }
  await require('./calib').saveState(pool, KEY, decided);
  await refresh(pool, { nowMs, force: true });
  return getDecisioni(pool);
}

/** Una notifica per ogni idea che diventa pronta (e per ogni regola applicata che smette di reggere). Al massimo ogni 3 ore. */
async function notify(pool, { nowMs = Date.now(), push = (m, o) => require('./alerts').push(m, o) } = {}) {
  const C = require('./calib'); await C.ensureCalib(pool);
  const sent = (await C.loadState(pool, KEY_SENT)) || {};
  if (sent.__at && nowMs - sent.__at < NOTIFY_EVERY) return 0;
  const { ideas } = await getDecisioni(pool); let n = 0;
  for (const x of ideas) {
    const key = x.state === 'pronta' ? `${x.id}:${x.verdict}` : x.alarm ? `${x.id}:calo:${x.decided && x.decided.at}` : null;
    if (!key || sent[key]) continue;
    const msg = x.state === 'pronta'
      ? { title: `⚡ Decisione pronta: ${x.title}`, message: `Proposta: ${x.proposal}\nValore alla chiusura ${fmt(x.clv)} su ${x.n} · resa ${fmt(x.roi, 0)}\nDecidi tu in Analisi: ✅ Applica o ❌ Lascia`, tag: 'decisione-' + x.id }
      : { title: `⚠️ Regola da ricontrollare: ${x.title}`, message: `${x.alarm}\nIn Analisi puoi annullarla`, tag: 'decisione-' + x.id };
    try { await push(msg, { pool }); } catch (e) { /* la prossima volta */ }
    sent[key] = nowMs; n++;
  }
  sent.__at = nowMs;
  await C.saveState(pool, KEY_SENT, sent);
  return n;
}

module.exports = { RESTART, IDEAS, STORIA, judge, build, flag, flagSince, refresh, getDecisioni, decide, notify, Z };
