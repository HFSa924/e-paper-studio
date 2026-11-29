const CACHE = 'epaper-studio-v020-afe2';
const SHELL = [
  'index.html', 'afe.js', 'studio/addendum.css', 'studio/rendering.js', 'studio/bitmap.js',
  'studio/transfer.js', 'studio/templates.js', 'studio/editors.js', 'studio/lab.js',
  'studio/developer.js', 'studio/vendor/qrcode.js', 'firmware/hardware_profiles/nrf52811-ssd1619-bwr.json'
];
const assets = SHELL.map(path => new URL(path, self.registration.scope).href);
const indexUrl = assets[0];

self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(assets)).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('epaper-studio-') && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  const key = request.mode === 'navigate' ? indexUrl : url.href;
  if (!assets.includes(key)) return;

  event.respondWith(async function () {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(key, response.clone());
      return response;
    } catch {
      return await cache.match(key) || Response.error();
    }
  }());
});
