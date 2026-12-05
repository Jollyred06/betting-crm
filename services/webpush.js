'use strict';
/**
 * 🔔 NOTIFICHE DEL BROWSER (5/12/2026, Christian: niente Telegram; ntfy.sh gratuito bloccato dal limite dell'indirizzo condiviso di Render).
 * Notifiche "web push" standard: il telefono (Chrome) si iscrive dalla pagina con un tocco, il CRM manda l'avviso direttamente
 * tramite il servizio push di Google, gratis e senza app. Le chiavi VAPID il CRM le crea da solo la prima volta e le tiene nel
 * database: nessuna chiave da copiare, niente in chat. Le iscrizioni scadute (404/410) si tolgono da sole.
 */
let wp = null; const lib = () => (wp = wp || require('web-push'));
let ready = false, keys = null;

async function ensure(pool) {
  if (ready) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS push_subs (id SERIAL PRIMARY KEY, endpoint TEXT UNIQUE NOT NULL, sub JSONB NOT NULL, label TEXT, created_at TIMESTAMPTZ DEFAULT NOW(), last_ok TIMESTAMPTZ)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS push_keys (id INT PRIMARY KEY, public_key TEXT NOT NULL, private_key TEXT NOT NULL)`);
  ready = true;
}

async function getKeys(pool) {
  if (keys) return keys;
  await ensure(pool);
  let r = (await pool.query(`SELECT public_key, private_key FROM push_keys WHERE id = 1`)).rows[0];
  if (!r) {
    const k = lib().generateVAPIDKeys();
    await pool.query(`INSERT INTO push_keys (id, public_key, private_key) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING`, [k.publicKey, k.privateKey]);
    r = (await pool.query(`SELECT public_key, private_key FROM push_keys WHERE id = 1`)).rows[0];
  }
  keys = { publicKey: r.public_key, privateKey: r.private_key };
  return keys;
}

async function publicKey(pool) { return (await getKeys(pool)).publicKey; }

/** Salva (o aggiorna) l'iscrizione di un telefono. */
async function subscribe(pool, sub, label) {
  if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) { const e = new Error('Iscrizione non valida.'); e.status = 400; throw e; }
  await ensure(pool);
  await pool.query(`INSERT INTO push_subs (endpoint, sub, label) VALUES ($1, $2, $3) ON CONFLICT (endpoint) DO UPDATE SET sub = EXCLUDED.sub, label = EXCLUDED.label`,
    [sub.endpoint, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }), String(label || '').slice(0, 60)]);
  return { ok: true, n: Number((await pool.query(`SELECT COUNT(*) AS n FROM push_subs`)).rows[0].n) };
}

async function unsubscribe(pool, endpoint) { await ensure(pool); const r = await pool.query(`DELETE FROM push_subs WHERE endpoint = $1`, [String(endpoint || '')]); return { deleted: r.rowCount }; }

/** Manda un avviso a tutti i telefoni iscritti. Non lancia mai: torna quanti l'hanno ricevuto. */
async function sendAll(pool, { title, message, click, tag, silent = false }, { send } = {}) {
  try {
    await ensure(pool);
    const subs = (await pool.query(`SELECT id, sub FROM push_subs`)).rows;
    if (!subs.length) return { configured: false, sent: 0 };
    const k = await getKeys(pool);
    const payload = JSON.stringify({ title, body: message, url: click || '/app.html', tag: tag || undefined, silent: !!silent || undefined });
    const doSend = send || ((sub, p) => lib().sendNotification(sub, p, { vapidDetails: { subject: 'https://betting-crm.onrender.com', publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 3 * 3600, urgency: 'high' }));
    let sent = 0; const errors = [];
    for (const s of subs) {
      const sub = typeof s.sub === 'string' ? JSON.parse(s.sub) : s.sub;
      try { await doSend(sub, payload); sent++; await pool.query(`UPDATE push_subs SET last_ok = NOW() WHERE id = $1`, [s.id]); }
      catch (e) {
        const code = e && e.statusCode;
        if (code === 404 || code === 410) await pool.query(`DELETE FROM push_subs WHERE id = $1`, [s.id]);   // iscrizione scaduta o tolta dal telefono
        errors.push(code || (e && e.message) || 'errore');
      }
    }
    return { configured: true, sent, of: subs.length, errors };
  } catch (e) { return { configured: false, sent: 0, error: e.message }; }
}

let cnt = { at: 0, n: 0 };
async function countSubs(pool) { if (Date.now() - cnt.at < 60000) return cnt.n; try { await ensure(pool); cnt = { at: Date.now(), n: Number((await pool.query(`SELECT COUNT(*) AS n FROM push_subs`)).rows[0].n) }; } catch (e) { cnt = { at: Date.now(), n: 0 }; } return cnt.n; }

module.exports = { publicKey, subscribe, unsubscribe, sendAll, countSubs };
