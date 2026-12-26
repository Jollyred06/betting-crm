// 26/12 (Christian: «Controlla tutti i filtri e vedi se funzionano»): i 6 difetti trovati, uno per uno
const assert = require('assert'), P = require('path').join(__dirname, '..', 'services') + '/';
const I = require(P + 'italia'), S = require(P + 'scalata'), D = require(P + 'doppia'), K = require(P + 'pacchetto'), now = Date.parse('2026-12-23T11:01:00Z'), H = 3600000;
const c = { ...I.cfg({}), books: ['snai'], windowHours: 12 };
const b = (key, x, min = 5) => ({ key, outcomes: { HOME: x[0], DRAW: x[1], AWAY: x[2] }, last_update: new Date(now - min * 60000).toISOString() });
const ev = (id, pin, q, o = {}) => ({ event_id: id, market: '1x2', scope: 'match', period: 'full_time', state: 'prematch', league: o.l || 'Serie D', home_team: 'Casa ' + id, away_team: 'Fuori ' + id, commence_time: new Date(now + (o.h || 5) * H).toISOString(), bookmakers: [b('pinnacle', pin, o.pa), b('snai', q, o.sa)] });
const PIN = [1.6, 4, 5.5], Q = [1.75, 3.9, 5.2];
// 1. elenco: tutte le partite ancora da iniziare
const L = Array.from({ length: 60 }, (_, i) => ({ id: i, commence_time: new Date(now + (39.5 - i) * H).toISOString() }));
const rec = I.recentRows(L, now); assert.strictEqual(rec.length, 50); assert.ok(L.filter(r => Date.parse(r.commence_time) > now).every(r => rec.includes(r))); assert.strictEqual(I.recentRows(L.slice(35), now).length, 25);
assert.strictEqual(I.recentRows(Array.from({ length: 300 }, () => ({ commence_time: new Date(now + H).toISOString() })), now).length, 90);
// 2. la 👑 non si ripete nel pacchetto
const pk = { today: [{ event_id: 'a', selection: 'home', played_stake: null }, { event_id: 'b', selection: 'home', played_stake: null }, { event_id: 'c', selection: 'home', played_stake: 1 }] };
assert.deepStrictEqual(K.mergeSignals(pk, [], [], new Set(['a', 'c'])).today.map(x => x.event_id), ['b', 'c'], 'quella gia\' giocata resta');
// 3 e 6. quote vecchie, margine sopra il 12%, quote incoerenti: fuori da 👑 🛡️ 📦
const list = [ev('ok', PIN, Q), ev('pinVecchio', PIN, Q, { pa: 31 }), ev('sitoVecchio', PIN, Q, { sa: 31 }), ev('margine', [1.5, 3.6, 4.6], Q), ev('strano', PIN, [1.75, 3.9, 9])];
assert.deepStrictEqual(I.reliable(list, c, now).map(x => x.event_id), ['ok']);
assert.strictEqual(S.pickScalata([{ event_id: 'x', selection: 'home', prob: 0.65, odd: 1.8, isFav: true, quotes: {} }]).length, 0, 'vantaggio 17%: errore del feed');
// 5. Champions: africana e asiatica dentro, Youth League fuori da tutto
const cup = (l, h) => ({ league: l, home: 'A', away: 'C', commence_time: `2026-12-23T${h}:00:00Z` });
for (const l of ['CAF Champions League', 'AFC Champions League Elite', 'Asia AFC Champions League', 'Gulf Club Champions League']) assert.strictEqual(I.isNoise(cup(l, '12')), false, l);
assert.strictEqual(I.isNoise(cup('UEFA Champions League', '12')), true); assert.strictEqual(I.isNoise(cup('UEFA Champions League', '19')), false); assert.strictEqual(I.isNoise(cup('CAF Champions League, Women', '12')), true);
assert.strictEqual(I.findSignals([ev('youth', PIN, Q, { l: 'UEFA Champions League', h: 1.5 })], c, now).length, 0); assert.ok(I.findSignals([ev('caf', PIN, Q, { l: 'CAF Champions League', h: 1.5 })], c, now).length > 0);
// tetto: la 👑 conta, i freni sulle perdite no
const bg = I.realBudget(I.addScalata({ stakedToday: 6, dayPnl: 0, weekPnl: 0 }, 8), { deposited: 135, realPnl: 10 }, {}, Date.parse('2026-12-26T11:00:00Z'));
assert.deepStrictEqual([bg.stakedToday, bg.dayCap, bg.dayCapLeft, bg.stopped], [14, 22, 8, false]); assert.strictEqual(I.addScalata({ stakedToday: 6 }, 0).stakedToday, 6);
// 4. 👑: mercato contro e quota minima
(async () => {
  const got = [], pool = { query: async (q, a) => { if (/SET warn/.test(q)) got.push(a); return { rows: [] }; } }, row = { id: 9, event_id: 'ok', selection: 'home', prob: require(P + 'sharpSignals').noVigPower({ home: PIN[0], draw: PIN[1], away: PIN[2] }).home, result: null, played_odd: null };
  await S.watchMarket(pool, [row], [ev('ok', PIN, Q)]); await S.watchMarket(pool, [row], [ev('ok', [1.75, 3.8, 4.6], Q)]); await S.watchMarket(pool, [{ ...row, played_odd: 1.7 }], [ev('ok', PIN, Q)]);
  assert.deepStrictEqual(got, [[9, null], [9, 'contro']]); assert.strictEqual(S.minOddOf(0.656, 1.62), 1.58); assert.strictEqual(S.minOddOf(0.656, 1.57), 1.57);
  console.log('filtri: ok'); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
