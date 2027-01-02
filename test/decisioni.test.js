const assert = require('assert');
const D = require('../services/decisioni');
const A = require('../services/aidb');
const idea = { id: 't', thr: 0, minN: 30, yes: { text: 'si', flag: 'f' }, no: { text: 'no' } };
const g = (o = {}) => ({ measured: 40, settled: 40, avgClvPct: 5, clvSd: 6, roiPct: 5, roiSd: 100, clvHalf1: 5, clvHalf2: 5, half1N: 20, half2N: 20, ...o });

// pronta si: fascia sopra zero, meta' d'accordo, resa non contro
let j = D.judge(idea, g());
assert.strictEqual(j.state, 'pronta'); assert.strictEqual(j.verdict, 'si'); assert.ok(j.lo > 0);
// poche partite: raccolta
assert.strictEqual(D.judge(idea, g({ measured: 10 })).state, 'raccolta');
// fascia a cavallo dello zero: raccolta
assert.strictEqual(D.judge(idea, g({ avgClvPct: 1, clvSd: 10 })).state, 'raccolta');
// pronta no
j = D.judge(idea, g({ avgClvPct: -4, clvHalf1: -4, clvHalf2: -4, roiPct: -5 }));
assert.strictEqual(j.state, 'pronta'); assert.strictEqual(j.verdict, 'no');
// le due meta' non d'accordo: attendi
j = D.judge(idea, g({ clvHalf1: 9, clvHalf2: -1 }));
assert.strictEqual(j.state, 'attendi'); assert.ok(/metà/.test(j.wait));
// la resa nettamente contro: attendi (z = -40 / (100/sqrt 40) = -2,5)
j = D.judge(idea, g({ roiPct: -40 }));
assert.strictEqual(j.state, 'attendi'); assert.ok(/resa/.test(j.wait));
// soglia diversa da zero (⭐ 8-12%: almeno il 5%)
assert.strictEqual(D.judge({ ...idea, thr: 5 }, g({ avgClvPct: 6, clvHalf1: 6, clvHalf2: 6 })).state, 'raccolta');
// nessun dato
assert.strictEqual(D.judge(idea, null).state, 'raccolta');

// build: interruttori solo dalle decisioni applicate, storia con le nuove in cima
const prof = [{ label: '⭐ trovata a meno di 2 ore dal via', ...g() }];
let b = D.build(prof, {});
assert.deepStrictEqual(b.flags, {});
const late = b.ideas.find(x => x.id === 'late2h');
assert.strictEqual(late.state, 'pronta'); assert.strictEqual(late.flag, 'late2h');
b = D.build(prof, { late2h: { stato: 'applicata', verdict: 'si', at: '2026-12-29T09:00:00Z', text: 'Tornano a puntata normale', flag: 'late2h', nums: 'x' } });
assert.deepStrictEqual(b.flags, { late2h: true });
assert.strictEqual(b.ideas.find(x => x.id === 'late2h').state, 'applicata');
assert.strictEqual(b.storia[0].at, '2026-12-29'); assert.ok(b.storia[0].nuova);
b = D.build(prof, { late2h: { stato: 'lasciata', verdict: 'si', at: '2026-12-29T09:00:00Z', text: 'x', flag: null } });
assert.deepStrictEqual(b.flags, {});
// controllo dopo la decisione: dalla data, 20+ partite che dicono il contrario -> allarme
const after = { late2h: [{ label: '⭐ trovata a meno di 2 ore dal via', ...g({ measured: 25, avgClvPct: -5, clvHalf1: -5, clvHalf2: -5, roiPct: -10 }) }] };
b = D.build(prof, { late2h: { stato: 'applicata', verdict: 'si', at: '2026-12-29T09:00:00Z', text: 'x', flag: 'late2h' } }, after);
assert.ok(b.ideas.find(x => x.id === 'late2h').alarm);

// aidb: scarto e meta' nel tempo
const s = A.spread([1, 3, 5, 7], [100, -100], [1, 3, 5, 7]);
assert.ok(Math.abs(s.clvSd - Math.sqrt(20 / 3)) < 1e-9); assert.strictEqual(s.clvHalf1, 2); assert.strictEqual(s.clvHalf2, 6);
// ogni idea punta a un gruppo che esiste nella banca dati
const labels = new Set(A.summarize([{ odd: 2, edge_pct: 6, is_fav: true, is_draw: false, selection: 'home', commence_time: '2026-12-01T15:00:00Z', seen_at: '2026-12-01T10:00:00Z', hours_before: 5, result: 'won', clv_pct: 3, book: 'snai', sicura: true, sbo_edge: 1, sbo_new: true }]).profile.map(x => x.label));
const all = ['Tutte', '⭐ con vantaggio 5–6%', '⭐ con vantaggio 12% e oltre', '📉 ⭐ con Pinnacle fermo o contro', '🎈 Svago con vantaggio sotto il 3%', '🎈 Svago a quota sotto 2,20', '🤖 ⭐ con IA Bet contro', '⚖️ ⭐ con tutti e tre d\'accordo', '🌙 ⭐ calcio d\'inizio dalle 18', '⭐ Favorita 8–12%', '⭐ trovata a meno di 2 ore dal via', '⭐ 4ª e oltre dello stesso girone', '🕐 ⭐ presto (6–12 ore)', '🕐 🎯 Sicure presto (6–12 ore)', '🎯 Sicure a quota 1,40–1,50', '🅢 ⭐ con SBOBet contro'];
for (const i of D.IDEAS) assert.ok(all.includes(i.group), i.group);
assert.ok(labels.has('Tutte'));
// 🎈 19/12: le prove sulle Svago valgono solo dalla decisione in poi
{
  const b2 = D.build([], { svago3: { stato: 'applicata', flag: 'svago_3', at: '2026-12-20T10:00:00Z', verdict: 'no' } });
  assert.deepStrictEqual([b2.flags, b2.flagsAt], [{ svago_3: true }, { svago_3: '2026-12-20T10:00:00Z' }]);
  const rows = A.summarize([{ odd: 2, edge_pct: 2, is_fav: true, is_draw: false, selection: 'home', commence_time: '2026-12-01T15:00:00Z', seen_at: '2026-12-01T10:00:00Z', hours_before: 5, result: 'won', clv_pct: 3, book: 'snai', svago: true }]).profile;
  assert.ok(rows.find(x => x.label === '🎈 Svago con vantaggio sotto il 3%') && rows.find(x => x.label === '🎈 Svago a quota sotto 2,20'), 'i due gruppi si riempiono');
}
// isSvago con «🎈 dal 3%» applicata il 20/12: le nuove sotto il 3% escono, quelle di prima restano
(async () => {
  const dec = { svago3: { stato: 'applicata', flag: 'svago_3', at: '2026-12-20T10:00:00Z', verdict: 'no' }, svago220: { stato: 'lasciata', at: '2026-12-20T10:00:00Z', verdict: 'si' } };
  const fake = { query: async sql => (/SELECT val FROM calib_state/.test(sql) ? { rows: [{ val: JSON.stringify(dec) }] } : { rows: [] }) };
  await D.refresh(fake, { force: true });
  const I = require('../services/italia');
  const r = { strategy: 'I', pin_h: 1.9, pin_d: 3.6, pin_a: 4.2, selection: 'home', odd: 1.95, fair_prob: 0.52, commence_time: '2026-12-21T15:00:00Z', created_at: '2026-12-21T08:00:00Z', league: 'Serie D', home: 'A', away: 'B' };
  assert.strictEqual(I.isSvago(r), false, 'dopo la decisione: vantaggio 1,4% fuori');
  assert.strictEqual(I.isSvago({ ...r, created_at: '2026-12-19T08:00:00Z', commence_time: '2026-12-19T15:00:00Z' }), true, 'il passato non cambia');
  assert.strictEqual(I.isSvago({ ...r, odd: 2.05 }), true, 'vantaggio 6,6%: resta');
  assert.strictEqual(D.flagSince('svago_220'), null);
  // 📉 «⭐ con Pinnacle fermo o contro» applicata: l'avviso dice 1 €, con Pinnacle in calo resta la puntata della scheda
  const dec2 = { pinContro: { stato: 'applicata', flag: 'pin_contro', at: '2026-12-20T10:00:00Z', verdict: 'no' } };
  await D.refresh({ query: async sql => (/SELECT val FROM calib_state/.test(sql) ? { rows: [{ val: JSON.stringify(dec2) }] } : { rows: [] }) }, { force: true });
  const AL = require('../services/alerts'), star = { home: 'A', away: 'B', pick: '1', selection: 'home', odd: 2.6, book: 'snai', commence_time: new Date(Date.now() + 5 * 3600e3).toISOString(), created_at: new Date().toISOString() };
  assert.ok(/1 €/.test(AL.messageOf({ ...star, pinRise: 0.2 }).message), 'Pinnacle fermo: 1 €');
  assert.ok(!/\n1 € · /.test(AL.messageOf({ ...star, pinRise: 2.1 }).message), 'Pinnacle in calo: puntata normale');
  await D.refresh({ query: async () => ({ rows: [] }) }, { force: true });
  console.log('decisioni: ok');
})();
// ↩️ 28/12 (Christian: «Fai 1»): la decisione del 17/12 sulle ⭐ trovate tardi non vale piu': 1 €, misura da zero, storia intatta
{
  const old = { late2h: { stato: 'applicata', verdict: 'si', at: '2026-12-17T21:55:55.199Z', text: 'Tornano a puntata normale', flag: 'late2h', nums: 'x' } };
  const b3 = D.build(prof, old, {}, { late2h: [] }), l = b3.ideas.find(x => x.id === 'late2h');
  assert.deepStrictEqual(b3.flags, {}, 'puntata a 1 €'); assert.strictEqual(l.state, 'raccolta'); assert.strictEqual(l.n, 0); assert.strictEqual(l.decided, null);
  assert.ok(b3.storia.some(x => x.at === '2026-12-28' && /di nuovo a 1 €/.test(x.title)) && b3.storia.some(x => x.at === '2026-12-17' && x.id === 'late2h'));
  assert.deepStrictEqual(D.build([], { ...old, fav812: { stato: 'applicata', flag: 'fav812', at: '2026-12-19T18:10:31Z' } }).flags, { fav812: true }, 'le altre decisioni restano');
}
// 28/12 («mica escono doppioni?»): ⭐ tardiva gia' giocata a 1 € dal pacchetto: nessuna notifica; le altre suonano come prima
(async () => {
  const now = Date.now(), iso = h => new Date(now + h * 3600000).toISOString(), keys = [], sent = [];
  const pool = { query: async (q, a) => { if (/INSERT INTO alerts_sent/.test(q)) keys.push(a[0]); return { rows: [], rowCount: 1 }; } };
  const r = (id, h, o = {}) => ({ id, event_id: 'e' + id, selection: 'home', home: 'A' + id, away: 'B', pick: '1', odd: 2, min_odd: 1.9, book: 'Snai', best: true, created_at: iso(0), commence_time: iso(h), ...o });
  const http = { post: async (u, m) => { sent.push(m); return { status: 200, data: {} }; } };
  await require('../services/alerts').fromItalia(pool, { best: [1, 2, 3], recent: [r(1, 1, { pkStake: 1 }), r(2, 1), r(3, 4, { pkStake: 1 })] }, { env: { NTFY_TOPIC: 'prova' }, http, nowMs: now, subs: 0 });
  assert.deepStrictEqual(keys, ['e2|home', 'e3|home']);
  console.log('doppioni: ok');
})().catch(e => { console.error(e); process.exit(1); });
