// 26/12: squadre vere con «II»/«B» nel nome non sono riserve; IA Bet non mescola donne e giovanili con i grandi
const assert = require('assert'), S = '../services/', I = require(S + 'italia'), C = require(S + 'iabet-core'), IA = require(S + 'iabet');
const n = (league, home, away = 'Ajax') => I.isNoise({ league, home, away, commence_time: '2026-12-20T18:00:00Z' });
for (const [l, t] of [['Eredivisie', 'Willem II'], ['Dutch Eredivisie', 'Willem Ii'], ['Liga 1', 'Juan Pablo Ii College'], ['2nd Division', 'B 93'], ['3rd Division', 'Holbæk B&I'], ['3rd Division', 'Holbaek B&I'], ['Switzerland - 2. Liga Interregional', 'Signal FC B-C']]) { assert.strictEqual(n(l, t), false, t); assert.strictEqual(n(l, 'Ajax', t), false, t); }
for (const [l, t] of [['Netherlands - U21 Divisie', 'Willem II'], ['Olanda U21', 'Willem II'], ['Eredivisie', 'Willem II U21'], ['Denmark - Division 1 Women', 'B 93'], ['Portugal - Liga 2', 'Benfica II'], ['Segunda', 'Real Madrid B'], ['Premier League', 'Arsenal W']]) assert.strictEqual(n(l, t), true, l + ' ' + t);
assert.strictEqual(C.keyIn('Frauen Bundesliga', 'VfB Stuttgart'), C.keyIn('Bundesliga', 'Stuttgart') + ' ~'); assert.strictEqual(C.keyIn('Frauen Bundesliga', 'Stuttgart Women'), 'stuttgart women'); assert.strictEqual(C.keyIn('Primera Division', 'Granada'), 'granada');
const w = (id, league, home, away, d = '2026-12-10') => ({ event_id: id, league, home, away, commence_time: d + 'T19:00:00Z', result_score: '2-1' });
const { rows } = IA.trainingRows([], [w('a', 'Bundesliga', 'Stuttgart', 'Mainz'), w('b', 'Frauen Bundesliga', 'Stuttgart', 'Mainz'), w('c', 'Club Friendlies', 'Stuttgart', 'Mainz', '2026-07-10'), w('d', 'Girabola', 'Ipswich', 'Ipswich FC')], I.sameTeam,
  [{ day: '2026-12-10', league: 'Germany - Frauen Bundesliga', home: 'VfB Stuttgart', away: 'Mainz', hg: 2, ag: 1, kickoff: '2026-12-10T19:00:00Z' }], []);
assert.deepStrictEqual(rows.map(r => [r.ev, r.hk]), [['a', 'stuttgart'], ['b', 'stuttgart ~']], 'grandi e donne separate, niente amichevoli, niente doppioni');
console.log('nomi: ok'); process.exit(0);
