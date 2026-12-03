/* Service Worker: macht den Musik-Garten offline nutzbar (Tablet ohne WLAN). Cache-Namen beginnen mit fmu- (Menü fs-, Klarinette fk-, Englisch fe-, Mathe fm-, Flauschi Land fl-:
   alle teilen eine Herkunft, jede App löscht nur ihre eigenen; „fmu-“ beginnt nicht mit „fm-“, Mathe lässt sie also in Ruhe).
   tools/build.mjs setzt SW ein: { version, cache, core: [...], music: [...], mcache }.
   - Seiten (index.html): zuerst aus dem Netz (höchstens 3 s), sonst aus dem Speicher. So kommt ein Update sofort an, und ohne Netz startet die App trotzdem.
   - Alles andere (Symbole, vendor/, assets/welt.bin): aus dem Speicher, sonst aus dem Netz und dann gespeichert.
   - Lieder (musik/*.mp3): eigener Speicher SW.mcache, bleibt bei Updates. Beim ersten Abspielen geladen; die Seite bittet außerdem mit
     der Nachricht 'prefetch' darum, alle Lieder im Hintergrund zu holen, damit sie offline da sind.
   Einstellungen liegen in localStorage und werden hier nie angefasst. */
'use strict';
const SW = {"version":"0.1.0","cache":"fmu-0.1.0-a44de6662e","core":["./","index.html","manifest.webmanifest","icons/icon.svg","icons/icon-192.png","icons/icon-512.png","assets/welt.bin","vendor/three-0.187.0/three.module.js","vendor/three-0.187.0/three.core.js"],"music":["musik/doni-doni-275d1752.mp3","musik/flauschi-4a5b42f7.mp3","musik/livas-fluffi-5521d2e6.mp3","musik/pingi-planschi-pinguin-06cc83b1.mp3","musik/wassalpaki-b2f4e587.mp3"],"mcache":"fmu-lieder-v1"};

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SW.cache).then(c => c.addAll(SW.core)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.indexOf('fmu-') === 0 && k !== SW.cache && k !== SW.mcache).map(k => caches.delete(k))))
    .then(() => caches.open(SW.mcache)).then(c => c.keys().then(ks => Promise.all(ks.filter(q => !SW.music.some(f => new URL(q.url).pathname.endsWith('/' + f))).map(q => c.delete(q)))))
    .then(() => self.clients.claim()));
});

// ganzes Lied in den Speicher (falls noch nicht da)
async function keep(c, key) {
  let full = await c.match(key); if (full) return full;
  const r = await fetch(key, { cache: 'no-store' }); if (!r.ok || r.status !== 200) return r;
  await c.put(key, r.clone()); return r;
}
// Browser fragen Audio in Teilen an (Range): Teil aus der ganzen gespeicherten Datei schneiden
async function music(req, url) {
  const c = await caches.open(SW.mcache);
  let full; try { full = await keep(c, url.pathname); } catch (err) { return new Response('', { status: 504 }); }
  if (full.status !== 200) return full;
  const range = req.headers.get('range'); if (!range) return full;
  const buf = await full.clone().arrayBuffer(), n = buf.byteLength, m = /bytes=(\d*)-(\d*)/.exec(range) || [];
  let a = m[1] ? +m[1] : 0, b = m[2] ? +m[2] : n - 1; if (!m[1] && m[2]) { a = Math.max(0, n - +m[2]); b = n - 1; }
  b = Math.min(b, n - 1); if (a > b) return new Response('', { status: 416, headers: { 'Content-Range': 'bytes */' + n } });
  return new Response(buf.slice(a, b + 1), { status: 206, headers: { 'Content-Type': 'audio/mpeg', 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': String(b - a + 1), 'Accept-Ranges': 'bytes' } });
}

self.addEventListener('message', e => {
  if (e.data === 'version' && e.source) e.source.postMessage({ sw: SW.version, cache: SW.cache });
  if (e.data === 'prefetch') {
    const base = new URL(self.registration.scope).pathname;
    e.waitUntil(caches.open(SW.mcache).then(async c => { for (const f of SW.music) { try { await keep(c, base + f); } catch (err) { return; } } }));
  }
});

function fromNet(req, ms) {
  return new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('timeout')), ms);
    fetch(req).then(r => { clearTimeout(t); ok(r); }, err => { clearTimeout(t); no(err); });
  });
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (/\/musik\/[^/]+\.mp3$/.test(url.pathname)) { e.respondWith(music(req, url)); return; }
  if (req.mode === 'navigate') {
    e.respondWith(fromNet(req, 3000).then(r => {
      if (r && r.ok) { const copy = r.clone(); caches.open(SW.cache).then(c => c.put(url.pathname, copy)); }
      return r;
    }).catch(() => caches.open(SW.cache).then(c => c.match(url.pathname)
      .then(m => m || (/\/(index\.html)?$/.test(url.pathname) ? c.match('./').then(x => x || c.match('index.html')) : null))))
      .then(r => r || new Response('<!DOCTYPE html><meta charset="utf-8"><p style="font:20px sans-serif;padding:30px">Offline und noch nicht gespeichert. Bitte einmal mit Internet öffnen.</p>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    return;
  }
  e.respondWith(caches.open(SW.cache).then(c => c.match(req, { ignoreSearch: true }).then(m => m || fetch(req).then(r => {
    if (r && r.ok) c.put(req, r.clone());
    return r;
  }))));
});
