'use strict';

const CompassDrive = (() => {
  const api = 'https://www.googleapis.com';
  const scope = 'https://www.googleapis.com/auth/drive.file';
  const idKey = 'life-compass-drive-client';
  const receiptKey = 'life-compass-drive-receipt';
  const fields = 'id,name,createdTime,appProperties';
  let activeClient = '';
  let expiresAt = 0;
  let accessToken = '';
  let files = [];
  let enabled = false;
  let busy = false;
  let timer;
  let expirationTimer;
  let sdk;
  let lastHash = '';
  let backupTime = '';

  const controls = id => document.getElementById(id);
  const status = message => { controls('driveStatus').textContent = message; };

  function remember(key, value) {
    try { localStorage.setItem(key, value); } catch { /* Backups work without persisted setup. */ }
  }

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function receipt() {
    try { return JSON.parse(read(receiptKey)); } catch { return null; }
  }

  function snapshot() {
    if (storageLoadFailed || read(KEY) !== storedLife) return '';
    const hasEntries = Object.keys(state.logs).length || Object.keys(state.reviews).length ||
      Object.values(state.combinedTasks ?? {}).some(Boolean) || state.logAlternates?.length ||
      state.reviewAlternates?.length || state.direction?.daily.length || state.direction?.dailyAlternates?.length || state.direction?.activities.length ||
      Object.values(state.direction?.tasks ?? {}).some(Boolean);
    return hasEntries ? JSON.stringify({version: 2, ...state}) : '';
  }

  function render() {
    controls('driveClientId').disabled = busy || Boolean(accessToken);
    controls('driveConnect').disabled = busy || Boolean(accessToken);
    controls('driveDisconnect').disabled = busy || !accessToken;
    controls('driveUpload').disabled = busy || !accessToken || !snapshot();
    controls('driveRestore').disabled = busy || !accessToken || !controls('driveFiles').value;
    controls('driveLast').textContent = backupTime ?
      '最近確認的備份：' + new Date(backupTime).toLocaleString('zh-TW') : '';
  }

  function showFiles() {
    const select = controls('driveFiles');
    const previous = select.value;
    select.replaceChildren(new Option('選擇備份版本', ''));
    for (const file of files) {
      select.add(new Option(new Date(file.createdTime).toLocaleString('zh-TW') + ' · ' + file.name, file.id));
    }
    if (files.some(file => file.id === previous)) select.value = previous;
  }

  function clearSession() {
    accessToken = '';
    expiresAt = 0;
    activeClient = '';
    enabled = false;
    files = [];
    lastHash = '';
    clearTimeout(timer);
    clearTimeout(expirationTimer);
    showFiles();
  }

  function loadSdk() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    if (!sdk) {
      sdk = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.onload = resolve;
        script.onerror = () => { script.remove(); reject(Error()); };
        document.head.append(script);
      }).catch(error => { sdk = null; throw error; });
    }
    return sdk;
  }

  async function request(path, options = {}) {
    if (!accessToken || Date.now() >= expiresAt) throw Object.assign(Error(), {status: 401});
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(api + path, {
        ...options, signal: controller.signal, redirect: 'error', credentials: 'omit', cache: 'no-store',
        headers: {...options.headers, Authorization: 'Bearer ' + accessToken}
      });
      if (!accessToken || Date.now() >= expiresAt) throw Object.assign(Error(), {status: 401});
      if (!response.ok) throw Object.assign(Error(), {status: response.status});
      return options.asText ? await response.text() : await response.json();
    } finally { clearTimeout(deadline); }
  }

  function report(error) {
    if (error.status === 401) {
      clearSession();
      status('Google 授權已到期，請重新連結。尚未備份的紀錄仍在這台裝置。');
    } else if (error.status === 403) {
      status('Google Drive 拒絕存取。請確認 Drive API 已啟用、帳戶授權和剩餘空間。');
    } else {
      status('無法完成 Google Drive 操作。紀錄仍在本機，可稍後重試。');
    }
  }

  async function list() {
    const query = new URLSearchParams({
      q: "trashed = false and appProperties has { key='lifeCompassBackup' and value='1' }",
      fields: 'nextPageToken,files(' + fields + ')',
      orderBy: 'createdTime desc',
      pageSize: '25',
      spaces: 'drive',
    });
    const result = await request('/drive/v3/files?' + query);
    if (!Array.isArray(result.files) || (!result.files.length && result.nextPageToken)) throw Error();
    return result.files;
  }

  async function onAuthorized(response, clientId) {
    if (!response?.access_token || response.error || !(Number(response.expires_in) > 20) ||
        !window.google.accounts.oauth2.hasGrantedAllScopes(response, scope)) {
      busy = false;
      status('未授權 Google Drive 檔案存取。');
      render();
      applyUpdateWhenSafe();
      return;
    }
    accessToken = response.access_token;
    expiresAt = Date.now() + Math.max(0, Number(response.expires_in) - 20) * 1000;
    expirationTimer = setTimeout(() => {
      report({status: 401});
      render();
    }, expiresAt - Date.now());
    activeClient = clientId;
    remember(idKey, clientId);
    try {
      files = await list();
      const previous = receipt();
      const newest = files[0];
      const deviceFile = previous?.clientId === clientId && newest?.id === previous.fileId ? newest : null;
      enabled = files.length === 0 || Boolean(deviceFile);
      lastHash = deviceFile?.appProperties?.sha256 || '';
      backupTime = files[0]?.createdTime || '';
      showFiles();
      status(enabled ? '已連結 Google Drive。儲存後會自動備份。' :
        '找到雲端備份。請先預覽還原，或按「立即備份」以目前紀錄建立新版本。');
    } catch (error) {
      clearSession();
      report(error);
    } finally {
      busy = false;
      render();
      schedule();
      applyUpdateWhenSafe();
    }
  }

  function connect() {
    if (busy || accessToken) return;
    const clientId = controls('driveClientId').value.trim();
    if (!/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(clientId)) {
      controls('driveClientId').closest('details').open = true;
      controls('driveClientId').focus();
      status('請先填入生活羅盤的 Google OAuth 網頁用戶端 ID。');
      return;
    }
    if (!window.google?.accounts?.oauth2) {
      status('正在載入 Google 授權，載入後請再點一次連結。');
      loadSdk().then(() => status('已載入 Google 授權，請點選連結。'))
        .catch(() => status('無法載入 Google 授權，請確認網路後重試。'));
      return;
    }
    busy = true;
    render();
    status('等待 Google 授權…');
    function popupError() {
      busy = false;
      status('Google 授權視窗未完成，請再試一次。');
      render();
      applyUpdateWhenSafe();
    }
    try {
      window.google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope, include_granted_scopes: false,
        callback: response => onAuthorized(response, clientId),
        error_callback: popupError,
      }).requestAccessToken({prompt: ''});
    } catch { popupError(); }
  }

  async function upload(manual = false) {
    if (!accessToken || busy || (!enabled && !manual)) return;
    const raw = snapshot();
    if (!raw) return;
    if (!navigator.onLine) {
      status('目前離線。紀錄已存本機，恢復連線後會重試已啟用的自動備份。');
      return;
    }
    busy = true;
    render();
    status('正在備份到 Google Drive…');
    try {
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))),
        byte => byte.toString(16).padStart(2, '0')).join('');
      let file = files.find(entry => entry.appProperties?.sha256 === hash);
      if (hash !== lastHash || !file) {
        if (!file) {
          const boundary = 'life-compass-' + crypto.randomUUID();
          const metadata = {
            name: 'life-compass-' + new Date().toISOString().replace(/:/g, '-') + '.json',
            mimeType: 'application/json',
            appProperties: {lifeCompassBackup: '1', sha256: hash},
          };
          const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
            JSON.stringify(metadata) + '\r\n--' + boundary +
            '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + raw + '\r\n--' + boundary + '--';
          file = await request('/upload/drive/v3/files?uploadType=multipart&fields=' + encodeURIComponent(fields), {
            method: 'POST', headers: {'Content-Type': 'multipart/related; boundary=' + boundary}, body,
          });
          if (!file.id || !file.createdTime) throw Error();
          files = [file, ...files].slice(0, 25);
          showFiles();
        }
        lastHash = hash;
        remember(receiptKey, JSON.stringify({clientId: activeClient, fileId: file.id, createdTime: file.createdTime}));
      }
      backupTime = file.createdTime;
      enabled = true;
      status('已備份到 Google Drive。');
    } catch (error) { report(error); } finally {
      busy = false;
      render();
      if (snapshot() !== raw) schedule();
      applyUpdateWhenSafe();
    }
  }

  function schedule() {
    clearTimeout(timer);
    render();
    if (!enabled || !accessToken || busy || !snapshot()) return;
    status(navigator.onLine ? '有變更待確認備份…' : '目前離線，變更尚未備份。');
    timer = setTimeout(() => upload(), 2000);
  }

  async function restore() {
    const id = controls('driveFiles').value;
    if (busy || !accessToken || !files.some(file => file.id === id)) return;
    busy = true;
    render();
    try {
      await CompassDirection.restoreCloud(() => request('/drive/v3/files/' + encodeURIComponent(id) + '?alt=media',
        {asText: true}), () => { enabled = true; }, report);
    } finally {
      busy = false;
      render();
      applyUpdateWhenSafe();
    }
  }

  function initialize() {
    controls('driveClientId').value = read(idKey) || controls('driveClientId').value;
    backupTime = receipt()?.createdTime || '';
    if (controls('driveClientId').value) loadSdk().catch(() => {});
    controls('driveConnect').onclick = connect;
    controls('driveDisconnect').onclick = () => {
      clearSession();
      status('已停止此分頁的自動備份。既有雲端檔案可在 Google Drive 查看。');
      render();
      applyUpdateWhenSafe();
    };
    controls('driveUpload').onclick = () => upload(true);
    controls('driveFiles').onchange = render;
    controls('driveRestore').onclick = restore;
    window.addEventListener('online', schedule);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && enabled) schedule();
    });
    render();
  }

  return {initialize, schedule, render, hasPendingChanges: () => busy};
})();
