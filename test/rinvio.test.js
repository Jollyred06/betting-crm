// ⏸️ 19/12: partita rinviata = in attesa 3 giorni (regola dei siti italiani), poi rimborsata; recuperata = risultato vero
const assert = require('assert');
const R = require('../services/results'), P = require('../services/played'), B = require('../services/bookcash');
const rome = ms => new Date(ms).toLocaleString('it-IT', { timeZone: 'Europe/Rome' });
assert.strictEqual(rome(R.rinvioUntil('2026-12-19T16:00:00Z')), '22/12/2026, 23:59:59', 'sabato 17:00 -> martedi 23:59');
assert.strictEqual(rome(R.rinvioUntil('2026-03-27T23:30:00Z')), '31/03/2026, 23:59:59', 'dopo mezzanotte in Italia e cambio d\'ora');
const v = { result: 'void', result_score: 'rinviata', commence_time: '2026-12-19T16:00:00Z' };
assert.strictEqual(R.pendingVoid(v, Date.parse('2026-12-21T10:00:00Z')), true);
assert.strictEqual(R.pendingVoid(v, Date.parse('2026-12-23T00:00:00Z')), false, 'dopo la scadenza: rimborsata');
assert.strictEqual(R.pendingVoid({ ...v, verify: { status: 'rimborsata' } }, Date.parse('2026-12-20T10:00:00Z')), false, 'rimborso gia\' arrivato');
assert.strictEqual(R.pendingVoid({ ...v, result_score: 'CANC' }, Date.parse('2026-12-20T10:00:00Z')), false, 'cancellata: subito');
// giocata: aperta durante l'attesa, con la scadenza; poi rimborsata
const row = { id: 1, signal_id: 9, odd: 1.48, stake: 3, book: '888sport', created_at: '2026-12-19T11:50:00Z', home: 'Bezana', away: 'Castro', selection: 'home', commence_time: '2026-12-19T16:00:00Z', fair_prob: 0.68, result: 'void', result_score: 'rinviata' };
const a = P.summarize([row], 2, Date.parse('2026-12-20T10:00:00Z')).items[0], b = P.summarize([row], 2, Date.parse('2026-12-23T10:00:00Z')).items[0];
assert.deepStrictEqual([a.result, !!a.rinvio, b.result, b.rinvio], [null, true, 'void', null]);
// cassa del sito: 29,30 scritto prima della giocata -> 26,30 in attesa (come 888sport), 29,30 dopo il rimborso
const set = { saldo: 29.3, at: '2026-12-19T10:00:00Z' }, bet = x => ({ book: '888sport', stake: 3, odd: 1.48, result: x.result, placedAt: x.at, kickoff: x.commence_time });
assert.strictEqual(B.balanceOf(set, [bet(a)], Date.parse('2026-12-20T10:00:00Z')).saldo, 26.3);
assert.strictEqual(B.balanceOf(set, [bet(b)], Date.parse('2026-12-23T10:00:00Z')).saldo, 29.3);
console.log('rinviate in attesa 3 giorni: ok');
