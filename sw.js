/* global clients, caches, self */
const VERSION = '0.3.4';
const BUILD = 'studio-0.3.4-r1';
const scope = new URL(self.registration.scope);
const namespace = 'epaper-studio-scope:' + encodeURIComponent(scope.href) + ':';
const cacheName = namespace + BUILD;
const assets = [
  'index.html',
  'version.json',
  'afe.js',
  'studio/base.css',
  'studio/addendum.css',
  'studio/workspace.css',
  'studio/timeline.css',
  'studio/bootstrap.mjs',
  'studio/core/state.mjs',
  'studio/core/automation.mjs',
  'studio/core/refresh.mjs',
  'studio/core/settings.mjs',
  'studio/core/device.mjs',
  'studio/core/firmware.mjs',
  'studio/core/providers.mjs',
  'studio/core/geography.mjs',
  'studio/core/personal.mjs',
  'studio/core/macao-holidays.mjs',
  'studio/vendor/qrcode.js',
  'studio/rendering.js',
  'studio/bitmap.js',
  'studio/transfer.js',
  'studio/templates.js',
  'studio/template.schema.json',
  'studio/editors.js',
  'studio/lab.js',
  'studio/developer.js',
  'studio/firmware-manager.js',
  'studio/coastlines.js',
  'studio/regional-coastlines.js',
  'studio/presentation.js',
  'studio/geo-views.js',
  'studio/frame-renderer.js',
  'studio/app.js',
  'studio/runtime.js',
  'studio/source-products.js',
  'studio/image-editor.js',
  'studio/photo-worker.js',
  'studio/personal.js',
  'studio/layout-editor.js',
  'studio/updates.js',
  'studio/timeline.js',
  'studio/interface.js',
  'studio/fonts/studio-serif-tc.woff2',
  'studio/fonts/studio-ink-tc.woff2',
  'studio/fonts/studio-sans.woff2',
  'firmware/hardware_profiles/nrf52811-ssd1619-bwr.json',
  'firmware/ota/catalog.json',
  'firmware/ota/candidates.json',
].map((path) => new URL(path, scope).href);
const keys = new Set(assets);
const index = assets[0];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(assets.map((url) => new Request(url, { cache: 'reload' })));
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'APPLY' && event.source?.url?.startsWith(scope.href))
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const existing = await caches.keys();
      await Promise.all(
        existing
          .filter((key) => key.startsWith(namespace) && key !== cacheName)
          .map((key) => caches.delete(key)),
      );
      await clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== scope.origin) return;
  const canonical = new URL(url.pathname, url.origin).href;
  const page = request.mode === 'navigate' && (canonical === scope.href || canonical === index);
  const key = page ? index : canonical;
  if (!keys.has(key)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const client = !page && event.clientId ? await clients.get(event.clientId) : null;
      const flags = client ? new URL(client.url).searchParams : url.searchParams;
      const requestedVersion = flags.get('v');
      const force =
        url.searchParams.get('nocache') === '1' ||
        flags.get('nocache') === '1' ||
        (requestedVersion && requestedVersion !== VERSION);
      if (!force) {
        const saved = await cache.match(key);
        if (saved) return saved;
      }
      try {
        const response = await fetch(request, force ? { cache: 'reload' } : undefined);
        if (response.ok || !force) return response;
      } catch {
        // The installed shell is still available when an update check is offline.
      }
      return (await cache.match(key)) || Response.error();
    })(),
  );
});
