'use strict';

const appScope = new URL('./', location.href).href;
const CURRENT_VERSION = '0.3.3';
let installedManifest = null,
  updateRegistration = null,
  checkAt = null,
  availableManifest = null;
const ownCache = (key) => key.startsWith('epaper-studio-scope:' + encodeURIComponent(appScope) + ':');
const oldCaches = new Set([
  'epaper-studio-v020-afe2',
  'epaper-studio-v020-afe1',
  'epaper-studio-v020-shell',
  'epaper-studio-v021-shell',
]);
const updateIdle = () =>
  !busy &&
  !checkingConnection &&
  !refreshQueue.active &&
  !refreshQueue.pending &&
  !gate &&
  Date.now() >= cooldown;

function featureList() {
  const values = {
    'Web Bluetooth': !!navigator.bluetooth,
    記住已授權裝置: !!navigator.bluetooth?.getDevices,
    定位: !!navigator.geolocation,
    螢幕保持喚醒: !!navigator.wakeLock,
    'Service Worker': !!navigator.serviceWorker,
    IndexedDB: !!globalThis.indexedDB,
    'Web Worker': !!globalThis.Worker,
    Canvas: !!canvas.getContext,
    字型載入: !!document.fonts?.load,
    前景執行: !document.hidden,
  };
  $('browserFeatures').replaceChildren(
    ...Object.entries(values).map(([key, value]) => {
      const element = document.createElement('li');
      element.textContent = key + ' · ' + (value ? '可用' : '不可用');
      return element;
    }),
  );
}

function updateManagerUI() {
  changeText('updateCurrent', 'V' + CURRENT_VERSION);
  changeText('updateLatest', availableManifest ? 'V' + availableManifest.version : '尚未檢查');
  changeText(
    'updateBuild',
    installedManifest
      ? installedManifest.build +
          (installedManifest.commit ? ' · ' + installedManifest.commit.slice(0, 12) : '')
      : '開發工作樹',
  );
  changeText(
    'updateWorker',
    updateRegistration?.waiting
      ? '有更新待套用'
      : updateRegistration?.active
        ? '已啟用 · ' + (installedManifest?.serviceWorker || CURRENT_VERSION)
        : '尚未接管',
  );
  changeText('updateChecked', checkAt ? new Date(checkAt).toLocaleString() : '—');
  featureList();
}

async function clearBrowserShell() {
  if (!updateIdle()) throw Error('請等候設備操作完成');
  if (globalThis.caches) {
    await Promise.all(
      (await caches.keys()).map(async (key) => {
        if (ownCache(key)) {
          await caches.delete(key);
          return;
        }
        if (!oldCaches.has(key)) return;
        const cache = await caches.open(key);
        const entries = (await cache.keys()).filter((request) => request.url.startsWith(appScope));
        await Promise.all(entries.map((request) => cache.delete(request)));
        if (entries.length && !(await cache.keys()).length) await caches.delete(key);
      }),
    );
  }
  if (navigator.serviceWorker) {
    for (const registration of await navigator.serviceWorker.getRegistrations())
      if (
        registration.scope === appScope &&
        new URL(
          registration.active?.scriptURL ||
            registration.installing?.scriptURL ||
            registration.waiting?.scriptURL ||
            appScope,
        ).pathname.endsWith('/sw.js')
      )
        await registration.unregister();
  }
}
function reloadFlag(name, value) {
  const url = new URL(location.href);
  if (value == null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  location.replace(url.href);
}
function backupSettings() {
  studioDownload(
    'epaper-studio-settings.json',
    JSON.stringify(StudioCore.exportSettings(localStorage), null, 2),
    'application/json',
  );
}
async function resetSettings() {
  if (!updateIdle()) {
    changeText('updateMessage', '請等候設備操作完成');
    return;
  }
  if (!confirm('恢復 Studio 設定預設值？設備設定及本機資料快取會保留。')) return;
  if (confirm('重置前下載設定備份？')) backupSettings();
  for (const key of StudioCore.SETTINGS_KEYS) localStorage.removeItem(key);
  reloadFlag('reset', null);
}

function bindUpdateManager() {
  const message = (text) => changeText('updateMessage', text);
  const clearingNow = urlFlags.get('clearcache') === '1';
  if (!clearingNow && navigator.serviceWorker && /^https?:$/.test(location.protocol))
    navigator.serviceWorker
      .register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then((registration) => {
        updateRegistration = registration;
        updateManagerUI();
      })
      .catch((error) => message(StudioCore.normalizeError(error, 'CACHE').message));
  fetch('version.json', { cache: 'default' })
    .then((r) => (r.ok ? r.json() : null))
    .then((value) => {
      installedManifest = value;
      updateManagerUI();
    })
    .catch(() => {});
  const requested = urlFlags.get('v');
  if (requested && requested !== CURRENT_VERSION)
    message('此網址要求 V' + requested + '。已載入 V' + CURRENT_VERSION + '。');
  $('checkUpdate').onclick = async () => {
    checkAt = Date.now();
    try {
      const response = await fetch('version.json?nocache=1&check=' + checkAt, { cache: 'no-store' });
      if (!response.ok) throw Error('版本資料未取得');
      availableManifest = await response.json();
      await updateRegistration?.update();
      message(
        availableManifest.version === CURRENT_VERSION && availableManifest.build === installedManifest?.build
          ? '目前版本已是最新'
          : '新版資源可取得',
      );
    } catch (error) {
      message(StudioCore.normalizeError(error, 'UPDATE').message);
    }
    updateManagerUI();
  };
  $('applyUpdate').onclick = async () => {
    if (!updateIdle()) {
      message('請等候設備操作完成');
      return;
    }
    const waiting = updateRegistration?.waiting;
    if (waiting) {
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => {
          if (updateIdle()) reloadFlag('v', availableManifest?.version || CURRENT_VERSION);
          else message('更新已可用。操作完成後重新開啟頁面即可。');
        },
        { once: true },
      );
      waiting.postMessage({ type: 'APPLY' });
      message('正在套用更新');
    } else {
      message('重新向網絡檢查資源');
      reloadFlag('nocache', '1');
    }
  };
  $('clearAppCache').onclick = async () => {
    try {
      await clearBrowserShell();
      reloadFlag('nocache', '1');
    } catch (error) {
      message(error.message);
    }
  };
  $('clearDataCache').onclick = async () => {
    try {
      if (!updateIdle()) throw Error('請等候設備操作完成');
      const db = await database17();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('cache', 'readwrite'),
          store = tx.objectStore('cache');
        for (const key of ['wx', 'external', 'flight', 'rain', 'sat']) store.delete(key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      dataManager.clear();
      invalidateLocation();
      external = {};
      templateExternal = null;
      extStamp17 = 0;
      sourceStamp = null;
      appState.update(
        'sources',
        Object.fromEntries(Object.keys(appState.state.sources).map((id) => [id, null])),
      );
      message('已清除動態資料快取');
      requestPreview();
    } catch (error) {
      message(error.message);
    }
  };
  $('backupSettings').onclick = backupSettings;
  $('restoreSettings').onchange = async () => {
    const upload = $('restoreSettings').files[0];
    if (!upload) return;
    try {
      if (!updateIdle()) throw Error('請等候設備操作完成');
      if (upload.size > 2 * 1024 * 1024) throw Error('設定檔超出 2 MiB');
      const backup = JSON.parse(await upload.text());
      if (!confirm('套用匯入的 Studio 設定？')) return;
      StudioCore.importSettings(localStorage, backup);
      location.reload();
    } catch (error) {
      message(error.message);
    }
  };
  $('resetSettings').onclick = resetSettings;
  if (clearingNow) {
    const url = new URL(location.href);
    url.searchParams.delete('clearcache');
    history.replaceState(null, '', url.href);
    void clearBrowserShell()
      .then(() => reloadFlag('nocache', '1'))
      .catch((error) => message(error.message));
  } else if (urlFlags.get('reset') === '1') {
    const url = new URL(location.href);
    url.searchParams.delete('reset');
    history.replaceState(null, '', url.href);
    setTimeout(() => {
      navigate('device');
      openTab('updates');
      void resetSettings();
    }, 0);
  }
}
