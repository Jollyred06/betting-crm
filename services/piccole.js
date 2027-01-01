/**
 * 🎲 PICCOLE A 1 € (🎈 🛡️ 📦 🎰): il limite del giorno. Un conto solo per pagina Oggi (FUN in app.html) e avvisi. Parte pura.
 * 1/1/2027 (Christian: «in base alla cassa vogliamo aumentare a 5?» · «se le partite vincono le altre fammele giocare»):
 *  - 🛡️ 📦 si propongono finche' le piccole di oggi sono sotto i 3 € (le quote del 📦 partono circa 1% sotto quella giusta);
 *  - da 3 a 5 € solo 🎈 (dal 16/11: 162 chiuse, quota presa circa 2,7% meglio della chiusura);
 *  - ogni piccola giocata oggi e gia' VINTA apre una 🎈 in piu', fino a 7 €: con due vinte rientrano almeno 2,60 €, quindi
 *    7 € giocati non possono costare piu' dei 5 € di prima. Vincere non rende migliore la partita dopo: decide solo quanto si rischia.
 */
const PICCOLE = { altre: 3, svago: 5, bonus: 2 };
const romeDay = x => (x ? new Date(x).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }) : '');
/** Dai due numeri del giorno (€ giocati, vinte) ai limiti. */
function limits(today, won) {
  const bonus = Math.min(PICCOLE.bonus, Math.max(0, won || 0)), capS = PICCOLE.svago + bonus;
  return { today, won, bonus, cap: PICCOLE.altre, capS, full: today >= PICCOLE.altre - 1e-9, fullS: today >= capS - 1e-9 };
}
/** out = risposta di /italia. */
function dayOf(out, nowMs = Date.now()) {
  const o = out || {}, t = romeDay(nowMs), C = o.colpaccio && o.colpaccio.today, sb = o.svagoBudget || {};
  const L = [...((o.doppie && o.doppie.mine) || []).filter(r => romeDay(r.played_at) === t), ...((o.pacchetto && o.pacchetto.today) || []), ...(C && romeDay(C.played_at) === t ? [C] : [])].filter(r => Number(r.played_stake) > 0);
  return limits((Number(sb.playedToday) || 0) + L.reduce((a, r) => a + Number(r.played_stake), 0), (Number(sb.wonToday) || 0) + L.filter(r => r.result === 'won').length);
}
module.exports = { PICCOLE, limits, dayOf };
