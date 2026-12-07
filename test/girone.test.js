'use strict';
// 7/12: osservazione "4ª ⭐ e oltre dello stesso girone" (stesso giorno, ordine di vantaggio)
const assert = require('assert');
const { summarize } = require('../services/aidb');
const row = (league, edge, result, day = '2026-12-06T13:30:00Z') => ({ league, commence_time: day, is_fav: true, is_draw: false, edge_pct: edge, odd: 2.2, win_prob: 0.48, result, clv_pct: 2, hours_before: 4 });
const rows = [row('Serie D, Group I', 9, 'won'), row('Serie D, Group I', 8, 'lost'), row('Serie D, Group I', 7, 'won'), row('Serie D, Group I', 6, 'lost'), row('Serie D, Group I', 5.5, 'lost'),
  row('Serie D, Group I', 6, 'won', '2026-12-13T13:30:00Z'), row('Tercera', 7, 'won')];
const P = summarize(rows).profile, g = l => P.find(x => x.label === l);
assert.strictEqual(g('⭐ 4ª e oltre dello stesso girone').n, 2);                 // la 4ª e 5ª del 6/12 (vantaggio 6 e 5,5)
assert.strictEqual(g('⭐ 4ª e oltre dello stesso girone').won, 0);
assert.strictEqual(g('⭐ Prime 3 del girone').n, 5);                             // 3 del girone I il 6/12 + quella del 13/12 + la Tercera
console.log('girone: ok');
