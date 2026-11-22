/* ネットワーク優先、つながらない時だけキャッシュを使う。
 * （更新がすぐ反映されるように、キャッシュ優先にはしない） */
var CACHE = 'hikkoshi-v2';
var FILES = ['./', 'index.html', 'style.css', 'store.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon.svg'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  var origin = new URL(req.url).origin;
  if (req.method !== 'GET' || (origin !== location.origin && origin !== 'https://cdnjs.cloudflare.com')) return;
  e.respondWith(
    fetch(req).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (r) { return r || caches.match('./'); });
    })
  );
});
