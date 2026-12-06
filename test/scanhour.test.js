'use strict';
// 6/12: un solo giro per ora (weekend ogni ora): il 6/12 c'erano due giri alle 9 (9:03 e 9:50) e quello delle 10 slittava alle 10:40
const assert = require('assert');
const { scanTooSoon } = require('../services/italia');
const at = s => Date.parse(s);
assert.strictEqual(scanTooSoon(0, at('2026-12-06T08:03:00Z')), null);                                   // primo giro
assert.strictEqual(scanTooSoon(at('2026-12-06T08:03:00Z'), at('2026-12-06T08:50:00Z')), 'gia\' fatta in quest\'ora');   // 9:03 → 9:50: NO
assert.strictEqual(scanTooSoon(at('2026-12-06T08:03:00Z'), at('2026-12-06T09:01:00Z')), null);          // 9:03 → 10:01: si'
assert.strictEqual(scanTooSoon(at('2026-12-06T08:50:00Z'), at('2026-12-06T09:02:00Z')), 'non ancora');  // 9:50 → 10:02: troppo vicino
assert.strictEqual(scanTooSoon(at('2026-12-06T08:50:00Z'), at('2026-12-06T09:12:00Z')), null);          // 9:50 → 10:12: si'
assert.strictEqual(scanTooSoon(at('2026-12-06T12:03:00Z'), at('2026-12-06T14:01:00Z')), null);          // 13 → 15
console.log('un giro per ora: ok');
