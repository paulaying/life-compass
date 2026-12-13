const RELEASE = 'v13';
const CACHE_PREFIX = 'life-compass-42-';
const SCOPE = new URL(self.registration.scope);
const INDEX = new URL('index.html', SCOPE).href;
const BUNDLE_DIGESTS = {
  'drive-backup.js': '07b91b139e9adb4a21cd07b2721ba87db34f4c2b68feacd6898a5e29dbb813bb',
  'direction-data.js': '244da743bc89b3a337564bd02543695c678fe782cd5e6b052b508e0f966e51ae',
  'direction-ui.js': '7fd40041bc4e159c23df76f5fbf12e343d63db218cc46ca8f55ab60573b674d0',
  'direction.css': '67454cfd86c8c5a16d4ba4748941c748e595513d27d318dff5a141801de46400',
};
const STATIC_DIGESTS = {
  'index.html': 'e9f12b1e131eb2ca2bcb0725bec4f27ac23425c9558e592620df29870a6cced6',
  'rating-icons-v7.png': 'd7ca41f16d8d95b38f75ddd5b7e1df038f613ae2843500de7bbd254e76ce1fb6',
  'manifest.webmanifest?v=3': 'd058d5668da45068ca82855214d4e8956e218e2d4416e79def92da1783de55dd',
  'apple-touch-icon-v3.png': '052f6c4c041ac01fd10240ef9a17cfc41acb33fc7c0d8d867b34a87b75c837ad',
  'icon-192-v3.png': 'db501e4b484d681baa1946007fa0d24c1bb4f4f0689909cf9d0ad1e712084cc4',
  'icon-512-v3.png': '24e6f8a16838c3916ce0bd5faaecaa3e46e49130ccb191e4d43daf15a4b88416',
};
const signature = Object.values({...BUNDLE_DIGESTS, ...STATIC_DIGESTS})
  .map(digest => digest.slice(0, 12)).join('-');
const CACHE_NAME = CACHE_PREFIX + RELEASE + '-' + signature;
const bundles = new Map(Object.entries(BUNDLE_DIGESTS).map(([name, digest]) => [
  new URL(name + '?v=' + RELEASE.slice(1), SCOPE).href,
  digest,
]));
const assets = new Map(bundles);
for (const [name, digest] of Object.entries(STATIC_DIGESTS)) {
  assets.set(new URL(name, SCOPE).href, digest);
}

async function checkReleaseAsset(url, response) {
  if (!response?.ok) throw new Error('Missing app asset: ' + url);

  if (url === INDEX) {
    const html = await response.clone().text();
    const marker = '<meta name="app-release" content="' + RELEASE + '">';
    if (!html.includes(marker)) throw new Error('The app page is from another release');
  }

  const buffer = await crypto.subtle.digest('SHA-256', await response.arrayBuffer());
  const digest = Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
  if (digest !== assets.get(url)) throw new Error('The app bundle is from another release: ' + url);
}

async function cacheRelease() {
  const existing = (await caches.keys()).includes(CACHE_NAME);
  const cache = await caches.open(CACHE_NAME);
  // A worker-only patch can reuse the running version's cache. Revalidate any
  // missing or damaged entry before replacing it, keeping intact entries safe.
  if (existing) {
    await Promise.all([...assets.keys()].map(async url => {
      try {
        await checkReleaseAsset(url, await cache.match(url));
      } catch {
        const fresh = await fetch(url, { cache: 'reload' });
        await checkReleaseAsset(url, fresh.clone());
        await cache.put(url, fresh);
      }
    }));
    return;
  }

  try {
    const urls = [...assets.keys()];
    await cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })));
    await Promise.all(urls.map(async url => checkReleaseAsset(url, await cache.match(url))));
  } catch (error) {
    await caches.delete(CACHE_NAME);
    throw error;
  }
}

function inAppScope(url) {
  return url.origin === SCOPE.origin && url.pathname.startsWith(SCOPE.pathname);
}

async function appCaches() {
  const names = await caches.keys();
  return names.filter(name => name.startsWith(CACHE_PREFIX));
}

self.addEventListener('install', event => {
  event.waitUntil(cacheRelease());
});

self.addEventListener('message', event => {
  if (event.data !== 'ACTIVATE_UPDATE' || !event.source?.url) return;
  if (inAppScope(new URL(event.source.url))) event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // A second tab may still be editing inside the previous app version.
    const predecessors = (await appCaches()).filter(name => name !== CACHE_NAME);
    const obsolete = predecessors.slice(0, -1);
    await Promise.all(obsolete.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function serveAsset(asset) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(asset);
  if (cached) return cached;

  const response = await fetch(asset, { cache: 'reload' });
  await checkReleaseAsset(asset, response.clone());
  return response;
}

async function servePreviousBundle(url) {
  for (const name of (await appCaches()).reverse()) {
    const previous = await (await caches.open(name)).match(url);
    if (previous) return previous;
  }
  return Response.error();
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!inAppScope(url)) return;

  const isAppPage = request.mode === 'navigate' &&
    (url.pathname === SCOPE.pathname || url.pathname === new URL(INDEX).pathname);
  const asset = isAppPage ? INDEX : url.href;
  if (assets.has(asset)) {
    event.respondWith(serveAsset(asset));
    return;
  }

  // Older tabs can only load the exact version they started with.
  if (url.searchParams.has('v') && [...bundles.keys()].some(bundle => new URL(bundle).pathname === url.pathname)) {
    event.respondWith(servePreviousBundle(url.href));
  }
});
