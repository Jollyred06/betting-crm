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
assert.deepStrictEqual(hl, [{ league: 'Spain - Liga', home: 'Alfa', away: 'Beta', hg: 2, ag: 1, kickoff: '2026-12-10T15:00:00.000Z' }]);
console.log('IA Bet: ok');
