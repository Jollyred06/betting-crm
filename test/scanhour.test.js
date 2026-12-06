'use strict';
// 6/12: un solo giro per ora, nei primi 20 minuti dell'ora (il 6/12: giri alle 9:03 e 9:50, quello delle 10 slittato oltre le 10:20)
const assert = require('assert');
const { scanTooSoon } = require('../services/italia');
const at = s => Date.parse(s);   // UTC: in dicembre Roma = UTC+1
const OUT = 'fuori dalla finestra (si legge nei primi 20 minuti dell\'ora)', DONE = 'gia\' fatta in quest\'ora';
assert.strictEqual(scanTooSoon(0, at('2026-12-06T08:03:00Z')), null);                                  // 9:03, primo giro
assert.strictEqual(scanTooSoon(at('2026-12-06T08:03:00Z'), at('2026-12-06T08:12:00Z')), DONE);         // 9:03 → 9:12
assert.strictEqual(scanTooSoon(at('2026-12-06T08:03:00Z'), at('2026-12-06T08:50:00Z')), OUT);          // 9:03 → 9:50: no
assert.strictEqual(scanTooSoon(at('2026-12-06T08:50:00Z'), at('2026-12-06T09:01:00Z')), null);         // 9:50 → 10:01: si'
assert.strictEqual(scanTooSoon(at('2026-12-06T08:50:00Z'), at('2026-12-06T09:22:00Z')), OUT);          // 10:22: si aspetta le 11
assert.strictEqual(scanTooSoon(at('2026-12-06T08:50:00Z'), at('2026-12-06T10:01:00Z')), null);         // 11:01
assert.strictEqual(scanTooSoon(at('2026-12-06T10:01:00Z'), at('2026-12-06T10:19:00Z')), DONE);         // 11:19, gia' fatta
console.log('un giro per ora, a inizio ora: ok');
