/* Reader (web): çevrimdışı çalışma. Uygulama dosyaları ilk açılışta saklanır; büyük motorlar
   (Excel / Word / PDF, WebAssembly) ilk kullanıldıklarında saklanır. Belgeler buradan geçmez. */
var VERSION = '__VERSION__';
var CACHE = 'reader-' + VERSION;
var CORE = __CORE__;
var LAZY = __LAZY__; // büyük motorlar: arka planda, kurulumu bekletmeden

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(CORE).then(function () { LAZY.forEach(function (u) { c.match(u).then(function (h) { if (!h) c.add(u).catch(function () { }); }); }); });
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('reader-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.indexOf(new URL(self.registration.scope).pathname) !== 0) return;
  var isPage = req.mode === 'navigate';
  e.respondWith(caches.open(CACHE).then(function (c) {
    // sayfalar ?id=… ile açılır: sorgu kısmını yok say
    return c.match(req, { ignoreSearch: isPage }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res.ok && res.type === 'basic') c.put(isPage ? url.pathname : req, res.clone());
        return res;
      });
    });
  }));
});
