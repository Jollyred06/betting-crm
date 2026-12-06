'use strict';
// 6/12: controlla una quota maggiorata contro Pinnacle
const assert = require('assert');
const O = require('../services/oddcheck');
// nomi: italiano → feed, servono parole di entrambe le squadre
assert.ok(O.matchScore('Inter Barcellona', 'Inter Milan', 'FC Barcelona') >= 3);
assert.ok(O.matchScore('Inter Barcellona', 'Inter Milan', 'Bologna') < 3);
assert.strictEqual(O.matchScore('Roma Lazio', 'Napoli', 'Torino'), 0);
assert.ok(O.matchScore('psg bayern', 'Paris Saint-Germain', 'Bayern Munich') >= 3);
// prezzo giusto e puntata: Pinnacle 2,00 / 3,60 / 3,90 → fair casa ~0,486
const v = O.evaluate({ pin: { home: 2.0, draw: 3.6, away: 3.9 }, selection: 'home', odd: 2.4, cassa: 140 });
assert.strictEqual(v.verdict, 'gioca'); assert.ok(v.edge > 15 && v.edge < 19, String(v.edge));
assert.ok(v.stake >= 1 && v.stake <= 3, String(v.stake));                      // massimo 2% della cassa (2,80 €)
assert.strictEqual(O.evaluate({ pin: { home: 2.0, draw: 3.6, away: 3.9 }, selection: 'home', odd: 2.4, cassa: 1000, maxStake: 5 }).stake, 5);   // tetto della promo
const no = O.evaluate({ pin: { home: 2.0, draw: 3.6, away: 3.9 }, selection: 'home', odd: 1.95, cassa: 140 });
assert.strictEqual(no.verdict, 'no'); assert.strictEqual(no.stake, 0);
(async () => {
  O._reset();
  const rec = (id, h, a, ph, pd, pa) => ({ event_id: id, league: 'UEFA Champions League', home_team: h, away_team: a, commence_time: '2026-12-09T20:00:00Z', market: '1x2', bookmakers: [{ key: 'pinnacle', outcomes: { HOME: ph, DRAW: pd, AWAY: pa } }] });
  let gets = 0; const http = { get: async () => { gets++; return { data: { odds: [rec('e1', 'Inter Milan', 'FC Barcelona', 2.6, 3.5, 2.75), rec('e2', 'Inter Milan', 'Barcelona B', 2.0, 3.4, 3.9)] }, headers: {} }; } };
  const inserted = [];
  const pool = { query: async (q, p) => { if (/COUNT/.test(q)) return { rows: [{ n: 0 }] }; if (/INSERT INTO odd_checks/.test(q)) { inserted.push(p); return { rows: [{ id: 7 }] }; } return { rows: [], rowCount: 1 }; } };
  const env = { ODSS_API_KEY: 'x' }, nowMs = Date.parse('2026-12-08T10:00:00Z');
  // due partite simili: chiede quale
  const amb = await O.check(pool, { query: 'Inter Barcellona', pick: '1', odd: '3,00' }, { env, http, nowMs });
  assert.ok(amb.choose && amb.choose.length === 2, JSON.stringify(amb));
  // scelta la partita: verdetto, senza un'altra lettura (riuso 20 minuti)
  const r = await O.check(pool, { eventId: 'e1', pick: '1', odd: '3,00', book: 'snai', cassa: 140 }, { env, http, nowMs: nowMs + 60000 });
  assert.strictEqual(gets, 1); assert.strictEqual(r.id, 7); assert.strictEqual(r.verdict, 'gioca'); assert.strictEqual(r.pick, '1'); assert.strictEqual(inserted.length, 1);
  assert.ok((await O.check(pool, { query: 'Inter Barcellona', pick: 'Z', odd: 2 }, { env, http, nowMs })).error);
  // tetto di controlli al giorno
  O._reset();
  const full = { query: async q => /COUNT/.test(q) ? { rows: [{ n: O.MAX_PER_DAY }] } : { rows: [], rowCount: 0 } };
  await assert.rejects(O.check(full, { query: 'Inter Barcellona', pick: '1', odd: 3 }, { env, http, nowMs }), /controlli/);
  // il conto
  const S = O.summarize([{ selection: 'home', odd: 3, verdict: 'gioca', played_stake: 2, score: '2-1' }, { selection: 'home', odd: 2, verdict: 'no', played_stake: null, score: '0-1' }]);
  assert.strictEqual(S.good.n, 1); assert.strictEqual(S.played.pnlReal, 4); assert.strictEqual(S.all.settled, 2);
  console.log('controllo quote: ok');
})().catch(e => { console.error(e); process.exit(1); });
