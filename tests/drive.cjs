// NODE_PATH=../qa-deps/node_modules node --test tests/drive.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const {webcrypto} = require('node:crypto');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInContext} = require('node:vm');
const {setTimeout: delay} = require('node:timers/promises');
const {JSDOM} = require('jsdom');

const source = filename => readFileSync(join(__dirname, '..', filename), 'utf8');
const clientId = '123456789012-testfixture.apps.googleusercontent.com';
const token = 'test-drive-access-token';
const driveScope = 'https://www.googleapis.com/auth/drive.file';
const photo = 'data:image/jpeg;base64,/9j/2Q==';
const day = '2026-12-13';
const record = note => ({scores: [0, 3, null, null, null], note, photo});
const snapshot = (note = 'local note') => ({ version: 2, start: day, logs: {[day]: record(note)}, reviews: {} });

async function until(condition, description) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return;
    await delay(10);
  }
  assert.fail(description);
}

function createFixture(t, {initial, files = [], upload, listError, downloadError} = {}) {
  const page = new JSDOM(source('index.html'), {
    url: 'https://paulaying.github.io/life-compass/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  const w = page.window;
  t.after(() => w.close());
  const context = page.getInternalVMContext();
  const run = code => runInContext(code, context);
  const el = id => w.document.getElementById(id);
  w.scrollTo = () => {};
  const setTimeout = w.setTimeout.bind(w);
  w.setTimeout = (callback, ms, ...args) => setTimeout(callback, ms === 2000 ? 5 : ms, ...args);
  w.structuredClone = structuredClone;
  w.AbortSignal = AbortSignal;
  w.AbortController = AbortController;
  Object.defineProperty(w, 'crypto', {value: webcrypto, configurable: true});
  w.Blob = Blob;
  w.TextEncoder = TextEncoder;
  w.TextDecoder = TextDecoder;
  if (initial) {
    w.localStorage.setItem('life-compass-v2', typeof initial === 'string' ? initial : JSON.stringify(initial));
  }
  let online = true;
  Object.defineProperty(w.navigator, 'onLine', {get: () => online, configurable: true});
  const setOnline = value => {
    online = value;
    w.dispatchEvent(new w.Event(value ? 'online' : 'offline'));
  };
  const requests = [];
  const authorizeCalls = [];
  let oauthClient;
  w.google = {accounts: {oauth2: {
    initTokenClient(options) {
      oauthClient = options;
      return {requestAccessToken: args => authorizeCalls.push(args)};
    },
    hasGrantedAllScopes(response, scope) {
      return response.scope.split(' ').includes(scope);
    },
    revoke(_token, callback) {
      callback?.({successful: true});
    },
  }}};
  const grant = (changes = {}) => oauthClient.callback({access_token: token, expires_in: '3600', scope: driveScope, ...changes});
  w.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const method = options.method ?? 'GET';
    requests.push({url, method, options});
    assert.equal(url.origin, 'https://www.googleapis.com');
    if (!online) throw Error('mock offline');
    if (method === 'POST' || method === 'PATCH') {
      if (upload) return upload({url, method, options});
      const metadata = JSON.parse(options.body.split('\r\n\r\n')[1].split('\r\n')[0]);
      return Response.json({...metadata, id: 'new-snapshot-' + requests.length, createdTime: '2026-12-13T03:00:00Z'});
    }
    if (url.searchParams.get('alt') === 'media') {
      if (downloadError) return new Response('', {status: downloadError});
      const file = files.find(file => url.pathname.endsWith('/' + file.id));
      return file ? Response.json(file.data) : new Response('', {status: 404});
    }
    if (listError) return new Response('', {status: listError});
    return Response.json({files: files.map(({data, ...meta}) => meta)});
  };
  for (const script of w.document.scripts) {
    run(script.src ? source(new URL(script.src).pathname.split('/').pop()) : script.textContent);
  }
  const save = note => {
    w._driveTestNote = note;
    return run(`commitState(validate({...state, logs: {...state.logs, ['${day}']: {
      scores: [0,3,null,null,null], note: window._driveTestNote, photo: '${photo}'
    }}}))`);
  };
  return {w, run, el, requests, authorizeCalls, grant, save, setOnline};
}

const uploads = fixture => fixture.requests.filter(({method}) => method === 'POST' || method === 'PATCH');

const previous = data => ({
  id: 'cloud-previous',
  name: '生活羅盤備份-2026-12-12.json',
  modifiedTime: '2026-12-12T03:00:00Z',
  createdTime: '2026-12-12T03:00:00Z',
  data,
});

test('a local save performs no Drive requests before authorization', async t => {
  const fixture = createFixture(t);
  assert.equal(fixture.save('private note'), true);
  await delay(20);
  assert.equal(fixture.requests.length, 0);
  assert.equal(fixture.authorizeCalls.length, 0);
  assert.match(fixture.w.localStorage.getItem('life-compass-v2'), /private note/);
});

async function authorize(fixture, changes) {
  fixture.run("show('settings')");
  const field = fixture.el('driveClientId');
  if (field) {
    field.value = clientId;
    field.dispatchEvent(new fixture.w.Event('change'));
  }
  fixture.el('driveConnect').click();
  await until(() => fixture.authorizeCalls.length === 1, 'Google authorization should be requested by the button');
  fixture.grant(changes);
}

test('authorization checks existing backups and a later local save creates a private snapshot', async t => {
  const fixture = createFixture(t);
  fixture.w.localStorage.setItem('life-compass-weekly-access-v1', 'test-weekly-passcode');
  await authorize(fixture);
  await until(() => fixture.requests.some(({method}) => method === 'GET'), 'should list cloud copies');
  assert.equal(uploads(fixture).length, 0);
  assert.equal(fixture.save('private note'), true);
  await until(() => uploads(fixture).length === 1, 'should automatically upload after a local save');
  const [{url, method, options}] = uploads(fixture);
  assert.equal(method, 'POST');
  assert.equal(url.searchParams.get('uploadType'), 'multipart');
  const body = typeof options.body === 'string' ? options.body : await options.body.text();
  assert.match(body, /private note/);
  assert.ok(body.includes(photo));
  assert.doesNotMatch(body, /test-weekly-passcode|test-drive-access-token/);
  assert.ok(!Object.values(fixture.w.localStorage).includes(token));
});

test('a fresh device does not upload an empty replacement when Drive already has a snapshot', async t => {
  const fixture = createFixture(t, {files: [previous(snapshot('cloud note'))]});
  await authorize(fixture);
  await until(() => fixture.requests.some(({method}) => method === 'GET'), 'should list cloud copies');
  await delay(40);
  assert.equal(uploads(fixture).length, 0);
  assert.doesNotMatch(fixture.w.localStorage.getItem('life-compass-v2'), /cloud note/);
});

test('offline edits are kept locally and backed up when the device returns online', async t => {
  const fixture = createFixture(t);
  await authorize(fixture);
  await until(() => fixture.requests.some(({method}) => method === 'GET'), 'should list cloud copies');
  fixture.setOnline(false);
  assert.equal(fixture.save('offline note'), true);
  await delay(40);
  assert.equal(uploads(fixture).length, 0);
  assert.match(fixture.w.localStorage.getItem('life-compass-v2'), /offline note/);
  fixture.setOnline(true);
  await until(() => uploads(fixture).length === 1, 'should retry after an online event');
});

test('invalid or denied OAuth result does not send data to Google Drive', async t => {
  const fixture = createFixture(t, {initial: snapshot()});
  await authorize(fixture, {error: 'access_denied', access_token: undefined, scope: ''});
  await delay(40);
  assert.equal(fixture.requests.length, 0);
  assert.match(fixture.w.localStorage.getItem('life-compass-v2'), /local note/);
});

test('a failed cloud listing does not treat Drive as empty', async t => {
  const fixture = createFixture(t, {initial: snapshot(), listError: 503});
  await authorize(fixture);
  await until(() => fixture.requests.some(({method}) => method === 'GET'), 'should attempt to list cloud copies');
  await delay(40);
  assert.equal(uploads(fixture).length, 0);
  assert.match(fixture.w.localStorage.getItem('life-compass-v2'), /local note/);
});

test('cloud restore downloads a selected version, requires confirmation, and restores the photo', async t => {
  const fixture = createFixture(t, {files: [previous(snapshot('cloud note'))]});
  await authorize(fixture);
  await until(() => [...fixture.el('driveFiles').options].some(item => item.value === 'cloud-previous'), 'backup should be selectable');
  fixture.el('driveFiles').value = 'cloud-previous';
  fixture.el('driveFiles').dispatchEvent(new fixture.w.Event('change'));
  fixture.el('driveRestore').click();
  await until(() => !fixture.el('importPreview').hidden, 'download should open the existing merge preview');
  assert.doesNotMatch(fixture.w.localStorage.getItem('life-compass-v2'), /cloud note/);
  fixture.el('confirmImport').click();
  assert.match(fixture.w.localStorage.getItem('life-compass-v2'), /cloud note/);
  assert.equal(JSON.parse(fixture.w.localStorage.getItem('life-compass-v2')).logs[day].photo, photo);
});

test('a corrupt cloud backup cannot be staged or change local data', async t => {
  const fixture = createFixture(t, {initial: snapshot(), files: [previous({version: 2, logs: 'invalid'})]});
  await authorize(fixture);
  await until(() => [...fixture.el('driveFiles').options].some(item => item.value === 'cloud-previous'), 'backup should be selectable');
  fixture.el('driveFiles').value = 'cloud-previous';
  fixture.el('driveFiles').dispatchEvent(new fixture.w.Event('change'));
  fixture.el('driveRestore').click();
  await until(() => fixture.requests.some(({url}) => url.searchParams.get('alt') === 'media'), 'should try to download');
  await delay(40);
  assert.equal(fixture.el('importPreview').hidden, true);
  assert.match(fixture.w.localStorage.getItem('life-compass-v2'), /local note/);
});

test('a rejected upload keeps the local change and pauses until Google is reconnected', async t => {
  const fixture = createFixture(t, {initial: snapshot(), upload: () => new Response('', {status: 401})});
  await authorize(fixture);
  await until(() => uploads(fixture).length === 1, 'should attempt the first snapshot');
  await delay(25);
  const before = fixture.requests.length;
  assert.equal(fixture.save('new local note'), true);
  await delay(40);
  assert.equal(fixture.requests.length, before);
  assert.match(fixture.w.localStorage.getItem('life-compass-v2'), /new local note/);
  assert.equal(fixture.el('driveConnect').disabled, false);
});

test('a device that sees an existing backup must explicitly confirm backing up its divergent data', async t => {
  const fixture = createFixture(t, {initial: snapshot(), files: [previous(snapshot('other device note'))]});
  await authorize(fixture);
  await until(() => !fixture.el('driveUpload').disabled, 'manual backup becomes available');
  assert.equal(fixture.save('different note'), true);
  await delay(30);
  assert.equal(uploads(fixture).length, 0);
  fixture.el('driveUpload').click();
  await until(() => uploads(fixture).length === 1, 'explicit backup should create a snapshot');
  await until(() => !fixture.el('driveUpload').disabled, 'manual upload finishes');
  assert.equal(fixture.save('later change'), true);
  await until(() => uploads(fixture).length === 2, 'later local edit should back up automatically');
  assert.ok(uploads(fixture).every(({method, url}) => method === 'POST' && url.pathname === '/upload/drive/v3/files'));
  assert.ok([...fixture.el('driveFiles').options].some(item => item.value === 'cloud-previous'));
});

test('a Drive restore rejected with 401 releases the connection for a new authorization', async t => {
  const fixture = createFixture(t, {files: [previous(snapshot('cloud note'))], downloadError: 401});
  await authorize(fixture);
  await until(() => [...fixture.el('driveFiles').options].some(item => item.value === 'cloud-previous'), 'backup should be selectable');
  fixture.el('driveFiles').value = 'cloud-previous';
  fixture.el('driveFiles').dispatchEvent(new fixture.w.Event('change'));
  fixture.el('driveRestore').click();
  await until(() => !fixture.el('driveConnect').disabled, 'should offer to reconnect after restore loses authorization');
  assert.equal(fixture.el('importPreview').hidden, true);
  assert.doesNotMatch(fixture.w.localStorage.getItem('life-compass-v2'), /cloud note/);
});
