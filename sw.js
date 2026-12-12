const RELEASE = 'v7';
const CACHE_PREFIX = 'life-compass-42-';
const CACHE_NAME = CACHE_PREFIX + RELEASE;
const SCOPE = new URL(self.registration.scope);
const INDEX = new URL('index.html', SCOPE).href;
const ASSETS = [
  INDEX,
  new URL('rating-icons-v7.png', SCOPE).href,
  new URL('manifest.webmanifest?v=3', SCOPE).href,
  new URL('apple-touch-icon-v3.png', SCOPE).href,
  new URL('icon-192-v3.png', SCOPE).href,
  new URL('icon-512-v3.png', SCOPE).href,
];

async function cacheRelease() {
  const cache = await caches.open(CACHE_NAME);
  try {
    await cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' })));
    const html = await (await cache.match(INDEX)).text();
    if (!html.includes('<meta name="app-release" content="' + RELEASE + '">')) {
      throw new Error('The matching app release is not available yet');
    }
  } catch (error) {
    await caches.delete(CACHE_NAME);
    throw error;
  }
}

self.addEventListener('install', event => {
  // An update waits here until a page can safely switch.
  event.waitUntil(cacheRelease());
});

self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;

  const isAppPage = request.mode === 'navigate' &&
    (url.pathname === SCOPE.pathname || url.pathname === new URL(INDEX).pathname);
  const asset = isAppPage ? INDEX : url.href;
  if (!ASSETS.includes(asset)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(asset)) || fetch(request);
  })());
});
