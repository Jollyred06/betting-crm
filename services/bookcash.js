/**
 * 🏦 CASSE PER SITO (21 novembre 2026, chiesto da Christian). Quanti soldi ci sono adesso su Goldbet, 888sport ed Eurobet.
 * Christian scrive il saldo che vede sul sito (la prima volta, o quando vuole correggere); da li' il CRM aggiorna da solo con
 * le giocate fatte su quel sito: ⭐ e svago (played_bets), scalata (scalata_picks, al sito indicato) e dal 9/12 doppia chance (dc_paper) e colpaccio. Kelly e scalata NON
 * cambiano: e' solo il conto per sito, con l'avviso se la puntata non ci sta. Ogni saldo scritto resta in archivio.
 */
const T = x => new Date(x).getTime();
const norm = b => { const k = String(b || '').toLowerCase().replace(/[^a-z0-9]/g, ''); return k === '888sportit' ? '888sport' : k; };
const NAMES = { goldbet: 'Goldbet', '888sport': '888sport', eurobet: 'Eurobet', snai: 'Snai', netwin: 'Netwin', sisal: 'Sisal' };
const myBooks = () => [...new Set((process.env.MY_BOOKS || '888sport_it,eurobet,goldbet').split(',').map(s => norm(s.trim())).filter(Boolean))];
const SETTLE_MS = 2 * 3600000;   // una partita si considera chiusa ~2 ore dopo l'inizio

/** Parte pura. bets: { book, stake, odd, result ('won'|'lost'|'void'|null), placedAt, kickoff }; set: { saldo, at }.
 *  Il saldo scritto comprende gia' le giocate fatte prima; dopo: -puntata quando si gioca, +vincita (o +puntata se annullata) a fine partita. */
function balanceOf(set, bets, nowMs = Date.now()) {
  const at = T(set.at); let saldo = Number(set.saldo), open = 0, n = 0, pnl = 0;
  for (const b of bets) {
    const stake = Number(b.stake) || 0, odd = Number(b.odd) || 0, placed = T(b.placedAt), done = b.result === 'won' || b.result === 'lost' || b.result === 'void';
    const settledAt = done ? Math.min(nowMs, T(b.kickoff) + SETTLE_MS) : Infinity;
    const pay = b.result === 'won' ? stake * odd : b.result === 'void' ? stake : 0;
    if (placed > at) { saldo -= stake; n++; if (done) { saldo += pay; pnl += pay - stake; } else open += stake; }
    else if (done && settledAt > at) saldo += pay;                     // giocata prima, chiusa dopo: arriva la vincita
    else if (!done) open += stake;                                      // giocata prima, ancora aperta: soldi in gioco
  }
  return { saldo: Math.round(saldo * 100) / 100, open: Math.round(open * 100) / 100, since: set.at, start: Number(set.saldo), bets: n, pnl: Math.round(pnl * 100) / 100 };
}

// 29/11 (Christian: saldo 888 scritto alle 21:14, CRM 2 € sotto): la giocata della scalata conta da quando l'hai segnata
// (played_at), non da mezz'ora prima della partita: se scrivi il saldo dopo averla giocata, la puntata e' gia' dentro il saldo
const scalPlacedAt = x => (x.played_at && Number.isFinite(T(x.played_at)) ? T(x.played_at) : T(x.commence_time) - 30 * 60000);

/** 9/12 (Christian: "fai in modo che [le doppie chance] entrano nelle varie casse del bookmaker"): parte pura, righe di dc_paper giocate. */
function dcBetsFrom(rows) {
  const D = require('./doppia');
  return (rows || []).filter(r => Number(r.played_stake) > 0).map(r => {
    const res = r.manual_result === 'void' ? 'void' : D.resultOf(r.dc, r.score) || (r.manual_result === 'won' || r.manual_result === 'lost' ? r.manual_result : null);
    return { book: norm(r.book), stake: Number(r.played_stake), odd: Number(r.played_odd), result: res, placedAt: r.played_at || r.commence_time, kickoff: r.commence_time, kind: 'doppia' };
  });
}

/** 9/12 (Christian: "si fai entrare" anche il colpaccio): parte pura, multipla giocata = una giocata sul suo sito; si chiude con l'ultima partita. */
function colpBetsFrom(rows) {
  return (rows || []).filter(r => Number(r.played_stake) > 0).map(r => {
    const ko = Math.max(...(r.legs || []).map(l => Date.parse(l.commence_time)).filter(Number.isFinite));
    return { book: norm(r.book), stake: Number(r.played_stake), odd: Number(r.odd), result: r.result === 'won' || r.result === 'lost' || r.result === 'void' ? r.result : null,
      placedAt: r.played_at, kickoff: Number.isFinite(ko) ? new Date(ko).toISOString() : r.played_at, kind: 'colpaccio' };
  });
}

async function loadSets(pool) { try { return (await require('./calib').loadState(pool, 'book_cash')) || { books: {}, log: [] }; } catch (e) { return { books: {}, log: [] }; } }

async function betsOf(pool, failed = null) {   // failed: elenco in cui segnare le letture non riuscite (chi mostra un totale deve saperlo)
  const none = k => e => { if (failed && !/does not exist/.test(String(e && e.message))) failed.push(k); return []; };
  // 17/12 (Christian: "più fluido"): le quattro letture partono insieme (prima una dopo l'altra: ~8 viaggi verso il database in fila).
  // L'ordine della lista resta lo stesso: giocate, scalata, doppie, colpaccio.
  const parts = await Promise.all([
    (async () => { const P = await require('./played').getPlayed(pool);
      return (P.items || []).map(x => ({ book: norm(x.book), stake: x.stake, odd: x.odd, result: x.result, placedAt: x.at, kickoff: x.commence_time, kind: 'giocata' })); })().catch(none('segnali')),
    (async () => { const S = require('./scalata'), [rows, C] = await Promise.all([pool.query(`SELECT id, day, commence_time, book, odd, played_odd, played_at, result FROM scalata_picks ORDER BY commence_time, id`).then(x => x.rows), S.getScalataCassa(pool)]);
      const L = S.ladder(rows, { ...(C || {}), keepAll: true });
      return (L.steps || []).map(x => ({ book: norm(x.book), stake: x.stake, odd: Number(x.played_odd) > 1 ? x.played_odd : x.odd, result: x.open ? null : x.result, placedAt: scalPlacedAt(x), kickoff: x.commence_time, kind: 'scalata' })); })().catch(none('scalata')),
    (async () => { const rows = (await pool.query(`SELECT d.book, d.dc, d.played_odd, d.played_stake, d.played_at, d.commence_time, d.manual_result,
      ${require('./samematch').scoreSql('d')} AS score FROM dc_paper d WHERE d.played_stake > 0`)).rows;
      return dcBetsFrom(rows); })().catch(none('doppie')),   // tabella non ancora creata
    (async () => { const C = require('./colpaccio'), rows = (await pool.query('SELECT * FROM colpaccio WHERE played_stake > 0')).rows;
      return colpBetsFrom(await C.withResults(pool, rows)); })().catch(none('colpaccio')),
    // 📦 17/12: le Svago del pacchetto dei feriali
    (async () => (await require('./pacchetto').playedRows(pool)).map(r => ({ book: norm(r.book), stake: r.played_stake, odd: r.played_odd, result: r.result, placedAt: r.played_at, kickoff: r.commence_time, kind: 'pacchetto' })))().catch(none('pacchetto'))
  ]);
  return parts.flat();
}

/**
 * 💶 24/12 (Christian: «non è meglio che metti la vincita e la perdita della giornata?»): i soldi veri di ogni giorno, con TUTTE le
 * giocate (segnali, pacchetto, doppie chance, scalata, doppietta/colpaccio). Vale il giorno della partita (per le multiple l'ultima);
 * le aperte non contano, le rimborsate valgono 0. Puro: bets come da betsOf → Map giorno → { tot, settled, open, parts }.
 */
const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' });
const PART = { giocata: 'segnali', pacchetto: 'pacchetto', doppia: 'doppie', scalata: 'scalata', colpaccio: 'doppietta' };
function dayMoney(bets) {
  const m = new Map(), r2 = x => Math.round(x * 100) / 100;
  for (const b of bets || []) {
    const t = Date.parse(b.kickoff), st = Number(b.stake), odd = Number(b.odd); if (!Number.isFinite(t) || !(st > 0)) continue;
    const day = DAY_FMT.format(new Date(t)), g = m.get(day) || { tot: 0, settled: 0, open: 0, parts: {} }; m.set(day, g);
    if (!['won', 'lost', 'void'].includes(b.result)) { g.open++; continue; }
    const pnl = b.result === 'won' ? (odd - 1) * st : b.result === 'lost' ? -st : 0, k = PART[b.kind] || 'segnali';
    g.settled++; g.tot += pnl; g.parts[k] = (g.parts[k] || 0) + pnl;
  }
  for (const g of m.values()) { g.tot = r2(g.tot); for (const k of Object.keys(g.parts)) g.parts[k] = r2(g.parts[k]); }
  return m;
}
/** Tutti i giorni, o null se una lettura non e' riuscita (meglio nessun totale che un totale sbagliato). */
async function moneyByDay(pool) { const failed = [], bets = await betsOf(pool, failed); return failed.length ? null : dayMoney(bets); }

/** 📆 29/12 (Christian: «vedi cos'è successo»): oggi, settimana e mese con TUTTE le giocate vere, come il totale dei giorni in Archivio.
 *  Prima in Oggi contavano solo i segnali (dicembre +3,05 € invece di +15,22 €). Vale il giorno della partita; le rimborsate non contano. Puro. */
function periodsOf(bets, nowMs = Date.now()) {
  const today = DAY_FMT.format(new Date(nowMs)), wd = (new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7;   // 0 = lunedi'
  const monday = new Date(Date.parse(today + 'T12:00:00Z') - wd * 86400000).toISOString().slice(0, 10), month = today.slice(0, 7);
  const L = (bets || []).filter(b => ['won', 'lost'].includes(b.result) && Number(b.stake) > 0 && Number.isFinite(Date.parse(b.kickoff))).map(b => ({ day: DAY_FMT.format(new Date(Date.parse(b.kickoff))), won: b.result === 'won', pnl: b.result === 'won' ? (Number(b.odd) - 1) * Number(b.stake) : -Number(b.stake) }));
  const sum = X => ({ n: X.length, won: X.filter(x => x.won).length, pnl: Math.round(X.reduce((a, x) => a + x.pnl, 0) * 100) / 100 }), M = L.filter(x => x.day.slice(0, 7) === month);
  return { today: sum(L.filter(x => x.day === today)), week: sum(L.filter(x => x.day >= monday && x.day <= today)), month: sum(M), days: new Set(M.map(x => x.day)).size };
}

async function getBookCash(pool, { nowMs = Date.now() } = {}) {
  // 17/12: saldi scritti, giocate e massimo della cassa letti insieme
  const C0 = require('./calib');
  // 26/12: anche «dove servono i soldi» parte insieme (prima un viaggio in fila)
  const tgP = pool.query(`SELECT lower(regexp_replace(book, '[^A-Za-z0-9]', '', 'g')) AS k, count(*) AS n FROM ai_db WHERE (best OR sicura) AND seen_at >= to_timestamp($1::double precision / 1000) - INTERVAL '30 days' GROUP BY 1`, [nowMs]);
  tgP.catch(() => {});
  const failed = [];
  const [st, bets, pk0] = await Promise.all([loadSets(pool), betsOf(pool, failed), C0.loadState(pool, 'cassa_peak').catch(() => undefined)]);
  const books = myBooks().map(k => {
    const set = st.books[k], mine = bets.filter(b => b.book === k);
    return { key: k, name: NAMES[k] || k, ...(set ? balanceOf(set, mine, nowMs) : { saldo: null, open: mine.filter(b => !b.result).reduce((a, b) => a + Number(b.stake || 0), 0) }) };
  });
  // 25/11: il versato di ogni sito = il primo saldo scritto (dall'archivio); guadagno vero = saldo + in gioco - versato
  // 29/11: + i versamenti (e i bonus) scritti dopo, - i prelievi: cosi' una ricarica non sembra una vincita
  for (const b of books) { const first = (st.log || []).find(l => l.book === b.key); b.deposit = first ? Number(first.saldo) : (st.books[b.key] ? Number(st.books[b.key].saldo) : null);
    const extra = (st.deposits || []).filter(d => d.book === b.key).reduce((a, d) => a + Number(d.amount || 0), 0); if (b.deposit !== null) b.deposit = Math.round((b.deposit + extra) * 100) / 100; b.extraDeposits = Math.round(extra * 100) / 100; }
  const known = books.filter(b => b.saldo !== null), r2 = x => Math.round(x * 100) / 100;
  const deposited = known.reduce((a, b) => a + (b.deposit || 0), 0), now = known.reduce((a, b) => a + b.saldo + (b.open || 0), 0);
  const out = { books, total: known.length ? r2(known.reduce((a, b) => a + b.saldo, 0)) : null, deposited: known.length ? r2(deposited) : null, realPnl: known.length ? r2(now - deposited) : null,
    periodi: failed.length ? null : periodsOf(bets, nowMs) };   // una lettura non riuscita: meglio niente che un totale sbagliato
  // 🏦 20/12: dove servono i soldi (⭐ e 🎯 proposte negli ultimi 30 giorni per sito) e da quanto non scrivi il saldo vero
  try {
    const q = await tgP;
    const share = {}; for (const r of q.rows) { const k = r.k === '888sportit' ? '888sport' : r.k; share[k] = (share[k] || 0) + Number(r.n); }
    out.target = targetOf(share, books, r2(now)); out.moves = movesOf(books, out.target);
  } catch (e) { /* facoltativo */ }
  for (const b of books) { const last = [...(st.log || [])].reverse().find(l => l.book === b.key); b.writtenDays = last ? Math.floor((nowMs - Date.parse(last.at)) / 86400000) : null; }
  // 13/12 sera (Christian: "ok" al 2% della cassa con freno): il massimo raggiunto, misurato sul guadagno (cosi' versamenti e prelievi
  // non sembrano vincite o perdite). Freno quando la cassa e' scesa del 20% sotto il massimo: la puntata passa dal 2% all'1%.
  if (known.length) try {
    const C = require('./calib'); let pk = pk0 === undefined ? await C.loadState(pool, 'cassa_peak') : pk0;
    const nx = nextPeak(pk, out.realPnl, now, nowMs); if (nx !== pk) { pk = nx; await C.saveState(pool, 'cassa_peak', pk); }
    out.peak = peakOf(now, out.realPnl, pk.pnl);
  } catch (e) { /* facoltativo */ }
  // 🧯 (dopo il massimo: lo stop totale lo segue) 29/12: il freno in corso (giorno, settimana o totale) in una riga: lo usano la scelta della 👑 e la sua scheda
  try { const f = require('./italia').realBudget({}, out, process.env, nowMs); out.pausa = f.real && f.stopped ? f.stopWhy : null; } catch (e) { out.pausa = null; }
  return out;
}
/**
 * 🏦 20/12 (Christian: «gestire meglio la cassa che abbiamo a disposizione»): dove servono i soldi. Le ⭐ e le 🎯 degli ultimi
 * 30 giorni per sito (proposte dal CRM sui tuoi siti) danno la quota ideale di cassa; un sito senza proposte tiene il minimo (10%).
 * Puro: share = { snai: 25, eurobet: 3, ... } (proposte), cash = cassa totale. Ritorna { book: { pct, eur } }.
 */
function targetOf(share, books, cash) {
  const keys = books.map(b => b.key), tot = keys.reduce((a, k) => a + (Number(share[k]) || 0), 0);
  if (!(tot >= 10) || !(cash > 0)) return null;   // pochi dati: nessun consiglio
  const MIN = 0.10, raw = Object.fromEntries(keys.map(k => [k, Math.max(MIN, (Number(share[k]) || 0) / tot)])), sum = Object.values(raw).reduce((a, x) => a + x, 0);
  return Object.fromEntries(keys.map(k => { const pct = raw[k] / sum; return [k, { pct: Math.round(pct * 100), eur: Math.round(cash * pct), n: Number(share[k]) || 0 }]; }));
}
/** Puro: quanto spostare (al massimo 2 movimenti, dal sito con piu' soldi in eccesso a quello che ne ha meno), sopra i 5 €. */
function movesOf(books, target) {
  if (!target) return [];
  const d = books.filter(b => b.saldo !== null && target[b.key]).map(b => ({ key: b.key, name: b.name, diff: Math.round((b.saldo + (b.open || 0)) - target[b.key].eur) }));
  const give = d.filter(x => x.diff > 5).sort((a, b) => b.diff - a.diff), take = d.filter(x => x.diff < -5).sort((a, b) => a.diff - b.diff), out = [];
  while (give.length && take.length && out.length < 2) { const g = give[0], t = take[0], eur = Math.min(g.diff, -t.diff); out.push({ from: g.name, to: t.name, eur }); g.diff -= eur; t.diff += eur; if (g.diff <= 5) give.shift(); if (t.diff >= -5) take.shift(); }
  return out;
}

/**
 * Puro: il massimo della cassa dopo questa lettura. 1/1/2027: adesso lo stop totale segue il massimo, quindi un saldo scritto male
 * (710 al posto di 71) non deve alzarlo: un salto piu' grande del 15% della cassa (minimo 20 €) vale solo se c'e' ancora dopo 24 ore.
 */
function nextPeak(pk, pnl, cash, nowMs = Date.now()) {
  const at = new Date(nowMs).toISOString();
  if (!Number.isFinite(pnl)) return pk;
  if (!pk || !Number.isFinite(Number(pk.pnl))) return { pnl, at };
  if (pnl <= pk.pnl) return pk.pend ? { pnl: pk.pnl, at: pk.at } : pk;
  const base = cash - pnl + Number(pk.pnl);   // la cassa al massimo di prima
  if (pnl - pk.pnl <= Math.max(20, 0.15 * base)) return { pnl, at };
  if (!pk.pend) return { pnl: pk.pnl, at: pk.at, pend: at };
  return nowMs - Date.parse(pk.pend) >= 24 * 3600000 ? { pnl, at } : pk;
}

/** Puro: il freno. cash = cassa vera adesso, pnl = guadagno adesso, peakPnl = guadagno massimo raggiunto. */
function peakOf(cash, pnl, peakPnl) {
  const top = cash + (peakPnl - pnl), drop = top > 0 ? (top - cash) / top : 0;
  return { cash: Math.round(top * 100) / 100, dropPct: Math.round(drop * 1000) / 10, brake: drop >= 0.2, pct: drop >= 0.2 ? 1 : 2 };
}

async function setBookCash(pool, book, saldo, versato = 0) {
  const k = norm(book), v = Number(String(saldo).replace(',', '.'));
  if (!myBooks().includes(k)) { const e = new Error('Sito non tra i tuoi (MY_BOOKS)'); e.status = 400; throw e; }
  if (!(v >= 0) || v > 100000) { const e = new Error('Scrivi il saldo in euro, per esempio 100'); e.status = 400; throw e; }
  const C = require('./calib'); await C.ensureCalib(pool);
  const st = await loadSets(pool), at = new Date().toISOString();
  const dep = Number(String(versato || 0).replace(',', '.')) || 0;
  if (Math.abs(dep) > 100000) { const e = new Error('Versamento non valido'); e.status = 400; throw e; }
  st.books[k] = { saldo: v, at }; st.log = [...(st.log || []), { book: k, saldo: v, at, ...(dep ? { versato: dep } : {}) }].slice(-500);   // archivio: ogni saldo scritto
  if (dep && (st.log || []).filter(l => l.book === k).length > 1) st.deposits = [...(st.deposits || []), { book: k, amount: dep, at }];   // il primo saldo e' gia' il versato iniziale
  await C.saveState(pool, 'book_cash', st);
  return { book: k, saldo: v, at, versato: dep };
}

module.exports = { nextPeak, periodsOf, dayMoney, moneyByDay, targetOf, movesOf, peakOf, colpBetsFrom, dcBetsFrom, norm, balanceOf, getBookCash, setBookCash, myBooks, scalPlacedAt };
