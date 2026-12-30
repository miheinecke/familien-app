// Legt nur die App selber ab, damit sie ohne Internet startet. Das Tagebuch speichert die Seite getrennt davon.
// Bei jeder Änderung an der App VERSION erhöhen.
const VERSION = 'tagebuch-v2';
const DATEIEN = ['./', 'index.html', 'schriften.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(DATEIEN)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('tagebuch-') && x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Die Familienapp räumt beim Aktualisieren alle fremden Zwischenspeicher weg. Fehlt etwas, holt sich die App ihre Dateien neu.
  e.respondWith(caches.open(VERSION).then(async c => {
    const r = await c.match(e.request, { ignoreSearch: true });
    if (r) return r;
    e.waitUntil(c.addAll(DATEIEN).catch(() => {}));
    return fetch(e.request);
  }));
});
