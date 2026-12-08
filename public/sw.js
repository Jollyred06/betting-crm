/* Service worker minimo: la pagina si apre anche senza rete (con l'ultima copia) e si aggiorna sempre da rete quando c'e'.
   I dati (/api/...) non si salvano mai: devono essere sempre freschi. */
const CACHE = 'betting-crm-v4';   // 8/12: v4 con i caratteri nel telefono
const FONTS = ['big-shoulders-display-latin-700-normal', 'big-shoulders-display-latin-800-normal', 'figtree-latin-400-normal', 'figtree-latin-500-normal', 'figtree-latin-600-normal', 'figtree-latin-700-normal'].map(f => '/fonts/' + f + '.woff2');
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/app.html', '/icon-192.png', ...FONTS])).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;      // dati e azioni: sempre dalla rete
  // 8/12: i caratteri dal telefono (subito), dalla rete solo la prima volta
  if (u.pathname.startsWith('/fonts/')) { e.respondWith(caches.match(e.request).then(m => m || fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; }))); return; }
  e.respondWith(fetch(e.request).then(r => { if (r.ok && (u.pathname === '/app.html' || u.pathname.endsWith('.png'))) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then(m => m || caches.match('/app.html'))));
});

// 5/12: 🔔 notifiche del browser. Il CRM manda {title, body, url, tag}; toccandola si apre (o si porta avanti) la pagina Oggi.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'Betting CRM', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Betting CRM', { body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: d.tag || undefined, renotify: !!d.tag && !d.silent, silent: !!d.silent, requireInteraction: !d.silent, vibrate: d.silent ? undefined : [200, 100, 200], data: { url: d.url || '/app.html' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  // 6/12: si segna l'ora in cui la notifica e' stata aperta (per capire se le ⭐ si perdono per il ritardo o per il sito)
  const tag = e.notification.tag;
  if (tag) e.waitUntil(fetch('/api/tracker/push-open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tag }) }).catch(() => null));
  const url = (e.notification.data && e.notification.data.url) || '/app.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => { const w = ws.find(x => x.url.includes('/app.html')); return w ? w.focus().then(c => c.navigate ? c.navigate(url).catch(() => c) : c) : self.clients.openWindow(url); }));
});
