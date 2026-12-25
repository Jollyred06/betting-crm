const assert = require('assert');
const C = require('../services/iabet-core'), B = require('../services/iabet'), H = require('../services/highlightly');
// chiavi dei nomi
assert.strictEqual(C.teamKey('FC Porto'), 'porto'); assert.strictEqual(C.teamKey('Atlético Madrid'), 'atletico madrid');
// una squadra forte e una debole: dopo molte partite IA Bet lo capisce (senza nessuna quota)
const rows = []; let t = Date.parse('2026-01-01');
for (let i = 0; i < 60; i++) { t += 3 * 86400000; rows.push({ t, league: 'x', hk: i % 2 ? 'forte' : 'debole', ak: i % 2 ? 'debole' : 'forte', hg: i % 2 ? 3 : 0, ag: i % 2 ? 0 : 2 }); }
for (let i = 0; i < 40; i++) { t += 3 * 86400000; rows.push({ t, league: 'x', hk: 'media' + (i % 4), ak: 'media' + ((i + 1) % 4), hg: 1, ag: 1 }); }
const r = C.build(rows, { nowMs: t + 86400000, evalDays: 1 });
const p = C.predict(r.S, r.W, { hk: 'forte', ak: 'debole', league: 'x', t: t + 2 * 86400000 });
assert.ok(p.known && p.h > 0.6 && p.h > p.a * 3, JSON.stringify(p));
assert.strictEqual(C.pickOf(p), 'home');
const q = C.predict(r.S, r.W, { hk: 'nuova', ak: 'altra', league: 'x', t });
assert.ok(!q.known);
// stato trasportabile
const S2 = C.unpack(JSON.parse(JSON.stringify(C.pack(r.S)))); assert.deepStrictEqual(C.predict(S2, r.W, { hk: 'forte', ak: 'debole', league: 'x', t: t + 2 * 86400000 }), p);
// collegamento dei nomi dello storico solo se unico
const GEN = new Set(['hapoel', 'united']), same = (a, b) => C.teamKey(a).split(' ').some(w => w.length >= 4 && !GEN.has(w) && C.teamKey(b).split(' ').includes(w));
const L = B.linkNames(['Man United', 'Hapoel Rishon', 'Porto'], ['Manchester United', 'Hapoel Rishon Lezion', 'FC Porto', 'Hapoel Afula'], same);
assert.strictEqual(L.get('Hapoel Rishon'), 'hapoel rishon lezion');
assert.strictEqual(L.get('Porto'), 'porto');
// righe: le partite scritte a mano non controllate non si imparano; niente doppioni con lo storico
const W = [{ event_id: 'e1', home: 'Alfa', away: 'Beta', league: 'L', commence_time: '2026-12-10T15:00:00Z', result_score: '2-0', pin_h: 2, pin_d: 3.4, pin_a: 3.6 },
  { event_id: 'e2', home: 'Alfa', away: 'Gamma', league: 'L', commence_time: '2026-12-12T15:00:00Z', result_score: '1-1', result_src: 'mano', verify: null }];
const hist = [{ league: 'X1', match_date: '2026-12-10', home: 'Alfa', away: 'Beta', hg: 2, ag: 0 }, { league: 'X1', match_date: '2026-11-01', home: 'Alfa', away: 'Beta', hg: 0, ag: 1 }];
const tr = B.trainingRows(hist, W, (a, b) => C.teamKey(a) === C.teamKey(b), [{ day: '2026-12-10', league: 'L', home: 'Alfa', away: 'Beta', hg: 2, ag: 0 }, { day: '2026-12-11', league: 'L', home: 'Delta', away: 'Eta', hg: 1, ag: 0 }]);
assert.strictEqual(tr.rows.length, 3, JSON.stringify(tr.rows));   // e1 + storico del 1/11 + Delta-Eta (e2 a mano esclusa, doppioni del 10/12 tolti)
assert.ok(tr.rows.some(x => x.ev === 'e1' && x.pin) && !tr.rows.some(x => x.ev === 'e2'));
// Highlightly: solo le partite finite, nella forma giusta
const hl = H.allFinished([{ homeTeam: { name: 'Alfa' }, awayTeam: { name: 'Beta' }, date: '2026-12-10T15:00:00Z', league: { name: 'Liga' }, country: { name: 'Spain' }, state: { description: 'Finished', score: { current: '2 - 1' } } },
  { homeTeam: { name: 'X' }, awayTeam: { name: 'Y' }, state: { description: 'Not started' } }]);
assert.deepStrictEqual(hl, [{ league: 'Spain - Liga', home: 'Alfa', away: 'Beta', hg: 2, ag: 1, kickoff: '2026-12-10T15:00:00.000Z', id: null }]);
// 19/12 sera: classifica e motivazione, coppa, testa a testa, xG
{
  const C2 = require('../services/iabet-core'), S2 = C2.newState(), T10 = ['a1','a2','a3','a4','a5','a6','a7','a8','a9','b0'];
  let t = Date.parse('2026-01-10T15:00Z');
  // 'a1' vince sempre, 'b0' perde sempre: 30 giornate su 18 (fine stagione)
  for (let g = 0; g < 15; g++) { for (let i = 0; i < 10; i += 2) { const hk = T10[(i + g) % 10], ak = T10[(i + g + 1 + 2 * (g % 4)) % 10]; if (hk === ak) continue;
    const hs = hk === 'a1' ? 3 : ak === 'a1' ? 0 : hk === 'b0' ? 0 : 1, as = ak === 'a1' ? 3 : hk === 'a1' ? 0 : ak === 'b0' ? 0 : 1; C2.update(S2, { t, league: 'h:X1', hk, ak, hg: hs, ag: as }); } t += 7 * 864e5; }
  const x = C2.features(S2, { t, league: 'w:Premier League', hk: 'a1', ak: 'b0' });
  assert.ok(x.pos > 0.5, 'la prima in classifica contro l\'ultima: posizione a favore'); assert.strictEqual(x.cup, 0);
  assert.strictEqual(C2.compOf({ league: 'w:Premier League' }, { lg: 'h:X1' }, { lg: 'h:X1' }), 'h:X1', 'Pinnacle senza paese: vale il campionato in cui giocano insieme');
  assert.strictEqual(C2.compOf({ league: 'w:Premier League' }, { lg: 'h:X1' }, { lg: 'h:E0' }), null);
  assert.strictEqual(C2.compOf({ league: 'r:Italy - Coppa Italia' }, {}, {}), null, 'coppa: nessuna classifica');
  assert.strictEqual(C2.features(S2, { t, league: 'w:FA Cup', hk: 'a1', ak: 'b0' }).cup, 1);
  assert.ok(C2.isCup('r:World - Club Friendlies') && C2.isCup('w:Supercopa') && !C2.isCup('h:I1'));
  const U = C2.unpack(JSON.parse(JSON.stringify(C2.pack(S2)))); assert.deepStrictEqual(C2.features(U, { t, league: 'h:X1', hk: 'a1', ak: 'b0' }), C2.features(S2, { t, league: 'h:X1', hk: 'a1', ak: 'b0' }), 'lo stato salvato ricorda classifica e testa a testa');
  const rows = [{ t: Date.parse('2025-10-05T15:00Z'), names: ['Inter', 'AC Milan'] }, { t: Date.parse('2025-10-05T15:00Z'), names: ['Roma', 'Lazio'] }];
  assert.strictEqual(B.attachXg(rows, [{ utc_date: '2025-10-05T18:45:00Z', home_team: 'Internazionale', away_team: 'Milan', xg_home: '1.8', xg_away: '0.7' }], require('../services/italia').sameTeam), 1);
  assert.deepStrictEqual([rows[0].xgh, rows[0].xga, rows[1].xgh, 'names' in rows[0]], [1.8, 0.7, undefined, false]);
}
console.log('IA Bet: ok');
