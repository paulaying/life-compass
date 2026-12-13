'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { webcrypto } = require('node:crypto');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const workerCode = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const workerRelease = workerCode.match(/\bRELEASE\s*=\s*['"]([^'"]+)['"]/)?.[1];
const scope = 'https://paulaying.github.io/life-compass/';
const origin = new URL(scope).origin;
const shell = new URL('index.html', scope).href;

function mockWorker({ network, list = [] } = {}) {
  const listeners = new Map();
  const storage = new Map();
  const networkRequests = [];
  const deletedCaches = [];
  let skipped = 0;
  let claimed = 0;

  function requestUrl(request) {
    return new URL(typeof request === 'string' ? request : request.url, scope).href;
  }

  function open(name) {
    if (!storage.has(name)) storage.set(name, new Map());
    const entries = storage.get(name);
    return {
      async match(request) {
        return entries.get(requestUrl(request))?.clone();
      },
      async put(request, response) {
        entries.set(requestUrl(request), response.clone());
      },
      async addAll(requests) {
        const responses = await Promise.all(requests.map(request => fetchResource(request)));
        if (responses.some(response => !response.ok)) throw Error('Cannot cache asset');
        for (let index = 0; index < requests.length; index++) {
          entries.set(requestUrl(requests[index]), responses[index].clone());
        }
      },
    };
  }

  for (const name of list) open(name);
  async function fetchResource(request, options) {
    const url = requestUrl(request);
    networkRequests.push({ url, cache: options?.cache ?? request.cache });
    if (network) {
      const response = await network(url);
      if (response) return response;
    }
    const filename = new URL(url).pathname.slice(new URL(scope).pathname.length);
    const localFile = path.join(root, filename || 'index.html');
    if (!fs.existsSync(localFile)) return new Response('Missing', { status: 404 });
    const mime = {
      '.html': 'text/html',
      '.png': 'image/png',
      '.webmanifest': 'application/manifest+json',
      '.css': 'text/css',
      '.js': 'text/javascript',
    }[path.extname(localFile)];
    return new Response(fs.readFileSync(localFile), { headers: { 'Content-Type': mime || 'text/plain' } });
  }

  const fakeCaches = {
    open: async name => open(name),
    keys: async () => [...storage.keys()],
    async delete(name) {
      deletedCaches.push(name);
      return storage.delete(name);
    },
    async match(request) {
      for (const name of storage.keys()) {
        const response = await open(name).match(request);
        if (response) return response;
      }
    },
  };

  class BrowserRequest extends Request {
    constructor(request, init) {
      super(typeof request === 'string' ? requestUrl(request) : request, init);
    }
  }
  vm.runInNewContext(workerCode, {
    self: {
      registration: { scope },
      location: { origin, href: new URL('sw.js', scope).href },
      clients: { claim: async () => { claimed++; }, matchAll: async () => [] },
      skipWaiting: async () => { skipped++; },
      addEventListener: (name, fn) => listeners.set(name, fn),
    },
    caches: fakeCaches,
    fetch: fetchResource,
    Request: BrowserRequest,
    Response,
    URL,
    crypto: webcrypto,
    console,
  });

  function lifecycle(name, payload = {}) {
    let result;
    listeners.get(name)?.({ ...payload, waitUntil: promise => { result = promise; } });
    return result;
  }
  function request(relativeUrl = './', { method = 'GET', mode = 'navigate' } = {}) {
    let result;
    listeners.get('fetch')({
      request: { url: new URL(relativeUrl, scope).href, method, mode },
      respondWith: promise => { result = promise; },
    });
    return result;
  }

  return {
    lifecycle, request, networkRequests, deletedCaches, storage,
    get claimed() { return claimed; },
    get skipped() { return skipped; },
  };
}

test('release metadata matches in HTML and service worker', () => {
  assert.ok(workerRelease);
  assert.ok(page.includes('<meta name="app-release" content="' + workerRelease + '">'));
});

test('a complete release installs offline assets and waits before updates are applied', async () => {
  const worker = mockWorker();
  await worker.lifecycle('install');
  assert.equal(worker.skipped, 0);
  assert.equal(worker.claimed, 0);
  assert.equal(worker.networkRequests.filter(item => item.url === shell).length, 1);
  assert.ok(worker.networkRequests.every(item => ['reload', 'no-store'].includes(item.cache)));
  await worker.lifecycle('activate');
  assert.equal(worker.claimed, 1);
  const requestsAfterInstall = worker.networkRequests.length;
  assert.match(await (await worker.request()).text(), /app-release/);
  const manifest = await (await worker.request('manifest.webmanifest?v=3', { mode: 'same-origin' })).json();
  assert.ok(manifest.icons.length);
  assert.equal(worker.networkRequests.length, requestsAfterInstall);
});

test('partial release with a mismatched HTML version rejects and leaves the old release intact', async () => {
  const previous = 'life-compass-release-previous';
  const worker = mockWorker({
    list: [previous, 'direction-v7'],
    network: url => url === shell
      ? new Response(page.replace(workerRelease, 'partial-deployment'), {
        headers: { 'Content-Type': 'text/html' },
      })
      : undefined,
  });
  await assert.rejects(worker.lifecycle('install'));
  assert.equal(worker.skipped, 0);
  assert.equal(worker.claimed, 0);
  assert.deepEqual([...worker.storage.keys()], [previous, 'direction-v7']);
});

test('missing precache asset does not replace the active version', async () => {
  const previous = 'life-compass-release-previous';
  const worker = mockWorker({
    list: [previous],
    network: url => new URL(url).pathname.endsWith('manifest.webmanifest') ? new Response('Missing', { status: 404 }) : undefined,
  });
  await assert.rejects(worker.lifecycle('install'));
  assert.deepEqual([...worker.storage.keys()], [previous]);
  assert.equal(worker.skipped, 0);
});

test('failed network download leaves the cached active shell available offline', async () => {
  let offline = false;
  const worker = mockWorker({
    network() {
      if (offline) throw Error('offline');
    },
  });
  await worker.lifecycle('install');
  await worker.lifecycle('activate');
  offline = true;
  const requestsAfterInstall = worker.networkRequests.length;
  assert.equal(await (await worker.request()).text(), page);
  assert.equal(await (await worker.request('index.html?source=homescreen')).text(), page);
  assert.equal(worker.networkRequests.length, requestsAfterInstall);
});

test('the worker ignores non-app requests and unrelated caches', async () => {
  const worker = mockWorker({ list: ['direction-v7', 'other-site-tool'] });
  await worker.lifecycle('install');
  await worker.lifecycle('activate');
  assert.ok(worker.storage.has('direction-v7'));
  assert.ok(worker.storage.has('other-site-tool'));
  assert.equal(worker.request('https://example.com/index.html'), undefined);
  assert.equal(worker.request('/direction-practice/'), undefined);
  assert.equal(worker.request('./', { method: 'POST' }), undefined);
});

test('same HTML release with a stale JavaScript bundle is rejected', async () => {
  const prior = 'life-compass-42-v9-bundles-from-earlier-build';
  const worker = mockWorker({
    list: [prior],
    network: url => new URL(url).pathname.endsWith('direction-ui.js')
      ? new Response('window.directionOldBundle = true;', { headers: { 'Content-Type': 'text/javascript' } })
      : undefined,
  });
  await assert.rejects(worker.lifecycle('install'), /bundle is from another release/);
  assert.deepEqual([...worker.storage.keys()], [prior]);
});

test('only the scoped app can ask a pending worker to activate', async () => {
  const worker = mockWorker();
  await worker.lifecycle('install');
  await worker.lifecycle('message', { data: 'ACTIVATE_UPDATE', source: { url: origin + '/direction-practice/' } });
  await worker.lifecycle('message', { data: 'OTHER_MESSAGE', source: { url: scope } });
  await worker.lifecycle('message', { data: 'ACTIVATE_UPDATE' });
  assert.equal(worker.skipped, 0);
  await worker.lifecycle('message', { data: 'ACTIVATE_UPDATE', source: { url: scope } });
  assert.equal(worker.skipped, 1);
});

test('an open older tab can load its exact assets and never receive a newer bundle', async () => {
  const priorCache = 'life-compass-42-v8';
  const worker = mockWorker({ list: ['life-compass-42-v7', priorCache, 'direction-v7'] });
  worker.storage.get(priorCache).set(new URL('direction-ui.js?v=8', scope).href,
    new Response('previous bundle'));
  await worker.lifecycle('install');
  await worker.lifecycle('activate');
  assert.ok(worker.storage.has(priorCache));
  assert.ok(worker.storage.has('direction-v7'));
  assert.deepEqual(worker.deletedCaches, ['life-compass-42-v7']);
  assert.equal(await (await worker.request('direction-ui.js?v=8', { mode: 'no-cors' })).text(), 'previous bundle');
  const requestsAfterInstall = worker.networkRequests.length;
  const obsolete = await worker.request('direction-ui.js?v=7', { mode: 'no-cors' });
  assert.equal(obsolete.type, 'error');
  assert.equal(worker.networkRequests.length, requestsAfterInstall);
});

function mockPage({ initiallyControlled = true, waiting = false } = {}) {
  const workers = new EventTarget();
  const registration = new EventTarget();
  const document = new EventTarget();
  const window = new EventTarget();
  const status = { textContent: '' };
  const offlineStatus = { textContent: '' };
  const mockFields = {
    updateStatus: status,
    offlineStatus,
    importFile: { files: [] },
  };
  const client = {
    document,
    window,
    navigator: { serviceWorker: workers, onLine: true },
    location: { protocol: 'https:', reload: () => { client.reloads++; } },
    $: id => mockFields[id],
    hasLogDraft: () => client.logDraft,
    CompassDirection: { hasPendingChanges: () => client.directionDraft },
    CompassDrive: { hasPendingChanges: () => client.driveBusy },
    driveBusy: false,
    reviewDirty: false,
    startDateDirty: false,
    logDraft: false,
    directionDraft: false,
    reloads: 0,
    checks: 0,
    activation: [],
  };

  document.visibilityState = 'visible';
  workers.controller = initiallyControlled ? {} : null;
  workers.ready = Promise.resolve(registration);
  workers.register = async (url, options) => {
    assert.equal(url, './sw.js');
    assert.equal(options.updateViaCache, 'none');
    return registration;
  };
  registration.update = async () => { client.checks++; };

  const pendingWorker = { postMessage: message => client.activation.push(message) };
  if (waiting) registration.waiting = pendingWorker;
  const from = page.indexOf('let registration;');
  const to = page.indexOf('CompassDirection.initialize();', from);
  assert.ok(from > 0 && to > from);
  const context = vm.createContext(client);
  vm.runInContext(page.slice(from, to), context);
  return {
    client,
    registration,
    status,
    offlineStatus,
    mockFields,
    async start() {
      await vm.runInContext('initializeOfflineApp()', context);
      await new Promise(resolve => setImmediate(resolve));
    },
    reevaluate() { vm.runInContext('applyUpdateWhenSafe()', context); },
    appForeground() {
      document.visibilityState = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
    },
    controllerChanged() {
      workers.controller = {};
      registration.waiting = null;
      workers.dispatchEvent(new Event('controllerchange'));
    },
  };
}

test('first installation does not reload, and foreground checks for updates', async () => {
  const app = mockPage({ initiallyControlled: false });
  await app.start();
  assert.equal(app.client.checks, 1);
  assert.match(app.offlineStatus.textContent, /離線快取已就緒/);
  app.controllerChanged();
  assert.equal(app.client.reloads, 0);
  app.appForeground();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.client.checks, 2);
});

test('an available release waits for a daily draft, then activates and reloads once', async () => {
  const app = mockPage({ waiting: true });
  app.client.logDraft = true;
  await app.start();
  assert.deepEqual(app.client.activation, []);
  assert.match(app.status.textContent, /新版已就緒/);
  app.client.logDraft = false;
  app.reevaluate();
  app.reevaluate();
  assert.deepEqual(app.client.activation, ['ACTIVATE_UPDATE']);
  app.controllerChanged();
  assert.equal(app.client.reloads, 1);
  app.controllerChanged();
  assert.equal(app.client.reloads, 1);
});

test('activating from another tab defers local reload while review or start date is unsaved', async () => {
  const app = mockPage();
  await app.start();
  app.client.reviewDirty = true;
  app.client.startDateDirty = true;
  app.controllerChanged();
  assert.equal(app.client.reloads, 0);
  assert.match(app.status.textContent, /新版已就緒/);
  app.client.reviewDirty = false;
  app.reevaluate();
  assert.equal(app.client.reloads, 0);
  app.client.startDateDirty = false;
  app.reevaluate();
  assert.equal(app.client.reloads, 1);
});

test('unfinished direction work is protected through a reload and inactive tabs defer switching', async () => {
  const app = mockPage();
  await app.start();
  app.client.document.visibilityState = 'hidden';
  app.client.directionDraft = true;
  app.controllerChanged();
  assert.equal(app.client.reloads, 0);
  assert.match(app.status.textContent, /新版已就緒/);
  app.client.directionDraft = false;
  app.reevaluate();
  assert.equal(app.client.reloads, 0);
  app.appForeground();
  assert.equal(app.client.reloads, 1);
});

test('a failed update check keeps the current tab and retries when the browser comes online', async () => {
  const app = mockPage();
  app.registration.update = async () => {
    app.client.checks++;
    throw Error('offline');
  };
  await app.start();
  assert.equal(app.client.checks, 1);
  assert.equal(app.client.reloads, 0);
  assert.deepEqual(app.client.activation, []);
  app.registration.update = async () => { app.client.checks++; };
  app.client.window.dispatchEvent(new Event('online'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.client.checks, 2);
  assert.equal(app.client.reloads, 0);
});

test('a worker-only reinstall can reuse a complete cache while offline', async () => {
  let offline = false;
  const worker = mockWorker({network() {
    if (offline) throw new Error('offline');
  }});
  await worker.lifecycle('install');
  const requestCount = worker.networkRequests.length;
  offline = true;
  await worker.lifecycle('install');
  assert.equal(worker.networkRequests.length, requestCount);
  assert.deepEqual(worker.deletedCaches, []);
  assert.equal(await (await worker.request()).text(), page);
});

test('a failed repair never deletes an existing release or damages its offline shell', async () => {
  let offline = false;
  const worker = mockWorker({network() {
    if (offline) throw new Error('offline');
  }});
  await worker.lifecycle('install');
  const saved = [...worker.storage.values()][0];
  saved.delete(new URL('rating-icons-v7.png', scope).href);
  offline = true;
  await assert.rejects(worker.lifecycle('install'), /offline/);
  assert.deepEqual(worker.deletedCaches, []);
  assert.equal(await (await worker.request()).text(), page);
  offline = false;
  await worker.lifecycle('install');
  assert.ok(saved.has(new URL('rating-icons-v7.png', scope).href));
});

test('a stale HTML body with a matching release number is rejected', async () => {
  const worker = mockWorker({
    network: url => url === shell ? new Response(page + '<!-- stale -->') : undefined,
  });
  await assert.rejects(worker.lifecycle('install'), /another release/);
  assert.equal(worker.storage.size, 0);
});

test('a wrong PNG body with a 200 response cannot replace the installed app', async () => {
  const previous = 'life-compass-42-v8';
  const worker = mockWorker({
    list: [previous],
    network: url => url.endsWith('rating-icons-v7.png') ? new Response('<html>not found</html>') : undefined,
  });
  await assert.rejects(worker.lifecycle('install'), /another release/);
  assert.deepEqual([...worker.storage.keys()], [previous]);
});
