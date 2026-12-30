// ⚖️ 30/12: i giudici su tutte le giocate
const assert = require('assert'), { parereOf } = require('../services/pareri');
const at = h => `2026-12-30T${h}:00:00Z`, e = { event_id: 'e1' };
// prima quota Pinnacle letta, ultima SBOBet, IA Bet con il suo esito
const sig = [{ created_at: at('12'), pin_h: 4, pin_d: 3.5, pin_a: 1.8, sbo_h: 4.1, sbo_d: 3.4, sbo_a: 1.85 }, { created_at: at('09'), pin_h: 2, pin_d: 3.5, pin_a: 3.6 }];
const j = parereOf(e, sig, { pin_h: 9, pin_d: 5, pin_a: 1.2 }, { h: 0.41, d: 0.27, a: 0.31, known: true, pick: 'home' });
assert.strictEqual(j.pin.pick, '1'); assert.strictEqual(j.sbo.pick, '2'); assert.deepStrictEqual(j.iab, { pick: '1', prob: 0.41 });
// mai stata un segnale: quota delle partite viste; IA Bet che non conosce le squadre: niente parere
const w = parereOf(e, [], { pin_h: '4.2', pin_d: '3.4', pin_a: '1.9' }, { h: 0.4, d: 0.3, a: 0.3, known: false, pick: 'home' });
assert.strictEqual(w.pin.pick, '2'); assert.strictEqual(w.sbo, null); assert.strictEqual(w.iab, null);
assert.strictEqual(parereOf(e, [], null, null), null, 'senza dati nessuna riga');
// la riga nella pagina
const s = require('fs').readFileSync(require('path').join(__dirname, '../public/app.html'), 'utf8');
const a = s.indexOf('  const outOf = (score'), b = s.indexOf('  const iabContro', a), x0 = s.indexOf('  const exSpans ='), x1 = s.indexOf('  const judgesLine', x0);
const line = new Function('esc', 'num', s.slice(x0, x1) + s.slice(a, b) + '; return opinLine;')(x => String(x), (v, d) => v.toFixed(d));
const pre = line(j, '2'); assert.ok(/class="neg">1</.test(pre) && /class="pos">2</.test(pre) && /41%/.test(pre) && !/✅|❌/.test(pre));
assert.ok(/class="pos">2</.test(line(w, 'X2')) && /IA Bet senza dati/.test(line(w, 'X2')), 'doppia chance: con te se il segno e\' dentro');
const fin = line(j, '2', { result: 'lost', score: '2-1' }); assert.strictEqual((fin.match(/✅/g) || []).length, 2); assert.strictEqual((fin.match(/❌/g) || []).length, 1); assert.ok(!/class="neg"/.test(fin));
assert.ok(!/✅|❌/.test(line(j, '2', { result: 'lost' })), 'persa senza risultato: non si sa chi aveva ragione'); assert.ok(!/✅|❌/.test(line(j, '2', { result: 'void' })));
assert.strictEqual(line(null, '1'), ''); assert.strictEqual((s.match(/opinLine\(/g) || []).length >= 9, true);
// a partita finita IA Bet non parla mai con il senno di poi
assert.ok(/IA\.before\(id\)/.test(require('fs').readFileSync(require.resolve('../services/pareri'), 'utf8')));
// 🧭 Singbet e Betfair: solo sul segno letto, verde se la quota valeva, rosso se no
const jx = { ...j, ex: { 2: { sing: 1.011 / 2.5, bf: 0.933 / 2.5, odd: 2.5 } } }, a25 = line(jx, '2', { odd: 2.5 }), a21 = line(jx, '2', { odd: 2.1 });
assert.ok(/Singbet <b class="pos">con te<\/b> 40%/.test(a25) && /Betfair <b class="neg">contro<\/b> 37%/.test(a25), a25);
assert.ok(/Singbet <b class="neg">contro<\/b> 40%/.test(a21), 'presa a 2,10 per Singbet non conviene'); assert.strictEqual(line(jx, '2'), a25, 'senza quota presa: quella letta');
assert.ok(!/Singbet/.test(line(jx, '1')) && !/Singbet/.test(line(j, '2')));
console.log('giudici su tutte le giocate: ok');
