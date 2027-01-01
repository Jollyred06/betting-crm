'use strict';
const assert = require('assert');
const A = require('../services/alerts');
const r = { id: 1, event_id: 'e1', selection: 'away', pick: '2', home: 'Siroki', away: 'Zrinjski', commence_time: '2030-01-01T17:30:00Z', play: { book: '888sport', odd: 1.9 }, min_odd: 1.85, edge_pct: 6 };
const m = A.messageOf(r);
assert.ok(m.title.startsWith('⭐') && m.title.includes('Siroki – Zrinjski'), m.title);
assert.ok(m.message.includes('2 · vince Zrinjski su 888sport a 1,90 (minimo 1,85)') && m.message.includes('entro le 18:00'), m.message);
// 5/12: "oppure" con il secondo sito sopra il minimo; niente se e' sotto
assert.ok(A.messageOf({ ...r, alt: { '888sport': 1.9, Eurobet: 1.88, Snai: 1.8 } }).message.includes('oppure Eurobet a 1,88'));
assert.ok(!A.messageOf({ ...r, alt: { '888sport': 1.9, Snai: 1.8 } }).message.includes('oppure'));
assert.ok(A.messageOf({ ...r, planB: true }).title.startsWith('🅱️') && A.messageOf({ ...r, planB: true }).message.includes('💶 1 €'));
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
    const nt = got.find(x => x.topic); assert.ok(nt.title.startsWith('🎈 Svago') && nt.priority === 2 && /1 €/.test(nt.message), JSON.stringify(nt)); void wp; 
    // 1/1/2027: con 5 € di piccole già giocate niente avviso 🎈 (toccandolo non si apriva nulla)
    got.length = 0; assert.strictEqual(await A2.fromItalia(pool2, { ...out2, svagoBudget: { playedToday: 5 } }, { env: { NTFY_TOPIC: 'x' }, http: http2, nowMs: Date.parse('2030-01-01T10:00:00Z') }), 0); assert.strictEqual(got.length, 0); }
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
