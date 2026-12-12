const assert = require('assert');
const S = require('../services/scalata');
// scelta: fuori le quote sotto 2 e sopra 3,50 e senza valore; prima la piu' probabile, poi i premi
const c = [
  { event_id: 'a', odd: 1.8, edgePct: 5, prob: 0.6, isFav: true },
  { event_id: 'b', odd: 2.3, edgePct: 3, prob: 0.46, isFav: true, isHome: true, isMajor: true, movedPts: 0.5 },
  { event_id: 'c', odd: 2.6, edgePct: 6, prob: 0.40, isFav: false, isHome: false },
  { event_id: 'd', odd: 3.0, edgePct: 1, prob: 0.337 },
  { event_id: 'e', odd: 4.2, edgePct: 9, prob: 0.26 }   // 22/11: tetto a 4: sopra resta fuori
];
assert.deepStrictEqual(S.pickScalata(c).map(x => x.event_id), ['b']);   // 25/11: solo favorite (c ha +4% ma non e' l'esito favorito)
assert.ok(S.reasonsOf({ ...c[1], movedPts: 0.5 }).some(r => /IA d'accordo/.test(r)));
// 26/11: Paroli 1-2-4. persa 1 €, vinta 1 € a 2,5 (+1,5) -> 2 €, vinta (+3) -> 4 €, aperta
const day = i => `2026-11-${String(22 + i).padStart(2, '0')}`;
const L = S.ladder([{ day: day(0), odd: 2.5, result: 'lost' }, { day: day(1), odd: 2.5, result: 'won' }, { day: day(2), odd: 2.5, result: 'won' }, { day: day(3), odd: 2.5, result: null }]);
assert.ok(Math.abs(L.pnl - (-1 + 1.5 + 3)) < 1e-9, 'saldo ' + L.pnl); assert.strictEqual(L.step, 3); assert.strictEqual(L.nextStake, 4); assert.ok(L.waiting);
assert.strictEqual(L.method, 'paroli'); assert.strictEqual(L.maxStake, 4); assert.strictEqual(L.maxLoss, 4);
// resta a 4 finche' vince; persa -> torna a 1
const wins = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, commence_time: new Date(Date.UTC(2026, 11, 1) + i * 86400000).toISOString(), odd: 2.4, result: 'won' }));
const W5 = S.ladder(wins, { keepAll: true }); assert.deepStrictEqual(W5.steps.map(x => x.stake), [1, 2, 4, 4, 4]); assert.strictEqual(W5.nextStake, 4);
const many = Array.from({ length: 35 }, (_, i) => ({ id: i + 1, commence_time: new Date(Date.UTC(2026, 11, 1) + i * 86400000).toISOString(), odd: 2.4, result: 'lost' }));
const F = S.ladder(many); assert.strictEqual(F.step, 1); assert.strictEqual(F.nextStake, 1); assert.ok(Math.abs(F.pnl + 35) < 1e-9);
const V = S.ladder([...wins.slice(0, 2), { id: 9, commence_time: '2026-12-09T12:00:00Z', odd: 2.5, result: 'lost' }]);
assert.strictEqual(V.step, 1); assert.strictEqual(V.nextStake, 1);
// puntate sempre in euro interi; partenza dalla cassa: 250 -> 1 €, 500 -> 2 € (tetto 8 €), mai sotto 1 €
assert.strictEqual(S.baseFor(250), 1); assert.strictEqual(S.baseFor(500), 2); assert.strictEqual(S.baseFor(100), 1); assert.strictEqual(S.baseFor(625), 2);
assert.strictEqual(S.ladder([], { cassa: 500 }).maxStake, 8);
// 22/11: la quota giocata davvero (1,96 invece di 2,12) e' quella del saldo
{ const P = S.ladder([{ id: 1, commence_time: '2026-12-01T12:00:00Z', odd: 2.12, played_odd: '1.960', result: 'won' }]);
  assert.ok(Math.abs(P.pnl - 0.96) < 1e-9, 'vinta a 1,96 con 1 €: +0,96 ' + P.pnl); }
{ const base = { event_id: 'd1', isFav: true, odd: 3, prob: 0.36, book: '888sport_it', quotes: { '888sport_it': 3 } };
  assert.strictEqual(S.pickScalata([{ ...base, selection: 'draw' }]).length, 0, 'mai il pareggio');
  assert.strictEqual(S.pickScalata([{ ...base, selection: 'home' }]).length, 1); }
console.log('scalata Paroli 1-2-4: ok');
// 21/11: sotto 1 euro solo 888sport, con la sua quota e il suo valore
{
  const cc = [
    { event_id: 'x', prob: 0.45, isFav: true, odd: 2.5, edgePct: 12.5, quotes: { eurobet: 2.5, '888sport_it': 2.3 } },   // su 888 vale +3,5%: ok
    { event_id: 'y', prob: 0.46, isFav: true, odd: 2.4, edgePct: 10.4, quotes: { goldbet: 2.4 } },                         // niente 888: fuori a 0,20
    { event_id: 'z', prob: 0.47, isFav: true, odd: 2.3, edgePct: 8.1, quotes: { eurobet: 2.3, '888sport_it': 2.15 } }     // su 888 +1%: fuori
  ];
  // 22/11: anche 888sport ha il minimo di 1 €: sotto 1 € nessun sito
  const low = S.pickScalata(cc, 0.2);
  assert.deepStrictEqual(low.map(x => x.event_id), [], 'sotto 1 € nessun sito accetta');
  const high = S.pickScalata(cc, 1.6);
  assert.deepStrictEqual(high.map(x => x.event_id), ['z', 'y', 'x'], 'da 1,60 tutti i siti, la piu\' probabile prima');
  assert.strictEqual(high.find(x => x.event_id === 'x').book, 'eurobet');
  console.log('scalata sul sito che accetta la puntata: ok');
}
// 21/11 sera: piu' giocate nello stesso giorno, in ordine di ora
{
  const L = S.ladder([{ id: 2, day: '2026-11-22', commence_time: '2026-11-22T18:00:00Z', odd: 2.4, result: 'won' }, { id: 1, day: '2026-11-22', commence_time: '2026-11-22T13:00:00Z', odd: 2.4, result: 'lost' }]);
  assert.ok(Math.abs(L.pnl - (1.4 - 1)) < 1e-9, 'prima la persa delle 13 (1 €), poi la vinta delle 18 (1 €): ' + L.pnl);
  assert.strictEqual(L.nextStake, 2);
  console.log('piu\' giocate nello stesso giorno: ok');
}
{ const L = S.ladder([{ id: 1, commence_time: '2026-11-22T12:00:00Z', odd: 2.4, result: 'lost' }, { id: 2, commence_time: '2026-11-22T15:00:00Z', odd: 2.4, result: 'skip' }, { id: 3, commence_time: '2026-11-22T18:00:00Z', odd: 2.4, result: null }]);
  assert.strictEqual(L.step, 1, 'la non giocata non conta'); assert.strictEqual(L.steps[0].stake, 1, 'la prossima resta a 1 €'); console.log('non giocata: ok'); }
// 21/11 sera: partenza adattiva = cassa / 1.250 e avviso di ritiro al raddoppio
{
  assert.strictEqual(S.baseFor(250), 1); assert.strictEqual(S.baseFor(625), 2); assert.strictEqual(S.baseFor(1250), 5); assert.strictEqual(S.baseFor(50), 1);
  const L = S.ladder([{ id: 1, commence_time: '2026-11-22T12:00:00Z', odd: 2.5, result: 'won' }], { cassa: 625 });
  assert.ok(Math.abs(L.pnl - 3) < 1e-9 && L.nextStake === 4 && Math.abs(L.cassaNow - 628) < 1e-9, JSON.stringify([L.pnl, L.nextStake, L.cassaNow]));
  const W = S.ladder([{ id: 1, commence_time: '2026-11-22T12:00:00Z', odd: 2.5, result: 'won' }], { cassa: 250, withdrawn: 0 });
  assert.strictEqual(W.withdrawAlert, 0);
  const B = S.ladder([], { cassa: 250 }); assert.strictEqual(B.nextStake, 1);
  const R = S.ladder([], { cassa: 250, withdrawn: 0 }); assert.strictEqual(R.cassaNow, 250);
  console.log('partenza adattiva e ritiro: ok');
}
{ // ritiro a ogni raddoppio dopo il primo: livello 260 dopo il ritiro, a 520 si ritira meta' del guadagno (130)
  const L = S.ladder([], { cassa: 250, withdrawn: 250, lastLevel: 260 }); assert.strictEqual(L.cassaNow, 0);
  const rows = [{ id: 1, commence_time: '2026-12-01T12:00:00Z', odd: 2.5, result: 'won' }];
  const M = S.ladder(rows, { cassa: 1000, withdrawn: 250, lastLevel: 375 }); // cassaNow = 750 + vincita
  assert.strictEqual(M.withdrawAlert, Math.floor((M.cassaNow - 375) / 2)); assert.ok(!M.firstWithdraw);
  console.log('ritiro a ogni raddoppio: ok'); }
{ const k = S.kellyNowOf(250, '2026-11-21T22:00:00Z', [{ at: '2026-11-22T10:00:00Z', result: 'won', pnlEur: 3, list: 'stelle' }, { at: '2026-11-22T11:00:00Z', result: 'lost', pnlEur: -1, list: 'svago' }, { at: '2026-11-20T10:00:00Z', result: 'lost', pnlEur: -2, list: 'stelle' }, { at: '2026-11-22T12:00:00Z', result: null, pnlEur: null, list: 'stelle' }]);
  assert.strictEqual(k.now, 253); assert.strictEqual(k.n, 1); console.log('cassa Kelly che si aggiorna: ok'); }

// 12/12 rinviata/rimborsata: non conta (stesso gradino), ma per la cassa del sito la puntata torna (pnl 0)
{ const V = S.ladder([{ day: day(0), odd: 2.5, result: 'won' }, { day: day(1), odd: 2.5, result: 'void' }, { day: day(2), odd: 2.5, result: null }], { keepAll: true });
  assert.strictEqual(V.step, 2, 'dopo la rinviata si resta al gradino 2'); assert.strictEqual(V.nextStake, 2);
  const v = V.steps.find(x => x.result === 'void'); assert.ok(v && v.pnl === 0 && v.stake === 2, 'la rinviata resta nelle casse con la sua puntata e pnl 0');
  const V2 = S.ladder([{ day: day(0), odd: 2.5, result: 'void' }]); assert.strictEqual(V2.steps.length, 0, 'fuori dalla lista dei gradini'); }
