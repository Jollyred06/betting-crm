const assert = require('assert');
const G = require('../services/gemelle');
// il caso del 18/12
const r = { id: 1, event_id: 'a', home: 'Hapoel Rishon Lezion', away: 'Maccabi Kiryat Gat', commence_time: '2026-12-18T13:00:00Z', pick: '1' };
const all = [
  { event_id: 'a', home: 'Hapoel Rishon Lezion', away: 'Maccabi Kiryat Gat', commence_time: '2026-12-18T13:00:00Z' },
  { event_id: 'b', home: 'Hapoel Afula', away: 'Maccabi Achi Nazareth', commence_time: '2026-12-18T13:00:00Z' },
  { event_id: 'c', home: 'Hapoel Raanana', away: 'Maccabi Herzliya', commence_time: '2026-12-18T16:30:00Z' },   // 3 ore e mezza dopo: no
  { event_id: 'd', home: 'Trapani', away: 'Latina', commence_time: '2026-12-18T13:00:00Z' }];                      // nomi diversi: no
const tw = G.twinsOf(r, all);
assert.strictEqual(tw.length, 1); assert.strictEqual(tw[0].home, 'Hapoel Afula');
// nessuna gemella per nomi diversi; accenti e trattini non contano; parole corte ignorate (FC, AC)
assert.deepStrictEqual(G.twinsOf({ ...r, event_id: 'x', home: 'Trapani', away: 'Latina' }, all.filter(m => m.event_id !== 'd')), []);
assert.ok(G.words('Atlético-Mineiro').has('atletico'));
assert.ok(!G.words('FC Porto').has('fc'));
// mark: solo sulle schede da giocare
(async () => {
  const out = { best: [1], recent: [{ ...r, commence_time: new Date(Date.now() + 3600000).toISOString() }, { id: 2, event_id: 'z', home: 'Hapoel X', away: 'Y', commence_time: new Date(Date.now() + 3600000).toISOString() }] };
  const ss = require('../services/sigstore'); const orig = ss.watch.all;
  ss.watch.all = async () => [{ event_id: 'b', home: 'Hapoel Afula', away: 'Maccabi Achi Nazareth', commence_time: out.recent[0].commence_time }];
  assert.strictEqual(await G.mark({}, out), 1);
  assert.ok(out.recent[0].twins && !out.recent[1].twins);
  ss.watch.all = orig;
  const A = require('../services/alerts'), msg = A.messageOf({ ...out.recent[0], play: { book: 'Eurobet', odd: 1.85 }, min_odd: 1.8 });
  assert.ok(/⚠️ Controlla l'avversario: Maccabi Kiryat Gat \(alla stessa ora c'è Hapoel Afula – Maccabi Achi Nazareth\)/.test(msg.message), msg.message);
  console.log('gemelle: ok');
})().catch(e => { console.error(e); process.exit(1); });
