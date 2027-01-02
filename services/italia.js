/**
 * Strategia I – "Quote italiane" (prova dal vivo, senza soldi veri).
 *
 * Idea: il segnale si misura sulla quota che Christian puo' davvero giocare in Italia (bookmaker con licenza ADM),
 * non su quella dei bookmaker esteri. Per ogni partita delle prossime ore si confronta il miglior prezzo tra i libri
 * italiani scelti con il prezzo "onesto" di Pinnacle (stesso metodo power della strategia A); alla chiusura si misura il CLV.
 *
 * Fonte: odss-api.com (variabile ODSS_API_KEY). NON usa i crediti di The Odds API e non tocca la strategia A.
 * Gira dentro la chiamata /api/capture-closing (ogni 10 minuti): la scansione parte solo ogni ITALIA_SCAN_EVERY_MIN
 * minuti tra le 9 e le 22 (ora italiana); la cattura di chiusura solo se ci sono segnali vicini al calcio d'inizio.
 * Tetto mensile di richieste (ITALIA_MONTHLY_CAP, predefinito 400) con una riserva per le chiusure.
 * Qualsiasi errore qui viene registrato e non ferma mai il resto.
 */
// 3 novembre 2026 (velocita'): le date dal database sono gia' oggetti Date; Date.parse li riconvertiva in testo a ogni confronto
const T = v => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v));
let pinBoardDropped = false, ouBusy = false;
const axios = require('axios');
const { noVigPower } = require('./sharpSignals');

const BASE = 'https://odss-api.com/api/v1';
const DEFAULT_BOOKS = ['netwin', '888sport_it', 'sisal', 'snai', 'goldbet', 'eurobet'];
// Strategia B (selezione B dai dati della A, fonte odss): stessi libri esteri della A tranne quelli peggiori (LeoVegas, Coolbet, GTbets, Betsson).
// Strategia T (26 ottobre 2026, solo misura): TUTTI i siti giocabili dall'Italia presenti nel feed (playable_it: true),
// visti in una risposta di prova su Coritiba - Gremio. Stessa richiesta della I: nessuna richiesta in piu' al feed.
// Serve a capire quali siti hanno piu' spesso la quota migliore (dove aprire i conti) e quanti segnali in piu' darebbero.
const DEFAULT_T_BOOKS = ['888sport_it', 'snai', 'sisal', 'pokerstars', 'eurobet', 'goldbet', 'netwin', 'eplay24', 'sportium', 'betwin360', 'fastbet', 'zonagioco',
  'gioca7', 'vincitu', 'stanleybet', 'daznbet', 'betsson', 'williamhill', 'staryes', 'codere', 'bgame', 'sunbet', 'domusbet', 'totosi', 'quigioco', 'perlaplay',
  'sportbet', 'casinosanremo', 'marathonbet', 'netbet', 'admiralbet', 'starcasino', 'starvegas', 'winamax', 'lottomatica'];
// Siti della stessa societa' (stesse quote): per contare quanti siti INDIPENDENTI sono d'accordo
const BOOK_FAMILY = { snai: 'flutter', sisal: 'flutter', pokerstars: 'flutter', eplay24: 'betplay', sportium: 'betplay', betwin360: 'betplay', fastbet: 'altenar', zonagioco: 'altenar',
  betsson: 'betsson_group', starcasino: 'betsson_group', admiralbet: 'novomatic', starvegas: 'novomatic' };
const DEFAULT_B_BOOKS = ['onexbet', 'unibet_se', 'unibet_nl', 'williamhill', 'marathonbet', '888sport', 'bet365'];
const BOOK_NAMES = { fastbet: 'Fastbet', zonagioco: 'Zonagioco', eplay24: 'Eplay24', sportium: 'Sportium', betwin360: 'Betwin360', gioca7: 'Gioca7', vincitu: 'Vincitu', stanleybet: 'Stanleybet', daznbet: 'DAZN Bet', staryes: 'StarYes', codere: 'Codere', bgame: 'Bgame', sunbet: 'Sunbet', domusbet: 'Domusbet', totosi: 'Totosì', quigioco: 'Quigioco', perlaplay: 'Perlaplay', sportbet: 'Sportbet', casinosanremo: 'Casinò Sanremo', netbet: 'NetBet', admiralbet: 'AdmiralBet', starcasino: 'StarCasinò', starvegas: 'StarVegas', winamax: 'Winamax', netwin: 'Netwin', '888sport_it': '888sport', sisal: 'Sisal', snai: 'Snai', goldbet: 'Goldbet', eurobet: 'Eurobet', lottomatica: 'Lottomatica', pokerstars: 'PokerStars', leovegas: 'LeoVegas', betsson: 'Betsson', bet365: 'bet365', planetwin365: 'Planetwin365',
  onexbet: '1xBet', unibet_se: 'Unibet (SE)', unibet_nl: 'Unibet (NL)', williamhill: 'William Hill', marathonbet: 'Marathonbet', '888sport': '888sport (estero)' };
const STRATEGIES = {
  I: { letter: 'I', title: 'Quote italiane contro Pinnacle', playable: true },
  B: { letter: 'B', title: 'Selezione B – libri esteri (da odss)', playable: false },
  T: { letter: 'T', title: 'Tutti i siti italiani (solo misura)', playable: false }
};
const OUT = { home: 'HOME', draw: 'DRAW', away: 'AWAY' };
// formattatori dell'ora italiana creati una volta sola (crearli a ogni riga riempiva la memoria del server)
const ROME_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' });
const ROME_HOUR = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false });
const ROME_WHEN = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const SEL_NAME = { home: '1', draw: 'X', away: '2' };

/** '8:30' -> 510 (minuti dalla mezzanotte). Parte pura. */
function hm(v, def) { const m = String(v === undefined || v === '' ? def : v).trim().match(/^(\d{1,2})(?:[:.](\d{2}))?$/); return m ? Number(m[1]) * 60 + Number(m[2] || 0) : null; }
function cfg(env = process.env) {
  const n = (k, d) => (env[k] !== undefined && env[k] !== '' && !isNaN(Number(env[k])) ? Number(env[k]) : d);
  return {
    key: String(env.ODSS_API_KEY || '').trim().replace(/^['"]+|['"]+$/g, '').trim(),   // spazi, a capo o virgolette copiati per sbaglio
    books: (env.ITALIA_BOOKS ? env.ITALIA_BOOKS.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_BOOKS),
    minEdge: n('ITALIA_MIN_EDGE', 2),          // %
    maxEdge: n('ITALIA_MAX_EDGE', 15),         // % (sopra e' quasi sempre un errore del feed)
    minOdd: n('ITALIA_MIN_ODD', 1.3),
    maxOdd: n('ITALIA_MAX_ODD', 5),            // selezione B: quote alte troppo rischiose
    windowHours: n('ITALIA_WINDOW_HOURS', 6),  // selezione B: solo partite delle prossime 6 ore
    // 16/12 (Christian: "nei feriali non esce piu' neanche una partita" -> "si"): nei feriali si guardano le prossime 12 ore
    // (stessi crediti: odss fa pagare la lettura, non le partite). Le ⭐ a piu' di 6 ore dal via sono "presto": 1 € finche' non si misura
    weekdayWindowHours: n('ITALIA_WINDOW_HOURS_WEEKDAY', 12),
    weekendWindowHours: n('ITALIA_WINDOW_HOURS_WEEKEND', 12),   // 17/12 sera: anche nel weekend 12 ore
    minLeadMin: n('ITALIA_MIN_LEAD_MIN', 15),  // non segnalare partite che iniziano tra meno di 15 minuti
    scanEveryMin: n('ITALIA_SCAN_EVERY_MIN', 180),
    fromHour: n('ITALIA_FROM_HOUR', 9), toHour: n('ITALIA_TO_HOUR', 22),
    // 12 novembre 2026: scansioni solo a queste ore (ora italiana). 53 Justice League su 62 sono comparse alle 9, 12, 15, 18 e 21: le altre ore trovavano quasi niente.
    // Vuoto (ITALIA_SCAN_HOURS=) = come prima, una scansione ogni ITALIA_SCAN_EVERY_MIN.
    scanHours: String(env.ITALIA_SCAN_HOURS === undefined ? '9,12,15,18,21' : env.ITALIA_SCAN_HOURS).split(',').map(x => x.trim()).filter(x => x !== '').map(Number).filter(x => Number.isFinite(x) && x >= 0 && x < 24),
    // 16 novembre 2026 (crediti liberati dall'Over/Under spento): scansioni ogni 2 ore dalle 9 alle 21, tutti i giorni.
    // Paracadute: se con questi orari alla ricarica resterebbero meno richieste della riserva (minimo 30), si torna da soli a ITALIA_SCAN_HOURS.
    // ITALIA_SCAN_PLUS=false su Render per spegnerle.
    // 14/12 (Christian: "analizza bene a che ora ci sono le migliori scansioni, ottimizza"): contano le ⭐ e le Sicure NUOVE a lettura
    // (archivio dal 16/10, feriali): 9 -> 0,27 · 11 -> 0,05 · 12 -> 0,64 · 13 -> 0,26 · 15 -> 0,27 · 17 -> 0,05 · 18 -> 0,29 · 19 -> 0,22 · 21 -> 0,07.
    // Piu' letture non trovano piu' partite al giorno: trovano le STESSE prima (il valore delle ⭐ sparisce in 20-60 minuti).
    // Christian: "se i crediti ci sono, sfruttali": ogni ora dalle 9 alle 19 (355 crediti al 14/12, ~3 chiusure al giorno: ne avanzano
    // circa 95 alla ricarica). Se non bastassero, il paracadute torna da solo a ITALIA_SCAN_HOURS.
    scanHoursPlus: String(env.ITALIA_SCAN_HOURS_PLUS === undefined ? '8,9,10,11,12,13,14,15,16,17,19' : env.ITALIA_SCAN_HOURS_PLUS).split(',').map(x => x.trim()).filter(x => x !== '').map(Number).filter(x => Number.isFinite(x) && x >= 0 && x < 24),
    scanPlus: String(env.ITALIA_SCAN_PLUS || '').trim().toLowerCase() !== 'false',
    // 20/11/2026: nel weekend (500-950 partite al giorno, il valore sparisce in 1-2 ore) una scansione ogni ora, se i crediti reggono
    // 14/12: weekend, ⭐ e Sicure nuove a lettura (dal 16/11): 9 -> 3,1 · 10 -> 1,0 · 11-13 -> 0,7 · 14-15 -> 0,12 · 16-19 -> 0,25 · 20 -> 0 · 21 -> 0,14.
    // Con i crediti che ci sono (Christian: "sfruttali"): ogni ora dalle 9 alle 21.
    // 14/12 (Christian: "nel weekend difficilmente mi sveglio alle 8, facciamo alle 8.30"): prima lettura del weekend alle 8:30
    // (alle 9 del weekend arrivano 3,1 ⭐/Sicure a lettura: il valore si accumula di notte). Ora 8 = finestra 8:30-8:49.
    scanHoursWeekend: String(env.ITALIA_SCAN_HOURS_WEEKEND === undefined ? '8,9,10,11,12,13,14,15,16,17,18,19,20,21' : env.ITALIA_SCAN_HOURS_WEEKEND).split(',').map(x => x.trim()).filter(x => x !== '').map(Number).filter(x => Number.isFinite(x) && x >= 0 && x < 24),
    scanWeekend: String(env.ITALIA_SCAN_WEEKEND || '').trim().toLowerCase() !== 'false',
    // 30/12 (Christian: "prima lettura tutti i giorni alle 8.30, cosi' ho piu' tempo per giocare"): anche nei feriali 8:30, al posto delle 18
    // (dal 22/11 alle 18: 4 segnali, nessuno da giocare). Stesse 11 letture, stesso consumo.
    weekdayStart: hm(env.ITALIA_WEEKDAY_START, '8:30'),
    // 30/12: se le richieste non bastano per tutto il mese (gennaio: 500 per 31 giorni e 10 giorni di weekend) si scende a passi, non di colpo
    // a 5 letture. Si tolgono prima le ore che dal 22/11 non hanno trovato quasi niente: weekend 17, 18, 20, 21; feriali 14 e 16, poi 10, poi 12 e 17.
    scanSteps: String(env.ITALIA_SCAN_STEPS || '').trim().toLowerCase() === 'false' ? [] : [{ wk: [8, 9, 10, 11, 12, 13, 14, 15, 16, 19] }, { wd: [8, 9, 10, 11, 12, 13, 15, 17, 19], wk: [8, 9, 10, 11, 12, 13, 14, 15, 16, 19] },
      { wd: [8, 9, 11, 12, 13, 15, 17, 19], wk: [8, 9, 10, 11, 12, 13, 14, 15, 16, 19] }, { wd: [8, 9, 11, 13, 15, 19], wk: [8, 9, 10, 11, 12, 13, 14, 15, 16, 19] }],
    weekendStart: hm(env.ITALIA_WEEKEND_START, '8:30'),   // minuti dalla mezzanotte: prima lettura del sabato e della domenica
    monthlyCap: n('ITALIA_MONTHLY_CAP', 400),
    closeReserve: n('ITALIA_CLOSE_RESERVE', 60),
    // giorno del mese in cui odss ricarica le richieste (1° novembre 2026: 12)
    resetDay: n('ODSS_RESET_DAY', 12),
    monthQuota: n('ODSS_MONTH_QUOTA', 500),   // 1/1/2027: richieste del mese, per il piano del giorno di ricarica
    // chiusura: si chiede Pinnacle quando una partita segnalata parte entro 15 minuti, e nella stessa richiesta
    // si prendono tutte quelle che partono entro 45 minuti (una richiesta per gruppo di partite, nessuna ripetizione)
    closeTriggerMin: n('ITALIA_CLOSE_TRIGGER_MIN', 15),
    closeWindowMin: n('ITALIA_CLOSE_WINDOW_MIN', 45),
    // chiusura solo per i segnali con vantaggio da questa soglia in su (0 = tutti). Con 4 si misurano le F2+ e le sicure
    // spendendo circa un terzo di richieste in meno (25 ottobre 2026: quota odss 500 al mese, rinnovo il 12)
    closeMinEdge: n('ITALIA_CLOSE_MIN_EDGE', 0),
    maxStaleMin: n('ITALIA_MAX_STALE_MIN', 30),
    // Strategia B: stessa richiesta della I (zero richieste in piu'), libri esteri, edge 2-5%, quota sotto 5, entro 6 ore
    bBooks: (env.B_BOOKS ? env.B_BOOKS.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_B_BOOKS),
    bMinEdge: n('B_MIN_EDGE', 2), bMaxEdge: n('B_MAX_EDGE', 5), bMaxOdd: n('B_MAX_ODD', 5),
    bEnabled: env.B_ENABLED !== 'false',
    tBooks: (env.T_BOOKS ? env.T_BOOKS.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_T_BOOKS),
    tEnabled: env.T_ENABLED !== 'false',
    // ⚽ gol (1° novembre 2026): quote Over/Under sulla carta, una richiesta in piu' a scansione. Spente finche' OU_ENABLED non e' 'true'
    // 12 novembre 2026: OU_ENABLED vale anche scritto "True" o "TRUE" (come lo scrive Render)
    ouEnabled: String(env.OU_ENABLED || '').trim().toLowerCase() === 'true', ouMarket: String(env.OU_MARKET || 'ou').trim(),
    // 1° novembre 2026: i siti dove Christian ha il conto (MY_BOOKS su Render, chiavi del feed separate da virgola).
    // "👉 Gioca su" sceglie la quota piu' alta tra questi.
    myBooks: (env.MY_BOOKS ? env.MY_BOOKS.split(',').map(s => s.trim()).filter(Boolean) : ['888sport_it', 'snai', 'netwin', 'eurobet', 'goldbet'])
  };
}

/** Config della strategia richiesta (I o B) nella stessa forma usata da findSignals. */
function cfgFor(c, strategy) {
  if (strategy === 'T') return { ...c, books: c.tBooks };   // stesse regole della I, piu' siti italiani
  return strategy === 'B' ? { ...c, books: c.bBooks, minEdge: c.bMinEdge, maxEdge: c.bMaxEdge, maxOdd: c.bMaxOdd } : c;
}

// ------------------------------------------------------------------------------------------- parte pura (testata)

/** Solo le righe 1X2 della partita intera (il feed ha anche primo e secondo tempo, con le stesse etichette). */
function mainRecords(records) {
  return (records || []).filter(r => r && r.market === '1x2' && (r.scope || 'match') === 'match' && (r.period || 'full_time') === 'full_time' && (r.state || 'prematch') === 'prematch');
}

function trio(o) {
  if (!o) return null;
  const h = Number(o.HOME), d = Number(o.DRAW), a = Number(o.AWAY);
  return h > 1 && d > 1 && a > 1 ? { home: h, draw: d, away: a } : null;
}

const fresh = (b, nowMs, maxStaleMin) => !b.last_update || (nowMs - T(b.last_update)) <= maxStaleMin * 60000;

// Abbinamento tra righe della stessa partita scritte in modo diverso dai bookmaker ("Benfica - Celtic" e "Benfica - Celtic Glasgow").
const GENERIC = new Set(['fc', 'cf', 'ac', 'sc', 'afc', 'cd', 'ud', 'sd', 'club', 'de', 'the', 'calcio', 'fk', 'sk', 'if', 'bk', 'cp', 'sv', 'vfb', 'vfl', 'tsg', 'as', 'ss', 'us', 'rc', 'rcd', 'ca', 'ad', 'sl', 'fsv', 'spvgg', 'sporting', 'real', 'united', 'city', 'town', 'athletic', 'atletico']);
const FLAGS = ['u17', 'u18', 'u19', 'u20', 'u21', 'u23', 'women', 'w', 'femminile', 'riserve', 'reserves', 'ii', 'b'];
const LEAGUE_FLAGS = ['u17', 'u18', 'u19', 'u20', 'u21', 'u23', 'women', 'femminile', 'reserves', 'riserve', 'youth', 'primavera', 'feminino', 'femenino', 'feminina', 'femenina', 'feminine', 'frauen', 'ladies', 'damallsvenskan'];   // 22/11: anche i campionati femminili in altre lingue
const FRIENDLY = /friendl|amichev|club friendly|test match/i;
/** 21/11: giovanili, femminili, riserve e amichevoli (non si giocano mai): fuori anche dall'IA, dalle prove sulla carta e dalla scalata. */
// 9/12 (LASK-Fenerbahce: alle 13:30 giocavano le Under 19 di Youth League, chiamate "Champions League" con gli stessi nomi):
// nelle coppe europee i grandi giocano dalle 16 in poi (ora italiana); prima e' quasi sempre la Youth League
const EURO_CUP = /champions league|europa league|conference league/i;
// 17/12: un solo formattatore (toLocaleString ne creava uno nuovo a ogni chiamata: lento sul server)
const ROME_H = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Rome' });
const koHourRome = t => { const d = new Date(t); if (isNaN(d)) return null; return Number(ROME_H.format(d)) % 24; };
// 26/12: solo le coppe UEFA. La Champions africana (CAF), asiatica (AFC) e del Golfo si giocano di giorno e sono dei grandi
const NOT_UEFA = /\b(caf|afc|agcff|concacaf|ofc|gulf|asia|africa)\b/i;
const youthCup = r => EURO_CUP.test(r.league || '') && !NOT_UEFA.test(r.league || '') && koHourRome(r.commence_time) !== null && koHourRome(r.commence_time) < 16;
// 26/12 (Christian: «prepara»): squadre vere che nel nome hanno «II» o «B» (Willem II gioca nella Serie A olandese): non sono riserve.
// Solo nomi esatti: «Willem II U21» o un campionato U21, donne o riserve restano fuori come prima
const REAL_TEAMS = new Set(['willem ii', 'willem ii tilburg', 'juan pablo ii', 'juan pablo ii college', 'b 93', 'b 93 copenhagen', 'holbaek b i', 'holb k b i', 'signal fc b c']);
const isReserve = name => { const w = words(name); return FLAGS.some(f => w.includes(f)) && !REAL_TEAMS.has(w.join(' ')); };
const isNoise = r => !!r && (isReserve(r.home_team || r.home) || isReserve(r.away_team || r.away)
  || FRIENDLY.test(r.league || '') || LEAGUE_FLAGS.some(f => words(r.league).includes(f)) || youthCup(r));
// Fascia di quota consigliata: 4-6 vinte su 10 (saldo piu' regolare a parita' di vantaggio)
const BAND = { min: 1.6, max: 2.6 };
const inBand = odd => Number(odd) >= BAND.min && Number(odd) <= BAND.max;
// 17/12: gli stessi nomi di squadre e campionati tornano migliaia di volte: il risultato si tiene in memoria (copia a ogni uso)
const WORDS = new Map();
const words = s => { const k = String(s || ''); let w = WORDS.get(k); if (!w) { w = k.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean); if (WORDS.size > 30000) WORDS.clear(); WORDS.set(k, w); } return w.slice(); };
// Nomi che non hanno parole in comune tra le fonti (football-data.org scrive "Athletic Club" o "Athletic", il feed "Athletic Bilbao")
const ALIAS = { 'athletic club': 'athletic bilbao', 'athletic': 'athletic bilbao', 'athletic club bilbao': 'athletic bilbao' };
const canonWords = s => { const w = words(s), k = w.join(' '); return ALIAS[k] ? ALIAS[k].split(' ') : w; };
// 22/11/2026: articoli arabi e simili ("Al", "El") non bastano piu' a dire che due squadre sono uguali (prima "Al Qous" = "Al Njoom":
// le partite arabe risultavano ambigue e restavano senza risultato). In compenso si accettano grafie quasi uguali
// ("Al Njoom" / "Al Najoom", una lettera) e nomi scritti attaccati ("Bani Yas" / "Baniyas").
const WEAK = new Set(['al', 'el', 'la', 'le', 'los', 'las', 'di', 'da', 'do', 'du', 'van', 'von', 'st', 'san', 'santa']);
function lev1(a, b) {   // distanza di modifica al massimo 1 (una lettera tolta, aggiunta o cambiata)
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return d + (a.length - i) + (b.length - j) <= 1;
}
// ⚡ 21/12 (Christian: «controllo approfondito»): sameTeam si chiama milioni di volte (risultati Highlightly: ogni partita nostra
// contro TUTTE le partite del giorno) e ogni volta rifaceva la pulizia dei due nomi. Ora la pulizia di un nome si fa una volta sola
// e si tiene (stesse identiche risposte): la lettura delle quote bloccava il server fino a 26 secondi.
const prepMemo = new Map();
function prepName(s) {
  const k = String(s == null ? '' : s); let p = prepMemo.get(k);
  if (p) return p;
  const w = canonWords(s), A = w.filter(x => !GENERIC.has(x) && !WEAK.has(x) && x.length > 1);
  p = { flags: FLAGS.filter(f => w.includes(f)).join(), full: w.join(' '), A, joined: A.join('') };
  if (prepMemo.size > 200000) prepMemo.clear();
  prepMemo.set(k, p);
  return p;
}
function sameTeam(a, b) {
  const pa = prepName(a), pb = prepName(b);
  if (pa.flags !== pb.flags) return false;   // giovanili, donne, riserve: mai con la prima squadra
  const A = pa.A, B = pb.A;
  if (!A.length || !B.length) return pa.full === pb.full;
  if (A.some(x => B.some(y => x === y || (x.length >= 5 && y.length >= 5 && (x.startsWith(y) || y.startsWith(x) || lev1(x, y)))))) return true;
  const ja = pa.joined, jb = pb.joined;   // "bani yas" = "baniyas"
  return ja.length >= 6 && (ja === jb || lev1(ja, jb));
}
const sameMatch = (p, r) => p.commence_time && T(p.commence_time) === T(r.commence_time) && sameTeam(p.home_team, r.home_team) && sameTeam(p.away_team, r.away_team);

// Nome del campionato con il paese davanti ("Israel - Premier League", "Kazakhstan, Premier League"): alcuni bookmaker del feed lo scrivono,
// Pinnacle quasi mai. Se un'altra riga della stessa partita ce l'ha, si usa quello (26 ottobre 2026: su 888sport le partite si trovano per paese).
const CUP = /\b(?:super)?(cup|coppa|copa|pokal|puchar|coupe|kupa|kupasi|beker|ta[cç]a|cupa|trophy|shield)\b/i;
const isCup = l => CUP.test(String(l || ''));
const withCountry = l => /^[A-Za-zÀ-ÿ' .]{3,30}( - |, )/.test(String(l || ''));
/** Per ogni riga con Pinnacle aggiunge i bookmaker che il feed ha messo in un'altra riga della stessa partita (la riga con Pinnacle ha la precedenza). */
function mergeWithPinnacle(records) {
  const main = mainRecords(records);
  const withPin = main.filter(r => (r.bookmakers || []).some(b => b.key === 'pinnacle'));
  return withPin.map(p => {
    const books = [...p.bookmakers], have = new Set(books.map(b => b.key));
    let league = p.league;
    for (const r of main) {
      if (r === p || !sameMatch(p, r)) continue;
      if (!withCountry(league) && withCountry(r.league)) league = r.league;   // es. "Israel - Premier League" invece di "Premier League"
      if ((r.bookmakers || []).some(b => b.key === 'pinnacle')) continue;
      for (const b of r.bookmakers || []) if (!have.has(b.key)) { books.push(b); have.add(b.key); }
    }
    return { ...p, league, bookmakers: books };
  });
}

/** Una quota italiana e' "coerente" se tutti e tre i prezzi stanno entro il 35% di Pinnacle (altrimenti e' un altro mercato o un errore). */
function coherent(q, pin) {
  return ['home', 'draw', 'away'].every(k => Math.abs(q[k] / pin[k] - 1) <= 0.35);
}

/**
 * Cerca i segnali in un elenco di righe del feed. Ritorna una lista di candidati (al massimo uno per partita ed esito).
 * Nessun accesso a rete o database.
 */
// 22/11/2026: perche' una scansione trova 0 segnali (sabato dalle 9 alle 16:30 nove scansioni con 2.500-4.000 quote e nessun segnale):
// si contano le partite scartate per motivo e si salvano con la scansione
let lastDiag = null;
function findSignals(records, c, nowMs = Date.now()) {
  const out = [];
  const seen = new Set();
  const dg = { partite: 0, fuoriOrario: 0, rumore: 0, senzaPinnacle: 0, pinnacleVecchia: 0, margine: 0, senzaSitiFreschi: 0, sitiVecchi: 0, valutate: 0, etaPinMin: [],
    sbo: { ok: 0, assente: 0, vecchia: 0, vecchia2h: 0, margine: 0, margineAlto: 0, margineBasso: 0, sottoUno: 0, diversa: 0, conSegnale: 0, senzaSegnale: 0 }, etaSboMin: [], sboEsempi: [] };   // 🅢 19/12: perche' manca SBOBet
  lastDiag = dg;
  for (const r of mergeWithPinnacle(records)) {
    dg.partite++;
    const start = T(r.commence_time);
    if (!(start > nowMs + c.minLeadMin * 60000) || start > nowMs + c.windowHours * 3600000) { dg.fuoriOrario++; continue; }
    if (isReserve(r.home_team) || isReserve(r.away_team)) { dg.rumore++; continue; }   // giovanili, donne, riserve: quote poco affidabili
    if (FRIENDLY.test(r.league || '')) { dg.rumore++; continue; }
    if (youthCup(r)) { dg.rumore++; continue; }   // 26/12: la Youth League con i nomi dei grandi (era solo in 👑 🛡️ 📦)
    if (LEAGUE_FLAGS.some(f => words(r.league).includes(f))) { dg.rumore++; continue; }                                // campionati giovanili, femminili, riserve                                                       // amichevoli: formazioni e motivazioni ignote, quote poco affidabili
    const books = r.bookmakers || [];
    const pinB = books.find(b => b.key === 'pinnacle');
    const pin = pinB && trio(pinB.outcomes);
    if (!pin) { dg.senzaPinnacle++; continue; }
    if (pinB.last_update && dg.etaPinMin.length < 400) dg.etaPinMin.push(Math.round((nowMs - T(pinB.last_update)) / 60000));
    if (!fresh(pinB, nowMs, c.maxStaleMin)) { dg.pinnacleVecchia++; continue; }
    const over = 1 / pin.home + 1 / pin.draw + 1 / pin.away;
    if (over < 1 || over > 1.12) { dg.margine++; continue; }                // Pinnacle con margine strano: meglio non fidarsi
    const fair = noVigPower(pin);
    // 🅢 15/12 (Christian: "si"): SBOBet, l'altro bookmaker di riferimento del feed, come secondo giudice (solo misura)
    const sboB = books.find(b => b.key === 'sbobet'), sboQ = sboB && fresh(sboB, nowMs, c.maxStaleMin) ? trio(sboB.outcomes) : null;
    const sbo = sboQ && (1 / sboQ.home + 1 / sboQ.draw + 1 / sboQ.away) >= 1 && (1 / sboQ.home + 1 / sboQ.draw + 1 / sboQ.away) <= 1.12 && coherent(sboQ, pin) ? [sboQ.home, sboQ.draw, sboQ.away] : null;
    // 🅢 19/12 (Christian: «qui esce solo Pinnacle»): si conta perche' SBOBet manca: non c'e', vecchia (e se lo sarebbe entro 2 ore), margine strano, troppo diversa da Pinnacle
    { const sq = sboB && trio(sboB.outcomes), age = sboB && sboB.last_update ? (nowMs - T(sboB.last_update)) / 60000 : null;
      if (sbo) dg.sbo.ok++; else if (!sq) dg.sbo.assente++;
      else if (!fresh(sboB, nowMs, c.maxStaleMin)) { dg.sbo.vecchia++; if (age !== null && age <= 120) dg.sbo.vecchia2h++; }
      else if ((1 / sq.home + 1 / sq.draw + 1 / sq.away) < 1 || (1 / sq.home + 1 / sq.draw + 1 / sq.away) > 1.12) {
        // 🅢 19/12 sera: margine troppo alto o formato strano? (quote sotto 1 = quote «nette», senza la puntata)
        const ov = 1 / sq.home + 1 / sq.draw + 1 / sq.away, low = Math.min(sq.home, sq.draw, sq.away);
        dg.sbo.margine++; if (ov > 1.12) dg.sbo.margineAlto++; else dg.sbo.margineBasso++; if (low < 1.01) dg.sbo.sottoUno++;
        if (dg.sboEsempi.length < 4) dg.sboEsempi.push({ l: String(r.league || '').slice(0, 40), q: [sq.home, sq.draw, sq.away], p: [pin.home, pin.draw, pin.away], m: Math.round((ov - 1) * 1000) / 10 });
      } else dg.sbo.diversa++;
      if (age !== null && dg.etaSboMin.length < 400) dg.etaSboMin.push(Math.round(age)); }
    const it = {};
    for (const b of books) {
      if (!c.books.includes(b.key)) continue;
      if (!fresh(b, nowMs, c.maxStaleMin)) { dg.sitiVecchi++; continue; }
      const q = trio(b.outcomes);
      if (q && coherent(q, pin)) it[b.key] = { q, suspended: new Set(b.suspended || []) };
    }
    if (!Object.keys(it).length) { dg.senzaSitiFreschi++; continue; }
    dg.valutate++;
    for (const sel of ['home', 'draw', 'away']) {
      const k = `${r.event_id}|${sel}`;
      if (seen.has(k)) continue;
      let best = null;
      for (const [book, v] of Object.entries(it)) {
        if (v.suspended.has(OUT[sel])) continue;
        if (!best || v.q[sel] > best.odd) best = { book, odd: v.q[sel] };
      }
      if (!best) continue;
      const edge = (best.odd * fair[sel] - 1) * 100;
      if (edge < c.minEdge || edge > c.maxEdge || best.odd < c.minOdd || best.odd >= c.maxOdd) continue;
      seen.add(k);
      const nw = it.netwin ? it.netwin.q[sel] : null;
      out.push({
        event_id: r.event_id, league: r.league, home: r.home_team, away: r.away_team, commence_time: r.commence_time,
        selection: sel, book: best.book, odd: best.odd, fair_prob: fair[sel], edge_pct: edge,
        pin: [pin.home, pin.draw, pin.away], sbo,
        netwin_odd: nw, netwin_edge_pct: nw ? (nw * fair[sel] - 1) * 100 : null,
        quotes: Object.fromEntries(Object.entries(it).map(([bk, v]) => [bk, [v.q.home, v.q.draw, v.q.away]]))
      });
      dg.sbo[sbo ? 'conSegnale' : 'senzaSegnale']++;
    }
  }
  return out;
}

/**
 * 26/12 (Christian: «controlla tutti i filtri»): le stesse protezioni di ⭐ e 🎯 anche per 👑 🛡️ 📦: Pinnacle e siti letti da non piu' di
 * maxStaleMin minuti, margine di Pinnacle tra 0 e 12%, quote dei siti coerenti con Pinnacle. Puro: le partite pulite.
 */
function reliable(merged, c, nowMs = Date.now()) {
  const out = [];
  for (const r of merged || []) {
    const pinB = (r.bookmakers || []).find(b => b.key === 'pinnacle'), pin = pinB && trio(pinB.outcomes);
    if (!pin || !fresh(pinB, nowMs, c.maxStaleMin)) continue;
    const over = 1 / pin.home + 1 / pin.draw + 1 / pin.away; if (over < 1 || over > 1.12) continue;
    const bs = r.bookmakers.filter(b => b === pinB || (fresh(b, nowMs, c.maxStaleMin) && (q => q && coherent(q, pin))(trio(b.outcomes))));
    if (bs.length > 1) out.push({ ...r, bookmakers: bs });
  }
  return out;
}
/** 26/12: le schede di Oggi. Erano sempre 30, dalla partita piu' lontana: nei giorni pieni (6/12: 39 segnali aperti) sparivano quelle
 *  che iniziano prima, anche ⭐ e 🎯. Ora ci sono tutte quelle ancora da iniziare (al massimo 90) e almeno 10 gia' iniziate. Puro. */
function recentRows(latest, nowMs = Date.now()) {
  const open = latest.filter(r => T(r.commence_time) > nowMs).length;
  return latest.slice(0, Math.min(90, Math.max(30, open + 10)));
}
/** 26/12 (Christian: «prepara»): la 👑 giocata e non finita conta nel tetto del giorno (non nei freni sulle perdite, come dal 30/11). Puro. */
function addScalata(budget, stake) {
  const s = Number(stake) || 0;
  return s > 0 ? { ...budget, stakedToday: Math.round(((Number(budget.stakedToday) || 0) + s) * 100) / 100, scalStake: s } : budget;
}

/** Pinnacle alla chiusura per una partita (riga principale), oppure null. */
function closingPin(records, eventId) {
  const r = mainRecords(records).find(x => x.event_id === eventId && (x.bookmakers || []).some(b => b.key === 'pinnacle'));
  const b = r && r.bookmakers.find(x => x.key === 'pinnacle');
  return b ? trio(b.outcomes) : null;
}

/** Parte pura (testata): quante richieste odss si possono usare oggi per arrivare alla ricarica. */
function odssPace(remaining, usedToday, resetDay = 12, nowMs = Date.now()) {
  const d = new Date(nowMs);
  let reset = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), resetDay);
  if (reset <= nowMs) reset = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, resetDay);
  const daysLeft = Math.max(1, Math.ceil((reset - nowMs) / 86400000));
  const perDay = Math.max(4, Math.floor((remaining + usedToday) / daysLeft));
  return { daysLeft, perDay, usedToday, over: usedToday >= perDay, resetAt: new Date(reset).toISOString() };
}

/**
 * PIANO DELLE RICHIESTE ODSS fino alla ricarica (1° novembre 2026). Parte pura (testata).
 * Le chiusure (che misurano il valore) hanno la precedenza: si tiene da parte quanto serve per loro fino alla ricarica
 * (media degli ultimi 7 giorni, con un margine), non piu' una riserva fissa di 60 che alla ricarica andava sprecata.
 * Con quello che resta si sceglie la scansione piu' frequente che ci sta: ogni 2 ore, 3 ore o 4 ore (dalle 9 alle 22).
 */
function planScans({ remaining, daysLeft, closesPerDay, usedToday = 0, fromHour = 9, toHour = 22, options = [120, 180, 240], maxReserve = 60, margin = 10, hours = [], perScanExtra = 0 }) {
  const days = Math.max(1, daysLeft), closes = Math.max(4, Math.ceil(closesPerDay * 1.2));   // +20% per le giornate piene
  const reserve = Math.min(maxReserve, closes * days + margin);
  // 12 novembre 2026: con gli orari fissi (9, 12, 15, 18, 21) le scansioni sono quelle e non una ogni N ore; ogni scansione costa 1 + perScanExtra (le Over/Under: +1)
  if (hours.length) {
    const perDay = hours.length * (1 + perScanExtra) + closes;
    return { reserve, everyMin: 180, scansPerDay: hours.length, hours, ou: perScanExtra > 0, closesPerDay: closes, perDay, leftAtReset: Math.max(0, remaining - perDay * days) };
  }
  const scansPerDay = m => (Math.floor((toHour - fromHour) * 60 / m) + 1) * (1 + perScanExtra);
  const need = m => (scansPerDay(m) + closes) * days + margin;
  const pick = options.find(m => need(m) <= remaining) || options[options.length - 1];
  return { reserve, everyMin: pick, scansPerDay: scansPerDay(pick), closesPerDay: closes, perDay: scansPerDay(pick) + closes,
    leftAtReset: Math.max(0, remaining - (scansPerDay(pick) + closes) * days) };
}

/** Quote di tutti i siti (tranne Pinnacle) per una partita alla chiusura: { sito: [1, X, 2] }, oppure null. */
function closingQuotes(records, eventId) {
  const r = mergeWithPinnacle(mainRecords(records)).find(x => x.event_id === eventId);
  if (!r) return null;
  const out = {};
  for (const b of r.bookmakers || []) { if (b.key === 'pinnacle') continue; const q = trio(b.outcomes); if (q) out[b.key] = [q.home, q.draw, q.away]; }
  return Object.keys(out).length ? out : null;
}

/** Scrive sull'ultima richiesta di quel tipo cosa ha prodotto (solo registro: non blocca mai). */
async function noteRequest(pool, kind, info) {
  try { await pool.query(`UPDATE italia_requests SET info = $2 WHERE id = (SELECT MAX(id) FROM italia_requests WHERE kind = $1)`, [kind, JSON.stringify(info)]); } catch (e) { /* solo registro */ }
}

/** Ora italiana (0-23) per decidere se e' il momento di scansionare. */
/** Puro (6/12): con orari fissi si scansiona una sola volta per ora di calendario (Roma) e mai a meno di 20 minuti dal giro prima. */
/** 14/12 (Christian: alle 15:01 Pinnacle arrivava vecchio di 108 minuti su 46 partite su 65, letta buttata): se piu' di meta' delle partite
 *  ha Pinnacle vecchio, si riprova UNA volta 20 minuti dopo (1 credito, solo quando succede; prima volta in 60 letture). Parti pure. */
const RETRY_MIN = 20;
function needsRetry(diag) { const n = Number(diag && diag.partite) || 0, old = Number(diag && diag.pinnacleVecchia) || 0; return n >= 10 && old / n > 0.5; }
function retryDue(st, nowMs) { const at = st && Number(st.at); return !!(at && nowMs >= at && nowMs < at + 40 * 60000); }
/** 15/12: la riprova delle 14/12 non partiva mai: con retry il controllo cadeva su "non ancora" (20 minuti dopo l'ultima lettura < 45)
 *  e il segnale di riprova era gia' stato consumato. La riprova salta i controlli di orario. Parte pura. */
function timeGate({ hours = [], retry = false, lastOk = 0, nowMs, every = 180, fromMin = 0 }) {
  if (retry) return null;
  if (hours.length) return scanTooSoon(lastOk, nowMs, fromMin);
  return nowMs - lastOk < every * 60000 - 5 * 60000 ? 'non ancora' : null;   // 5 minuti di tolleranza: il giro passa ogni 10
}
function scanTooSoon(lastOk, nowMs, fromMin = 0) {
  // 6/12 (Christian: "parta alle 11"): la lettura di un'ora si fa solo nei primi 20 minuti; se e' saltata, si aspetta l'ora dopo
  // 14/12: la prima ora del weekend parte dai minuti di ITALIA_WEEKEND_START (8:30 -> finestra 8:30-8:49)
  const mi = romeMinute(nowMs);
  if (mi < fromMin || mi >= fromMin + 20) return fromMin ? `fuori dalla finestra (si legge tra :${String(fromMin).padStart(2, '0')} e :${fromMin + 19})` : 'fuori dalla finestra (si legge nei primi 20 minuti dell\'ora)';
  if (!lastOk) return null;
  if (nowMs - lastOk < 3600000 && romeHour(lastOk) === romeHour(nowMs)) return 'gia\' fatta in quest\'ora';
  return null;
}
const ROME_MIN = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', minute: '2-digit' });
function romeMinute(nowMs) { return Number(ROME_MIN.format(new Date(nowMs))); }
function romeHour(nowMs) {
  return Number(ROME_HOUR.format(new Date(nowMs))) % 24;
}

/** 12 novembre 2026: il giorno della ricarica odss il conto mostrato e' quello vecchio (ultima lettura di ieri) e il piano credeva
 *  "30 giorni alla ricarica", quindi bloccava la lettura che avrebbe scoperto i crediti nuovi. Parte pura (testata):
 *  vero se OGGI (ora italiana) e' il giorno di ricarica e oggi non c'e' ancora nessuna lettura con la quota: serve UNA lettura di sondaggio. */
const ROME_DAYNUM = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', day: 'numeric' });
function resetProbe(nowMs, resetDay, readsWithQuotaToday) {
  return Number(ROME_DAYNUM.format(new Date(nowMs))) === Number(resetDay) && Number(readsWithQuotaToday) === 0;
}

/** Il conto da usare per il piano: pieno se oggi si ricarica e non si e' ancora letto. Parte pura. */
function probeRem(rem, c, probe) { return probe ? Math.max(Number(rem) || 0, c.monthQuota || 0) : rem; }
/** Letture con la quota da mezzanotte UTC (quando odss ricarica): una chiusura letta a mezzanotte e mezza italiana porta ancora il conto vecchio. */
async function readsSinceReset(pool, nowMs = Date.now()) {
  const d = new Date(nowMs), from = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
  return (await pool.query(`SELECT COUNT(*)::int AS n FROM italia_requests WHERE ok AND quota_remaining IS NOT NULL AND at >= $1`, [from]).then(r => r.rows[0] || { n: 0 })).n;
}

/** Quota minima da accettare sul sito: sotto questa il vantaggio sul prezzo giusto di Pinnacle scende sotto la soglia. */
function minOdd(fairProb, minEdgePct) { return Math.ceil((1 + minEdgePct / 100) / fairProb * 100) / 100; }

function signalText(s, minEdgePct = 2) {
  const when = ROME_WHEN.format(new Date(s.commence_time));
  const n = (v, d = 2) => Number(v).toFixed(d).replace('.', ',');
  const pick = s.selection === 'home' ? `1 (${s.home})` : s.selection === 'away' ? `2 (${s.away})` : 'X (pareggio)';
  const nw = s.netwin_odd && s.book !== 'netwin' ? `\nNetwin: ${n(s.netwin_odd)} (${s.netwin_edge_pct >= 0 ? '+' : ''}${n(s.netwin_edge_pct, 1)}%)` : '';
  return `🇮🇹 <b>${s.home} – ${s.away}</b>\n${s.league}, ${when}\nPunta <b>${pick}</b> a <b>${n(s.odd)}</b> su ${BOOK_NAMES[s.book] || s.book} (+${n(s.edge_pct, 1)}% su Pinnacle)\nGioca solo se la quota è almeno <b>${n(minOdd(s.fair_prob, minEdgePct))}</b>${nw}`;
}

// ------------------------------------------------------------------------------------------- database e rete

let ready = false;
async function ensureTables(pool) {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS italia_signals (
    id SERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    event_id TEXT NOT NULL, league TEXT, home TEXT, away TEXT, commence_time TIMESTAMPTZ,
    selection TEXT NOT NULL, book TEXT, odd NUMERIC(8,3), fair_prob NUMERIC(8,5), edge_pct NUMERIC(8,3),
    pin_h NUMERIC(8,3), pin_d NUMERIC(8,3), pin_a NUMERIC(8,3),
    netwin_odd NUMERIC(8,3), netwin_edge_pct NUMERIC(8,3), quotes JSONB,
    close_pin_h NUMERIC(8,3), close_pin_d NUMERIC(8,3), close_pin_a NUMERIC(8,3), closing_fair_prob NUMERIC(8,5),
    clv_pct NUMERIC(8,3), netwin_clv_pct NUMERIC(8,3), close_lag_min INT, close_captured_at TIMESTAMPTZ,
    strategy TEXT NOT NULL DEFAULT 'I')`);
  // tabelle create prima della strategia B: colonna nuova e unicita' per (partita, esito, strategia)
  await pool.query(`ALTER TABLE italia_signals ADD COLUMN IF NOT EXISTS strategy TEXT NOT NULL DEFAULT 'I'`);
  await pool.query(`ALTER TABLE italia_signals DROP CONSTRAINT IF EXISTS italia_signals_event_id_selection_key`);
  // fase del segnale: 'far' = uscito oltre 3 ore dal calcio d'inizio, 'near' = entro 3 ore. Per ogni partita ed esito
  // ci possono essere al massimo due righe: la prima uscita e la rilettura vicino al calcio d'inizio (serve alla F2).
  await pool.query(`ALTER TABLE italia_signals ADD COLUMN IF NOT EXISTS phase TEXT`);
  for (const k of ['sbo_h', 'sbo_d', 'sbo_a']) await pool.query(`ALTER TABLE italia_signals ADD COLUMN IF NOT EXISTS ${k} NUMERIC(8,3)`);   // 🅢 15/12: SBOBet al segnale
  await pool.query(`UPDATE italia_signals SET phase = CASE WHEN commence_time - created_at <= INTERVAL '${NEAR_HOURS} hours' THEN 'near' ELSE 'far' END WHERE phase IS NULL`);
  await pool.query(`DROP INDEX IF EXISTS italia_signals_uniq`);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS italia_signals_uniq2 ON italia_signals (event_id, selection, strategy, phase)`);
  // tentativo di chiusura gia' fatto (anche se Pinnacle mancava): la stessa partita non si richiede di nuovo ogni 10 minuti
  await pool.query(`ALTER TABLE italia_signals ADD COLUMN IF NOT EXISTS close_tried_at TIMESTAMPTZ`);
  // 31 ottobre 2026: categoria del segnale fissata al momento in cui esce (✅, 🛡️, solidita', coppa...) e regole attive,
  // cosi' le analisi non dipendono dalle regole cambiate dopo. Si scrive una volta sola e poi non si tocca piu'.
  await pool.query(`ALTER TABLE italia_signals ADD COLUMN IF NOT EXISTS flags JSONB`);
  // 1° novembre 2026: quote dei siti italiani alla chiusura (stessa richiesta di Pinnacle, nessun costo in piu')
  await pool.query(`ALTER TABLE italia_signals ADD COLUMN IF NOT EXISTS close_quotes JSONB`);
  await pool.query(`CREATE TABLE IF NOT EXISTS italia_requests (
    id SERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT NOW(), kind TEXT, ok BOOLEAN, records INT, quota_remaining INT, note TEXT)`);
  // 1° novembre 2026: cosa ha fatto ogni richiesta (partite viste, segnali trovati, chiusure prese)
  await pool.query(`ALTER TABLE italia_requests ADD COLUMN IF NOT EXISTS info JSONB`);
  ready = true;
}

async function usedThisMonth(pool) {
  const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM italia_requests WHERE at >= date_trunc('month', NOW())`);
  return rows[0].n;
}

/** Richieste rimaste sull'account odss secondo l'ultima risposta (la quota e' condivisa con le altre chiavi dello stesso account). */
async function lastRemaining(pool) {
  const { rows } = await pool.query(`SELECT quota_remaining FROM italia_requests WHERE quota_remaining IS NOT NULL ORDER BY id DESC LIMIT 1`);
  return rows.length ? Number(rows[0].quota_remaining) : null;
}

async function fetchOdds(pool, c, params, kind, http = axios) {
  let ok = false, records = 0, remaining = null, note = null, data = null;
  const SM = require('./samematch'), calcio = !params || !params.sport || params.sport === 'calcio';
  if (params && params.event_id) params = { ...params, event_id: [...new Set(String(params.event_id).split(',').map(SM.feedId))].join(',') };   // 26/12: la fonte conosce solo il codice originale
  try {
    const res = await http.get(`${BASE}/odds`, { params: { sport: 'calcio', market: '1x2', limit: 5000, ...params }, headers: { 'x-api-key': c.key }, timeout: 45000 });
    data = res.data || {};
    records = (data.odds || []).length;
    // 14 novembre 2026: se la risposta arriva piena al tetto, probabilmente le ultime quote sono state tagliate (successo con l'Over/Under del sabato: 5000)
    const cap = Number((params && params.limit) || 5000);
    if (records >= cap) note = `limite di ${cap} quote raggiunto: alcune quote potrebbero mancare`;
    const h = res.headers || {};
    remaining = h['x-quota-remaining'] !== undefined ? Number(h['x-quota-remaining']) : null;
    ok = true;
    return calcio ? await SM.splitRematches(pool, data.odds || []) : data.odds || [];   // 26/12: le rivincite prendono un codice loro
  } catch (err) {
    note = (err.response && err.response.data && (err.response.data.error || err.response.data.code)) || err.message;
    throw err;
  } finally {
    try { await pool.query(`INSERT INTO italia_requests (kind, ok, records, quota_remaining, note) VALUES ($1,$2,$3,$4,$5)`, [kind, ok, records, Number.isFinite(remaining) ? remaining : null, note ? String(note).slice(0, 300) : null]); } catch (e) { /* solo registro */ }
  }
}

const ROME_WD = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', weekday: 'short' });
function isWeekendRome(t) { return ['Sat', 'Sun'].includes(ROME_WD.format(new Date(t))); }
/** Da che minuto della giornata si legge (weekend: ITALIA_WEEKEND_START, feriali: ITALIA_WEEKDAY_START, se prima di fromHour). Parte pura. */
function startMinOf(c, nowMs) { const base = c.fromHour * 60, s = isWeekendRome(nowMs) ? (c.scanWeekend ? c.weekendStart : null) : c.scanPlus ? c.weekdayStart : null; return s !== null && s !== undefined && s < base ? s : base; }
/** Il piano di oggi, dai numeri del registro (chiusure medie degli ultimi 7 giorni). */
async function planOf(pool, c, rem, nowMs = Date.now()) {
  // 1/1/2027: il giorno della ricarica il conto e' ancora quello di ieri (87 per 31 giorni): il piano scendeva a 5 letture e saltava le 8:30.
  // Fino alla prima lettura si usa il conto pieno; poi comanda il numero vero di odss.
  if (resetProbe(nowMs, c.resetDay, 0)) rem = probeRem(rem, c, resetProbe(nowMs, c.resetDay, await readsSinceReset(pool, nowMs)));
  const { rows } = await pool.query(`SELECT COUNT(*) FILTER (WHERE kind = 'close' AND at >= NOW() - INTERVAL '7 days')::int AS closes,
    COUNT(*) FILTER (WHERE at >= date_trunc('day', NOW()))::int AS today FROM italia_requests`);
  const pace = odssPace(rem, rows[0].today, c.resetDay, nowMs);
  const mk = hours => ({ ...planScans({ remaining: rem, daysLeft: pace.daysLeft, closesPerDay: rows[0].closes / 7 + (require('./dcpaper').dcCfg().on ? 1 : 0) + basketPerDay(), fromHour: c.fromHour, toHour: c.toHour, maxReserve: c.closeReserve, hours, perScanExtra: c.ouEnabled ? 1 : 0 }), daysLeft: pace.daysLeft, resetAt: pace.resetAt });
  // giorni di sabato e domenica da oggi alla ricarica (ora italiana), e se oggi e' sabato o domenica
  const wd = isWeekendRome;
  let weekendDays = 0; for (let t = nowMs; t < Date.parse(pace.resetAt); t += 86400000) if (wd(t)) weekendDays++;
  return choosePlan(mk, c, { weekendDays, isWeekend: wd(nowMs) });
}
/** Orari piu' fitti se il conto regge, altrimenti quelli di base (paracadute). Parte pura. */
const PLUS_MIN_LEFT = 30;
// 5/12: le letture del basket (feriali) entrano nel conto del piano, prima no: il piano pensava di avere piu' richieste di quelle vere
function basketPerDay() { let n = 0; try { n += require('./basket').activeSlots().length * 5 / 7; } catch (e) { /* facoltativo */ } try { n += require('./anticipo').perDay(); } catch (e) { /* facoltativo */ } return n; }   // 6/12: + la lettura in anticipo dei feriali
function choosePlan(mk, c, { weekendDays = 0, isWeekend = false } = {}) {
  const base = mk(c.scanHours);
  if (!c.scanPlus || !c.scanHours.length || !c.scanHoursPlus.length) return { ...base, plus: false };
  const plus = mk(c.scanHoursPlus), min = p => Math.max(PLUS_MIN_LEFT, p.reserve);
  // 20/11/2026: ogni ora nel weekend, solo se anche contando tutti i weekend fino alla ricarica restano almeno 30 richieste
  // 30/12: dal piano pieno in giu' a passi (scanSteps): si prende il primo che regge fino alla ricarica, contando feriali e weekend
  const full = c.scanWeekend && (c.scanHoursWeekend || []).length > c.scanHoursPlus.length ? c.scanHoursWeekend : null;
  if (full && weekendDays > 0) {
    const steps = [{ wd: c.scanHoursPlus, wk: full }, ...(c.scanSteps || []).map(x => ({ wd: x.wd || c.scanHoursPlus, wk: x.wk || full }))];
    for (const [k, x] of steps.entries()) {
      if (k && (x.wd.length > c.scanHoursPlus.length || x.wk.length > full.length)) continue;
      const p = mk(x.wd), extra = x.wk.length - x.wd.length, left = p.leftAtReset - extra * weekendDays;
      if (!(p.leftAtReset > 0) || left < min(p)) continue;
      return isWeekend ? { ...p, hours: x.wk, scansPerDay: x.wk.length, perDay: p.perDay + extra, leftAtReset: left, plus: true, weekend: true, step: k }
        : { ...p, leftAtReset: left, plus: true, weekendHours: x.wk, step: k };
    }
  } else if (!weekendDays) {
    for (const [k, h] of [c.scanHoursPlus, ...(c.scanSteps || []).map(x => x.wd).filter(h => h && h.length < c.scanHoursPlus.length)].entries()) { const p = mk(h); if (p.leftAtReset >= min(p)) return { ...p, plus: true, step: k }; }
  }
  if (plus.leftAtReset >= min(plus)) return { ...plus, plus: true };
  return { ...base, plus: false, fallback: `con ${c.scanHoursPlus.length} scansioni al giorno alla ricarica resterebbero ${plus.leftAtReset} richieste (riserva ${Math.max(PLUS_MIN_LEFT, plus.reserve)}): restano ${c.scanHours.length}` };
}

async function fixKickoffs(pool, records) {
  const m = new Map(); for (const r of records || []) if (r.event_id && r.commence_time) m.set(r.event_id, new Date(r.commence_time).toISOString());
  if (!m.size) return 0;
  const r = await pool.query(`UPDATE italia_signals s SET commence_time = v.ct FROM (SELECT unnest($1::text[]) AS id, unnest($2::timestamptz[]) AS ct) v
    WHERE s.event_id = v.id AND s.result IS NULL AND s.commence_time <> v.ct AND ABS(EXTRACT(EPOCH FROM (s.commence_time - v.ct))) < 172800`, [[...m.keys()], [...m.values()]]);
  return r.rowCount || 0;
}
async function scan(pool, c, { nowMs = Date.now(), http, notify } = {}) {
  const h = romeHour(nowMs), start = startMinOf(c, nowMs);
  if (h * 60 + romeMinute(nowMs) < start || h >= c.toHour) return { scan: 'fuori orario' };
  const rem = await lastRemaining(pool);
  const plan = rem !== null ? await planOf(pool, c, rem, nowMs) : null;
  const hours = plan && plan.hours ? plan.hours : c.scanHours;
  let retry = false; try { retry = retryDue(await require('./calib').loadState(pool, 'scan_retry'), nowMs); } catch (e) { /* facoltativo */ }
  if (retry) { try { await require('./calib').saveState(pool, 'scan_retry', { at: 0 }); } catch (e) { /* facoltativo */ } }   // una volta sola
  if (!retry && hours.length && !hours.includes(h)) return { scan: 'non e\' un orario di scansione' };
  const { rows } = await pool.query(`SELECT MAX(at) FILTER (WHERE ok) AS last_ok, MAX(at) FILTER (WHERE NOT ok) AS last_ko FROM italia_requests WHERE kind = 'scan'`);
  const lastOk = rows[0].last_ok ? T(rows[0].last_ok) : 0, lastKo = rows[0].last_ko ? T(rows[0].last_ko) : 0;
  let every = plan ? Math.min(plan.everyMin, Math.max(c.scanEveryMin, 240)) : c.scanEveryMin;
  // orari fissi: basta evitare un doppio giro nella stessa ora (16/11: con gli orari ogni 2 ore il limite e' la distanza minima tra due orari, meno 10 minuti)
  if (hours.length) { const hs = [...hours].sort((a, b) => a - b), gap = hs.length > 1 ? Math.min(...hs.slice(1).map((x, i) => x - hs[i])) : 3; every = Math.min(every, gap * 60 - 10); }
  // 6/12: con gli orari ogni ora (weekend) il limite "distanza meno 10 minuti" (50') faceva un SECONDO giro nella stessa ora
  // (9:03 e 9:50: crediti in piu') e spostava i successivi (le 10 diventavano le 10:40). Con gli orari fissi: un giro per ora.
  { const why = timeGate({ hours, retry, lastOk, nowMs, every, fromMin: h === Math.floor(start / 60) ? start % 60 : 0 }); if (why) return { scan: why }; }
  if (lastKo > lastOk && nowMs - lastKo < 30 * 60000) return { scan: 'in pausa dopo un errore' };    // chiave sbagliata o servizio giu': non insistere ogni 10 minuti
  // 30/12: il conto vero di odss (rem) comanda; il tetto fisso vale solo quando quel numero manca (in un mese pieno avrebbe fermato le letture prima)
  if (rem === null && await usedThisMonth(pool) >= c.monthlyCap - c.closeReserve) return { scan: 'tetto mensile' };
  const probe = resetProbe(nowMs, c.resetDay, await readsSinceReset(pool, nowMs));   // giorno di ricarica: una lettura per scoprire i crediti nuovi
  if (!probe && rem !== null && rem <= (plan ? plan.reserve : c.closeReserve)) return { scan: 'quota odss quasi finita: restano solo le chiusure' };
  // 1° novembre 2026: richieste distribuite fino alla ricarica. Budget di oggi = rimaste / giorni alla ricarica;
  // se oggi e' gia' stato speso, niente scansione (le chiusure, che misurano il valore, continuano).
  if (rem !== null && !probe && !(plan && plan.weekend)) {   // nel weekend il piano ha gia' contato i crediti di tutti i weekend: niente tetto giornaliero
    const p = odssPace(rem, (await pool.query(`SELECT COUNT(*)::int AS n FROM italia_requests WHERE at >= date_trunc('day', NOW())`)).rows[0].n, c.resetDay, nowMs);
    if (p.over) return { scan: `budget di oggi finito (${p.usedToday} su ${p.perDay})` };
  }
  // 16/12: nei feriali finestra di 12 ore (weekend invariato)
  // 17/12 sera (Christian: "nel weekend sono con la mia compagna" -> "prepara"): 12 ore anche nel weekend, cosi' alle 8:30-10 si vede
  // quasi tutta la giornata (le ⭐ a piu' di 6 ore dal via sono "presto": 1 € finche' non si misura)
  const win = isWeekendRome(nowMs) ? c.weekendWindowHours : c.weekdayWindowHours;
  if (win > c.windowHours) c = { ...c, windowHours: win };
  const bookList = [...new Set(['pinnacle', 'sbobet', ...c.books, ...(c.bEnabled ? c.bBooks : []), ...(c.tEnabled ? c.tBooks : [])])].join(',');   // 15/12: + SBOBet, secondo giudice (stessi crediti)
  let records = await fetchOdds(pool, c, {
    bookmakers: bookList,
    commence_from: new Date(nowMs + c.minLeadMin * 60000).toISOString(),
    commence_to: new Date(nowMs + c.windowHours * 3600000).toISOString()
  }, 'scan', http);
  // il sabato mattina 12 ore possono superare le 5.000 quote di una risposta: solo allora si legge a parte la seconda meta' (1 credito in piu')
  if (records.length >= 5000 && c.windowHours > 6) {
    try { records = records.concat(await fetchOdds(pool, c, { bookmakers: bookList, commence_from: new Date(nowMs + 6 * 3600000).toISOString(), commence_to: new Date(nowMs + c.windowHours * 3600000).toISOString() }, 'scan2', http)); } catch (e) { /* si va avanti con la prima parte */ }
  }
  if (!pinBoardDropped) { pinBoardDropped = true; try { await pool.query('DROP TABLE IF EXISTS pin_board'); } catch (e) { /* facoltativo */ } }   // quote maggiorate tolte il 1° novembre
  // ⚽ gol: prezzo 1X2 di Pinnacle di tutte le partite viste (gratis) e, se accese, le quote Over/Under (una richiesta in piu')
  let golOut = {};
  // 22/11: se il feed sposta l'orario di una partita (stessa partita, entro 48 ore) si corregge anche sulle righe gia' salvate e ancora aperte.
  // Prima Pachuca-Toluca era rimasta alle 15:15 (orario sbagliato) mentre si giocava alle 22:50: sembrava da chiudere e finiva "rinviata"
  try { golOut.orariCorretti = await fixKickoffs(pool, records); } catch (e) { golOut.erroreOrari = e.message; }
  // 22/11 sera (Christian: "togli"): Gol/Over-Under e Valanga spenti (−18 € sulla carta, crediti e traffico). Resta solo goal_watch,
  // l'elenco delle partite viste, che serve a IA, risultati e prove
  try { const merged = mergeWithPinnacle(records), G = require('./goals'); golOut.partiteGol = await G.watch(pool, merged, trio, nowMs); } catch (e) { /* facoltativo */ }
  // 🔒 le piu' sicure sulla carta (20/11): stessa richiesta, nessun credito in piu'
  const mergedAll = mergeWithPinnacle(records);
  // 22/11 sera: Sicure sulla carta e Migliori sulla carta spente (verdetto: vincono spesso ma perdono; il Bivio fa meglio). Dati in archivio.
  // 🏆 le migliori del giorno sulla carta (20/11): fiducia + valore + quadro buono, stessa richiesta
  // 🧭 il bivio sulla carta (22/11): per ogni partita la giocata che fa crescere di piu' la cassa, stessa richiesta
  // ⚡ 17/12: le regole applicate da Christian (Analisi → Decisioni) prima di scegliere e avvisare; poi, senza fermare la lettura,
  // l'avviso se un'idea e' pronta da decidere (al massimo ogni 3 ore)
  try { await require('./decisioni').refresh(pool, { nowMs }); } catch (e) { /* restano le ultime */ }
  require('./decisioni').notify(pool, { nowMs }).catch(e => console.warn('decisioni avviso:', e.message));
  require('./gradini').notify(pool, { nowMs }).catch(e => console.warn('gradini avviso:', e.message));   // 📈 31/12
  try { golOut.bivioCarta = await require('./bivio').record(pool, mergedAll, c.myBooks, nowMs); } catch (e) { golOut.erroreBivio = e.message; }
  const good = reliable(mergedAll, c, nowMs);   // 26/12: solo quote fresche e credibili, come per ⭐ e 🎯
  // 🪜 la scalata (21/11): la giocata del giorno, fissata alla prima scansione che la trova
  try { golOut.scalata = await require('./scalata').record(pool, good, c.myBooks, nowMs);
    if (golOut.scalata) require('./scalata').notifyPick(pool, { nowMs }).catch(e => console.warn('avviso 👑:', e.message)); } catch (e) { golOut.erroreScalata = e.message; }
  // 🛡️ 7/12: svago doppia chance (stimata dalle quote 1X2 dei 4 siti): nessun credito in piu', usa questa lettura
  try { Object.assign(golOut, await require('./doppia').record(pool, good.filter(ev => !isNoise(ev)), nowMs, mergedAll.filter(ev => !isNoise(ev)))); } catch (e) { golOut.erroreDoppie = e.message; }
  const found = findSignals(records, c, nowMs), diagI = lastDiag;
  // 23/12: le partite del pacchetto che escono anche come segnale (⭐ 🎯 🎈) si avvisano una volta sola, con la notifica del segnale
  const sigNow = new Set(found.map(s => ({ ...s, strategy: 'I', pin_h: s.pin[0], pin_d: s.pin[1], pin_a: s.pin[2], created_at: new Date(nowMs).toISOString() }))
    .filter(r => { try { return isCanon(r) || isSicura(r) || isSvago(r); } catch (e) { return false; } }).map(r => `${r.event_id}|${r.selection}`));
  // 📦 17/12: pacchetto dei feriali (2 Svago migliori dell'ora; doppie chance e doppietta nei loro moduli). Stessa lettura, zero crediti
  try { const D = require('./doppia'), amb = D.ambiguous(mergedAll), sc = new Set((await pool.query(`SELECT event_id FROM scalata_picks WHERE result IS NULL`)).rows.map(x => x.event_id)), k = ev => String(ev.home_team || '').toLowerCase().trim() + '|' + String(ev.away_team || '').toLowerCase().trim();
    Object.assign(golOut, await require('./pacchetto').record(pool, good.filter(ev => !isNoise(ev) && !amb.has(k(ev)) && !sc.has(ev.event_id)), nowMs, { already: x => sigNow.has(`${x.event_id}|${x.selection}`) })); } catch (e) { golOut.errorePacchetto = e.message; }
  const foundB = c.bEnabled ? findSignals(records, cfgFor(c, 'B'), nowMs) : [];
  const foundT = c.tEnabled ? findSignals(records, cfgFor(c, 'T'), nowMs) : [];
  const fresh = [];
  let nuoviB = 0;
  for (const [strategy, list] of [['I', found], ['B', foundB], ['T', foundT]]) {
    for (const s of list) {
      const r = await pool.query(
        `INSERT INTO italia_signals (event_id, league, home, away, commence_time, selection, book, odd, fair_prob, edge_pct, pin_h, pin_d, pin_a, netwin_odd, netwin_edge_pct, quotes, strategy, phase, sbo_h, sbo_d, sbo_a)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) ON CONFLICT (event_id, selection, strategy, phase) DO NOTHING RETURNING id`,
        [s.event_id, s.league, s.home, s.away, s.commence_time, s.selection, s.book, s.odd, s.fair_prob, s.edge_pct, s.pin[0], s.pin[1], s.pin[2], s.netwin_odd, s.netwin_edge_pct, JSON.stringify(s.quotes), strategy,
         (T(s.commence_time) - nowMs) / 3600000 <= NEAR_HOURS ? 'near' : 'far', s.sbo ? s.sbo[0] : null, s.sbo ? s.sbo[1] : null, s.sbo ? s.sbo[2] : null]);
      if (r.rowCount) {
        // una rilettura di un segnale gia' avvisato non manda un secondo messaggio
        const again = (await pool.query(`SELECT COUNT(*)::int AS n FROM italia_signals WHERE event_id = $1 AND selection = $2 AND strategy = $3`, [s.event_id, s.selection, strategy])).rows[0].n > 1;
        if (strategy === 'I') { if (!again) fresh.push(s); } else if (strategy === 'B' && !again) nuoviB++;
      }
    }
  }
  if (fresh.length && notify) {
    try { await notify(`<b>Quote italiane – prova senza soldi</b>\n\n${fresh.map(x => signalText(x, c.minEdge)).join('\n\n')}\n\n<i>La quota cambia in fretta: controlla sul sito prima di giocare.</i>`); } catch (e) { /* avviso facoltativo */ }
  }
  const partite = new Set(mainRecords(records).map(r => r.event_id)).size;
  // 22/11: gli errori dei passi facoltativi (gol, sicure, migliori, bivio, scalata...) si salvano con la scansione: prima si vedevano solo nei log di Render
  const errori = Object.fromEntries(Object.entries(golOut).filter(([k]) => /^errore/.test(k)).map(([k, v]) => [k, String(v).slice(0, 200)]));
  let diag = null; try { if (diagI) { const a = [...diagI.etaPinMin].sort((x, y) => x - y); const sa = [...(diagI.etaSboMin || [])].sort((x, y) => x - y); diag = { ...diagI, etaPinMin: undefined, etaSboMin: undefined, etaSboMediana: sa.length ? sa[Math.floor(sa.length / 2)] : null, etaPinMediana: a.length ? a[Math.floor(a.length / 2)] : null, etaPinMax: a.length ? a[a.length - 1] : null }; } } catch (e) { diag = null; }
  // 14/12: Pinnacle vecchio su piu' di meta' delle partite -> si riprova tra 20 minuti (non dopo un riprova)
  if (!retry && needsRetry(diag)) { try { await require('./calib').saveState(pool, 'scan_retry', { at: nowMs + RETRY_MIN * 60000 }); } catch (e) { /* facoltativo */ } }
  await noteRequest(pool, 'scan', { ...(retry ? { riprova: true } : {}), righe: records.length, partite, candidatiI: found.length, nuoviI: fresh.length, candidatiB: foundB.length, nuoviB, candidatiT: foundT.length, ...(Object.keys(errori).length ? { errori } : {}), ...(diag ? { diag } : {}) });
  return { scan: 'fatta', righe: records.length, partite, candidati: found.length, nuovi: fresh.length, nuoviB, candidatiT: foundT.length, ...golOut };
}

/**
 * PRIORITA' DELLE CHIUSURE (16 novembre 2026). Una richiesta odss legge in un colpo solo tutte le partite che le passiamo,
 * quindi il numero di chiusure non e' limitato a 5 al giorno: si perdevano i segnali che non facevano parte di nessun gruppo
 * (dal 12/11 non si chiudevano per risparmiare crediti). Ora:
 *  1. membri in campo nella pagella (Justice League, Prova, Coppe), dal calcio d'inizio piu' vicino
 *  2. partite che hai giocato davvero (played_bets)
 *  3. gruppi misurati sulla carta (Superman, fascia bassa, quote alte, mercati medi)
 *  4. tutti gli altri segnali: salgono GRATIS sulla stessa richiesta, non ne fanno mai partire una da soli
 * Solo 1-3 fanno partire una richiesta. Se le partite sono tante si dividono in piu' richieste (al massimo 40 partite l'una),
 * ma le richieste in piu' partono solo se contengono almeno un segnale 1-3. Nessuna regola di gioco cambia.
 */
const CLOSE_MAX_EVENTS = 40;
const ACTIVE_MEMBERS = { oceani: r => isOceani(r), prova: r => isProva(r), coppe: r => isCoppe(r) };
function closeTier(r, { team = null, playedIds = new Set() } = {}) {
  if (r.strategy !== 'I') return Number(r.edge_pct || 0) >= 0 ? 3 : 4;
  for (const [k, f] of Object.entries(ACTIVE_MEMBERS)) if ((!team || team[k] !== false) && f(r)) return 1;
  if (playedIds.has(Number(r.id))) return 2;
  if (isAwayThin(r) || PAPER.groups.some(g => isPaperGroup(r, g)) || isOceani(r) || isProva(r) || isCoppe(r)) return 3;
  return 4;
}
const TIER_NAMES = { 1: 'membri in campo', 2: 'giocate', 3: 'gruppi sulla carta', 4: 'altri (gratis sulla stessa richiesta)' };
/** Ordina e raggruppa in richieste. Parte pura (testata). */
function closeBatches(rows, opts = {}) {
  const t = rows.map(r => ({ r, tier: closeTier(r, opts) })).sort((a, b) => (a.tier - b.tier) || (T(a.r.commence_time) - T(b.r.commence_time)));
  const order = [], seen = new Map();
  for (const x of t) { if (!seen.has(x.r.event_id)) { seen.set(x.r.event_id, x.tier); order.push(x.r.event_id); } else seen.set(x.r.event_id, Math.min(seen.get(x.r.event_id), x.tier)); }
  const batches = [];
  for (let i = 0; i < order.length; i += CLOSE_MAX_EVENTS) { const ev = order.slice(i, i + CLOSE_MAX_EVENTS); batches.push({ events: ev, paid: ev.some(e => seen.get(e) <= 3) }); }
  return { ranked: t, batches: batches.filter(b => b.paid) };
}

async function captureClosing(pool, c, { nowMs = Date.now(), http } = {}) {
  const { rows: cand } = await pool.query(
    `SELECT id, event_id, selection, odd, netwin_odd, commence_time, close_lag_min, COALESCE(strategy, 'I') AS strategy, edge_pct, league, pin_h, pin_d, pin_a, home, away FROM italia_signals
     WHERE commence_time > to_timestamp($1::double precision / 1000) AND commence_time <= to_timestamp($1::double precision / 1000) + make_interval(mins => $2::int)
       AND close_captured_at IS NULL AND close_tried_at IS NULL`,
    [nowMs, c.closeWindowMin]);
  if (!cand.length) return { chiusure: 0 };
  let team = null; try { team = (await require('./team').stateOf(pool)).on; } catch (e) { /* pagella facoltativa */ }
  let playedIds = new Set(); try { playedIds = new Set((await pool.query(`SELECT signal_id FROM played_bets WHERE signal_id = ANY($1::int[])`, [cand.map(r => Number(r.id))])).rows.map(r => Number(r.signal_id))); } catch (e) { /* tabella non ancora creata */ }
  const opts = { team, playedIds };
  // i segnali T e quelli di fascia 4 non fanno mai partire una richiesta da soli
  const triggers = cand.filter(r => r.strategy !== 'T' && closeTier(r, opts) <= 3);
  if (!triggers.length) return { chiusure: 0 };
  // si aspetta che almeno una partita importante sia vicina: cosi' una sola richiesta copre il gruppo e la chiusura e' piu' fedele
  if (!triggers.some(r => T(r.commence_time) - nowMs <= c.closeTriggerMin * 60000)) return { chiusure: 0, nota: 'non ancora' };
  if (await usedThisMonth(pool) >= c.monthlyCap && await lastRemaining(pool) === null) return { chiusure: 0, nota: 'tetto mensile' };
  const rem = await lastRemaining(pool);
  if (rem !== null && rem <= 3) return { chiusure: 0, nota: 'quota odss finita' };
  const { batches } = closeBatches(cand, opts);
  let n = 0, richieste = 0;
  for (const bt of batches) {
    const rows = cand.filter(r => bt.events.includes(r.event_id));
    // stessa richiesta: Pinnacle per la chiusura + i siti italiani, per sapere se la quota era ancora prendibile al calcio d'inizio
    const records = await fetchOdds(pool, c, { event_id: bt.events.join(','), bookmakers: [...new Set(['pinnacle', ...c.books, ...c.myBooks, ...(c.tEnabled ? c.tBooks : [])])].join(',') }, 'close', http);
    richieste++;
    // 25 ottobre 2026: un solo tentativo per segnale (prima la stessa partita si richiedeva a ogni giro fino al calcio d'inizio)
    await pool.query(`UPDATE italia_signals SET close_tried_at = NOW() WHERE id = ANY($1::int[])`, [rows.map(r => Number(r.id))]);
    let k = 0;
    for (const s of rows) {
      const pin = closingPin(records, s.event_id);
      if (!pin) continue;
      const fair = noVigPower(pin)[s.selection];
      const lag = Math.max(0, Math.round((T(s.commence_time) - nowMs) / 60000));
      await pool.query(
        `UPDATE italia_signals SET close_pin_h=$2, close_pin_d=$3, close_pin_a=$4, closing_fair_prob=$5, clv_pct=$6, netwin_clv_pct=$7, close_lag_min=$8, close_captured_at=NOW(), close_quotes=$9 WHERE id=$1`,
        [s.id, pin.home, pin.draw, pin.away, fair, (Number(s.odd) * fair - 1) * 100, s.netwin_odd ? (Number(s.netwin_odd) * fair - 1) * 100 : null, lag, (() => { const q = closingQuotes(records, s.event_id); return q ? JSON.stringify(q) : null; })()]);
      k++;
    }
    n += k;
    const tiers = {}; for (const r of rows) { const t = closeTier(r, opts); tiers[t] = (tiers[t] || 0) + 1; }
    await noteRequest(pool, 'close', { partite: bt.events.length, segnali: rows.length, chiusure: k, perPriorita: tiers, conQuoteItaliane: rows.filter(s => closingQuotes(records, s.event_id)).length });
  }
  return { chiusure: n, richiesteChiusura: richieste };
}

/** Per il pannello crediti: chiusure misurate negli ultimi 7 giorni (partite gia' iniziate), tutte e dei membri in campo. */
async function closingStats(pool, { nowMs = Date.now() } = {}) {
  const rows = (await pool.query(`SELECT id, event_id, selection, odd, edge_pct, league, pin_h, pin_d, pin_a, commence_time, created_at, phase, COALESCE(strategy, 'I') AS strategy, (close_captured_at IS NOT NULL) AS done
    FROM italia_signals WHERE strategy = 'I' AND commence_time <= to_timestamp($1::double precision / 1000) AND commence_time > to_timestamp($1::double precision / 1000) - INTERVAL '7 days'`, [nowMs])).rows;
  let team = null; try { team = (await require('./team').stateOf(pool)).on; } catch (e) { /* pagella facoltativa */ }
  const prim = primaryRows(rows), act = prim.filter(r => closeTier(r, { team }) === 1);
  return { total: prim.length, measured: prim.filter(r => r.done).length, activeTotal: act.length, activeMeasured: act.filter(r => r.done).length };
}

/** Per la verifica: i segnali di oggi non ancora iniziati, nell'ordine in cui verrebbero chiusi. Sola lettura. */
async function closePlanToday(pool, { nowMs = Date.now() } = {}) {
  const rows = (await pool.query(`SELECT id, event_id, selection, odd, edge_pct, league, home, away, pin_h, pin_d, pin_a, commence_time, COALESCE(strategy, 'I') AS strategy, close_captured_at, close_tried_at
    FROM italia_signals WHERE strategy = 'I' AND commence_time > to_timestamp($1::double precision / 1000) AND commence_time <= to_timestamp($1::double precision / 1000) + INTERVAL '24 hours'`, [nowMs])).rows;
  let team = null; try { team = (await require('./team').stateOf(pool)).on; } catch (e) { /* pagella facoltativa */ }
  let playedIds = new Set(); try { playedIds = new Set((await pool.query(`SELECT signal_id FROM played_bets`)).rows.map(r => Number(r.signal_id))); } catch (e) { /* facoltativo */ }
  const { ranked } = closeBatches(rows, { team, playedIds });
  return ranked.map(x => ({ priorita: x.tier, gruppo: TIER_NAMES[x.tier], inizio: x.r.commence_time, partita: `${x.r.home} – ${x.r.away}`, lega: x.r.league, esito: x.r.selection, chiusura: x.r.close_captured_at ? 'misurata' : x.r.close_tried_at ? 'tentata' : 'da fare' }));
}

/** Un passo: prima le chiusure (hanno la precedenza sul tetto), poi l'eventuale scansione. Non lancia mai. */
async function tick(pool, { env = process.env, nowMs = Date.now(), http, notify, resultsHttp } = {}) {
  const c = cfg(env);
  if (!c.key) return { attiva: false, motivo: 'ODSS_API_KEY non impostata' };
  const out = { attiva: true };
  // 21/12 (Christian: «controllo approfondito»): ogni lavoro della lettura ha il suo nome nelle misure del server (/api/tracker/perf):
  // se il server si blocca si vede QUALE lavoro e' stato, non solo «lettura quote»
  const S_ = (l, f) => { try { return require('./perf').track('lettura: ' + l, f); } catch (e) { return Promise.resolve().then(f); } };
  try { await S_('tabelle', () => ensureTables(pool)); } catch (e) { return { attiva: true, errore: e.message }; }
  try { Object.assign(out, await S_('quote di chiusura', () => captureClosing(pool, c, { nowMs, http }))); } catch (e) { out.erroreChiusura = e.message; }
  try { Object.assign(out, await S_('scansione segnali', () => scan(pool, c, { nowMs, http, notify }))); } catch (e) { out.erroreScansione = e.message; }
  // 🚨 15/12: avviso sul telefono solo se 2 letture di fila vanno a vuoto o se una lettura prevista non parte
  try { Object.assign(out, await S_('sentinella', () => require('./sentinella').check(pool, c, { nowMs, notify, reason: out.scan || out.erroreScansione || null }))); } catch (e) { out.erroreSentinella = e.message; }
  // 🧭 21/12 (Christian: «ok fatto»): quarto giudice in prova (Singbet e Betfair Exchange via OddsPapi), solo misura sulle ⭐
  try { Object.assign(out, await S_('quarto giudice (OddsPapi)', () => require('./oddspapi').check(pool, { env, nowMs, sameTeam }))); } catch (e) { out.quartoGiudice = 'errore: ' + e.message; }
  // 🏀 1/12: basket sulla carta (chiave ODSS_BASKET_KEY, al massimo 2 letture nei feriali dalle 17) e risultati una volta al giorno
  try { Object.assign(out, await S_('basket', () => require('./basket').maybeScan(pool, c, { nowMs, http, env }))); } catch (e) { out.erroreBasket = e.message; }
  try { Object.assign(out, await S_('basket risultati', () => require('./basket').settle(pool, { nowMs, env }))); } catch (e) { out.erroreBasketRisultati = e.message; }
  // 🗓️ 6/12: ⭐ in anticipo sulla carta (nei feriali alle 19, le partite del weekend): 1 credito al giorno
  try { Object.assign(out, await S_('anticipo', () => require('./anticipo').maybeScan(pool, c, { nowMs, http, env }))); } catch (e) { out.erroreAnticipo = e.message; }
  try { Object.assign(out, await S_('simulate', () => require('./autoplay').runAutoplay(pool, { env, nowMs }))); } catch (e) { out.erroreSimulate = e.message; }
  // 22/11 sera: Doppia chance sulla carta spenta (0 segnali in un mese: 1 richiesta al giorno sprecata)
  try { await S_('bivio', () => require('./bivio').settle(pool)); } catch (e) { /* facoltativo */ }
  try { await S_('scalata', () => require('./scalata').settle(pool)); } catch (e) { /* facoltativo */ }
  try { Object.assign(out, await S_('storico', () => require('./calib').maybeRefresh(pool, { nowMs }))); } catch (e) { out.erroreStorico = e.message; }
  try { out.timbrati = await S_('timbri', () => stampFlags(pool, c, nowMs)); } catch (e) { out.erroreTimbro = e.message; }
  try { Object.assign(out, await S_('risultati', () => require('./results').settleSignals(pool, { env, nowMs, http: resultsHttp, sameTeam }))); } catch (e) { out.erroreRisultati = e.message; }
  try { Object.assign(out, await S_('risultati Highlightly', () => require('./highlightly').settleFromHighlightly(pool, { env, nowMs }))); } catch (e) { out.erroreHighlightly = e.message; }
  // 🤖 19/12: con le richieste che avanzano, un giorno passato di tutte le partite per IA Bet
  try { Object.assign(out, await S_('storico Highlightly per IA Bet', () => require('./highlightly').backfillAll(pool, { env, nowMs }))); } catch (e) { out.erroreIaBetStorico = e.message; }
  // 🎯 25/12: tiri in porta e xG delle partite finite, con le richieste gratuite che avanzano
  try { Object.assign(out, await S_('tiri per IA Bet', () => require('./tiri').collect(pool, { env, nowMs }))); } catch (e) { out.erroreTiri = e.message; }
  // 🌙 29/12: IA Bet si addestra di notte, lontano dalle letture e da quando si apre il CRM
  try { if (await S_('IA Bet di notte', () => require('./iabet').night(pool, { nowMs }))) out.iaBetNotte = true; } catch (e) { out.erroreIaBetNotte = e.message; }
  // 🔍 19/12: i risultati scritti a mano piu' vecchi di 3 giorni, confrontati con l'archivio Highlightly gia' scaricato (zero richieste)
  try { const v = await S_('controllo archivio', () => require('./highlightly').verifyFromArchive(pool, { limit: 200 })); if (v.controllate) out.controlliArchivio = v; } catch (e) { /* facoltativo */ }
  try { await S_('gol', () => require('./goals').settleGoals(pool)); } catch (e) { out.erroreGol = e.message; }
  // 📋 21/11: le partite viste ancora senza risultato si cercano anche nello storico (football-data, gratis)
  try { Object.assign(out, await S_('risultati dallo storico', () => require('./coverage').settleFromHist(pool, { nowMs }))); } catch (e) { out.erroreRisultatiStorico = e.message; }
  // ⚽ Over/Under di Pinnacle con i crediti di The Odds API: in sottofondo (legge tanti elenchi gratuiti, non deve rallentare il giro)
  if (!ouBusy) { ouBusy = true; S_('Over/Under Pinnacle', () => require('./ouPinnacle').tick(pool, { env, nowMs })).catch(() => {}).finally(() => { ouBusy = false; }); }
  try { Object.assign(out, await S_('copia giornaliera', () => require('./backup').saveDaily(pool, { nowMs }))); } catch (e) { out.erroreCopia = e.message; }
  return out;
}

// ------------------------------------------------------------------------------------------- selezione F (finale candidata)
/**
 * Condizioni fissate il 17 ottobre 2026, PRIMA di vedere i risultati successivi: valgono solo i segnali I creati da quel momento
 * (prova fuori campione, nessun ritocco a posteriori).
 *  1. bookmaker italiano (strategia I)          2. entro 6 ore dal calcio d'inizio (gia' garantito dalla scansione)
 *  3. vantaggio dal 2% al 6%                     4. quota tra 1,60 e 3,50
 *  5. niente amichevoli/giovanili/riserve (gia' escluse alla fonte)
 *  6. bookmaker escluso se, PRIMA del segnale, aveva almeno 15 segnali misurati con valore medio negativo
 */
// ------------------------------------------------------------------------------------------- prima uscita e rilettura
const NEAR_HOURS = 3;
const phaseOf = r => r.phase || ((T(r.commence_time) - T(r.created_at)) / 3600000 <= NEAR_HOURS ? 'near' : 'far');
const sigKey = r => `${r.event_id}|${r.selection}|${r.strategy || 'I'}`;
/** Righe "prima uscita": tutte tranne le riletture vicino al calcio d'inizio di un segnale gia' uscito prima (le misure di I, B, F e F3 restano quelle di sempre). */
function primaryRows(rows) {
  const far = new Set(rows.filter(r => phaseOf(r) === 'far').map(sigKey));
  return rows.filter(r => !(phaseOf(r) === 'near' && far.has(sigKey(r))));
}
/** Per l'app: una scheda per partita ed esito, la piu' recente (la rilettura, se c'e'). */
function latestRows(rows) {
  const near = new Set(rows.filter(r => phaseOf(r) === 'near').map(sigKey));
  return rows.filter(r => !(phaseOf(r) === 'far' && near.has(sigKey(r))));
}

// "6 su 10": dentro la F, i segnali con l'esito piu' probabile (Pinnacle lo da' almeno al 55%). Non cambia la F: e' un sottoinsieme.
const SIX_MIN_PROB = 0.55;
const isSix = r => Number(r.fair_prob) >= SIX_MIN_PROB;

const FINAL = { since: '2026-10-17T08:00:00Z', minEdge: 2, maxEdge: 6, minOdd: 1.6, maxOdd: 3.5, bookMinN: 15 };

/** Guadagno atteso sulla carta: puntata fissa per il valore contro la chiusura di ogni segnale misurato (non dipende dalla fortuna dei risultati). */
const STAKE = 2;
function expectedEur(rows, stake = STAKE) {
  return rows.filter(r => r.clv_pct !== null && r.clv_pct !== undefined && r.clv_pct !== '').reduce((a, r) => a + stake * Number(r.clv_pct) / 100, 0);
}

/** Segna con final=true le righe I che rispettano le condizioni F; il controllo sul bookmaker usa solo le chiusure gia' note al momento del segnale. */
function markFinal(rows) {
  const since = T(FINAL.since);
  const sorted = [...rows].sort((a, b) => T(a.created_at) - T(b.created_at));
  const out = new Map();
  // chiusure gia' note per bookmaker, in ordine di tempo, con le somme progressive: una ricerca invece di rileggere tutte le righe
  const byBook = new Map();
  for (const x of rows) if (x.clv_pct !== null && x.clv_pct !== undefined && x.close_captured_at) { const l = byBook.get(x.book) || []; l.push([T(x.close_captured_at), Number(x.clv_pct)]); byBook.set(x.book, l); }
  for (const [b, l] of byBook) { l.sort((a, c) => a[0] - c[0]); let acc = 0; byBook.set(b, { ts: l.map(v => v[0]), cum: l.map(v => (acc += v[1])) }); }
  const pastClv = (book, t) => { const g = byBook.get(book); if (!g) return { n: 0, sum: 0 }; let lo = 0, hi = g.ts.length; while (lo < hi) { const m = (lo + hi) >> 1; if (g.ts[m] < t) lo = m + 1; else hi = m; } return { n: lo, sum: lo ? g.cum[lo - 1] : 0 }; };
  for (const r of sorted) {
    const t = T(r.created_at), edge = Number(r.edge_pct), odd = Number(r.odd);
    const reasons = [];
    if (t < since) reasons.push('prima delle regole');
    if (!(edge >= FINAL.minEdge && edge <= FINAL.maxEdge)) reasons.push('vantaggio fuori 2–6%');
    if (!(odd >= FINAL.minOdd && odd <= FINAL.maxOdd)) reasons.push('quota fuori 1,60–3,50');
    const past = pastClv(r.book, t);
    if (past.n >= FINAL.bookMinN && past.sum / past.n < 0) reasons.push('bookmaker con valore negativo');
    out.set(r.id, { final: reasons.length === 0, reasons });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- selezione F2 (seconda candidata)
/**
 * Condizioni fissate il 18 ottobre 2026 alle 9:30 (ora italiana), PRIMA di vedere i segnali successivi.
 * Usa solo le due cose che si sono ripetute in piu' backup: vicinanza al calcio d'inizio e vantaggio medio-alto.
 *  1. bookmaker italiano (strategia I)      2. segnale uscito entro 3 ore dal calcio d'inizio
 *  3. vantaggio dal 4% all'8%               4. quota tra 1,60 e 3,50
 *  5. niente amichevoli/giovanili/riserve (gia' escluse alla fonte)
 */
const FINAL2 = { since: '2026-10-18T07:30:00Z', minEdge: 4, maxEdge: 8, minOdd: 1.6, maxOdd: 3.5, maxLeadHours: 3 };

function markFinal2(rows) {
  const since = T(FINAL2.since), out = new Map();
  for (const r of rows) {
    const t = T(r.created_at), edge = Number(r.edge_pct), odd = Number(r.odd);
    const lead = (T(r.commence_time) - t) / 3600000;
    const reasons = [];
    if (t < since) reasons.push('prima delle regole');
    if (!(lead <= FINAL2.maxLeadHours)) reasons.push('oltre 3 ore dal calcio d\'inizio');
    if (!(edge >= FINAL2.minEdge && edge <= FINAL2.maxEdge)) reasons.push('vantaggio fuori 4–8%');
    if (!(odd >= FINAL2.minOdd && odd <= FINAL2.maxOdd)) reasons.push('quota fuori 1,60–3,50');
    out.set(r.id, { final: reasons.length === 0, reasons });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- selezione F3 (favoriti con valore)
/**
 * Condizioni fissate il 18 ottobre 2026 alle 20:45 (ora italiana), PRIMA di vedere i segnali successivi.
 * Obiettivo: vincere piu' spesso (6-7 partite su 10) senza rinunciare al valore.
 *  1. bookmaker italiano (strategia I)      2. quota tra 1,30 e 1,60
 *  3. vantaggio dal 2% all'8%               4. niente amichevoli/giovanili/riserve (gia' escluse alla fonte)
 */
const FINAL3 = { since: '2026-10-18T18:45:00Z', minEdge: 2, maxEdge: 8, minOdd: 1.3, maxOdd: 1.6 };

function markFinal3(rows) {
  const since = T(FINAL3.since), out = new Map();
  for (const r of rows) {
    const t = T(r.created_at), edge = Number(r.edge_pct), odd = Number(r.odd);
    const reasons = [];
    if (t < since) reasons.push('prima delle regole');
    if (!(edge >= FINAL3.minEdge && edge <= FINAL3.maxEdge)) reasons.push('vantaggio fuori 2–8%');
    if (!(odd >= FINAL3.minOdd && odd < FINAL3.maxOdd)) reasons.push('quota fuori 1,30–1,60');
    out.set(r.id, { final: reasons.length === 0, reasons });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- selezione F2+ (la principale per i soldi veri)
/**
 * Condizioni fissate il 24 ottobre 2026 alle 20:00 (ora italiana), dopo la prova di circa 1.200 combinazioni di regole:
 * l'unica che reggeva in entrambe le meta' del periodo E sui bookmaker esteri (dati indipendenti).
 *  1. bookmaker italiano (strategia I)      2. segnale letto entro 3 ore dal calcio d'inizio (una sola lettura per partita)
 *  3. vantaggio dal 4% in su (nessun tetto)  4. quota da 1,30 (gia' garantito dalla scansione)
 * Si misura da quel momento; il dato "all'indietro" resta solo come riferimento (le regole sono state scelte su quei dati).
 */
const FINAL4 = { since: '2026-10-24T18:00:00Z', minEdge: 4, minOdd: 1.3, maxLeadHours: 3 };

function markFinal4(rows, { ignoreSince = false } = {}) {
  const since = T(FINAL4.since), out = new Map();
  for (const r of rows) {
    const t = T(r.created_at), edge = Number(r.edge_pct), odd = Number(r.odd);
    const lead = (T(r.commence_time) - t) / 3600000;
    const reasons = [];
    if (!ignoreSince && t < since) reasons.push('prima delle regole');
    if (!(lead <= FINAL4.maxLeadHours)) reasons.push('oltre 3 ore dal calcio d\'inizio');
    if (!(edge >= FINAL4.minEdge)) reasons.push('vantaggio sotto il 4%');
    if (!(odd >= FINAL4.minOdd)) reasons.push('quota sotto 1,30');
    out.set(r.id, { final: reasons.length === 0, reasons });
  }
  // una sola giocata per partita ed esito: se piu' letture rispettano le regole, conta quella piu' vicina al calcio d'inizio
  const best = new Map();
  for (const r of rows) {
    if (!out.get(r.id).final) continue;
    const k = sigKey(r), cur = best.get(k);
    if (!cur || T(r.created_at) > T(cur.created_at)) best.set(k, r);
  }
  for (const r of rows) if (out.get(r.id).final && best.get(sigKey(r)) !== r) out.set(r.id, { final: false, reasons: ['letta di nuovo piu\' vicino alla partita'] });
  return out;
}

// ------------------------------------------------------------------------------------------- selezione F2+ sicure (soldi veri)
/**
 * Condizioni fissate il 24 ottobre 2026 alle 22:45 (ora italiana), PRIMA di vedere i segnali successivi.
 * Sono le F2+ con probabilita' Pinnacle di vincita almeno al 50% (in pratica quota fino a circa 2): sui 182 segnali I
 * il valore contro la chiusura era uguale in tutte le fasce di probabilita' (circa +2,7%), quindi scegliere le piu' probabili
 * non toglie valore ma riduce le oscillazioni (serie di sconfitte piu' corte, stop dei 75 euro meno raggiungibile per sfortuna).
 *  1. tutte le regole F2+      2. probabilita' Pinnacle di vincita almeno 50%
 */
const FINAL5 = { since: '2026-10-24T20:45:00Z', minProb: 0.5 };

function markFinal5(rows, { ignoreSince = false } = {}) {
  const f4 = markFinal4(rows, { ignoreSince: true }), since = T(FINAL5.since), out = new Map();
  for (const r of rows) {
    const reasons = [...((f4.get(r.id) || {}).reasons || [])];
    if (!ignoreSince && T(r.created_at) < since) reasons.push('prima delle regole');
    if (!(Number(r.fair_prob) >= FINAL5.minProb)) reasons.push('probabilita\' di vincita sotto il 50%');
    out.set(r.id, { final: reasons.length === 0, reasons });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- selezione F2+ consigliate (soldi veri)
/**
 * Condizioni fissate il 25 ottobre 2026 alle 15:30 (ora italiana), dopo i primi 221 risultati veri (scritti a mano).
 * I risultati hanno mostrato un solo gruppo dove le probabilita' di Pinnacle sbagliano: i FAVORITI (probabilita' dal 50%)
 * nei MERCATI SOTTILI (margine di Pinnacle dal 6% in su, tipico dei campionati minori): 22 vinte su 30 attese, saldo -22%,
 * mentre tutto il resto era in linea (61 vinte su 52 attese). Il CLV non lo vede perche' si misura contro lo stesso Pinnacle.
 * Le 🛡️ sicure cadevano TUTTE in quel gruppo. Quindi: tutte le regole F2+, tranne i favoriti nei mercati sottili.
 */
const FINAL6 = { since: '2026-10-25T14:30:00Z', favProb: 0.5, thinMarginPct: 6 };
const pinMarginPct = r => { const o = [r.pin_h, r.pin_d, r.pin_a].map(Number); return o.every(v => v > 1) ? (o.reduce((a, v) => a + 1 / v, 0) - 1) * 100 : null; };
const thinFav = r => Number(r.fair_prob) >= FINAL6.favProb && (pinMarginPct(r) ?? 99) >= FINAL6.thinMarginPct;

/**
 * SOLIDITA' del segnale (25 ottobre 2026, in prova sulla carta): quante di queste tre condizioni rispetta.
 *  1. letto a meno di 1 ora dal calcio d'inizio   2. mercato liquido (margine Pinnacle sotto il 6%)
 *  3. almeno 2 book italiani sopra il prezzo giusto (+2%)
 * Sui 161 segnali I senza favoriti sottili: con 2 condizioni su 3 CLV +5,3% (±1,0), con 0-1 condizioni +1,9%.
 * Serve alla puntata ADATTIVA del bankroll di allenamento: 3% invece del 2% quando il segnale e' solido.
 */
const SEL_IDX = { home: 0, draw: 1, away: 2 };
function solidity(r) {
  const leadH = (T(r.commence_time) - T(r.created_at)) / 3600000, m = pinMarginPct(r);
  let q = r.quotes; try { if (typeof q === 'string') q = JSON.parse(q); } catch (e) { q = null; }
  const fair = Number(r.fair_prob), i = SEL_IDX[r.selection];
  const books = q && fair > 0 ? Object.values(q).filter(v => Array.isArray(v) && Number(v[i]) * fair - 1 >= 0.02).length : 0;
  const near = leadH < 1, liquid = m !== null && m < FINAL6.thinMarginPct, agree = books >= 2;
  return { score: near + liquid + agree, near, liquid, agree, books };
}

function markFinal6(rows, { ignoreSince = false } = {}) {
  const f4 = markFinal4(rows, { ignoreSince: true }), since = T(FINAL6.since), out = new Map();
  for (const r of rows) {
    const reasons = [...((f4.get(r.id) || {}).reasons || [])];
    if (!ignoreSince && T(r.created_at) < since) reasons.push('prima delle regole');
    if (thinFav(r)) reasons.push('favorito in un mercato sottile');
    out.set(r.id, { final: reasons.length === 0, reasons });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- due prove sulla carta (1° novembre 2026)
/**
 * Regole fissate il 1° novembre 2026 alle 14:30 (ora italiana), PRIMA di vedere i segnali successivi. Solo misura: non si giocano.
 * 🔒 7 SU 10: le ⭐ F2+ molto probabili (Pinnacle dal 65%, quota circa 1,30–1,55), niente coppe. Misura se il difetto dei favoriti
 *    nei mercati sottili vale anche quando sono molto favoriti (all'indietro: 7 vinte su 9, 6,3 attese, CLV +4,4%).
 * 💧 LIQUIDI: le ⭐ F2+ nei mercati piu' liquidi (margine Pinnacle sotto l'8%: il quarto piu' liquido delle nostre, la mediana e' 10%),
 *    quota fino a 3,50, niente coppe: dove Pinnacle sbaglia meno (all'indietro: 16 segnali, CLV +7,8%).
 */
const FINAL8 = { since: '2026-11-01T13:30:00Z', minProb: 0.65 };
const FINAL9 = { since: '2026-11-01T13:30:00Z', maxMarginPct: 8, maxOdd: 3.5 };
const liquidOf = (r, max) => { const m = pinMarginPct(r); return m !== null && m < max; };
function markPaper(rows, extra, since, { ignoreSince = false } = {}) {
  const f4 = markFinal4(rows, { ignoreSince: true }), t0 = T(since), out = new Map();
  for (const r of rows) {
    const reasons = [...((f4.get(r.id) || {}).reasons || [])];
    if (!ignoreSince && T(r.created_at) < t0) reasons.push('prima delle regole');
    if (isCup(r.league)) reasons.push('coppa');
    reasons.push(...extra(r));
    out.set(r.id, { final: reasons.length === 0, reasons });
  }
  return out;
}
const markFinal8 = (rows, o) => markPaper(rows, r => [
  ...(Number(r.fair_prob) >= FINAL8.minProb ? [] : ['probabilita\' di vincita sotto il 65%'])], FINAL8.since, o);
const markFinal9 = (rows, o) => markPaper(rows, r => [
  ...(liquidOf(r, FINAL9.maxMarginPct) ? [] : ['mercato sottile']),
  ...(Number(r.odd) <= FINAL9.maxOdd ? [] : ['quota sopra 3,50'])], FINAL9.since, o);

// ------------------------------------------------------------------------------------------- 🔮 il pareggio (4 novembre 2026)
/** In panchina dal 4 novembre: le X con vantaggio dal 2%, entro 3 ore, niente coppe (25 vinte su 19 attese su tutti i segnali). */
const DRAW = { minEdge: 2, maxLeadHours: 3 };
function markDraw(rows) {
  const out = new Map();
  for (const r of rows) {
    const lead = (T(r.commence_time) - T(r.created_at)) / 3600000;
    out.set(r.id, { final: r.selection === 'draw' && Number(r.edge_pct) >= DRAW.minEdge && lead <= DRAW.maxLeadHours && !isCup(r.league) });
  }
  const best = new Map();
  for (const r of rows) if (out.get(r.id).final) { const k = sigKey(r), cur = best.get(k); if (!cur || T(r.created_at) > T(cur.created_at)) best.set(k, r); }
  for (const r of rows) if (out.get(r.id).final && best.get(sigKey(r)) !== r) out.set(r.id, { final: false });
  return out;
}

// ------------------------------------------------------------------------------------------- 🌊 GLI OCEANI: la formazione titolare (5 novembre 2026)
/**
 * Regola fissata il 5 novembre 2026 alle 23:05, scelta da Christian: e' la regola delle ⭐ con i soldi veri.
 * Mercato liquido (margine Pinnacle sotto il 6%), vantaggio dal 2%, quota da 2,00 a 3,50, niente coppe, appena compare (anche ore prima).
 * All'indietro (prima lettura): 51 partite, 33 vinte su 19,2 attese, +82,14 euro, positiva in tutte e due le meta', valore +3,9%.
 */
/** 23/11/2026 (Christian, dopo l'analisi di tutto il backup): la Justice League non filtra piu' per margine di Pinnacle (il margine non
 *  cambia il valore: +3% sotto il 4% come sopra l'8%). L'unica cosa che regge in tutti e due i periodi e' il VANTAGGIO:
 *  2–5% -> +2,1% contro la chiusura; dal 5% -> +5,3% (5,0 prima del 5/11, 5,8 dopo); quota 1,60–4,00 (sotto 1,60 non regge).
 *  Prima: { since: '2026-11-05T22:05:00Z', maxMarginPct: 6, minEdge: 2, minOdd: 2.0, maxOdd: 3.5 }. */
const OCEANI = { since: '2026-11-23T16:00:00Z', maxMarginPct: Infinity, minEdge: 5, minOdd: 1.6, maxOdd: 4.0 };
function isOceani(r) {
  const m = r.pin_margin !== undefined ? r.pin_margin : pinMarginPct(r), odd = r.play ? r.play.odd : Number(r.odd);
  return m !== null && m !== undefined && Number(m) < OCEANI.maxMarginPct && Number(r.edge_pct) >= OCEANI.minEdge && Number(r.odd) >= OCEANI.minOdd && odd >= OCEANI.minOdd && odd <= OCEANI.maxOdd && !isCup(r.league);
}
/** 💎 TOP (7 novembre 2026, 21:15, scelta da Christian): le Justice League con vantaggio dal 3% e margine Pinnacle sotto il 5%.
 *  All'indietro: 25 partite, 17 vinte su 9,5 attese, valore +6,0% (forchetta sopra lo zero); le altre Justice League +1,7% (incerto).
 *  Per ora e' solo un segno: si gioca tutto a 2 euro; a fine novembre si decide (scartare le altre o puntare di piu' sulle Top). */
const TOP = { since: '2026-11-07T20:15:00Z', minEdge: 3, maxMarginPct: 5 };
function isTop(r) {
  if (!isOceani(r)) return false;
  const m = r.pin_margin !== undefined ? r.pin_margin : pinMarginPct(r);
  return Number(r.edge_pct) >= TOP.minEdge && Number(m) < TOP.maxMarginPct;
}
/** 🧪 PROVA (10 novembre 2026, solo simulata): mercato liquido (margine Pinnacle sotto il 6%), vantaggio dal 2%, quota da 2,00 a 4,00,
 *  ma FUORI dalle Justice League: coppe e quote da 3,50 a 4,00. Scelta a posteriori sui dati (18 partite, 9 vinte su 5,5 attese): NON e' dimostrata.
 *  Serve a fare esercizio col "Ho giocato" e a misurare, separata dalle Justice League. Pagella propria (squadra: 'prova'). */
const PROVA = { since: '2026-11-10T22:00:00Z', maxMarginPct: 6, minEdge: 2, minOdd: 2.0, maxOdd: 4.0 };
function isProva(r) {
  if (isOceani(r)) return false;
  const m = r.pin_margin !== undefined ? r.pin_margin : pinMarginPct(r), odd = r.play ? r.play.odd : Number(r.odd);
  return m !== null && m !== undefined && Number(m) < PROVA.maxMarginPct && Number(r.edge_pct) >= PROVA.minEdge && Number(r.odd) >= PROVA.minOdd && Number(r.odd) <= PROVA.maxOdd && odd >= PROVA.minOdd && odd <= PROVA.maxOdd;
}
function markProva(rows) {
  const out = new Map(), first = new Map();
  for (const r of [...rows].sort((a, b) => T(a.created_at) - T(b.created_at))) if (isProva(r) && !first.has(sigKey(r))) first.set(sigKey(r), r);
  for (const r of rows) out.set(r.id, { final: first.get(sigKey(r)) === r });
  return out;
}
/** 🏆 COPPE (15 novembre 2026, 16:41, scelta da Christian): le partite di coppa con quota da 2,00 a 3,50 e vantaggio dal 2%,
 *  in qualsiasi mercato. Erano escluse dal 30 ottobre (15 partite con valore negativo); con piu' dati si e' ribaltato:
 *  29 partite, 17 vinte su 11,1 attese (+62%); dal 5/11 (fuori campione) 12 partite, 8 vinte su 4,5 attese. Valore +5,4% su 20.
 *  Poche partite: e' la scelta migliore che c'e', non una certezza. Escono soprattutto in settimana. Pagella propria (squadra: 'coppe'). */
const COPPE = { since: '2026-11-15T15:41:00Z', minEdge: 2, minOdd: 2.0, maxOdd: 3.5 };
function isCoppe(r) {
  const odd = r.play ? r.play.odd : Number(r.odd);
  return isCup(r.league) && Number(r.edge_pct) >= COPPE.minEdge && Number(r.odd) >= COPPE.minOdd && Number(r.odd) <= COPPE.maxOdd && odd >= COPPE.minOdd && odd <= COPPE.maxOdd;
}
/** 🧪 SULLA CARTA (14 novembre 2026, chiesto da Christian: "misurale a parte tutte le partite che devi").
 *  Le ⭐ escono quasi solo nel fine settimana: qui si misurano a parte gruppi di partite che oggi restano fuori,
 *  per capire se si possono aggiungere senza perdere. Non si giocano e non entrano mai nella lista da giocare (pickBest).
 *  Gruppi separati tra loro e dalle Justice League; prima lettura di ogni partita; si guarda "da oggi" (fuori campione) e "all'indietro". */
const PAPER = {
  since: '2026-11-14T10:00:00Z',
  groups: [
    { key: 'bassa', name: 'Fascia bassa · quote 1,60–2,00', rule: 'Come le Justice League (margine Pinnacle sotto il 6%, vantaggio dal 2%, niente coppe) ma con quota da 1,60 a 2,00: la fascia che le ⭐ oggi scartano',
      minMarginPct: null, maxMarginPct: 6, minEdge: 2, minOdd: 1.6, maxOdd: 2.0, maxOddOpen: true },
    { key: 'alte', name: 'Quote alte · 4,00–5,00', rule: 'Come le Justice League (margine Pinnacle sotto il 6%, vantaggio dal 2%, niente coppe) ma con quota da 4,01 a 5,00: le Justice League si fermano a 3,50 e la 🧪 Prova a 4,00',
      minMarginPct: null, maxMarginPct: 6, minEdge: 2, minOdd: 4.01, maxOdd: 5.0, maxOddOpen: false },
    { key: 'medi', name: 'Mercati medi · margine 6–8%', rule: 'Campionati un gradino sotto (margine Pinnacle dal 6 all\'8%), vantaggio dal 2%, quota da 1,60 a 3,50, niente coppe',
      minMarginPct: 6, maxMarginPct: 8, minEdge: 2, minOdd: 1.6, maxOdd: 3.5, maxOddOpen: false }
  ]
};
function isPaperGroup(r, g) {
  const m = r.pin_margin !== undefined ? r.pin_margin : pinMarginPct(r);
  if (m === null || m === undefined || isCup(r.league) || !(Number(r.edge_pct) >= g.minEdge)) return false;
  if (!(Number(m) < g.maxMarginPct) || (g.minMarginPct !== null && !(Number(m) >= g.minMarginPct))) return false;
  const inOdd = o => o >= g.minOdd && (g.maxOddOpen ? o < g.maxOdd : o <= g.maxOdd);
  return inOdd(Number(r.odd)) && inOdd(r.play ? r.play.odd : Number(r.odd));
}
function markPaperGroup(rows, g) {
  const out = new Map(), first = new Map();
  for (const r of [...rows].sort((a, b) => T(a.created_at) - T(b.created_at))) if (isPaperGroup(r, g) && !first.has(sigKey(r))) first.set(sigKey(r), r);
  for (const r of rows) out.set(r.id, { final: first.get(sigKey(r)) === r });
  return out;
}
function markOceani(rows) {
  const out = new Map(), first = new Map();
  for (const r of [...rows].sort((a, b) => T(a.created_at) - T(b.created_at))) if (isOceani(r) && !first.has(sigKey(r))) first.set(sigKey(r), r);
  for (const r of rows) out.set(r.id, { final: first.get(sigKey(r)) === r });
  return out;
}

// ------------------------------------------------------------------------------------------- ⚡ Flash: le liquide prese in anticipo (5 novembre 2026)
/**
 * In panchina dal 5 novembre (regola fissata alle 23): le liquide (margine Pinnacle sotto il 6%, vantaggio dal 2%, quota fino a 3,50,
 * niente coppe) viste PIU' di 3 ore prima, alla prima lettura. All'indietro: 43 segnali, 24 vinte su 18,3 attese, +37,30 euro,
 * positive in tutte e due le meta'. Prende la quota prima che scenda (il motivo di quasi tutte le "non giocate").
 */
function markLiquidEarly(rows) {
  const out = new Map(), first = new Map();
  for (const r of [...rows].sort((a, b) => T(a.created_at) - T(b.created_at))) if (!first.has(sigKey(r))) first.set(sigKey(r), r);
  for (const r of rows) {
    const lead = (T(r.commence_time) - T(r.created_at)) / 3600000, m = pinMarginPct(r);
    out.set(r.id, { final: first.get(sigKey(r)) === r && lead > LIQUID.maxLeadHours && Number(r.edge_pct) >= LIQUID.minEdge && m !== null && m < LIQUID.maxMarginPct && !isCup(r.league) });
  }
  return out;
}

// ------------------------------------------------------------------------------------------- 🧮 punteggio delle ⭐ (4 novembre 2026)
/**
 * Formula trovata il 4 novembre 2026 sui 300 segnali I con chiusura (backup delle 3): stima il valore contro la chiusura
 * dalle caratteristiche note PRIMA della partita. Provata sulla meta' mai vista: terzo migliore +5,5% e +6,78 euro,
 * terzo peggiore +1,6% e -18,06 euro. Voto 0-100 (50 = valore atteso circa +3,5%). Ordina la lista, non scarta niente.
 */
const SCORE = { base: -2.56, liquid: 2.85, edge: 0.89, above: -0.09, iso: -13.91, lead: -0.34, draw: 11.57, away: 0.32, isDraw: -0.66, cup: -3.02, highOdd: -2.65 };
function scoreOf(r, cons = null, nowMs = Date.now()) {
  const pin = [r.pin_h, r.pin_d, r.pin_a].map(Number);
  if (!pin.every(v => v > 1)) return null;
  const inv = pin.map(v => 1 / v), s = inv.reduce((a, b) => a + b, 0), m = (s - 1) * 100;
  const lead = (T(r.commence_time) - T(r.created_at)) / 3600000;
  const pred = SCORE.base + SCORE.liquid * (m < 6 ? 1 : 0) + SCORE.edge * Math.min(Number(r.edge_pct) || 0, 15)
    + SCORE.above * Math.min(cons ? cons.above : 0, 10) + SCORE.iso * (cons && cons.ratio ? cons.ratio - 1 : 0) + SCORE.lead * lead
    + SCORE.draw * (inv[1] / s) + SCORE.away * (r.selection === 'away' ? 1 : 0) + SCORE.isDraw * (r.selection === 'draw' ? 1 : 0)
    + SCORE.cup * (isCup(r.league) ? 1 : 0) + SCORE.highOdd * (Number(r.odd) > 3.5 ? 1 : 0);
  return { pred, vote: Math.max(0, Math.min(100, Math.round(50 + 8 * (pred - 3.5)))) };
}

// ------------------------------------------------------------------------------------------- 💧 liquide tra le ⭐ (2 novembre 2026)
/**
 * Regola fissata il 2 novembre 2026 alle 21:10 (ora italiana), PRIMA dei risultati successivi, sul backup delle 20:58:
 * nei mercati LIQUIDI (margine Pinnacle sotto il 6%) i segnali I hanno vinto 46 volte su 32,6 attese (82 segnali, +85,68 euro),
 * positivi in ogni divisione (meta' dei dati, vantaggio piccolo e grande, quota fino a 3,50); nei sottili no.
 * Dove il mercato e' grande il prezzo di Pinnacle e' affidabile: basta un vantaggio dal 2% (non 4%). Entrano tra le ⭐, prima delle altre.
 */
const LIQUID = { since: '2026-11-02T20:10:00Z', maxMarginPct: 6, minEdge: 2, maxLeadHours: 3 };
function markLiquid(rows, { ignoreSince = false } = {}) {
  const since = T(LIQUID.since), out = new Map();
  for (const r of rows) {
    const t = T(r.created_at), lead = (T(r.commence_time) - t) / 3600000, m = pinMarginPct(r);
    const ok = (ignoreSince || t >= since) && lead <= LIQUID.maxLeadHours && Number(r.edge_pct) >= LIQUID.minEdge && m !== null && m < LIQUID.maxMarginPct && !isCup(r.league);
    out.set(r.id, { final: ok });
  }
  const best = new Map();   // una sola per partita ed esito: la lettura piu' vicina al calcio d'inizio
  for (const r of rows) if (out.get(r.id).final) { const k = sigKey(r), cur = best.get(k); if (!cur || T(r.created_at) > T(cur.created_at)) best.set(k, r); }
  for (const r of rows) if (out.get(r.id).final && best.get(sigKey(r)) !== r) out.set(r.id, { final: false });
  return out;
}

// ------------------------------------------------------------------------------------------- 🏠 fattore campo (1° novembre 2026)
/**
 * Regola fissata il 1° novembre 2026 alle 21:20 (ora italiana), PRIMA dei risultati successivi, sui 363 segnali I chiusi:
 * nei mercati sottili (margine Pinnacle dal 6%, campionati minori) la squadra in TRASFERTA vince meno di quanto dice Pinnacle
 * (37 vinte su 46,1 attese, saldo -40,86 euro), mentre casa e pareggio vincono di piu'. Su tutte le partite: 2 usciti 109 contro 121,5 attesi.
 * Nei mercati liquidi la trasferta va bene (17 su 13,9). Quindi: fuori dalla lista da giocare il 2 nei mercati sottili. Si misura tutto lo stesso.
 */
const AWAY_THIN = { since: '2026-11-01T20:20:00Z', thinMarginPct: 6 };
function isAwayThin(r) {
  if (r.selection !== 'away') return false;
  const m = r.pin_margin !== undefined ? r.pin_margin : pinMarginPct(r);
  return m !== null && m !== undefined && Number(m) >= AWAY_THIN.thinMarginPct;
}

// ------------------------------------------------------------------------------------------- 👥 consenso dei siti (1° novembre 2026)
const CONSENSUS = { since: '2026-11-01T16:00:00Z', minEdgePct: 2, agreeMin: 4, isolatedRatio: 1.08, minSites: 3 };
/** Parte pura (testata): quanti siti italiani pagano sopra il prezzo giusto e quanto la quota sta sopra la mediana degli altri. */
function consensusOf(odd, fairProb, selection, quotes) {
  const i = { home: 0, draw: 1, away: 2 }[selection];
  if (i === undefined || !(fairProb > 0) || !(odd > 1) || !quotes) return null;
  const odds = Object.values(quotes).filter(v => Array.isArray(v) && Number(v[i]) > 1).map(v => Number(v[i])).sort((a, b) => a - b);
  if (odds.length < CONSENSUS.minSites) return null;
  const m = odds.length % 2 ? odds[(odds.length - 1) / 2] : (odds[odds.length / 2 - 1] + odds[odds.length / 2]) / 2;
  return { sites: odds.length, above: odds.filter(o => (o * fairProb - 1) * 100 >= CONSENSUS.minEdgePct).length, median: m, ratio: odd / m };
}

// ------------------------------------------------------------------------------------------- timbro della categoria
/** Parte pura (testata): la categoria di un segnale I calcolata con le regole di adesso. */
function flagsOf(r, f4, f5, f6, c, nowMs = Date.now()) {
  const sol = solidity(r), g = (m) => !!(m.get(r.id) && m.get(r.id).final);
  return { v: 1, at: new Date(nowMs).toISOString(), f2plus: g(f4), sicura: g(f5), consigliata: g(f6),
    motivi: (f6.get(r.id) || {}).reasons || [], solidita: sol.score, vicina: sol.near, liquido: sol.liquid, bookOk: sol.books,
    coppa: isCup(r.league), favSottile: thinFav(r), margine: pinMarginPct(r),
    regole: { minEdge: c && c.minEdge, final4: FINAL4, final6: FINAL6, books: c && c.books } };
}

/** Timbra i segnali I appena usciti (flags ancora vuoto). Le regole guardano lo storico, quindi si caricano gli ultimi 600. */
async function stampFlags(pool, c, nowMs = Date.now()) {
  const all = (await require('./sigstore').rows(pool, { strategy: 'I', order: 'startDesc', limit: 600 }));
  const todo = all.filter(r => r.flags == null && T(r.commence_time) > nowMs - 6 * 3600000);
  if (!todo.length) return 0;
  const f4 = markFinal4(all), f5 = markFinal5(all), f6 = markFinal6(all);
  for (const r of todo) await pool.query(`UPDATE italia_signals SET flags = $1 WHERE id = $2 AND flags IS NULL`, [JSON.stringify(flagsOf(r, f4, f5, f6, c, nowMs)), r.id]);
  return todo.length;
}

// ------------------------------------------------------------------------------------------- le migliori di oggi e il budget
/** Config del budget delle giocate vere (si cambia da Render senza toccare il codice). */
const budgetCfg = (env = process.env) => ({
  start: Number(env.BUDGET_START) > 0 ? Number(env.BUDGET_START) : 100,
  stop: Number(env.BUDGET_STOP) >= 0 && env.BUDGET_STOP !== undefined && env.BUDGET_STOP !== '' ? Number(env.BUDGET_STOP) : 75,
  maxPerDay: Number(env.BEST_MAX_PER_DAY) > 0 ? Number(env.BEST_MAX_PER_DAY) : 10,   // 2 novembre 2026: da 5 a 10 (il tetto quasi non scatta, resta come protezione)
  // quali F2+ mettere nelle migliori di oggi: 'consigliate' (predefinito dal 25 ottobre), 'sicure' o 'tutte'
  rule: ['consigliate', 'sicure', 'tutte'].includes(env.BEST_RULE) ? env.BEST_RULE : 'consigliate',
  onlySafe: env.BEST_RULE === 'sicure',
  // 1° novembre 2026: nella lista da giocare niente quote sopra 3,50 (F2+ fino a 3,50: +5..+8% contro la chiusura; sopra: -3,1% su 17)
  maxOdd: Number(env.BEST_MAX_ODD) > 1 ? Number(env.BEST_MAX_ODD) : 4,   // 23/11: 4 (le ⭐ dal 5% reggono fino a 4)
  // 1° novembre 2026: niente 2 (trasferta) nei mercati sottili; BEST_AWAY_THIN=true su Render per rimetterle
  noAwayThin: env.BEST_AWAY_THIN !== 'true'
});

/**
 * Parte pura (testata): le vinte della lista da giocare contro le vinte attese (probabilita' di Pinnacle).
 * z = (vinte - attese) / deviazione: sotto -2 con almeno 30 risultati le vinte sono troppo poche per essere solo sfortuna.
 */
function winCheck(rows, minN = 30) {
  const done = rows.filter(r => r.result === 'won' || r.result === 'lost');
  const won = done.filter(r => r.result === 'won').length, expected = done.reduce((a, r) => a + Number(r.fair_prob || 0), 0);
  const sd = Math.sqrt(done.reduce((a, r) => { const p = Number(r.fair_prob || 0); return a + p * (1 - p); }, 0));
  const z = sd > 0 ? (won - expected) / sd : 0;
  const pnl = done.reduce((a, r) => a + (r.result === 'won' ? STAKE * (Number(r.odd) - 1) : -STAKE), 0);
  return { n: done.length, won, expected, z, pnlEur: pnl, minN, level: done.length < minN ? 'pochi' : z < -2 ? 'allarme' : z < -1 ? 'attenzione' : 'ok' };
}

/**
 * Parte pura (testata): quali segnali mettere in "⭐ Le migliori di oggi".
 * items = schede di getItalia (con final4, play, played, win_prob, commence_time); playedToday = giocate annotate oggi.
 * Solo F2+ non ancora iniziate, giocabili sui tuoi siti (MY_BOOKS) a quota almeno minima, non gia' giocate;
 * ordinate per valore della quota consigliata, al massimo maxPerDay meno quelle gia' giocate oggi. Niente se il budget e' allo stop.
 */
function pickBest(items, { nowMs = Date.now(), playedToday = 0, maxPerDay = 5, stopped = false, onlySafe = false, rule = null, maxOdd = 3.5, noAwayThin = false, team = null } = {}) {
  // 4 novembre 2026: la squadra in campo (pagella approvata da Christian). Senza, come prima: consigliate + liquide
  const tm = { fascia: true, oceano: true, coro: false, saracinesca: false, liquidi8: false, strange: false, wolverine: false, flash: false, oceani: false, ...(team || {}) };
  if (stopped) return [];
  const room = Math.max(0, maxPerDay - playedToday);
  const value = r => r.play && r.win_prob ? r.play.odd * r.win_prob - 1 : -1;
  // 26 ottobre 2026: prima le 🟢 solide (2 condizioni su 3, il gruppo migliore nei dati), poi per convenienza
  const solidOf = r => (r.solid && r.solid.score >= 2 ? 1 : 0);
  // 30 ottobre 2026: niente partite di coppa nella lista da giocare (formazioni incerte: le ✅ di coppa CLV -3,4% su 15,
  // quelle di campionato +4,9% su 61). Le misure non cambiano: le coppe restano nei segnali e nell'archivio.
  // 1° novembre 2026 (21:20): niente trasferte nei mercati sottili (vedi AWAY_THIN)
  const ok = r => !(noAwayThin && isAwayThin(r)) && !isCup(r.league) && !(Number(r.odd) > maxOdd) && !(r.play && r.play.odd > maxOdd) && (rule === 'consigliate' ? r.final6 : (rule === 'sicure' || onlySafe) ? r.final5 : true);
  // una sola giocata per partita (26 ottobre 2026): se ci sono due esiti della stessa partita (es. X e 2) si tiene il piu' conveniente,
  // perche' sono giocate legate tra loro (se una vince l'altra perde). Non cambia nessuna misura, solo la lista da giocare.
  const seen = new Set();
  // 2 novembre 2026: anche le 💧 liquide (mercato liquido, vantaggio dal 2%), e vengono per prime
  const baseOk = r => !isCup(r.league) && !(Number(r.odd) > maxOdd) && !(r.play && r.play.odd > maxOdd);
  const okLiq = r => tm.oceano && r.liquid && baseOk(r);
  const okExtra = r => baseOk(r) && ((tm.quicksilver && r.quick) || (tm.coro && r.final4 && r.consensus && r.consensus.above >= 4) || (tm.saracinesca && r.final8) || (tm.liquidi8 && r.final9) || (tm.strange && r.drawStar) || (tm.flash && r.liquidEarly) || (tm.oceani && r.oceani) || (tm.wolverine && r.final && !(r.pin_margin !== null && r.pin_margin < 6)));
  const okProva = r => tm.prova && r.prova && !(Number(r.odd) > PROVA.maxOdd);
  const okCoppe = r => tm.coppe && r.coppe;
  const liq = r => (okLiq(r) ? 1 : 0);
  // 24/11 (Christian: "perche' esce tutto sto papillo?"): dal 23/11 la regola e' una sola, vantaggio dal 5% (vedi OCEANI).
  // 💧 liquide, 🧪 Prova e 🏆 coppe restano misurate sulla carta, ma nella lista da giocare entrano solo dal 5%.
  const okEdge = r => r.edge_pct == null || Number(r.edge_pct) >= OCEANI.minEdge;
  return items.filter(r => ((tm.fascia && r.final4 && ok(r)) || okLiq(r) || okExtra(r) || okProva(r) || okCoppe(r)) && okEdge(r) && r.play && !r.played && !r.skipped && T(r.commence_time) > nowMs && !(r.market && r.market.dir === 'contro'))
    .sort((a, b) => ((tm.oceani && b.oceani ? 1 : 0) - (tm.oceani && a.oceani ? 1 : 0)) || ((b.score ? b.score.vote : -1) - (a.score ? a.score.vote : -1)) || (liq(b) - liq(a)) || (solidOf(b) - solidOf(a)) || (value(b) - value(a))).filter(r => { const k = r.event_id || r.id; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, room).map(r => r.id);   // 4 novembre: prima il 🧮 voto piu' alto
}

/** 29/11: dove giocare. Fino al 14/12 Snai se paga almeno la quota minima (bonus da consumare); altrimenti la quota più alta
 *  e, se due siti pagano quasi uguale (meno dell'1% di differenza), quello con più soldi. Puro, testato. */
const SNAI_BONUS_UNTIL = '2026-12-14T22:59:00Z';
function choosePlay(alt, minOdd, { cash = {}, nowMs = Date.now() } = {}) {
  const c = Object.entries(alt || {}).map(([book, odd]) => ({ book, odd: Number(odd) })).filter(x => x.odd > 1 && (!minOdd || x.odd >= minOdd)).sort((a, b) => b.odd - a.odd);
  if (!c.length) return null;
  if (nowMs < T(SNAI_BONUS_UNTIL)) { const sn = c.find(x => /^snai$/i.test(x.book)); if (sn) return { ...sn, bonus: true }; }
  // 5/12 (Christian, "si"): a parita' di quota (entro l'1%) Goldbet va per ultimo: il suo valore alla chiusura e' +1,5% contro ~+5% degli altri
  // 7/12 (Christian, "si"): finito il bonus Snai, a parita' di quota anche Snai dopo gli altri (⭐ su Snai -7% su 39, su 888 +31% su 70)
  const gb = x => (/^goldbet$/i.test(x.book) ? 2 : /^snai$/i.test(x.book) ? 1 : 0);
  const near = c.filter(x => x.odd >= c[0].odd * 0.99).sort((a, b) => gb(a) - gb(b) || (cash[b.book] || 0) - (cash[a.book] || 0) || b.odd - a.odd);
  return near[0];
}

/** 27/11: il canone delle ⭐ (favorita di Pinnacle alla prima lettura, non pareggio, quota fino a 3). Puro, testato. */
const CANON = { maxOdd: 3, planB: { minEdge: 3, maxEdge: 5, minOdd: 1.6, perDay: 4, nearHours: 0, stopped: '2026-12-06' } };   // 29/11 sera (Christian): sempre attivo, fino a 4 al giorno
function isCanon(r) {
  const odd = r.play ? Number(r.play.odd) : Number(r.odd);
  return !!(r.guess && r.guess.pick && r.guess.pick === r.pick && r.pick !== 'X' && odd <= CANON.maxOdd);
}
/** 🅱️ Piano B: fino a 4 al giorno (ora italiana), favorite con vantaggio 3-5%, quota 1,60-3, sempre 1 €. Dal 29/11 sera sempre attivo (nearHours 0):
 *  non si spegne piu' se c'e' una ⭐ vicina. Si torna indietro se a 100 partite il valore alla chiusura va sotto zero. */
function pickPlanB(items, { best = [], nowMs = Date.now() } = {}) {
  const B = CANON.planB, day = r => ROME_DAY.format(new Date(T(r.commence_time))), bestS = new Set(best);
  // 28/11 sera (Christian): il piano B non si spegne più per tutto il giorno; si spegne solo se c'è una ⭐ del canone entro 3 ore dalla partita
  const canonTimes = items.filter(r => isCanon(r) && Number(r.edge_pct) >= OCEANI.minEdge && (bestS.has(r.id) || r.played)).map(r => T(r.commence_time));
  const nearCanon = r => B.nearHours > 0 && canonTimes.some(t => Math.abs(t - T(r.commence_time)) <= B.nearHours * 3600000);
  const usedB = new Map(); for (const r of items) if (r.played && isCanon(r) && Number(r.edge_pct) >= B.minEdge && Number(r.edge_pct) < B.maxEdge) usedB.set(day(r), (usedB.get(day(r)) || 0) + 1);
  const seen = new Set(), out = [];
  const cand = items.filter(r => isCanon(r) && r.play && !r.played && !r.skipped && T(r.commence_time) > nowMs && !(r.market && r.market.dir === 'contro')
    && Number(r.edge_pct) >= B.minEdge && Number(r.edge_pct) < B.maxEdge && Number(r.play.odd) >= B.minOdd && !nearCanon(r))
    .sort((a, b) => T(a.commence_time) - T(b.commence_time) || Number(b.edge_pct) - Number(a.edge_pct));
  for (const r of cand) { const d = day(r), k = r.event_id || r.id; if (seen.has(k)) continue; if ((usedB.get(d) || 0) >= B.perDay) continue; seen.add(k); usedB.set(d, (usedB.get(d) || 0) + 1); out.push(r.id); }
  return out;
}

/** 📈 MERCATO (8 novembre 2026, scelto da Christian): quanto si e' spostato Pinnacle sulla nostra scelta dalla prima lettura
 *  del segnale a quella piu' recente, in punti di probabilita'. Nei dati (308 partite con chiusura): mercato fermo +53,82 euro,
 *  mercato contro di 1 punto o piu' 25 vinte su 31,5 attese, -22,66 euro. Se va contro di 1 punto o piu': non si gioca.
 *  Le partite saltate per questo si misurano a parte (marketStats) per controllare che la regola aiuti davvero. */
const MARKET = { since: '2026-11-08T18:40:00Z', againstPts: 1, withPts: 0.5 };
function selProb(r, sel = r.selection) {
  const h = Number(r.pin_h), d = Number(r.pin_d), a = Number(r.pin_a);
  if (!(h > 1 && d > 1 && a > 1)) return null;
  const v = { home: 1 / h, draw: 1 / d, away: 1 / a }, t = v.home + v.draw + v.away;
  return v[sel] / t;
}
/** ⚡ QUICKSILVER (8 novembre 2026, sulla carta): il vantaggio nasce perche' Pinnacle si e' appena mosso a nostro favore
 *  (la nostra scelta sale di almeno 1 punto rispetto alla lettura precedente, nelle 6 ore prima) e il sito italiano non ha ancora
 *  aggiornato la quota. Mercato liquido, vantaggio dal 2%, quota 1,60–3,50, niente coppe, prima lettura. Si misura da adesso
 *  (la storia di Pinnacle si salva dall'8 novembre). hist: Map event_id -> [{at, pin_h, pin_d, pin_a}] in ordine di tempo. */
const QUICK = { since: '2026-11-08T19:15:00Z', minRisePts: 1, lookbackH: 6, maxMarginPct: 6, minEdge: 2, minOdd: 1.6, maxOdd: 3.5 };
function quickRise(r, hist) {
  const h = hist && hist.get(r.event_id); if (!h || h.length < 2) return null;
  const t = T(r.created_at) + 5 * 60000;
  const upTo = h.filter(x => T(x.at) <= t); if (upTo.length < 2) return null;
  const cur = upTo[upTo.length - 1], prev = upTo.slice(0, -1).filter(x => T(x.at) >= T(cur.at) - QUICK.lookbackH * 3600000);
  if (!prev.length) return null;
  const pc = selProb(cur, r.selection), pp = Math.min(...prev.map(x => selProb(x, r.selection)).filter(v => v !== null));
  return pc === null || !Number.isFinite(pp) ? null : 100 * (pc - pp);
}
/** 📉 13/12 (Christian: "prepara 3"): di quanti punti di probabilita' Pinnacle ha alzato la nostra scelta nelle 6 ore prima del segnale
 *  (backup 13/12: dal punto in su valore alla chiusura +4,1% su 130, sotto +0,8% su 31; a parita' di vantaggio t=2,6). Solo misura. */
function pinRiseOf(r, hist) { if (!r || !hist) return null; const v = quickRise(r, hist); return v === null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10; }
function markQuick(rows, hist) {
  const out = new Map(), seen = new Set();
  for (const r of [...rows].sort((a, b) => T(a.created_at) - T(b.created_at))) {
    const k = sigKey(r); if (seen.has(k)) continue;
    const m = pinMarginPct(r), odd = Number(r.odd);
    if (isCup(r.league) || !(m !== null && m < QUICK.maxMarginPct) || !(Number(r.edge_pct) >= QUICK.minEdge) || !(odd >= QUICK.minOdd && odd <= QUICK.maxOdd)) continue;
    const rise = quickRise(r, hist);
    if (rise === null) continue;
    seen.add(k);
    if (rise >= QUICK.minRisePts) out.set(r.id, { final: true, rise });
  }
  return out;
}
async function pinHistory(pool, eventIds = null) {
  try {
    const { rows } = await pool.query(eventIds ? `SELECT event_id, at, pin_h, pin_d, pin_a FROM pin_history WHERE event_id = ANY($1) ORDER BY at` : `SELECT event_id, at, pin_h, pin_d, pin_a FROM pin_history ORDER BY at`, eventIds ? [eventIds] : []);
    const m = new Map(); for (const r of rows) (m.get(r.event_id) || m.set(r.event_id, []).get(r.event_id)).push(r); return m;
  } catch (e) { return new Map(); }
}
function marketOf(first, latest) {
  if (!first || !latest || first.id === latest.id) return null;
  const p1 = selProb(first), p2 = selProb(latest, first.selection);
  if (p1 === null || p2 === null) return null;
  const mv = 100 * (p2 - p1);
  return { mv, dir: mv <= -MARKET.againstPts ? 'contro' : mv >= MARKET.withPts ? 'con' : 'fermo' };
}

/**
 * Parte pura (testata): il verdetto di una scheda. play = 'yes' (giocala), 'wait' (non ancora), 'no' (non giocare); text = il motivo.
 * Segue le stesse regole della lista da giocare (pickBest), nello stesso ordine.
 */
function verdictOf(r, { best = new Set(), budget = {}, bc = {}, nowMs = Date.now(), toHour = 22 } = {}) {
  if (r.played || r.skipped) return null;
  const t = T(r.commence_time);
  if (!(t > nowMs)) return null;
  const n2 = v => Number(v).toFixed(2).replace('.', ',');
  const mine = Object.entries(r.alt || {}).map(([b, v]) => `${b} ${n2(v)}`).join(', ');
  if (r.market && r.market.dir === 'contro') return { play: 'no', text: `Il mercato si è girato contro: Pinnacle ha abbassato le possibilità di ${n2(Math.abs(r.market.mv))} punti dal segnale` };
  if (best.has(r.id) && r.play) return { play: 'yes', text: `${r.planB ? '🅱️ Piano B, 1 €: ' : ''}Giocala su ${r.play.book} a ${n2(r.play.odd)} o più (minimo ${n2(r.min_odd)})` };
  // 27/11: fuori canone (pareggio, non favorita, quota sopra 3): niente soldi, si misura sulla carta
  if (r.guess && r.guess.pick && (r.pick === 'X' || r.guess.pick !== r.pick)) return { play: 'no', text: r.pick === 'X' ? 'Pareggio: fuori canone, si segue solo sulla carta' : `Non è la favorita (Pinnacle dice ${r.guess.pick}): fuori canone, si segue solo sulla carta` };
  if ((r.play ? r.play.odd : Number(r.odd)) > CANON.maxOdd) return { play: 'no', text: `Quota sopra ${n2(CANON.maxOdd)}: fuori canone` };
  if (budget.stopped) return { play: 'no', text: budget.stopWhy ? `Freno: ${budget.stopWhy}` : 'Stop del budget raggiunto: niente giocate' };
  // 2 novembre 2026: prima i motivi che non cambiano col tempo (coppa, quota alta, campionato minore), poi l'attesa
  const liqOk = r.liquid || (r.pin_margin !== null && r.pin_margin !== undefined && Number(r.pin_margin) < LIQUID.maxMarginPct && Number(r.edge_pct) >= LIQUID.minEdge);
  if (isCup(r.league)) return { play: 'no', text: 'Partita di coppa: formazioni incerte' };
  const odd = r.play ? r.play.odd : Number(r.odd);
  if (bc.maxOdd && odd > bc.maxOdd) return { play: 'no', text: `Quota sopra ${n2(bc.maxOdd)}: lì il vantaggio non regge` };
  if (!liqOk && bc.rule === 'consigliate' && Number(r.win_prob) >= 0.5 && Number(r.pin_margin) >= 6) return { play: 'no', text: 'Favorito in un campionato minore: vince meno del previsto' };
  if (!liqOk && bc.noAwayThin && r.awayThin) return { play: 'no', text: 'Trasferta in un campionato minore: vince meno del previsto' };
  if (!r.final4 && !r.liquid) {
    if (!(Number(r.edge_pct) >= 4 || liqOk)) return { play: 'no', text: `Vantaggio troppo basso (${n2(r.edge_pct)}%, nella lista ⭐ entrano solo dal ${OCEANI.minEdge}%)` };
    const from = t - 3 * 3600000, rome = ms => Number(new Intl.DateTimeFormat('it-IT', { hour: 'numeric', hour12: false, timeZone: 'Europe/Rome' }).format(new Date(ms)));
    // l'ultimo controllo e' alle 22: se le 3 ore prima cadono di notte, non diventera' mai una ⭐
    if (rome(t) < 9 || (rome(from) >= toHour && rome(t) >= toHour) || (from > nowMs && rome(from) >= toHour)) return { play: 'no', text: 'Partita di notte: il CRM non controlla dopo le 22, non diventerà una ⭐' };
    const hm = ms => new Date(ms).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
    // gia' nelle 3 ore: il CRM la rilegge al primo giro (ogni 2 ore circa). Se passato un giro non e' diventata ⭐, la quota non vale piu'
    if (nowMs >= from + 2.25 * 3600000) return { play: 'no', text: 'Riletta nelle ultime 3 ore: la quota non ha più valore' };
    if (nowMs >= from) return { play: 'wait', text: `Il CRM la rilegge al prossimo controllo (entro le ${hm(Math.min(t, from + 2.25 * 3600000))}): se la quota tiene diventa 🟢` };
    return { play: 'wait', text: `Non ancora: il CRM la rilegge nelle 3 ore prima della partita (dalle ${hm(from)}) e ti dice se giocarla` };
  }
  if (!r.liquid && bc.rule === 'consigliate' && !r.final6) return { play: 'no', text: 'Favorito in un campionato minore: vince meno del previsto' };
  if (!r.play) return { play: 'no', text: `Non c'è sui tuoi siti a una quota buona${mine ? ` (${mine}, serve almeno ${n2(r.min_odd)})` : ''}` };
  if (budget.playedToday >= budget.maxPerDay) return { play: 'no', text: 'Hai già fatto le giocate di oggi' };
  // 29/11 (Christian: "perché non me ne fa giocare altre?"): il motivo vero, non una frase generica
  if (budget.dayCap && Number(budget.dayCapLeft) < 1) return { play: 'no', text: `Tetto di oggi raggiunto: hai già in gioco ${n2(budget.stakedToday)} € su ${n2(budget.dayCap)} € (${budget.dayCapPct || 10}% della cassa)` };
  if (CANON.planB.stopped && Number(r.edge_pct) < OCEANI.minEdge) return { play: 'no', text: `Vantaggio ${n2(r.edge_pct)}%: sotto il 5% non rende (161 partite: vince quanto dice Pinnacle, +0%)` };
  if (Number(r.edge_pct) < CANON.planB.minEdge) return { play: 'no', text: `Vantaggio troppo basso (${n2(r.edge_pct)}%): servono almeno il 5% per le ⭐ o il 3% per il piano B` };
  if (Number(r.edge_pct) < OCEANI.minEdge) return { play: 'no', text: `Vantaggio ${n2(r.edge_pct)}%: da piano B, ma oggi il piano B è già pieno (${CANON.planB.perDay} al giorno)` };
  return { play: 'no', text: 'C\'è già una giocata migliore su questa partita o oggi la lista è piena' };
}

/**
 * 🎈 SVAGO (16 novembre 2026, scelto da Christian: "vorrei giocare spesso e perdere poco"). Segnali fuori da Justice League,
 * Prova e Coppe, sul risultato piu' probabile secondo Pinnacle, quota fino a 3,50. NON sono giocate di valore:
 * nei dati (297 segnali) vincono il 46% e perdono circa il 7% della puntata. Servono a giocare tutti i giorni con una perdita
 * piccola e decisa prima: al massimo SVAGO_PER_DAY al giorno e una perdita massima al mese (SVAGO_MONTH_EUR, 20 euro).
 * Le giocate Svago non consumano i posti delle ⭐ ne' il freno "3 perse oggi" delle ⭐; i soldi contano nel budget come tutti.
 */
// 4/12 (Christian, "vai"): niente pareggi neanche nello Svago (storico: 182 pareggi, -8,9%). Le partite di prima restano com'erano.
// 5/12 (Christian: "per divertirmi e che non mi faccia diventare povero"): quota minima 1,50 da oggi. Taglia la fascia 1,40-1,50
// (-10% in tutti e due i periodi); lo Svago resta lievemente negativo (-2,9% contro -4,1%) ma resta divertimento, con il tetto di 20 € al mese.
const SVAGO = { since: '2026-11-16T20:00:00Z', maxOdd: 3.5, noDrawSince: '2026-12-04T15:00:00Z', minOdd: 1.6, minOddSince: '2026-12-05T16:00:00Z' };   // 5/12 sera: 1,60 come ⭐ e 🅱️ (una regola sola; 1,50-1,60 nella seconda meta' -0,7%)
const svagoCfg = (env = process.env) => ({ perDay: Number(env.SVAGO_PER_DAY) > 0 ? Number(env.SVAGO_PER_DAY) : 7, monthLossEur: Number(env.SVAGO_MONTH_EUR) > 0 ? Number(env.SVAGO_MONTH_EUR) : 20, on: env.SVAGO_ENABLED !== 'false' });
function isSvago(r) {
  if ((r.strategy || 'I') !== 'I' || isOceani(r) || isProva(r) || isCoppe(r)) return false;
  const h = Number(r.pin_h), d = Number(r.pin_d), a = Number(r.pin_a); if (!(h > 1 && d > 1 && a > 1)) return false;
  const fav = h <= d && h <= a ? 'home' : a <= d ? 'away' : 'draw';
  const odd = r.play ? r.play.odd : Number(r.odd);
  if (fav === 'draw' && Date.parse(r.commence_time) >= Date.parse(SVAGO.noDrawSince)) return false;
  if (odd < SVAGO.minOdd && Date.parse(r.commence_time) >= Date.parse(SVAGO.minOddSince)) return false;
  // 🎈 19/12 sera: le due prove in ⚡ Decisioni (vantaggio dal 3%, quota dal 2,20). Valgono solo dalla decisione in poi: il passato resta com'era
  const D = require('./decisioni'), at = T(r.created_at || r.commence_time), s3 = D.flagSince('svago_3'), s22 = D.flagSince('svago_220');
  if (s3 && at >= s3 && (odd * Number(r.fair_prob) - 1) * 100 < 3) return false;
  if (s22 && at >= s22 && odd < 2.2) return false;
  return r.selection === fav && odd <= SVAGO.maxOdd;
}
/**
 * 🎯 SICURE (13/12/2026 sera, Christian: "volevo qualcosa che mi facesse indovinare quante piu' scommesse"; "spegni le (s)favorite,
 * metti il 2"). Sostituiscono le Sfavorite (spente lo stesso giorno: vincevano 3 volte su 10). Backup del 13/12: la FAVORITA di Pinnacle
 * (mai il pareggio) a quota 1,40-1,80 con vantaggio dal 3% = 110 partite, vinte 71-72%, resa +6,5% (1,40-1,60) e +22% (1,60-1,80),
 * valore alla chiusura +3,7/+4,2%. Senza vantaggio (sotto 1,60) si vince il 69% ma si perde (-1,4%): serve quota bassa E valore.
 * Puntata normale (Kelly, massimo 2%), notifica con suono come le ⭐. Le ⭐ restano prima (una ⭐ non e' mai anche una Sicura).
 */
const SIC = { since: '2026-12-13T17:30:00Z', minOdd: 1.4, maxOdd: 1.8, minEdge: 3, days: 28 };
const sicCfg = (env = process.env) => ({ perDay: Number(env.SIC_PER_DAY) > 0 ? Number(env.SIC_PER_DAY) : 99, on: env.SIC_ENABLED !== 'false' });
/** Puro. r = scheda (o segnale) con pin_h/d/a, fair_prob, odd (o play.odd). */
function isSicura(r) {
  if ((r.strategy || 'I') !== 'I' || r.selection === 'draw' || isOceani(r) || isProva(r) || isCoppe(r)) return false;
  const h = Number(r.pin_h), d = Number(r.pin_d), a = Number(r.pin_a); if (!(h > 1 && d > 1 && a > 1)) return false;
  const mine = r.selection === 'home' ? h : a, other = r.selection === 'home' ? a : h;
  if (!(mine < other)) return false;   // solo la favorita di Pinnacle
  const odd = r.play ? Number(r.play.odd) : Number(r.odd), fair = Number(r.fair_prob);
  // ⚡ 17/12: se Christian applica "Sicure da 1,50" (Analisi → Decisioni) la soglia sale
  const minO = require('./decisioni').flag('sic150') ? 1.5 : SIC.minOdd;
  if (!(odd >= minO && odd < SIC.maxOdd) || !(fair > 0)) return false;
  return (odd * fair - 1) * 100 >= SIC.minEdge;   // vantaggio sulla quota da giocare
}
/** Puro: quante Sicure oggi e se si possono ancora giocare (nessun tetto al giorno se SIC_PER_DAY non c'e'; vale il freno del giorno). */
function sicBudget(items, c, nowMs = Date.now()) {
  const today = ROME_DAY.format(new Date(nowMs)), mine = (items || []).filter(x => x.sicura);
  const playedToday = mine.filter(x => ROME_DAY.format(new Date(x.at)) === today).length;
  const done = mine.filter(x => x.result === 'won' || x.result === 'lost');
  const stopped = !c.on || playedToday >= c.perDay;
  return { on: c.on, perDay: c.perDay < 99 ? c.perDay : null, playedToday, left: Math.max(0, c.perDay - playedToday), count: mine.length, settled: done.length, won: done.filter(x => x.result === 'won').length,
    pnlAll: mine.reduce((a, x) => a + (x.pnlEur || 0), 0), since: SIC.since, days: SIC.days, stopped, stopWhy: !c.on ? 'spente' : playedToday >= c.perDay ? `già ${playedToday} Sicure oggi` : null };
}

/** Budget Svago del mese (ora italiana). Parte pura. */
function svagoBudget(items, c, nowMs = Date.now()) {
  const month = ROME_DAY.format(new Date(nowMs)).slice(0, 7), today = ROME_DAY.format(new Date(nowMs));
  const mine = (items || []).filter(x => x.svago);
  const inMonth = mine.filter(x => ROME_DAY.format(new Date(x.at)).slice(0, 7) === month);
  const pnlMonth = inMonth.reduce((a, x) => a + (x.pnlEur || 0), 0), playedToday = mine.filter(x => ROME_DAY.format(new Date(x.at)) === today).length;
  const stopped = !c.on || pnlMonth <= -c.monthLossEur || playedToday >= c.perDay;
  const wonToday = mine.filter(x => x.result === 'won' && ROME_DAY.format(new Date(x.at)) === today).length;   // 1/1/2027: ogni vinta apre una 🎈 in piu' (services/piccole.js)
  return { on: c.on, perDay: c.perDay, monthLossEur: c.monthLossEur, playedToday, wonToday, pnlMonth, count: mine.length, pnlAll: mine.reduce((a, x) => a + (x.pnlEur || 0), 0),
    stopped, stopWhy: !c.on ? 'spento' : pnlMonth <= -c.monthLossEur ? `perdita del mese arrivata a ${pnlMonth.toFixed(2)} €: Svago fermo fino al mese prossimo` : playedToday >= c.perDay ? `già ${playedToday} giocate Svago oggi` : null };
}

/** Budget dalle giocate vere: partenza + saldo delle chiuse; "in gioco" = puntate ancora senza risultato. */
// 25/11 (Christian): freno del giorno = 10 € persi oggi (tutte le giocate, anche lo svago), al posto di "3 perse"
const STOPS = { dayLossEur: 10, weekLossEur: 15 };
// 30/11 (Christian): la scalata e' a parte: NON conta nel freno dei 10 €, nella settimana, nel tetto ne' nel numero di ⭐
// (se arrivasse nel budget, budgetOf la salta comunque). Parte pura: i gradini (ladder keepAll) come righe di giocata, per /played.
function scalataItems(steps) {
  return (steps || []).map(x => {
    const placed = x.played_at && Number.isFinite(T(x.played_at)) ? new Date(x.played_at).toISOString() : new Date(T(x.commence_time) - 30 * 60000).toISOString();
    return { scalata: true, id: x.id, event_id: x.event_id, league: x.league, at: placed, commence_time: x.commence_time, home: x.home, away: x.away, selection: x.selection, book: x.book,
      odd: Number(x.played_odd) > 1 ? Number(x.played_odd) : Number(x.odd), stake: Number(x.stake) || 0,
      result: x.open ? null : x.result, pnlEur: x.open ? null : (x.pnl ?? null), score: x.open ? null : x.result_score || null, list: 'scalata', played: Number(x.played_odd) > 1 };
  });
}
function budgetOf(played, c, nowMs = Date.now()) {
  const items = ((played && played.items) || []).filter(x => !x.scalata);
  const pnl = items.reduce((a, x) => a + (x.pnlEur || 0), 0);
  const open = items.filter(x => x.pnlEur === null && x.result !== 'void').reduce((a, x) => a + (x.stake || 0), 0);
  const today = ROME_DAY.format(new Date(nowMs));
  const playedToday = items.filter(x => !x.svago && !x.sicura && !x.scalata && ROME_DAY.format(new Date(x.at)) === today).length;
  // 29/11 sera (Christian): il tetto conta solo i soldi ancora IN GIOCO (partite non finite); appena una finisce si liberano.
  // Le perdite del giorno le ferma gia' il freno da 10 €.
  // 21/12 (Christian: «prepara», bug trovati): le giocate rinviate in attesa del rimborso non sono a rischio: non occupano il tetto di oggi
  const stakedToday = Math.round(items.filter(x => !['won', 'lost', 'void'].includes(x.result) && !x.rinvio).reduce((a, x) => a + (Number(x.stake) || 0), 0) * 100) / 100;
  const balance = c.start + pnl;
  // 5 novembre 2026: freni sulle perdite. Giorno: 3 perse oggi = basta per oggi. Settimana (da lunedi', ora italiana): -15 euro = pausa fino a lunedi'
  const lostToday = items.filter(x => !x.svago && !x.scalata && ROME_DAY.format(new Date(x.at)) === today && x.result === 'lost').length;
  const wd = (new Date(new Date(nowMs).toLocaleString('en-US', { timeZone: 'Europe/Rome' })).getDay() + 6) % 7;   // 0 = lunedi'
  const weekStart = nowMs - wd * 86400000, wkDays = new Set(Array.from({ length: wd + 1 }, (_, i) => ROME_DAY.format(new Date(weekStart + i * 86400000))));
  const weekPnl = items.filter(x => wkDays.has(ROME_DAY.format(new Date(x.at)))).reduce((a, x) => a + (x.pnlEur || 0), 0);
  const dayPnl = items.filter(x => ROME_DAY.format(new Date(x.at)) === today).reduce((a, x) => a + (x.pnlEur || 0), 0);
  const dayStop = dayPnl <= -STOPS.dayLossEur, weekStop = weekPnl <= -STOPS.weekLossEur;
  return { start: c.start, stop: c.stop, maxPerDay: c.maxPerDay, balance, pnl, open, count: items.length, playedToday, stakedToday, lostToday, dayPnl, weekPnl,
    dayStop, weekStop, stopRule: STOPS, stopped: balance <= c.stop || dayStop || weekStop,
    stopWhy: balance <= c.stop ? 'stop del budget' : weekStop ? `settimana a ${weekPnl.toFixed(2)} €: pausa fino a lunedì` : dayStop ? `oggi hai perso ${(-dayPnl).toFixed(2).replace('.', ',')} € (limite ${STOPS.dayLossEur} €): basta per oggi` : null };
}

/** Parte pura (testata): il budget sui soldi veri. bc = getBookCash (versato, saldi). Stop: 40% sotto il massimo della cassa (o BUDGET_REAL_STOP). */
function realBudget(budget, bc, env = process.env, nowMs = Date.now()) {
  if (!bc || !(Number(bc.deposited) > 0) || bc.realPnl == null) return budget;
  const r2 = x => Math.round(x * 100) / 100, start = r2(Number(bc.deposited)), pnl = r2(Number(bc.realPnl)), balance = r2(start + pnl);
  // 📏 20/12 sera (Christian: «massimali adattivi in base alla cassa» -> «prepara»): niente cifre fisse. Stop totale = 45% del versato
  // (con 135 € versati = 60 €, come prima); freno del giorno 7% della cassa, della settimana 10% (con 145 € = 10 € e 15 €, come prima)
  // 🛟 1/1/2027 (Christian: «gestire il bankroll in modo ottimale» -> «prepara»): lo stop sale con la cassa. Ci si ferma al 40% sotto il massimo
  // raggiunto, e mai piu' in basso del 45% del versato. In simulazione (6 mesi): con il vantaggio vero scatta 8 volte su 100 e non costa;
  // senza vantaggio il caso brutto passa da -97 a -66 €. Per ripartire dopo lo stop: BUDGET_REAL_STOP su Render.
  const peak = bc.peak && Number(bc.peak.cash) > 0 ? Math.max(balance, Number(bc.peak.cash)) : null;
  const stop = Number(env.BUDGET_REAL_STOP) > 0 ? Number(env.BUDGET_REAL_STOP) : Math.max(Math.round(start * 0.45), peak ? Math.round(peak * 0.6) : 0), low = balance <= stop;
  const rule = { dayLossEur: Math.max(3, Math.round(balance * 0.07)), weekLossEur: Math.max(5, Math.round(balance * 0.10)), dayLossPct: 7, weekLossPct: 10 };
  // 🧯 29/12 (Christian: «prepara»): i freni contano TUTTE le giocate vere (segnali, 👑, pacchetto, doppie chance, doppietta), per giorno della
  // partita: gli stessi numeri di «oggi» e «settimana». Prima solo i segnali. Se quei numeri mancano (lettura non riuscita) si resta ai segnali
  const per = bc.periodi, dayPnl = per ? Number(per.today.pnl) : Number(budget.dayPnl), weekPnl = per ? Number(per.week.pnl) : Number(budget.weekPnl);
  const dayStop = dayPnl <= -rule.dayLossEur, weekStop = weekPnl <= -rule.weekLossEur;
  // 27/11 (Christian): tetto del giorno = 10% della cassa vera (minimo 5 €)
  // 20/12 sera (Christian: «nel weekend a cosa diamo priorità?» -> «prepara»): sabato e domenica 15%, le ⭐ sono il doppio
  const pct = require('./colpaccio').isWeekend(nowMs) ? 15 : 10;
  const dayCap = Math.max(5, Math.round(balance * pct / 100)), staked = Number(budget.stakedToday) || 0;
  return { ...budget, real: true, start, stop, peak, pnl, balance, dayCap, dayCapPct: pct, dayCapLeft: r2(Math.max(0, dayCap - staked)), dayPnl, weekPnl, dayStop, weekStop, stopRule: rule,
    stopped: !!(low || dayStop || weekStop),
    stopWhy: low ? 'stop del budget' : weekStop ? `questa settimana hai perso ${(-weekPnl).toFixed(2).replace('.', ',')} € (limite ${rule.weekLossEur} €): pausa fino a lunedì` : dayStop ? `oggi hai perso ${(-dayPnl).toFixed(2).replace('.', ',')} € (limite ${rule.dayLossEur} €, il 7% della cassa): basta per oggi` : null };
}

// ------------------------------------------------------------------------------------------- riepilogo per l'app

/** Come stats, piu' le vinte attese su 10 secondo Pinnacle (probabilita' giusta media). */
/** L'esito giocato e' anche il favorito di Pinnacle (prima lettura)? Il pronostico IA coincide con questo quasi sempre. */
function agreesWithFav(r) {
  const o = { home: 1 / Number(r.pin_h), draw: 1 / Number(r.pin_d), away: 1 / Number(r.pin_a) };
  if (!['home', 'draw', 'away'].every(k => Number.isFinite(o[k]))) return false;
  return ['home', 'draw', 'away'].reduce((a, b) => (o[b] > o[a] ? b : a), 'home') === r.selection;
}
function oddsStats(list) {
  const p = list.map(r => Number(r.fair_prob)).filter(v => v > 0);
  return { ...stats(list), expectedWinsOf10: p.length ? 10 * p.reduce((a, b) => a + b, 0) / p.length : null };
}

function stats(list) {
  const cl = list.filter(r => r.clv_pct !== null && r.clv_pct !== undefined && r.clv_pct !== '').map(r => Number(r.clv_pct)).filter(Number.isFinite);
  const n = cl.length, mean = n ? cl.reduce((a, b) => a + b, 0) / n : null;
  const sd = n > 1 ? Math.sqrt(cl.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  return {
    signals: list.length, measured: n, avgClvPct: mean,
    clvCi95: n >= 5 && sd !== null ? [mean - 1.96 * sd / Math.sqrt(n), mean + 1.96 * sd / Math.sqrt(n)] : null,
    positivePct: n ? 100 * cl.filter(v => v > 0).length / n : null
  };
}

/**
 * ARCHIVIO: le partite gia' iniziate, raggruppate per giorno (ora italiana), dalla piu' recente.
 * Niente viene cancellato: l'archivio legge le stesse righe che usano tutte le misure.
 * before = giorno (AAAA-MM-GG) da cui andare indietro, escluso; days = quanti giorni restituire.
 */
async function getArchive(pool, { before = null, days = 7, nowMs = Date.now() } = {}) {
  await ensureTables(pool);
  try { await require('./results').ensureResults(pool); } catch (e) { /* risultati facoltativi */ }
  const moneyP = require('./bookcash').moneyByDay(pool).catch(() => null);   // 💶 24/12: i soldi veri di ogni giorno (tutte le giocate)
  // 27/12 (Christian: «anche l'archivio non esce subito»): le letture partono insieme invece che una dopo l'altra
  const early = p => { p.catch(() => {}); return p; };
  const playedP = early(require('./played').playedSignalIds(pool)), skippedP = early(require('./played').skippedSignalIds(pool)), alertsP = early(require('./alerts').alertTimes(pool)),
    kindsP = early(pool.query(`SELECT event_id, selection, best, plan_b, svago, sicura, canon FROM ai_db WHERE source = 'live'`));
  const all = (await require('./sigstore').rows(pool, { strategy: 'I', order: 'startDesc' }));
  const prim = primaryRows(all), fin = markFinal(prim), fin3 = markFinal3(prim), fin2 = markFinal2(all), fin4 = markFinal4(all), fin5 = markFinal5(all), fin6 = markFinal6(all);
  const firstOf = new Map(prim.map(r => [sigKey(r), r.id]));
  // 7 novembre 2026: per ogni partita si segna se e' una Justice League (e se 💎 Top), guardando la sua prima lettura valida
  const mo = markOceani(all), jlByKey = new Map(all.filter(r => (mo.get(r.id) || {}).final).map(r => [sigKey(r), r]));
  const played = await playedP;
  const playedByKey = new Map(all.filter(r => played.get(Number(r.id))).map(r => [sigKey(r), played.get(Number(r.id))]));
  const skippedA = await skippedP;   // 5/12: le "non giocate" si vedono anche nell'archivio
  const skippedByKeyA = new Map(all.filter(r => skippedA.get(Number(r.id))).map(r => [sigKey(r), skippedA.get(Number(r.id))]));
  const alertsA = await alertsP;   // 6/12: 🔔 anche nell'archivio
  // 6/12 (Christian: le "Justice League" dell'archivio confondevano, erano la regola vecchia): ogni partita con il gruppo che il CRM
  // le ha DAVVERO dato in Oggi (⭐ / 🅱️ / 🎈), dalla banca dati IA, che lo registra a ogni scansione
  let kindsA = new Map();
  try { kindsA = new Map((await kindsP).rows.map(f => [`${f.event_id}|${f.selection}`, f])); } catch (e) { /* facoltativo */ }
  const romeDay = ms => ROME_DAY.format(new Date(ms));   // AAAA-MM-GG
  const past = latestRows(all).filter(r => T(r.commence_time) <= nowMs && (!before || romeDay(T(r.commence_time)) < before));
  const dayList = [...new Set(past.map(r => romeDay(T(r.commence_time))))].slice(0, Math.max(1, Math.min(31, days)));
  const R = require('./results');
  // 24/11 (Christian: "qui non esce Pinnacle e il pronostico"): pronostico di Pinnacle (prima lettura) e dell'IA anche nell'archivio
  const GS = require('./guess');
  // 27/11: dopo un riavvio i pronostici IA non sono ancora calcolati ("IA diceva —"): si aspetta il primo calcolo (massimo 25 s)
  if (!GS.hasPreds()) { try { await Promise.race([GS.getGuessCached(pool), new Promise(r => setTimeout(r, 25000))]); } catch (e) { /* facoltativo */ } }
  else { try { GS.peekGuess(pool); } catch (e) { /* facoltativo */ } }
  const firstPin = new Map(); for (const r of [...all].sort((x, y) => T(x.created_at) - T(y.created_at))) if (!firstPin.has(r.event_id) && r.pin_h) firstPin.set(r.event_id, r);
  // 27/11: partite senza risultato ancora (in corso / da leggere): il pronostico IA come nella pagina Oggi (prima e ultima quota Pinnacle)
  const lastPin = new Map(); for (const r of all) if (r.pin_h && (!lastPin.has(r.event_id) || T(r.created_at) > T(lastPin.get(r.event_id).created_at))) lastPin.set(r.event_id, r);
  let calAi = null, wAi = null, eloAi = null;
  try { calAi = await require('./calib').getCalRaw(pool, { wait: false }); } catch (e) { /* facoltativo */ }
  try { const ga = GS.peekGuess(pool).ai; wAi = { weights: ga.weights, byContext: ga.byContext, own: ga.own }; } catch (e) { /* facoltativo */ }
  try { const E = require('./elo').peekElo(pool); eloAi = E ? E.of : null; } catch (e) { /* facoltativo */ }
  const liveAi = (f, r) => { try { return GS.aiGuess(f, lastPin.get(r.event_id) || f, calAi, require('./calib').adjust, wAi, eloAi ? eloAi(r.home, r.away) : null); } catch (e) { return null; } };
  const guessFor = r => { const f = firstPin.get(r.event_id), g = f ? GS.guessOf(f.pin_h, f.pin_d, f.pin_a) : null, a = GS.aiPickOf(r.event_id) || (f ? liveAi(f, r) : null);
    return g ? { pin: g.pick, ai: a ? a.pick : null, aiProb: a ? a.prob : null, judges: judgesOf(r, f) } : null; };   // ⚖️ 19/12: + SBOBet e IA Bet
  const pastById = new Map(past.map(r => [r.id, r]));
  const out = dayList.map(day => {
    const items = past.filter(r => romeDay(T(r.commence_time)) === day).map(r => {
      const first = firstOf.get(sigKey(r));
      return { id: r.id, commence_time: r.commence_time, league: r.league, home: r.home, away: r.away, pick: SEL_NAME[r.selection], book: BOOK_NAMES[r.book] || r.book,
        odd: Number(r.odd), clv_pct: r.clv_pct !== null ? Number(r.clv_pct) : null, result: r.result || null, result_score: r.result_score || null,
        win_prob: r.fair_prob ? Number(r.fair_prob) : null, final: !!(fin.get(first) || {}).final, final2: !!(fin2.get(r.id) || {}).final, final3: !!(fin3.get(first) || {}).final, final4: !!(fin4.get(r.id) || {}).final, final5: !!(fin5.get(r.id) || {}).final, final6: !!(fin6.get(r.id) || {}).final, thin: pinMarginPct(r) !== null && pinMarginPct(r) >= FINAL6.thinMarginPct,
        jl: jlByKey.has(sigKey(r)), top: jlByKey.has(sigKey(r)) && isTop(jlByKey.get(sigKey(r))),
        guess: guessFor(r), six: !!(fin.get(first) || {}).final && isSix(r), played: played.get(Number(r.id)) || playedByKey.get(sigKey(r)) || null,
        skipped: skippedA.get(Number(r.id)) || skippedByKeyA.get(sigKey(r)) || null, alert: alertsA.get(`${r.event_id}|${r.selection}`) || null };
    }).map(i => { const r = pastById.get(i.id), f = r ? kindsA.get(`${r.event_id}|${r.selection}`) : null; return { ...i, tracked: !!f, kind: kindOfArchive(f, !!i.played) }; });
    const cl = items.map(i => i.clv_pct).filter(v => v !== null);
    return { day, count: items.length, avgClvPct: cl.length ? cl.reduce((a, b) => a + b, 0) / cl.length : null, positivePct: cl.length ? 100 * cl.filter(v => v > 0).length / cl.length : null,
      results: R.resultStats(items), groups: archiveGroups(items, R), tracked: items.some(i => i.tracked), jl: (() => { const j = items.filter(i => i.jl), t = j.filter(i => i.top), rs = R.resultStats(j), rt = R.resultStats(t);
        return { count: j.length, won: rs.won, settled: rs.settled, pnlEur: rs.pnlEur, top: t.length, topWon: rt.won, topSettled: rt.settled }; })(), items };
  });
  const oldest = dayList[dayList.length - 1];
  // 💶 24/12: totale vero della giornata; i giorni senza segnali ma con altre giocate (scalata, doppia chance…) entrano lo stesso
  const money = await moneyP, nowDay = romeDay(nowMs);
  if (money) {
    for (const g of out) g.money = money.get(g.day) || null;
    const have = new Set(dayList);
    for (const [day, v] of money) if (oldest && day > oldest && day <= nowDay && (!before || day < before) && !have.has(day)) out.push({ day, count: 0, items: [], groups: {}, results: null, avgClvPct: null, money: v });
    out.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  }
  return { days: out, more: !!oldest && past.some(r => romeDay(T(r.commence_time)) < oldest), next: oldest || null, totalPast: past.length };
}

/** Puro: il gruppo di una partita dell'archivio dai flag della banca dati IA (null = solo segnale, non proposto). */
function kindOfArchive(f, played = false) {
  if (!f) return null;
  if (f.plan_b && f.best) return 'pianoB';   // 6/12: dal piano B fermato, plan_b senza best = solo sulla carta
  if (f.best || (played && f.canon)) return 'stella';
  if (f.sicura) return 'sicura';   // 🎯 13/12: prima dello Svago
  if (f.svago) return 'svago';
  return null;
}
/** Puro: riepilogo del giorno per ⭐ / 🅱️ / 🎈 (a 1 € l'una, "se le giocavi tutte") e le giocate vere (puntata e quota tue). */
function archiveGroups(items, R = require('./results')) {
  const g = {};
  for (const k of ['stella', 'pianoB', 'svago', 'sicura']) { const xs = items.filter(i => i.kind === k), st = R.resultStats(xs, 1); g[k] = { count: xs.length, won: st.won, settled: st.settled, pnlEur: st.pnlEur }; }
  const mine = items.filter(i => i.played), done = mine.filter(i => i.result === 'won' || i.result === 'lost');
  const stakeOf = i => Number(i.played.stake) > 0 ? Number(i.played.stake) : 1;
  g.mine = { count: mine.length, won: done.filter(i => i.result === 'won').length, settled: done.length, staked: mine.reduce((a, i) => a + stakeOf(i), 0),
    pnlEur: done.reduce((a, i) => a + (i.result === 'won' ? (Number(i.played.odd) - 1) * stakeOf(i) : -stakeOf(i)), 0) };
  return g;
}

/** ⚖️ 19/12: i tre giudici di una partita: Pinnacle (prima quota), 🅢 SBOBet, 🤖 IA Bet (senza quote). Esito '1' 'X' '2' e probabilita'. */
/** 🅢 19/12 sera (Christian: «i tre giudici dove li vedi?»): l'esame di SBOBet, sulle partite finite in cui c'era la sua quota
 *  (prima lettura del segnale), con Pinnacle sulle stesse partite. Risultati scritti a mano solo se gia' verificati. */
async function sboExam(pool, days = 30) {
  const r = await pool.query(`SELECT DISTINCT ON (s.event_id) s.sbo_h, s.sbo_d, s.sbo_a, s.pin_h, s.pin_d, s.pin_a, g.result_score
    FROM italia_signals s JOIN goal_watch g ON g.event_id = s.event_id
    WHERE s.sbo_h IS NOT NULL AND g.result_score IS NOT NULL AND (g.result_src IS DISTINCT FROM 'mano' OR g.verify IS NOT NULL) AND s.commence_time >= NOW() - ($1 || ' days')::interval
    ORDER BY s.event_id, s.created_at`, [String(days)]).catch(() => ({ rows: [] }));
  const GS = require('./guess'); let n = 0, sbo = 0, pin = 0, agree = 0;
  for (const x of r.rows) {
    const m = /^(\d+)\D+(\d+)/.exec(String(x.result_score)); if (!m) continue;
    const o = +m[1] > +m[2] ? '1' : +m[1] === +m[2] ? 'X' : '2', a = GS.guessOf(x.sbo_h, x.sbo_d, x.sbo_a), b = GS.guessOf(x.pin_h, x.pin_d, x.pin_a);
    if (!a || !b) continue; n++; sbo += a.pick === o; pin += b.pick === o; agree += a.pick === b.pick;
  }
  return { days, n, sboPct: n ? Math.round(1000 * sbo / n) / 10 : null, pinPct: n ? Math.round(1000 * pin / n) / 10 : null, agreePct: n ? Math.round(100 * agree / n) : null };
}
/** 🅢 19/12: perche' manca SBOBet, sommato sulle scansioni delle ultime ore (dal registro delle letture). */
async function sboStats(pool, hours = 24) {
  const r = await pool.query(`SELECT info FROM italia_requests WHERE kind = 'scan' AND at >= NOW() - ($1 || ' hours')::interval AND info IS NOT NULL ORDER BY id DESC LIMIT 60`, [String(hours)]).catch(() => ({ rows: [] }));
  const t = { scans: 0, ok: 0, assente: 0, vecchia: 0, vecchia2h: 0, margine: 0, margineAlto: 0, margineBasso: 0, sottoUno: 0, diversa: 0, conSegnale: 0, senzaSegnale: 0, etaMediana: null, esempi: [] }, et = [];
  for (const { info } of r.rows) { const d = (typeof info === 'string' ? JSON.parse(info) : info || {}).diag; if (!d || !d.sbo) continue; t.scans++;
    for (const k of Object.keys(d.sbo)) t[k] = (t[k] || 0) + (Number(d.sbo[k]) || 0); if (d.etaSboMediana != null) et.push(d.etaSboMediana);
    for (const e of d.sboEsempi || []) if (t.esempi.length < 6) t.esempi.push(e); }
  et.sort((a, b) => a - b); t.etaMediana = et.length ? et[Math.floor(et.length / 2)] : null;
  return t;
}
function judgesOf(r, f) {
  const GS = require('./guess'), SIGN = { home: '1', draw: 'X', away: '2' };
  const pin = f ? GS.guessOf(f.pin_h, f.pin_d, f.pin_a) : null, sbo = GS.guessOf(r.sbo_h, r.sbo_d, r.sbo_a);
  let ia = null; try { ia = require('./iabet').opinion(r); } catch (e) { /* IA Bet non ancora pronta */ }
  return { pin: pin ? { pick: pin.pick, prob: pin.prob } : null, sbo: sbo ? { pick: sbo.pick, prob: sbo.prob } : null,
    iab: ia ? { pick: SIGN[ia.pick], prob: ia[{ home: 'h', draw: 'd', away: 'a' }[ia.pick]], sel: ia[{ home: 'h', draw: 'd', away: 'a' }[r.selection]], known: !!ia.known, games: ia.games == null ? null : ia.games } : null };
}
/**
 * ⚡ 24/12 (Christian: «Prepara», Oggi piu' leggera): le regole vecchie in archivio (F, F2… Liquidi, Oceani, gruppi sulla carta) si
 * ricontavano su tutti i segnali a ogni apertura, e il server intanto non rispondeva. Dipendono solo dai segnali: finche' la copia in
 * memoria non cambia versione, il conto e' lo stesso e si riusa. Senza versione (test, lettura diretta) si ricalcola sempre.
 */
const memoAll = new Map();
function memoVer(name, ver, fn) {
  if (ver === undefined || ver === null) return fn();
  const m = memoAll.get(name); if (m && m.ver === ver) return m.val;
  const val = fn(); memoAll.set(name, { ver, val }); return val;
}
const breath = () => new Promise(r => setImmediate(r));   // tra un conto e l'altro il server risponde agli altri
async function getItalia(pool, env = process.env, strategy = 'I') {
  try { require('./iabet').ensure(pool); } catch (e) { /* 🤖 IA Bet si prepara dietro le quinte */ }
  const T0 = Date.now(), TM = {};   // tempi in millisecondi (out.timing): per capire dove si aspetta
  strategy = STRATEGIES[strategy] ? strategy : 'I';
  const c = cfgFor(cfg(env), strategy);
  const base = { strategy, ...STRATEGIES[strategy], active: !!c.key && (strategy !== 'B' || c.bEnabled), books: c.books.map(b => BOOK_NAMES[b] || b), rules: { minEdge: c.minEdge, maxEdge: c.maxEdge, maxOdd: c.maxOdd, windowHours: c.windowHours, scanEveryMin: c.scanEveryMin, monthlyCap: c.monthlyCap } };
  try { await ensureTables(pool); } catch (e) { return { ...base, error: e.message, total: stats([]), netwin: stats([]), byBook: [], bySelection: [], byOdds: [], recent: [], requestsThisMonth: 0 }; }
  const R = require('./results');
  try { await R.ensureResults(pool); } catch (e) { /* risultati facoltativi */ }
  // 3 novembre 2026 (velocita'): le letture indipendenti partono insieme invece che una dopo l'altra
  // 17/12: ogni lettura col suo tempo (out.timing.parti), per trovare quella lenta
  const tmp = TM.parti = {}, tm = (k, pr) => Promise.resolve(pr).then(v => { tmp[k] = Date.now() - T0; return v; });
  const [resultsStatus, allRes, used, lastRes] = await Promise.all([
    tm('risultati', R.resultsStatus(pool, env).catch(() => null)),
    tm('segnali', require('./sigstore').rows(pool, { strategy, order: 'startDesc' }).then(rows => ({ rows }))),
    tm('crediti', usedThisMonth(pool)),
    tm('ultima', pool.query(`SELECT at, ok, kind, records, quota_remaining, note FROM italia_requests ORDER BY id DESC LIMIT 1`))]);
  const all = allRes.rows, V = all.ver === undefined ? undefined : `${strategy}|${all.ver}`, mk = (name, fn) => memoVer(name, V, fn);
  TM.lista = Date.now() - T0;
  // 21/11/2026 (velocita', "quando metto che ho giocato e' lento"): le letture che dipendono solo dalla lista partono tutte
  // insieme, subito, invece che una dopo l'altra (erano ~10 viaggi in fila verso Supabase: 6-9 secondi il sabato)
  const isI = strategy === 'I', soft = pr => Promise.resolve(pr).catch(() => null), PL = require('./played');
  const REC = recentRows(latestRows(all)), evsAll = [...new Set(all.map(r => r.event_id))], top30 = [...new Set(REC.map(r => r.event_id))];
  const pre = isI ? {
    played: soft(PL.playedSignalIds(pool)), skipped: soft(PL.skippedSignalIds(pool)), checks: soft(R.pendingChecks(pool)),
    // 22/11: dalla copia in memoria (era la lettura piu' pesante rimasta: ~0,5 MB a ogni calcolo della pagina)
    tq: soft(evsAll.length ? require('./sigstore').rows(pool, { strategy: 'T' }).then(rs => { const want = new Set(evsAll); return { ver: rs.ver, rows: rs.filter(r => want.has(r.event_id)).map(r => ({ event_id: r.event_id, phase: r.phase, quotes: r.quotes, created_at: r.created_at })) }; }) : { rows: [] }),
    pin: soft(top30.length ? pool.query(`SELECT event_id, pin_h, pin_d, pin_a, updated_at FROM goal_watch WHERE event_id = ANY($1)`, [top30]) : { rows: [] }),
    hist: soft(top30.length ? pinHistory(pool, top30) : null), alerts: soft(require('./alerts').alertTimes(pool)), playedSum: soft(PL.getPlayed(pool)), team: soft(require('./team').stateOf(pool)), rem: soft(lastRemaining(pool)),
    // 17/12 (Christian: "più fluido"): anche queste letture partono subito, insieme alle altre (prima 6 viaggi in fila verso Supabase)
    cashBC: soft(require('./bookcash').getBookCash(pool)), boost: soft(require('./aidb').boost2530(pool)), dec: soft(require('./decisioni').refresh(pool)),
    scalRows: soft(pool.query(`SELECT event_id, played_odd, book FROM scalata_picks WHERE result IS NULL OR result NOT IN ('won', 'lost', 'skip', 'void')`)),
    scalOpen: soft(require('./scalata').openStake(pool)),   // 26/12: la 👑 nel tetto del giorno
    svShown: soft(require('./calib').loadState(pool, 'svago_shown')), sicShown: soft(require('./calib').loadState(pool, 'sic_shown')),
    // 18/12 (Christian: "più veloce nei salvataggi"): anche pacchetto e risultati scritti a mano partono subito (prima ~0,7 s in fila dopo le schede)
    pk: require('./pacchetto').forItalia(pool, { nowMs: Date.now() }).then(v => ({ v }), e => ({ e })),
    man: soft(Promise.all([require('./goals').manualIds(pool), require('./goals').recentCorrections(pool)])),
    dcRows: soft(require('./doppia').readRows(pool)),   // 22/12: anche la doppia chance parte subito
    ten: soft(require('./tenuta').get(pool))   // ⚡ 19/12: tenuta delle quote per sito (ordine delle ⭐ e riserva su 888sport)
  } : {};
  if (isI) pre.plan = soft(pre.rem.then(remS => (remS !== null && remS !== undefined ? planOf(pool, c, remS) : null)));
  for (const k of Object.keys(pre)) pre[k] = tm(k, pre[k]);   // 17/12: tempi di ogni lettura in out.timing.parti
  if (isI) await pre.dec;   // ⚡ 17/12: le regole applicate (es. Sicure da 1,50) devono esserci prima di scegliere le schede
  const rows = primaryRows(all);   // le misure restano sulla prima uscita; la F2 guarda anche le riletture
  const last = lastRes.rows[0] || null;
  const byBook = [...new Set(rows.map(r => r.book))].map(b => ({ book: BOOK_NAMES[b] || b, ...stats(rows.filter(r => r.book === b)) })).sort((a, b) => b.signals - a.signals);
  const fin = strategy === 'I' ? mk('f', () => markFinal(rows)) : new Map();
  const finRows = rows.filter(r => fin.get(r.id) && fin.get(r.id).final);
  const fin2 = strategy === 'I' ? mk('f2', () => markFinal2(all)) : new Map();
  const fin2Rows = all.filter(r => fin2.get(r.id) && fin2.get(r.id).final);
  const fin4 = strategy === 'I' ? mk('f4', () => markFinal4(all)) : new Map();
  const fin4Rows = all.filter(r => fin4.get(r.id) && fin4.get(r.id).final);
  const retro4 = strategy === 'I' ? mk('r4', () => markFinal4(all, { ignoreSince: true })) : new Map();
  const retro4Rows = all.filter(r => retro4.get(r.id) && retro4.get(r.id).final);
  const fin5 = strategy === 'I' ? mk('f5', () => markFinal5(all)) : new Map();
  const fin5Rows = all.filter(r => fin5.get(r.id) && fin5.get(r.id).final);
  const retro5 = strategy === 'I' ? mk('r5', () => markFinal5(all, { ignoreSince: true })) : new Map();
  const retro5Rows = all.filter(r => retro5.get(r.id) && retro5.get(r.id).final);
  const fin6 = strategy === 'I' ? mk('f6', () => markFinal6(all)) : new Map();
  const drawMap = strategy === 'I' ? mk('draw', () => markDraw(all)) : new Map();
  const earlyMap = strategy === 'I' ? mk('early', () => markLiquidEarly(all)) : new Map();
  const liqMap = strategy === 'I' ? mk('liq', () => markLiquid(all)) : new Map(), liqRows = all.filter(r => (liqMap.get(r.id) || {}).final);
  const liqRetro = strategy === 'I' ? (() => { const m = mk('liqR', () => markLiquid(all, { ignoreSince: true })); return all.filter(r => (m.get(r.id) || {}).final); })() : [];
  const fin6Rows = all.filter(r => fin6.get(r.id) && fin6.get(r.id).final);
  const retro6 = strategy === 'I' ? mk('r6', () => markFinal6(all, { ignoreSince: true })) : new Map();
  const retro6Rows = all.filter(r => retro6.get(r.id) && retro6.get(r.id).final);
  const paper = (mark, nm) => { const f = strategy === 'I' ? mk(nm, () => mark(all)) : new Map(), rt = strategy === 'I' ? mk(nm + 'R', () => mark(all, { ignoreSince: true })) : new Map();
    return { map: f, rows: all.filter(r => f.get(r.id) && f.get(r.id).final), retro: all.filter(r => rt.get(r.id) && rt.get(r.id).final) }; };
  const p8 = paper(markFinal8, 'p8'), p9 = paper(markFinal9, 'p9');
  await breath();
  // la rilettura eredita l'etichetta F e F3 della prima uscita (stessa partita, stesso esito)
  const firstOf = new Map(rows.map(r => [sigKey(r), r.id]));
  const fin3 = strategy === 'I' ? mk('f3', () => markFinal3(rows)) : new Map();
  const fin3Rows = rows.filter(r => fin3.get(r.id) && fin3.get(r.id).final);
  const nwRows = rows.filter(r => r.netwin_clv_pct !== null).map(r => ({ clv_pct: r.netwin_clv_pct }));
  const played = isI ? ((await pre.played) || new Map()) : new Map();
  // una giocata vale per la partita e l'esito, anche se la scheda mostrata e' la rilettura
  const playedByKey = new Map(all.filter(r => played.get(Number(r.id))).map(r => [sigKey(r), played.get(Number(r.id))]));
  const skipped = isI ? ((await pre.skipped) || new Map()) : new Map();
  const skippedByKey = new Map(all.filter(r => skipped.get(Number(r.id))).map(r => [sigKey(r), skipped.get(Number(r.id))]));
  const alertsAt = isI ? ((await pre.alerts) || new Map()) : new Map();   // 6/12: 🔔 ora della notifica e di quando l'ha aperta
  const SEL_IDX = { home: 0, draw: 1, away: 2 };
  // 1° novembre 2026: quote di TUTTI i siti dove Christian ha il conto (MY_BOOKS). Le quote dei siti fuori dalla I (es. Fastbet)
  // arrivano dalla riga T della stessa partita e della stessa lettura (stessa richiesta al feed, nessun costo in piu').
  const parseQ = q => { try { return typeof q === 'string' ? JSON.parse(q) : q; } catch (e) { return null; } };
  const tQuotes = new Map();
  if (strategy === 'I') {
    try {
      const tr = ((await pre.tq) || { rows: [] }).rows;
      for (const t of tr) { const q = parseQ(t.quotes); if (q) { tQuotes.set(`${t.event_id}|${t.phase || ''}`, q); tQuotes.set(t.event_id, q); } }
    } catch (e) { /* facoltativo */ }
  }
  const quotesOf = r => ({ ...(tQuotes.get(`${r.event_id}|${r.phase || ''}`) || tQuotes.get(r.event_id) || {}), ...(parseQ(r.quotes) || {}) });
  const altOdds = r => { const q = quotesOf(r), out = {};
    for (const k of c.myBooks) { const v = q[k] && Number(q[k][SEL_IDX[r.selection]]); if (v > 1) out[BOOK_NAMES[k] || k] = v; }
    return Object.keys(out).length ? out : null; };
  const checks = isI ? ((await pre.checks) || []) : [];
  // 👥 consenso dei siti italiani (1° novembre 2026): sulle 296 I con chiusura, 4+ siti sopra il giusto = CLV +6,6%;
  // quota oltre l'8% sopra la mediana degli altri siti ("isolata") = vinte sotto le attese. Si mostra e si misura, non filtra.
  const V2 = V !== undefined && isI && (await pre.tq) && (await pre.tq).ver !== undefined ? `${V}|${(await pre.tq).ver}` : undefined;
  const consOf = r => consensusOf(Number(r.odd), Number(r.fair_prob), r.selection, quotesOf(r));
  await breath();
  const f2c = strategy === 'I' ? memoVer('f2c', V2, () => all.filter(r => fin4.get(r.id) && fin4.get(r.id).final && Number(r.odd) <= 3.5).map(r => ({ r, k: consOf(r) })).filter(x => x.k)) : [];
  const since = T(CONSENSUS.since), consGroup = test => { const l = f2c.filter(x => test(x.k)); const now = l.filter(x => T(x.r.created_at) >= since).map(x => x.r), all2 = l.map(x => x.r);
    return { ...oddsStats(now), results: R.resultStats(now), retro: { ...oddsStats(all2), results: R.resultStats(all2) } }; };
  // ultima lettura di Pinnacle di ogni partita (goal_watch si aggiorna a ogni giro, anche quando il vantaggio e' sparito e non nasce una riga nuova)
  const pinNow = new Map();
  if (isI) { try { for (const g of ((await pre.pin) || { rows: [] }).rows) pinNow.set(g.event_id, g); } catch (e) { /* tabella facoltativa */ } }
  // ⚡ Quicksilver: storia di Pinnacle delle partite in lista
  // 13/12: histI serve anche per "📉 Pinnacle in calo" sulle schede (stessa misura di Quicksilver, senza filtri)
  let qsMap = new Map(), histI = null; if (strategy === 'I') { const ids = [...new Set(REC.map(r => r.event_id))]; if (ids.length) { histI = (await pre.hist) || await pinHistory(pool, ids); qsMap = markQuick(all.filter(r => ids.includes(r.event_id)), histI); } }
  TM.letture = Date.now() - T0;
  const quickKeys = new Set(all.filter(r => qsMap.get(r.id)).map(sigKey));
  const latestPin = r => { const g = pinNow.get(r.event_id); return g && T(g.updated_at) > T(r.created_at) + 60000 ? { ...g, id: 'gw:' + r.event_id, selection: r.selection } : r; };
  // 16/11/2026: la pagina dei segnali non aspetta mai i calcoli pesanti (prima: fino a 40 secondi dopo un riavvio)
  let calAi = null, wAi = null; try { calAi = await require('./calib').getCalRaw(pool, { wait: false }); } catch (e) { /* storico non ancora scaricato */ }
  try { const ga = require('./guess').peekGuess(pool).ai; wAi = { weights: ga.weights, byContext: ga.byContext, own: ga.own }; } catch (e) { /* senza risultati: pesi uguali */ }
  let eloAi = null; try { const E = require('./elo').peekElo(pool); eloAi = E ? E.of : null; } catch (e) { /* senza storico */ }
  const firstRowOf = new Map(); for (const r of [...all].sort((x, y) => T(x.created_at) - T(y.created_at))) if (!firstRowOf.has(sigKey(r))) firstRowOf.set(sigKey(r), r);
  await breath();
  const out = {
    ...base, checks, total: stats(rows), netwin: stats(nwRows), byBook, results: R.resultStats(rows), resultsStatus,
    final: strategy === 'I' ? { ...oddsStats(finRows), rules: FINAL, stake: STAKE, expectedEur: expectedEur(finRows), results: R.resultStats(finRows),
      six: { ...oddsStats(finRows.filter(isSix)), minProb: SIX_MIN_PROB, results: R.resultStats(finRows.filter(isSix)) } } : null,
    final2: strategy === 'I' ? { ...oddsStats(fin2Rows), rules: FINAL2, stake: STAKE, expectedEur: expectedEur(fin2Rows), results: R.resultStats(fin2Rows) } : null,
    final3: strategy === 'I' ? { ...oddsStats(fin3Rows), rules: FINAL3, stake: STAKE, expectedEur: expectedEur(fin3Rows), results: R.resultStats(fin3Rows) } : null,
    final4: strategy === 'I' ? { ...oddsStats(fin4Rows), rules: FINAL4, stake: STAKE, expectedEur: expectedEur(fin4Rows), results: R.resultStats(fin4Rows),
      retro: { ...stats(retro4Rows), from: retro4Rows.length ? retro4Rows.reduce((m, r) => (r.created_at < m ? r.created_at : m), retro4Rows[0].created_at) : null } } : null,
    final5: strategy === 'I' ? { ...oddsStats(fin5Rows), rules: FINAL5, stake: STAKE, expectedEur: expectedEur(fin5Rows), results: R.resultStats(fin5Rows),
      retro: { ...oddsStats(retro5Rows), results: R.resultStats(retro5Rows) } } : null,
    final6: strategy === 'I' ? { ...oddsStats(fin6Rows), rules: FINAL6, stake: STAKE, expectedEur: expectedEur(fin6Rows), results: R.resultStats(fin6Rows),
      retro: { ...oddsStats(retro6Rows), results: R.resultStats(retro6Rows) } } : null,
    final8: strategy === 'I' ? { ...oddsStats(p8.rows), rules: FINAL8, stake: STAKE, expectedEur: expectedEur(p8.rows), results: R.resultStats(p8.rows),
      retro: { ...oddsStats(p8.retro), results: R.resultStats(p8.retro) } } : null,
    final9: strategy === 'I' ? { ...oddsStats(p9.rows), rules: FINAL9, stake: STAKE, expectedEur: expectedEur(p9.rows), results: R.resultStats(p9.rows),
      retro: { ...oddsStats(p9.retro), results: R.resultStats(p9.retro) } } : null,
    consensus: strategy === 'I' ? { rules: CONSENSUS, agree: consGroup(k => k.above >= CONSENSUS.agreeMin), isolated: consGroup(k => k.ratio > CONSENSUS.isolatedRatio),
      rest: consGroup(k => k.above < CONSENSUS.agreeMin && !(k.ratio > CONSENSUS.isolatedRatio)) } : null,
    bySelection: ['home', 'draw', 'away'].map(s => ({ name: SEL_NAME[s], ...stats(rows.filter(r => r.selection === s)) })),
    byOdds: [
      { name: 'Sotto 1,60 (7 o più vinte su 10)', ...oddsStats(rows.filter(r => Number(r.odd) < BAND.min)) },
      { name: '1,60–2,60 (4–6 vinte su 10)', recommended: true, ...oddsStats(rows.filter(r => inBand(r.odd))) },
      { name: 'Sopra 2,60 (meno di 4 su 10)', ...oddsStats(rows.filter(r => Number(r.odd) > BAND.max)) }
    ],
    requestsThisMonth: used, quotaRemaining: last && last.quota_remaining !== null ? Number(last.quota_remaining) : null, lastRequest: last,
    recent: REC.map(r => ({
      market: marketOf(firstRowOf.get(sigKey(r)), latestPin(r)), quick: quickKeys.has(sigKey(r)), pinRise: pinRiseOf(firstRowOf.get(sigKey(r)), histI),
      id: r.id, event_id: r.event_id, created_at: r.created_at, commence_time: r.commence_time, league: r.league, home: r.home, away: r.away,
      selection: r.selection, pick: SEL_NAME[r.selection], book: BOOK_NAMES[r.book] || r.book, odd: Number(r.odd), edge_pct: Number(r.edge_pct),
      netwin_odd: r.netwin_odd !== null ? Number(r.netwin_odd) : null, clv_pct: r.clv_pct !== null ? Number(r.clv_pct) : null,
      min_odd: r.fair_prob ? minOdd(Number(r.fair_prob), c.minEdge) : null, in_band: inBand(r.odd),
      win_prob: r.fair_prob ? Number(r.fair_prob) : null,
      final: !!(fin.get(firstOf.get(sigKey(r))) || {}).final, again: phaseOf(r) === 'near' && firstOf.get(sigKey(r)) !== r.id,
      final2: fin2.get(r.id) ? fin2.get(r.id).final : false,
      final3: !!(fin3.get(firstOf.get(sigKey(r))) || {}).final,
      final4: !!(fin4.get(r.id) || {}).final,
      liquid: !!(liqMap.get(r.id) || {}).final,
      drawStar: !!(drawMap.get(r.id) || {}).final,
      liquidEarly: !!(earlyMap.get(r.id) || {}).final,
      oceani: isOceani(r),
      prova: isProva(r),
      coppe: isCoppe(r),
      svago: isSvago(r),
      sicura: isSicura(r),   // 🎯 13/12
      sbo_edge: (() => { const v = require('./aidb').sboEdge(r.odd, r.selection, r.sbo_h, r.sbo_d, r.sbo_a); return v === null ? null : Math.round(v * 10) / 10; })(),   // 🅢 17/12: per la decisione «SBOBet contro»
      guess: (() => { const GS = require('./guess'), f = firstRowOf.get(sigKey(r)) || r, g = GS.guessOf(f.pin_h, f.pin_d, f.pin_a), a = GS.aiGuess(f, latestPin(r), calAi, require('./calib').adjust, wAi, eloAi ? eloAi(r.home, r.away) : null);
        return g ? { pick: g.pick, prob: g.prob, ai: a ? { pick: a.pick, prob: a.prob, movedPts: a.movedPts } : null } : null; })(),
      judges: judgesOf(r, firstRowOf.get(sigKey(r)) || r),   // ⚖️ 19/12: Pinnacle · SBOBet · IA Bet
      paper: PAPER.groups.filter(g => isPaperGroup(r, g)).map(g => g.key),
      top: isTop(r),
      draw_prob: (() => { const o = { home: Number(r.pin_h), draw: Number(r.pin_d), away: Number(r.pin_a) }; return o.home > 1 && o.draw > 1 && o.away > 1 ? noVigPower(o).draw : null; })(),
      final5: !!(fin5.get(r.id) || {}).final,
      final6: !!(fin6.get(r.id) || {}).final,
      final8: !!(p8.map.get(r.id) || {}).final, final9: !!(p9.map.get(r.id) || {}).final,
      pin_margin: pinMarginPct(r), thin: pinMarginPct(r) !== null && pinMarginPct(r) >= FINAL6.thinMarginPct, solid: solidity(r),
      six: !!(fin.get(firstOf.get(sigKey(r))) || {}).final && isSix(r),
      alt: strategy === 'I' ? altOdds(r) : null, consensus: strategy === 'I' ? consOf(r) : null, score: strategy === 'I' ? scoreOf(r, consOf(r)) : null, awayThin: isAwayThin(r), played: played.get(Number(r.id)) || playedByKey.get(sigKey(r)) || null,
      skipped: skipped.get(Number(r.id)) || skippedByKey.get(sigKey(r)) || null, alert: alertsAt.get(`${r.event_id}|${r.selection}`) || null,
      // dove giocarlo: il bookmaker consigliato (MY_BOOKS) con la quota piu' alta, solo se almeno la minima
      play: (() => { const a = strategy === 'I' ? altOdds(r) : null, m = r.fair_prob ? minOdd(Number(r.fair_prob), c.minEdge) : null;
        const best = Object.entries(a || {}).filter(([, v]) => m && v >= m).sort((x, y) => y[1] - x[1])[0];
        return best ? { book: best[0], odd: best[1] } : null; })(),
      result: r.result || null, result_score: r.result_score || null
    }))
  };
  if (strategy === 'I') {
    TM.schede = Date.now() - T0;   // 22/11: tempi piu' fini per trovare il punto lento
    const playedSum = await pre.playedSum;  TM.b_playedSum = Date.now() - T0;
    // 16/11/2026: le giocate fatte dalla lista Svago (dal suo avvio) si riconoscono dal segnale e hanno un budget a parte
    try {
      const its = (playedSum && playedSum.items) || [], ids = its.map(x => Number(x.signalId)).filter(Boolean);
      // 17/12: dalla copia in memoria dei segnali (gia' letta per la pagina) invece di un altro viaggio verso il database
      const want = new Set(ids), sg = ids.length ? new Map((await require('./sigstore').all(pool, r => want.has(Number(r.id)))).map(r => [Number(r.id), r])) : new Map();  TM.b_sg = Date.now() - T0;
      for (const x of its) { const r = sg.get(Number(x.signalId)); x.svago = !!(r && T(x.at) >= T(SVAGO.since) && isSvago({ ...r, play: { odd: Number(x.odd) } }));
        // 🎯 13/12: una Sicura giocata (da quando c'e' il gruppo): la regola sulla quota giocata (il vantaggio puo' essere sceso un po', fino all'1%)
        x.sicura = !!(r && T(x.at) >= T(SIC.since) && isSicura({ ...r, fair_prob: Number(r.fair_prob) * 1.02, play: { odd: Number(x.odd) } }));
        if (x.sicura) x.svago = false; }
    } catch (e) { /* senza classificazione: tutto come prima */ }
    // 29/12 (Christian): nei freni conta anche la 👑, con tutte le altre giocate (realBudget, dai numeri di bookcash.periodsOf); prima restava fuori
    let budget = budgetOf(playedSum, budgetCfg(env));
    budget = addScalata(budget, await pre.scalOpen);
    // 26/11/2026 (Christian): il budget in alto sono i soldi veri, come il termometro (versati -> sui siti), non 100 € + le giocate di prova
    let cashBC = null;
    try { cashBC = await pre.cashBC; if (cashBC) budget = realBudget(budget, cashBC, env); } catch (e) { /* senza saldi: come prima */ }   // 17/12: letta in anticipo  TM.b_cassa = Date.now() - T0;
    // 29/11 (Christian): fino al 14/12 prima Snai (bonus da consumare), poi a parità di quota il sito con più soldi
    if (isI) { const cash = {}; for (const b of (cashBC && cashBC.books) || []) if (b.saldo != null) cash[b.name] = Number(b.saldo);
      for (const r of out.recent) { if (r.played || !r.alt || !r.min_odd) continue; const p = choosePlay(r.alt, Number(r.min_odd), { cash }); if (p) { r.play = { book: p.book, odd: p.odd }; if (p.bonus) r.snaiBonus = true; } } }
    const sc = svagoCfg(env), sb = svagoBudget((playedSum && playedSum.items) || [], sc);
    out.svagoBudget = sb;
    const sfc = sicCfg(env), sfb = sicBudget((playedSum && playedSum.items) || [], sfc);
    out.sicBudget = sfb;
    // 📦 17/12: pacchetto dei feriali (2 Svago + 2 doppie chance + 1 doppietta): le doppie e la doppietta non ripetono le sue partite
    // ✏️ 18/12: le partite con il risultato scritto a mano (in attesa del controllo) e quelle corrette dal risultato ufficiale
    { const mc = (await pre.man) || [[], []]; out.manuali = mc[0] || []; out.correzioni = mc[1] || []; }
    out.tenuta = (await pre.ten) || null;
    { const pk = await pre.pk; out.pacchetto = budget.stopped ? null : pk.e ? null : pk.v; if (pk.e) out.errorePacchetto = pk.e.message; }
    const pkOn = !!(out.pacchetto && out.pacchetto.weekday && !out.pacchetto.stopped), pkEv = new Set(((out.pacchetto && out.pacchetto.today) || []).map(x => x.event_id));
    // 22/11: una partita gia' scelta dalla scalata (non ancora finita) non va anche nelle ⭐: ogni partita in un solo metodo
    let scalEv = new Set(), scalOdd = new Map(); try { const sr = ((await pre.scalRows) || { rows: [] }).rows; scalEv = new Set(sr.map(r => r.event_id)); for (const x of sr) if (Number(x.played_odd) > 1) scalOdd.set(x.event_id, { odd: Number(x.played_odd), book: x.book }); } catch (e) { /* facoltativo */ }  TM.b_scal = Date.now() - T0;
    for (const r of out.recent) if (scalEv.has(r.event_id)) { r.inScalata = true; if (scalOdd.has(r.event_id)) r.scalPlayed = scalOdd.get(r.event_id); }
    // 20/12 (Christian: «in doppia chance mi hai proposto una partita che avevo già giocato, perse entrambe»): mai sulle partite gia' giocate
    // o tra le ⭐, 🎯 e 🎈 possibili di oggi (Scanzorosciate: ⭐ 2 e doppia chance X2 = lo stesso rischio due volte)
    const nowX = Date.now(), takenEv = new Set((out.recent || []).filter(r => r.played || (T(r.commence_time) > nowX && (isCanon(r) || isSicura(r) || isSvago(r)))).map(r => r.event_id));
    try { out.doppie = budget.stopped ? null : await require('./doppia').forItalia(pool, { pre: pre.dcRows, svagoStopped: sb.stopped || !sc.on, svagoPnlMonth: sb.pnlMonth, perDay: pkOn ? 2 : undefined, exclude: new Set([...pkEv, ...takenEv, ...scalEv]) }); } catch (e) { out.doppie = null; out.erroreDoppie = e.message; }   // 🛡️ 7/12  TM.b_doppie = Date.now() - T0;
    try { const pl = await pre.plan; out.scanHours = pl && pl.hours ? pl.hours : c.scanHours; } catch (e) { out.scanHours = c.scanHours; }  TM.b_plan = Date.now() - T0;
    out.budget = budget;
    const bc = budgetCfg(env);
    out.bestOnlySafe = bc.onlySafe; out.bestRule = bc.rule; out.myBooks = c.myBooks.map(k => BOOK_NAMES[k] || k);
    const team = ((await pre.team) || {}).on || null;
    if (team) bc.noAwayThin = bc.noAwayThin && team.muro !== false;
    out.team = team;
    // 27/11 (Christian): CANONE = favorita di Pinnacle, non pareggio, quota fino a 3 (archivio: +22% su 118, stabile nei due periodi).
    // Pareggi e non favorite fuori dai soldi (-12% su 100): restano nei segnali e nell'archivio, misurati sulla carta.
    out.best = pickBest(out.recent.filter(r => (!scalEv.has(r.event_id) || r.played) && isCanon(r)), { playedToday: budget.playedToday, maxPerDay: budget.maxPerDay, stopped: budget.stopped, rule: bc.rule, maxOdd: bc.maxOdd, noAwayThin: bc.noAwayThin, team });
    out.bestMaxOdd = bc.maxOdd; out.bestNoAwayThin = bc.noAwayThin;
    // 1° novembre 2026: su ogni scheda un verdetto chiaro, GIOCALA o NON GIOCARE con il motivo (solo partite non ancora iniziate)
    // 🅱️ PIANO B (27/11, allargato il 29/11 sera): sempre attivo, al massimo 4 al giorno, sempre 1 €:
    // favorita non pareggio, vantaggio 3-5%, quota 1,60-3 (archivio: -5% su 127, valore alla chiusura +2,2%).
    // 6/12 (Christian, "si"): 🅱️ FERMATO. Banca dati: vantaggio 3-5% = +0,2% su 161 partite (75 vinte, 77,6 attese): non rende e
    // toglie tempo alle ⭐. Resta SULLA CARTA: si calcola come prima e si registra nella banca dati IA (plan_b), ma niente schede ne' notifiche.
    const planBPaper = pickPlanB(out.recent.filter(r => !scalEv.has(r.event_id)), { best: out.best });
    for (const r of out.recent) if (planBPaper.includes(r.id)) r.planBPaper = true;
    out.planB = CANON.planB.stopped ? [] : planBPaper;
    for (const r of out.recent) if (out.planB.includes(r.id)) r.planB = true;
    out.best = [...out.best, ...out.planB];
    const bestSet = new Set(out.best), nowV = Date.now();
    // 💪 7/12: ⭐ a quota 2,50–3 +25% quando la fascia e' confermata a 100 partite (lo applica la pagina sulla puntata Kelly)
    try { out.boost2530 = (await pre.boost) || null; } catch (e) { out.boost2530 = null; }
    try { out.decisioni = { ...((await pre.dec) || {}) }; } catch (e) { out.decisioni = {}; }   // ⚡ 17/12: le regole applicate da Christian  TM.b_dec = Date.now() - T0;
    // 🎰 7/12: il colpaccio (dal 13/12 Doppietta) si sceglie piu' sotto, dopo le 🎯 Sicure
    for (const r of out.recent) r.verdict = verdictOf(r, { best: bestSet, budget, bc, nowMs: nowV, toHour: c.toHour });
    for (const r of out.recent) if (r.inScalata && !r.played) r.verdict = { play: 'scalata', text: r.scalPlayed ? `già giocata a ${String(r.scalPlayed.odd.toFixed(2)).replace('.', ',')}` : 'segnala la quota dalla pagina Oggi, nella scheda della scalata' };   // 29/11 (Christian): non "NON GIOCARE" in rosso
    // 🎈 Svago: le prossime partite (al massimo 5 in lista), solo se giocabili sui tuoi siti e non gia' nelle ⭐
    // 23/12: se l'hai gia' giocata dal pacchetto, la stessa partita con lo stesso esito non si ripropone come 🎈
    const pkDone = new Set([...((out.pacchetto || {}).today || []), ...((out.pacchetto || {}).mine || [])].filter(x => x.played_stake > 0).map(x => `${x.event_id}|${x.selection}`));
    // 25/12 (Kouba: 1 € dal pacchetto a 2,10 e poi 5 € come ⭐ a 2,50): la scheda sa quanto hai gia' messo su questa partita
    { const M = require('./samematch'), pkP = [...((out.pacchetto || {}).today || []), ...((out.pacchetto || {}).mine || [])].filter(x => x.played_stake > 0);
      for (const r of out.recent) { const x = r.played ? null : pkP.find(p => p.event_id === r.event_id && p.selection === r.selection && M.near(p.commence_time, r.commence_time)); if (x) r.pkStake = Number(x.played_stake); } }
    const svagoOk = r => r.svago && !r.sicura && !r.inScalata && !pkDone.has(`${r.event_id}|${r.selection}`) && !bestSet.has(r.id) && r.play && !r.played && !r.skipped && T(r.commence_time) > nowV && !(r.market && r.market.dir === 'contro') && !budget.stopped;
    // 22/11/2026 (Christian: "lo Svago sembra instabile"): una partita entrata nella lista ci RESTA finche' non la giochi, la scarti o
    // inizia. Prima spariva e ricompariva quando la quota si muoveva (fuori dallo Svago se il sito pagava un po' meno o il favorito cambiava).
    // Se non va piu' bene resta con l'avviso "non giocarla". Le partite gia' mostrate si salvano (calib_state 'svago_shown').
    let shown = new Map(); try { shown = new Map(((await pre.svShown) || []).map(x => [Number(x.id), x.t])); } catch (e) { /* facoltativo */ }
    const alive = r => !r.played && !r.skipped && !r.inScalata &&   // 26/12: scelta dalla 👑 = una scheda sola
      T(r.commence_time) > nowV && !bestSet.has(r.id);
    const sticky = sb.stopped ? [] : out.recent.filter(r => shown.has(Number(r.id)) && alive(r) && !pkDone.has(`${r.event_id}|${r.selection}`));
    for (const r of sticky) if (!svagoOk(r)) r.svagoWarn = !r.play ? 'la quota è scesa sotto la minima sui tuoi siti' : !r.svago ? 'non è più il risultato più probabile o la quota è cambiata' : (r.market && r.market.dir === 'contro') ? 'il mercato si è girato contro' : 'non va più bene';
    const freshS = sb.stopped ? [] : out.recent.filter(r => svagoOk(r) && !shown.has(Number(r.id))).sort((a, b) => T(a.commence_time) - T(b.commence_time));
    const listS = [...sticky.sort((a, b) => T(a.commence_time) - T(b.commence_time)), ...freshS.slice(0, Math.max(0, 5 - sticky.length))].sort((a, b) => T(a.commence_time) - T(b.commence_time));
    out.svagoList = listS.map(r => r.id);
    try {
      const keep = new Map([...shown].filter(([, t]) => t > nowV - 6 * 3600000)); let changed = keep.size !== shown.size;
      for (const r of listS) if (!keep.has(Number(r.id))) { keep.set(Number(r.id), T(r.commence_time)); changed = true; }
      if (changed) await require('./calib').saveState(pool, 'svago_shown', [...keep].map(([id, t]) => ({ id, t })));
    } catch (e) { /* facoltativo */ }
    const svSet = new Set(out.svagoList);
    // 🎯 13/12: le Sicure, come lo Svago (una volta in lista ci restano finche' non le giochi, le scarti o iniziano)
    const sicOk = r => r.sicura && !bestSet.has(r.id) && !svSet.has(r.id) && !r.inScalata && r.play && !r.played && !r.skipped && T(r.commence_time) > nowV && !(r.market && r.market.dir === 'contro') && !budget.stopped;
    let shownF = new Map(); try { shownF = new Map(((await pre.sicShown) || []).map(x => [Number(x.id), x.t])); } catch (e) { /* facoltativo */ }
    const stickyF = sfb.stopped ? [] : out.recent.filter(r => shownF.has(Number(r.id)) && alive(r) && !svSet.has(r.id));
    for (const r of stickyF) if (!sicOk(r)) r.sicWarn = !r.play ? 'la quota è scesa sotto la minima sui tuoi siti' : (r.market && r.market.dir === 'contro') ? 'il mercato si è girato contro' : 'la quota non ha più abbastanza valore';
    const freshF = sfb.stopped ? [] : out.recent.filter(r => sicOk(r) && !shownF.has(Number(r.id))).sort((a, b) => T(a.commence_time) - T(b.commence_time));
    const listF = [...stickyF, ...freshF.slice(0, Math.max(0, sfb.left - stickyF.length))].sort((a, b) => T(a.commence_time) - T(b.commence_time));
    out.sicList = listF.map(r => r.id);
    out.pacchetto = require('./pacchetto').mergeSignals(out.pacchetto, out.recent, [...out.best, ...out.svagoList, ...out.sicList], scalEv);   // 23/12: una partita, una scheda
    try {
      const keep = new Map([...shownF].filter(([, t]) => t > nowV - 6 * 3600000)); let changed = keep.size !== shownF.size;
      for (const r of listF) if (!keep.has(Number(r.id))) { keep.set(Number(r.id), T(r.commence_time)); changed = true; }
      if (changed) await require('./calib').saveState(pool, 'sic_shown', [...keep].map(([id, t]) => ({ id, t })));  TM.b_sicShown = Date.now() - T0;
    } catch (e) { /* facoltativo */ }
    for (const r of listF) r.sicPick = true;
    for (const r of listF) r.verdict = r.sicWarn ? { play: 'no', text: `⚠️ Sicura: non giocarla, ${r.sicWarn}.` }
      : { play: 'sicura', text: `🎯 Sicura: favorita a quota bassa con valore. Nell'archivio queste vincono 7 volte su 10 e rendono. ${r.play.book} a ${String(Number(r.play.odd).toFixed(2)).replace('.', ',')} o più.` };
    // 🎰 13/12: la Doppietta usa anche le 🎯 Sicure, quindi si sceglie dopo di loro
    // 🎰 20/12 (Christian: «la doppietta lasciala nel weekend con la regola del 50 su 100»): solo sabato e domenica, da 50 su 100
    const DOPPIETTA_OFF = !require('./colpaccio').isWeekend(Date.now());
    try { out.colpaccio = budget.stopped || DOPPIETTA_OFF ? null : await require('./colpaccio').forItalia(pool, out, { nowMs: nowV, weekdayPool: false, exclude: new Set([...pkEv, ...scalEv, ...(((out.doppie && out.doppie.list) || []).map(x => x.event_id)), ...(((out.doppie && out.doppie.mine) || []).map(x => x.event_id)), ...(out.recent || []).filter(r => r.played).map(r => r.event_id)]) }); } catch (e) { out.colpaccio = null; out.erroreColpaccio = e.message; }  TM.b_colpaccio = Date.now() - T0;
    for (const r of out.recent) if (svSet.has(r.id) && r.svagoWarn) r.verdict = { play: 'no', text: `⚠️ Svago: non giocarla, ${r.svagoWarn}.` };
    for (const r of out.recent) if (svSet.has(r.id) && !r.svagoWarn) r.verdict = { play: 'svago', text: `🎈 Svago: è il risultato più probabile, con un vantaggio piccolo e ancora da confermare. Solo 1 €, ${r.play.book} a ${Number(r.play.odd).toFixed(2).replace('.', ',')}` };
    // vinte contro attese della lista da giocare (stesse regole: selezione, niente coppe, quota fino al massimo)
    TM.budget = Date.now() - T0;
    const ruleRows0 = bc.rule === 'consigliate' ? fin6Rows : bc.rule === 'sicure' ? fin5Rows : fin4Rows;
    let ruleRows = [...ruleRows0, ...liqRows.filter(r => !ruleRows0.includes(r))];   // con le 💧 liquide dal 2 novembre
    // dal 5 novembre: se in campo ci sono 🌊 Gli Oceani, il controllo della lista guarda le loro partite (da quando c'e' la regola)
    if (team && team.oceani) { const mo = markOceani(all), t0 = T(OCEANI.since); ruleRows = all.filter(r => (mo.get(r.id) || {}).final && T(r.created_at) >= t0); }
    if (team && team.oceani) out.ruleStats = { ...oddsStats(ruleRows), since: OCEANI.since };
    // 📈 Justice League per movimento del mercato (prima lettura -> chiusura di Pinnacle): quanto valgono quelle che la regola fa saltare
    await breath();
    out.marketStats = mk('marketStats', () => { const mo = markOceani(all), part = l => { const res = R.resultStats(l), d = l.filter(r => r.result === 'won' || r.result === 'lost'); return { ...oddsStats(l), results: { ...res, expected: d.reduce((a, r) => a + Number(r.fair_prob || 0), 0) } }; };
      const jl = all.filter(r => (mo.get(r.id) || {}).final), mvOf = r => { if (!r.close_pin_h) return null; const p1 = selProb(r), p2 = selProb({ pin_h: r.close_pin_h, pin_d: r.close_pin_d, pin_a: r.close_pin_a }, r.selection); return p1 === null || p2 === null ? null : 100 * (p2 - p1); };
      const withMv = jl.map(r => ({ r, mv: mvOf(r) })).filter(x => x.mv !== null);
      return { rules: MARKET, against: part(withMv.filter(x => x.mv <= -MARKET.againstPts).map(x => x.r)), other: part(withMv.filter(x => x.mv > -MARKET.againstPts).map(x => x.r)) }; });
    // 🧪 sulla carta (14 novembre): i gruppi fuori dalle ⭐, misurati a parte (da oggi e all'indietro)
    // 14 novembre: qui si leggono TUTTI i segnali, non solo gli ultimi 600 (solo le colonne che servono, senza le quote complete)
    out.paperGroups = mk('paperGroups', () => { const t0 = T(PAPER.since), part = l => { const res = R.resultStats(l), d = l.filter(r => r.result === 'won' || r.result === 'lost'); return { ...oddsStats(l), results: { ...res, expected: d.reduce((a, r) => a + Number(r.fair_prob || 0), 0) } }; };
      const every = all;   // 21/11: la lista legge gia' TUTTI i segnali (niente limite): una seconda lettura era doppia
      return PAPER.groups.map(g => { const m = markPaperGroup(every, g), l = every.filter(r => (m.get(r.id) || {}).final);
        return { key: g.key, name: g.name, rule: g.rule, since: PAPER.since, ...part(l.filter(r => T(r.created_at) >= t0)), retro: part(l) }; }); });
    await breath();
    // 💎 Top contro le altre Justice League: su tutte (regole applicate all'indietro, prima lettura) e da quando c'e' il segno
    out.topStats = mk('topStats', () => { const mo = markOceani(all), jl = all.filter(r => (mo.get(r.id) || {}).final), t0 = T(TOP.since);
      const part = l => { const res = R.resultStats(l), d = l.filter(r => r.result === 'won' || r.result === 'lost'); return { ...oddsStats(l), results: { ...res, expected: d.reduce((a, r) => a + Number(r.fair_prob || 0), 0) } }; };
      return { rules: TOP, top: part(jl.filter(isTop)), rest: part(jl.filter(r => !isTop(r))),
        sinceTop: part(jl.filter(r => isTop(r) && T(r.created_at) >= t0)), sinceRest: part(jl.filter(r => !isTop(r) && T(r.created_at) >= t0)) }; });
    // 🧮 il voto si misura: da quando c'e' (4 novembre, 8:00) per fasce, sui segnali I (ultima lettura)
    out.scoreBands = memoVer('scoreBands', V2, () => { const t0 = T('2026-11-04T07:00:00Z'), lr = latestRows(all).filter(r => T(r.created_at) >= t0).map(r => ({ r, v: (scoreOf(r, consOf(r)) || {}).vote })).filter(x => x.v !== undefined);
      const band = (lo, hi) => { const l = lr.filter(x => x.v >= lo && x.v < hi).map(x => x.r); return { lo, hi, ...oddsStats(l), results: R.resultStats(l) }; };
      return [band(65, 101), band(40, 65), band(0, 40)]; });
    await breath();
    out.liquidStar = { rules: LIQUID, ...oddsStats(liqRows.filter(r => Number(r.odd) <= bc.maxOdd)), results: R.resultStats(liqRows.filter(r => Number(r.odd) <= bc.maxOdd)),
      retro: { ...oddsStats(liqRetro.filter(r => Number(r.odd) <= bc.maxOdd)), results: R.resultStats(liqRetro.filter(r => Number(r.odd) <= bc.maxOdd)) } };
    out.bestCheck = winCheck(ruleRows.filter(r => !isCup(r.league) && Number(r.odd) <= bc.maxOdd && !(bc.noAwayThin && isAwayThin(r))));
    // 🏠 fattore campo sulla carta: le ✅ fino alla quota massima, con e senza le trasferte nei mercati sottili
    const hf = ruleRows.filter(r => !isCup(r.league) && Number(r.odd) <= bc.maxOdd), t0 = T(AWAY_THIN.since);
    const grp = l => { const now = l.filter(r => T(r.created_at) >= t0); return { ...oddsStats(now), results: R.resultStats(now), retro: { ...oddsStats(l), results: R.resultStats(l) } }; };
    out.homeField = { rules: AWAY_THIN, active: bc.noAwayThin, kept: grp(hf.filter(r => !isAwayThin(r))), awayThin: grp(hf.filter(isAwayThin)) };
    // 🤝 21/11/2026 (idea di Christian): giocata d'accordo con il pronostico (l'esito e' anche il favorito di Pinnacle, come l'IA
    // quasi sempre) contro le altre. Nel backup del 20/11: d'accordo valore +4,7% (346), le altre +2,9% (243). Solo misura.
    const ag = l => { const y = l.filter(agreesWithFav), n = l.filter(r => !agreesWithFav(r)); return { yes: { ...oddsStats(y), results: R.resultStats(y) }, no: { ...oddsStats(n), results: R.resultStats(n) } }; };
    out.agreeStats = { star: ag(liqRows.filter(r => !isCup(r.league) && Number(r.odd) <= bc.maxOdd)), all: ag(primaryRows(all)) };
  }
  // 🤝 25/11: le partite "tutti d'accordo" (giocata = Pinnacle = IA, quota da 1,60) si registrano sulla carta; non blocca la pagina
  // 🧠 25/11: il giudizio dell'IA che impara (sceglie le ⭐ che rendono di piu': prova a ritroso +6,8% contro +3,6% delle altre ⭐)
  if (strategy === 'I' && out.recent) { const LR = require('./learner'); for (const r of out.recent) { try { const q = LR.quickPick(r); if (q) r.learn = q; } catch (e) { /* facoltativo */ } } }
  if (strategy === 'I' && out.recent) require('./concordi').record(pool, out.recent).catch(e => console.warn('concordi:', e.message));
  // ⚠️ 19/12: partite gemelle (stessa ora, squadra dal nome simile): la scheda e l'avviso dicono di controllare l'avversario
  if (strategy === 'I' && out.recent) { const tg = Date.now(); await require('./gemelle').mark(pool, out); TM.gemelle = Date.now() - tg; }
  // 28/11: 🔔 avviso ntfy sul telefono per ogni ⭐/🅱️ nuova (solo se NTFY_TOPIC è impostato su Render)
  if (strategy === 'I' && out.best) require('./alerts').fromItalia(pool, out).catch(e => console.warn('avvisi:', e.message));
  // 28/11: 🧬 banca dati IA (una scheda per partita ed esito, prima del calcio d'inizio)
  if (strategy === 'I' && out.recent) require('./aidb').record(pool, out.recent, { best: out.best || [], cupOf: r => { try { return isCoppe(r); } catch (e) { return false; } } }).catch(e => console.warn('aidb:', e.message));
  TM.totale = Date.now() - T0; out.timing = TM;
  // ⚖️ 30/12: i giudici anche sulle schede di 📦 🛡️ 🎰 (⭐ 🎯 🎈 li hanno gia'), prima di giocarle
  try { out.pareri = await require('./pareri').pareri(pool, [...((out.pacchetto && out.pacchetto.today) || []), ...((out.doppie && out.doppie.list) || []), ...((out.colpaccio && out.colpaccio.today && out.colpaccio.today.legs) || [])]); } catch (e) { out.pareri = {}; }
  try { const ex = await require('./pareri').extra(pool); for (const r of out.recent || []) if (r.judges && ex.has(r.event_id)) r.judges.ex = ex.get(r.event_id); } catch (e) { /* facoltativo */ }
  return out;
}

module.exports = { judgesOf, reliable, recentRows, addScalata, sboStats, sboExam, lastDiagOf: () => lastDiag, timeGate, hm, startMinOf, isWeekendRome, needsRetry, retryDue, SIC, sicCfg, isSicura, sicBudget, scanTooSoon, kindOfArchive, archiveGroups, scalataItems, choosePlay, realBudget, isCanon, pickPlanB, CANON, isNoise, agreesWithFav, choosePlan, PLUS_MIN_LEFT, SVAGO, svagoCfg, isSvago, svagoBudget, budgetOf, closeTier, closeBatches, closingStats, closePlanToday, CLOSE_MAX_EVENTS, COPPE, isCoppe, lastRemaining, resetProbe, probeRem, readsSinceReset, captureClosing, STOPS, OCEANI, PROVA, isProva, markProva, PAPER, isPaperGroup, markPaperGroup, TOP, isTop, MARKET, marketOf, selProb, QUICK, quickRise, markQuick, pinHistory, isOceani, markOceani, markLiquidEarly, DRAW, markDraw, SCORE, scoreOf, LIQUID, markLiquid, verdictOf, AWAY_THIN, isAwayThin, planScans, planOf, CONSENSUS, consensusOf, trio, fetchOdds, FINAL8, FINAL9, markFinal8, markFinal9, winCheck, odssPace, closingQuotes, flagsOf, stampFlags, isCup, withCountry, getArchive, SIX_MIN_PROB, isSix, NEAR_HOURS, phaseOf, primaryRows, latestRows, expectedEur, FINAL, markFinal, FINAL2, markFinal2, FINAL3, markFinal3, FINAL4, markFinal4, FINAL5, markFinal5, DEFAULT_T_BOOKS, BOOK_FAMILY, FINAL6, markFinal6, pinMarginPct, thinFav, solidity, pickBest, budgetOf, budgetCfg, cfgFor, STRATEGIES, DEFAULT_B_BOOKS, inBand, BAND, oddsStats, minOdd, cfg, mainRecords, mergeWithPinnacle, sameTeam, findSignals, closingPin, romeHour, signalText, ensureTables, scan, captureClosing, tick, getItalia, stats, DEFAULT_BOOKS, BOOK_NAMES };
