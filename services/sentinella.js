/**
 * 🚨 Sentinella (15/12, Christian: "rendilo ottimale, ogni volta c'e' un problema").
 * Un avviso sul telefono SOLO quando qualcosa si rompe davvero, mai nei giorni normali:
 *  A) le ultime 2 letture di fila sono buttate (avviso una volta, all'inizio del guasto): errore, oppure almeno 10 partite e nessuna valutata (Pinnacle vecchio);
 *  B) un'ora di lettura prevista e' passata senza lettura (si controlla 25 minuti dopo l'inizio della finestra).
 * Ogni problema si avvisa una volta sola (chiave salvata in calib_state 'sentinella').
 */
const LEGIT = /tetto mensile|quota odss|budget di oggi/;   // letture saltate apposta per i crediti: non e' un guasto

function wasted(s) {
  if (!s) return false;
  if (s.ok === false) return true;
  const d = s.diag || {};
  return Number(d.partite) >= 10 && !Number(d.valutate);
}

const ROME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
function romeParts(ms) {
  const p = Object.fromEntries(ROME.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, h: Number(p.hour) % 24, mi: Number(p.minute) };
}

/** Parte pura. scans: letture 'scan' dalla piu' recente ({at, ok, diag}); hours: ore di lettura di oggi; startMin: primo minuto
 *  della giornata (510 = 8:30); toHour: ultima ora esclusa; reason: perche' il giro di adesso non ha letto. Torna gli avvisi da mandare. */
function problems({ scans = [], nowMs, hours = [], startMin = 540, toHour = 22, reason = null }) {
  const out = [];
  const [a, b, c] = scans;
  if (a && b && wasted(a) && wasted(b) && !wasted(c)) {   // solo all'inizio del guasto: se continua, non ripete ogni ora
    const pin = s => s.ok === false ? 'errore di collegamento' : `Pinnacle vecchio su ${s.diag.pinnacleVecchia || 0} partite su ${s.diag.partite}`;
    out.push({ key: `A:${new Date(a.at).toISOString()}`, text: `🚨 <b>Sentinella</b>\nLe ultime 2 letture sono andate a vuoto (${pin(b)}; poi ${pin(a)}).\nNessuna partita valutata: se ci sono ⭐ adesso non le vedo. Problema di odss, non tuo: riprovo da solo alla prossima ora.` });
  }
  const { day, h, mi } = romeParts(nowMs);
  const from = h === Math.floor(startMin / 60) ? startMin % 60 : 0;
  const planned = hours.includes(h) && h * 60 + from >= startMin && h < toHour;
  if (planned && mi >= from + 25 && !(reason && LEGIT.test(reason))) {
    const hourStart = nowMs - (mi - from) * 60000 - 60000;
    if (!scans.some(s => Date.parse(s.at) >= hourStart)) {
      const lbl = `${h}:${String(from).padStart(2, '0')}`;
      out.push({ key: `B:${day}:${h}`, text: `🚨 <b>Sentinella</b>\nLa lettura delle ${lbl} non e' partita${reason ? ` (${reason})` : ''}.\nLe ⭐ di quest'ora potrebbero mancare: controllo io alla prossima.` });
    }
  }
  return out;
}

async function check(pool, c, { nowMs = Date.now(), notify, reason = null } = {}) {
  if (!notify || String(process.env.SENTINELLA || '').toLowerCase() === 'false') return {};
  const I = require('./italia'), calib = require('./calib');
  const scans = (await pool.query(`SELECT at, ok, info -> 'diag' AS diag FROM italia_requests WHERE kind = 'scan' ORDER BY id DESC LIMIT 3`)).rows;
  let hours = c.scanHours;
  try { const rem = await I.lastRemaining(pool); const plan = rem !== null ? await I.planOf(pool, c, rem, nowMs) : null; if (plan && plan.hours) hours = plan.hours; } catch (e) { /* ore di base */ }
  const list = problems({ scans, nowMs, hours, startMin: I.startMinOf(c, nowMs), toHour: c.toHour, reason });
  if (!list.length) return {};
  const st = (await calib.loadState(pool, 'sentinella')) || { keys: [] };
  const sent = [];
  for (const p of list) {
    if (st.keys.includes(p.key)) continue;
    try { await notify(p.text); sent.push(p.key); } catch (e) { /* avviso facoltativo */ }
  }
  if (sent.length) await calib.saveState(pool, 'sentinella', { keys: [...st.keys, ...sent].slice(-30) });
  return sent.length ? { sentinella: sent } : {};
}

module.exports = { wasted, problems, check, LEGIT };
