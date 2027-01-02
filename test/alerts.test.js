'use strict';
const assert = require('assert');
const A = require('../services/alerts');
const r = { id: 1, event_id: 'e1', selection: 'away', pick: '2', home: 'Siroki', away: 'Zrinjski', commence_time: '2030-01-01T17:30:00Z', play: { book: '888sport', odd: 1.9 }, min_odd: 1.85, edge_pct: 6 };
const m = A.messageOf(r);
// 2/1/2027 (Christian: «non pensi che le notifiche siano troppo»): 3 righe
assert.strictEqual(m.title, '⭐ Zrinjski · 888sport 1,90');
assert.strictEqual(m.message, '2 · Siroki – Zrinjski\n1 € · non sotto 1,85');
// 5/12: "oppure" con il secondo sito sopra il minimo; niente se e' sotto
{ const c = { now: 166, pct: 2 }, near = { nowMs: Date.parse('2030-01-01T13:00:00Z'), cash: c }, g = { ...r, created_at: '2030-01-01T12:00:00Z', win_prob: 0.56, guess: { pick: '2' } }, st = (x, o = near) => A.messageOf(x, o).message.split('\n')[1].split(' · ')[0];
  assert.strictEqual(st(g), '3 €'); assert.strictEqual(st(g, { ...near, cash: { now: 125, pct: 1 } }), '1 €', 'freno'); assert.strictEqual(st({ ...g, pkStake: 1 }), '2 €'); assert.strictEqual(st({ ...g, sicPick: true }), '4 €', '🎯 2,5%');
  assert.strictEqual(st({ ...g, guess: { pick: '1' } }), '1 €', 'non favorita'); assert.strictEqual(st(g, { ...near, sameLeague: 4 }), 'puntata sulla scheda'); assert.strictEqual(st(g, { ...near, cash: { ...c, boost: 1.25 } }), '3 €'); assert.strictEqual(st({ ...g, play: { book: 'Snai', odd: 2.6 }, min_odd: 2.4 }, { ...near, cash: { ...c, boost: 1.25 } }), '4 €', 'quota 2,50-3');
  assert.strictEqual(st(g, { cash: c, nowMs: Date.parse('2030-01-01T09:00:00Z') }), '1 €', 'presto'); assert.strictEqual(st({ ...g, win_prob: 0.5 }), 'puntata sulla scheda');
  const cz = A.messageOf({ ...r, home: 'Ashton United', away: 'Curzon Ashton FC', twins: [{ home: 'Bury', away: 'Hyde United FC' }] }, { nowMs: Date.parse('2030-01-01T09:00:00Z') });
  assert.strictEqual(cz.title + '\n' + cz.message, '⭐ Curzon Ashton · 888sport 1,90\n2 · Ashton United – Curzon Ashton FC\n1 € · non sotto 1,85 · ⚠️ non è Bury – Hyde United'); assert.strictEqual(A.shortName('FC'), 'FC'); }
assert.ok(!/oppure|entro le/.test(A.messageOf({ ...r, alt: { '888sport': 1.9, Eurobet: 1.88 } }).message));
assert.ok(A.messageOf({ ...r, planB: true }).title.startsWith('🅱️') && A.messageOf({ ...r, planB: true }).message.includes('\n1 € · '));
(async () => {
  // senza canale non manda niente
  { const z = await A.push({ title: 'x', message: 'y' }, { env: {} }); assert.strictEqual(z.configured, false); assert.strictEqual(z.sent, false); }
  // 5/12: senza ntfy ma con un telefono iscritto alle notifiche del browser, l'avviso parte dal browser
  { const wp = { sendAll: async () => ({ configured: true, sent: 1 }) }; const z = await A.push({ title: 'x', message: 'y' }, { env: {}, pool: {}, webpush: wp }); assert.strictEqual(z.sent, true); assert.strictEqual(z.configured, true); }
  // con canale: una sola notifica per partita
  const sent = [], db = new Set();
  const pool = { query: async (sql, p) => { if (/INSERT INTO alerts_sent/.test(sql)) { if (db.has(p[0])) return { rowCount: 0 }; db.add(p[0]); return { rowCount: 1 }; } return { rowCount: 0, rows: [] }; } };
  const http = { post: async (url, body) => { sent.push(body); } };
  const out = { best: [1], recent: [r, { ...r, id: 2, event_id: 'e2' }] };
  const env = { NTFY_TOPIC: 'prova-segreta' };
  assert.strictEqual(await A.fromItalia(pool, out, { env, http, nowMs: Date.parse('2030-01-01T10:00:00Z') }), 1);
  assert.strictEqual(await A.fromItalia(pool, out, { env, http, nowMs: Date.parse('2030-01-01T10:00:00Z') }), 0, 'niente doppioni');
  assert.strictEqual(sent[0].topic, 'prova-segreta'); assert.strictEqual(sent.length, 1);
  // 5/12: lo Svago arriva senza suono e con il titolo 🎈
  { const got = []; const wp = { sendAll: async (p2, m2) => { got.push(m2); return { configured: true, sent: 1 }; } };
    const A2 = A; const pool2 = { query: async (sql, p) => (/INSERT INTO alerts_sent/.test(sql) ? { rowCount: 1 } : { rowCount: 0, rows: [] }) };
    const out2 = { best: [], svagoList: [7], recent: [{ ...r, id: 7, event_id: 'e7' }] };
    const http2 = { post: async (u, b) => { got.push(b); } };
    assert.strictEqual(await A2.fromItalia(pool2, out2, { env: { NTFY_TOPIC: 'x' }, http: http2, nowMs: Date.parse('2030-01-01T10:00:00Z') }), 1);
    const nt = got.find(x => x.topic); assert.ok(nt.title.startsWith('🎈 Zrinjski') && nt.priority === 2 && /1 €/.test(nt.message), JSON.stringify(nt)); void wp; 
    // 1/1/2027: con 5 € di piccole già giocate niente avviso 🎈 (toccandolo non si apriva nulla)
    got.length = 0; assert.strictEqual(await A2.fromItalia(pool2, { ...out2, svagoBudget: { playedToday: 5 } }, { env: { NTFY_TOPIC: 'x' }, http: http2, nowMs: Date.parse('2030-01-01T10:00:00Z') }), 0); assert.strictEqual(got.length, 0); }
  // 2/1/2027 (Christian: «perché la doppia chance non ha avviso?»): 🛡️ e 🎰 senza suono, una volta sola, e toccandole si apre la loro sezione
  { const now = Date.parse('2030-01-05T10:00:00Z'), ko = '2030-01-05T15:00:00Z', d = { event_id: 'dd', dc: 'X2', home: 'Lazio', away: 'Internazionale', prob: 0.75, bookName: 'Snai', commence_time: ko };
    const c = { capLeft: 15, today: { day: '2030-01-05', book: 'snai', odd: 1.96, legs: [{ pick: '2', home: 'Progresso', away: 'Prato FC', commence_time: ko }, { pick: '1', home: 'Internazionale', away: 'Lazio', commence_time: ko }] } };
    const M = o => A.smallMessages(o, now).map(x => x.title + '\n' + x.message), base = { doppie: { list: [d] }, colpaccio: c };
    assert.deepStrictEqual(M(base), ['🛡️ X2 Inter · Snai\nLazio – Inter\n1 € · non sotto 1,30 · controlla la quota', '🎰 Doppietta · Snai 1,96\n2 Prato + 1 Inter\n1 € · tocca per le quote minime']);
    assert.ok(/^12 \(niente pareggio\) · Lazio – Inter/.test(A.smallMessages({ doppie: { list: [{ ...d, dc: '12' }] } }, now)[0].message));
    assert.strictEqual(M({ ...base, svagoBudget: { playedToday: 3 } }).length, 1, 'a 3 € di piccole niente 🛡️'); assert.strictEqual(M({ colpaccio: { ...c, today: { ...c.today, skipped: true } } }).length, 0); assert.strictEqual(M({ colpaccio: { ...c, capLeft: 0 } }).length, 0);
    assert.strictEqual(A.smallMessages(base, Date.parse('2030-01-05T14:55:00Z')).length, 0, 'troppo tardi'); assert.deepStrictEqual(M(null), []);
    const got = [], db2 = new Set(), pool3 = { query: async (q, p) => { if (/INSERT INTO alerts_sent/.test(q)) { if (db2.has(p[0])) return { rowCount: 0 }; db2.add(p[0]); return { rowCount: 1 }; } return { rowCount: 0, rows: [] }; } }, o3 = { env: { NTFY_TOPIC: 'x' }, http: { post: async (u, b) => got.push(b) }, nowMs: now };
    assert.strictEqual(await A.fromItalia(pool3, { ...base, best: [], recent: [] }, o3), 2); assert.strictEqual(await A.fromItalia(pool3, { ...base, best: [], recent: [] }, o3), 0, 'una volta sola');
    assert.ok(got.every(x => x.priority === 2) && got[0].click === 'https://betting-crm.onrender.com/app.html#apri-doppie', JSON.stringify(got)); assert.strictEqual((await A.markOpened({ query: async () => ({ rowCount: 1 }) }, 'dc:dd|X2')).ok, true); }
  console.log('alerts: tutti i controlli passati');
})().catch(e => { console.error(e); process.exit(1); });
// 5/12: con NTFY_TOKEN la richiesta porta il token (il limite diventa quello dell'account, non dell'indirizzo condiviso di Render)
(async () => {
  let seen = null;
  const http = { post: async (u, b, o) => { seen = o; return {}; } };
  await A.push({ title: 't', message: 'm' }, { env: { NTFY_TOPIC: 'x', NTFY_TOKEN: 'tk_abc' }, http });
  assert.strictEqual(seen.headers.Authorization, 'Bearer tk_abc');
  await A.push({ title: 't', message: 'm' }, { env: { NTFY_TOPIC: 'x' }, http });
  assert.deepStrictEqual(seen.headers, {});
  console.log('ntfy con token: ok');
})();
