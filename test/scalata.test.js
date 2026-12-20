const assert = require('assert');
const S = require('../services/scalata');
// 13/12 sera: quota 1,40-1,80, valore dal 3%, solo favorite; prima la piu' probabile. 20/12 sera: fino a 2,00 (fuori da 2,00 in su)
const c = [
  { event_id: 'a', odd: 2.05, edgePct: 5, prob: 0.51, isFav: true },                                                  // da 2,00 in su: fuori
  { event_id: 'f', odd: 1.9, edgePct: 4, prob: 0.55, isFav: true },                                                   // 20/12: 1,80-2,00 ora dentro (meno probabile di b)
  { event_id: 'b', odd: 1.6, edgePct: 4, prob: 0.65, isFav: true, isHome: true, isMajor: true, movedPts: 0.5 },
  { event_id: 'c', odd: 1.7, edgePct: 6, prob: 0.62, isFav: false, isHome: false },                                  // non favorita: fuori
  { event_id: 'd', odd: 1.5, edgePct: 1, prob: 0.673 },                                                               // valore sotto il 3%: fuori
  { event_id: 'e', odd: 1.35, edgePct: 9, prob: 0.81, isFav: true }                                                   // sotto 1,40: fuori
];
assert.deepStrictEqual(S.pickScalata(c).map(x => x.event_id), ['b', 'f']);
assert.ok(S.reasonsOf({ ...c[1], movedPts: 0.5 }).some(r => /favorita per Pinnacle/.test(r)));
// 26/11: Paroli 1-2-4. persa 1 €, vinta 1 € a 2,5 (+1,5) -> 2 €, vinta (+3) -> 4 €, aperta
const day = i => `2026-11-${String(22 + i).padStart(2, '0')}`;
const L = S.ladder([{ day: day(0), odd: 2.5, result: 'lost' }, { day: day(1), odd: 2.5, result: 'won' }, { day: day(2), odd: 2.5, result: 'won' }, { day: day(3), odd: 2.5, result: null }]);
assert.ok(Math.abs(L.pnl - (-1 + 1.5 + 3)) < 1e-9, 'saldo ' + L.pnl); assert.strictEqual(L.step, 3); assert.strictEqual(L.nextStake, 4); assert.ok(L.waiting);
assert.strictEqual(L.method, 'paroli'); assert.strictEqual(L.maxStake, 4); assert.strictEqual(L.maxLoss, 4);
// resta a 4 finche' vince; persa -> torna a 1
const wins = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, commence_time: new Date(Date.UTC(2026, 11, 1) + i * 86400000).toISOString(), odd: 2.4, result: 'won' }));
const W5 = S.ladder(wins, { keepAll: true }); assert.deepStrictEqual(W5.steps.map(x => x.stake), [1, 2, 4, 4, 4]); assert.strictEqual(W5.nextStake, 4);
const many = Array.from({ length: 35 }, (_, i) => ({ id: i + 1, commence_time: new Date(Date.UTC(2026, 10, 1) + i * 3600000).toISOString(), odd: 2.4, result: 'lost' }));   // 13/12: prima delle regole nuove
const F = S.ladder(many); assert.strictEqual(F.step, 1); assert.strictEqual(F.nextStake, 1); assert.ok(Math.abs(F.pnl + 35) < 1e-9);
const V = S.ladder([...wins.slice(0, 2), { id: 9, commence_time: '2026-12-09T12:00:00Z', odd: 2.5, result: 'lost' }]);
assert.strictEqual(V.step, 1); assert.strictEqual(V.nextStake, 1);
// puntate sempre in euro interi; partenza dalla cassa: 250 -> 1 €, 500 -> 2 € (tetto 8 €), mai sotto 1 €
assert.strictEqual(S.baseFor(250), 1); assert.strictEqual(S.baseFor(500), 2); assert.strictEqual(S.baseFor(100), 1); assert.strictEqual(S.baseFor(625), 2);
assert.strictEqual(S.ladder([], { cassa: 500 }).maxStake, 8);
// 22/11: la quota giocata davvero (1,96 invece di 2,12) e' quella del saldo
{ const P = S.ladder([{ id: 1, commence_time: '2026-12-01T12:00:00Z', odd: 2.12, played_odd: '1.960', result: 'won' }]);
  assert.ok(Math.abs(P.pnl - 0.96) < 1e-9, 'vinta a 1,96 con 1 €: +0,96 ' + P.pnl); }
{ const base = { event_id: 'd1', isFav: true, odd: 1.7, prob: 0.62, book: '888sport_it', quotes: { '888sport_it': 1.7 } };
  assert.strictEqual(S.pickScalata([{ ...base, selection: 'draw' }]).length, 0, 'mai il pareggio');
  assert.strictEqual(S.pickScalata([{ ...base, selection: 'home' }]).length, 1); }
console.log('scalata Paroli 1-2-4: ok');
// 21/11: sotto 1 euro solo 888sport, con la sua quota e il suo valore
{
  const cc = [
    { event_id: 'x', prob: 0.62, isFav: true, odd: 1.75, edgePct: 8.5, quotes: { eurobet: 1.75, '888sport_it': 1.68 } },
    { event_id: 'y', prob: 0.63, isFav: true, odd: 1.7, edgePct: 7.1, quotes: { goldbet: 1.7 } },
    { event_id: 'z', prob: 0.64, isFav: true, odd: 1.65, edgePct: 5.6, quotes: { eurobet: 1.65, '888sport_it': 1.6 } }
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
// 👑 13/12 sera: dalle partite nuove 2 -> 4 -> 8 €, dopo 3 vinte si incassa e si riparte da 2; persa -> 2
{ const t = (d, h) => new Date(Date.UTC(2026, 11, d, h)).toISOString();
  const rows = [{ id: 1, commence_time: t(12, 14), odd: 2.5, result: 'won' }, { id: 2, commence_time: t(14, 12), odd: 1.6, result: 'won' }, { id: 3, commence_time: t(15, 12), odd: 1.6, result: 'won' },
    { id: 4, commence_time: t(16, 12), odd: 1.6, result: 'won' }, { id: 5, commence_time: t(17, 12), odd: 1.6, result: 'lost' }, { id: 6, commence_time: t(18, 12), odd: 1.6, result: null }];
  const L = S.ladder(rows, { keepAll: true });
  assert.deepStrictEqual(L.steps.map(x => x.stake), [1, 2, 4, 8, 2, 2], 'vecchia 1 €, poi da capo a 2: 2-4-8, incassa, 2 persa, 2');
  assert.strictEqual(L.steps[3].cycleEnd, 'incassata'); assert.strictEqual(L.cashout, true); assert.strictEqual(L.maxStake, 8);
  assert.ok(Math.abs(L.pnl - (1.5 + 1.2 + 2.4 + 4.8 - 2)) < 1e-9, 'saldo ' + L.pnl);
  assert.strictEqual(S.ladder([{ id: 1, commence_time: t(12, 14), odd: 2.5, result: 'won' }], { nowMs: Date.parse(t(13, 20)) }).nextStake, 2, 'la prossima scelta e\' gia\' a 2 €');
  console.log('scalata 2-4-8 con incasso: ok'); }
// 16/12 Al-Saqer – Al-Zulfi: scalata vinta e punteggio 0-3 -> i segnali rimasti "rinviata" si allineano; se non combaciano non si tocca niente
(async () => {
  const run = async rows => { const up = []; const n = await S.alignVoid({ query: async (q, p) => { if (/^SELECT/.test(q)) return { rows }; up.push(p); return { rowCount: 1 }; } }); return { n, up }; };
  const row = { id: 1, selection: 'away', result_score: '0-3', scal_sel: 'away', scal_res: 'won' };
  assert.deepStrictEqual(await run([row, { ...row, id: 2, selection: 'home' }]), { n: 2, up: [[1, 'won', '0-3'], [2, 'lost', '0-3']] });
  assert.deepStrictEqual(await run([{ ...row, scal_res: 'lost' }]), { n: 0, up: [] });
  console.log('scalata, segnali rinviati allineati: ok');
})().catch(e => { console.error(e); process.exit(1); });
