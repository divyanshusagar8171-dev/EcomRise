const CACHE = 'ecomrise-v18-intelligence';

const FILES = [
  './',
  './index.html',
  './manifest.json',
  './ecomrise-logo.svg',
  './icon-192(1).png',
  './icon-512(1).png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(key =>
          key.startsWith('ecomrise-') && key !== CACHE
        ).map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (
    event.request.method === 'GET' &&
    new URL(event.request.url).origin === self.location.origin
  ) {
    event.respondWith(
      fetch(event.request).catch(() =>
        caches.match(event.request)
          .then(response => response || Response.error())
      )
    );
  }
});
