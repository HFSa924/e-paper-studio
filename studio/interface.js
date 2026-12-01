'use strict';

const titles = {
  home: ['桌面資訊', '查看墨水屏畫面與更新狀態。'],
  studio: ['工作室', '設計 400 × 300 墨水屏畫面。'],
  automation: ['自動化', '管理播放清單、更新時刻和重連。'],
  data: ['資料中心', '管理定位、資料來源與個人內容。'],
  device: ['設備', '查看設備能力、校準屏幕及管理更新。'],
};
const tabView = {
  design: 'studio',
  templateEditor: 'studio',
  display: 'studio',
  imageEditor: 'studio',
  sources: 'data',
  live17: 'data',
  content: 'data',
  lab: 'device',
  device: 'device',
  developer: 'device',
  updates: 'device',
};
let activeView = 'home';
const activeTab = { studio: 'design', data: 'sources', device: 'device' };
const changeText = (id, value) => {
  const element = $(id);
  if (element && element.textContent !== value) element.textContent = value;
};

function navigate(view) {
  if (!Object.hasOwn(titles, view)) return;
  activeView = view;
  for (const item of document.querySelectorAll('.main-view')) item.hidden = item.id !== 'view-' + view;
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  changeText('viewTitle', titles[view][0]);
  changeText('viewDescription', titles[view][1]);
  const panel = $('previewCard');
  if (view === 'home') $('homePreviewSlot').previousElementSibling.prepend(panel);
  if (view === 'studio') $('studioPreview').prepend(panel);
  if (view !== 'device' && cfg.template === 'lab') {
    setTemplate(previousTemplate || 'info18');
  }
  if (view === 'studio' || view === 'data' || view === 'device') openTab(activeTab[view], false);
  if (window.scrollY > 0) window.scrollTo(0, 0);
  updateUI();
}

function openTab(tab, switchView = true) {
  const view = tabView[tab];
  if (!view) return;
  activeTab[view] = tab;
  if (switchView && activeView !== view) navigate(view);
  for (const el of document.querySelectorAll('#view-' + view + ' .section')) el.hidden = el.id !== tab;
  for (const el of document.querySelectorAll('#view-' + view + ' [data-tab]'))
    el.classList.toggle('active', el.dataset.tab === tab);
  if (tab === 'templateEditor') {
    refreshTemplateFields();
    paintLayoutEditor();
  }
  if (tab === 'display') {
    fillDisplay16();
    updateZoom16();
  }
  if (tab === 'updates') updateManagerUI();
  if (tab === 'lab') $('labPreviewSlot').append($('previewCard'));
}

function enterLab() {
  if (cfg.template !== 'lab') {
    previousTemplate = cfg.template;
    draftProfile = { ...activeProfile };
  }
  openTab('lab');
  setTemplate('lab');
  $('labPreviewSlot')?.append($('previewCard'));
  updateLab();
}

function exitLab(tab = 'design') {
  if (cfg.template === 'lab') setTemplate(previousTemplate || 'info18');
  if (tab === 'home') navigate('home');
  else openTab(tab);
}

function choosePreview(page) {
  manualPendingGeneration++;
  refreshQueue.cancelPending((job) => !job.auto);
  previewSelection = Object.hasOwn(StudioCore.PAGE_NAMES, page) ? page : null;
  if (previewSelection) render();
}

const phaseText = {
  DISCONNECTED: '未連接',
  SCANNING: '選取設備',
  CONNECTING: '連接中',
  DISCOVERING: '讀取設備',
  READY: '已連接',
  RECONNECTING: '重新連接',
  ERROR: '連接失敗',
};
const sourceLabels = { weather: '天氣', flight: '航班', rain: '雷達', satellite: '雲圖' };
const sourceStates = {
  idle: '等候更新',
  loading: '讀取中',
  refreshing: '更新中',
  ok: '已更新',
  empty: '0 架 · 覆蓋未知',
  coverage: '超出覆蓋',
  limited: '限流',
  denied: '存取遭拒',
  error: '讀取失敗',
};
let phaseUi = '',
  refreshUiKey = '';

function updateUI() {
  const state = appState.state,
    connected = !!(device?.gatt?.connected && ch);
  const ready = readyDevice(),
    locked = busy || checkingConnection || Date.now() < cooldown;
  const currentPage = previewSelection || cfg.template;
  const phase = phaseText[state.device.phase] || phaseText.DISCONNECTED;
  if (phaseUi !== phase) {
    phaseUi = phase;
    changeText('connBadge', phase);
  }
  $('connBadge').classList.toggle('ok', ready);
  changeText('connect', connected ? '斷開設備' : '連接設備');
  $('connect').disabled = checkingConnection || busy;
  $('reconnect').disabled = connected || checkingConnection || busy || (!device && !deviceId17);
  $('send').disabled =
    !ready || busy || !!refreshQueue.pending || (currentPage === 'variable' && templateRenderError);
  changeText('send', refreshQueue.pending ? '已排隊' : '傳送');
  $('labSend').disabled = $('send').disabled;
  $('calendarReset').disabled = !ready || locked;
  $('nativeClock').disabled = !ready || locked;
  $('sync').disabled = fetching;
  $('progress').hidden = !busy || !runInfo;
  afeUI(ready, locked);
  if (activeView === 'device' || activeTab.device === 'developer') developerUI(connected, locked);
  else {
    $('devReboot').disabled = true;
    $('devFactory').disabled = true;
    $('devRawSend').disabled = true;
  }
  changeText('devName', connected ? device.name : '—');
  changeText('version', version === null ? '—' : '0x' + version.toString(16));
  changeText('driver', driver === null ? '—' : '0x' + pad(driver.toString(16)));
  changeText('mtu', connected ? mtu + (newProtocol ? ' / RLE' : ' / Legacy') : '—');
  changeText('config', configHex || '—');
  changeText('homeDevice', connected ? device.name : state.device.name || '尚未連接設備');
  changeText('homeLocation', cfg.city || '未設定');
  changeText('homeSync', sourceStamp ? stamp17(sourceStamp) : '—');
  const requested = state.screen.requested,
    reported = state.screen.reported;
  const label = (record) =>
    record
      ? [StudioCore.PAGE_NAMES[record.page] || record.page, record.detail, stamp17(record.time)]
          .filter(Boolean)
          .join(' · ')
      : '—';
  changeText('homeRequested', label(requested));
  changeText('homeReported', reported ? label(reported) : requested ? '刷新指令已送出' : '—');
  let due = state.playback.due,
    seconds = Math.ceil((due - Date.now()) / 1000);
  if (seconds > 0) changeText('homeDue', Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒');
  else changeText('homeDue', state.playback.note || '已暫停');
  changeText('nextSync', state.playback.note || '');
  changeText('lastSend', label(requested));
  changeText(
    'previewLabel',
    '本機預覽 · ' + (StudioCore.PAGE_NAMES[lastPreviewPage || currentPage] || '測試圖'),
  );
  if ($('homePage').value !== currentPage && Object.hasOwn(StudioCore.PAGE_NAMES, currentPage))
    $('homePage').value = currentPage;
  const flightBatch = currentPage === 'flight17' ? flightBatch20() : null;
  $('flightPager').hidden = !(flightBatch?.pages > 1);
  if (flightBatch) changeText('flightPageText', flightPageLabel20(flightBatch));
  const entry = preferences.entries.find((item) => item.id === state.playback.current);
  const nextEntry = preferences.entries.find((item) => item.id === state.playback.next);
  changeText(
    'rotationStatus18',
    [
      safeMode ? '安全模式' : state.playback.note,
      entry ? '目前 ' + (entry.label || StudioCore.PAGE_NAMES[entry.template]) : '',
      nextEntry ? '下一頁 ' + (nextEntry.label || StudioCore.PAGE_NAMES[nextEntry.template]) : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );
  for (const id of ['quickStart19', 'start19'])
    $(id).disabled = safeMode || (state.playback.enabled && preferences.rotation);
  for (const id of ['quickStop19', 'stop19']) $(id).disabled = !preferences.auto || safeMode;
  for (const [key, name] of Object.entries(sourceLabels)) {
    const source = state.sources[key],
      fetched = productFor(key)?.fetched;
    let value = sourceStates[source?.state] || (fetched ? '快取 · ' + stamp17(fetched) : '未同步');
    if (!enabledSource(key)) value = '已停用';
    if (fetched && Date.now() - fetched > (maxAge[key] || 60) * 60000)
      value = '過期快取 · ' + stamp17(fetched);
    changeText('home-health-' + key, value);
  }
  if (activeView === 'device' || gate) {
    const key = [
      cooldown > Date.now() ? Math.ceil((cooldown - Date.now()) / 1000) : 0,
      refreshLog.total,
      refreshLog.history.at(-1)?.time,
      busy,
      runInfo?.stage,
      !!gate,
      preferences.protection,
      cfg.refreshMode,
    ].join('|');
    if (key !== refreshUiKey) {
      refreshUiKey = key;
      refreshUI();
    }
  }
  if (activeView === 'studio' && activeTab.studio === 'templateEditor') paintLayoutEditor();
}

function selectElement(options, value, handler) {
  const element = document.createElement('select');
  for (const [id, label] of options) element.add(new Option(label, id));
  element.value = value;
  element.onchange = () => handler(element.value);
  return element;
}

function automationChanged({ reset = false } = {}) {
  if (reset) playlist.reset();
  automaticDue = 0;
  automationGeneration++;
  refreshQueue.cancelPending((job) => job.auto);
  saveAutomation();
  foregroundLoop.wake();
}
function movePlaylist(from, to) {
  const array = preferences.entries;
  if (from < 0 || to < 0 || from >= array.length || to >= array.length || from === to) return;
  const [item] = array.splice(from, 1);
  array.splice(to, 0, item);
  playlistUI();
  automationChanged();
}

function playlistUI() {
  const root = $('rotationList18');
  root.replaceChildren();
  preferences.entries.forEach((entry, index) => {
    const item = document.createElement('div'),
      row = document.createElement('div');
    item.className = 'playlist-item';
    row.className = 'row';
    item.dataset.entry = entry.id;
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = entry.enabled;
    check.setAttribute('aria-label', '啟用 ' + StudioCore.PAGE_NAMES[entry.template]);
    check.onchange = () => {
      entry.enabled = check.checked;
      automationChanged();
    };
    const name = document.createElement('strong');
    name.textContent = entry.label || StudioCore.PAGE_NAMES[entry.template];
    name.draggable = true;
    name.ondragstart = (event) => event.dataTransfer.setData('text/plain', entry.id);
    item.ondragover = (event) => event.preventDefault();
    item.ondrop = (event) => {
      event.preventDefault();
      movePlaylist(
        preferences.entries.findIndex((source) => source.id === event.dataTransfer.getData('text/plain')),
        index,
      );
    };
    const button = (text, handler, disabled = false) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.disabled = disabled;
      b.onclick = handler;
      return b;
    };
    row.append(
      check,
      name,
      button('↑', () => movePlaylist(index, index - 1), index === 0),
      button('↓', () => movePlaylist(index, index + 1), index === preferences.entries.length - 1),
    );
    const details = document.createElement('details'),
      summary = document.createElement('summary'),
      grid = document.createElement('div');
    summary.textContent = entry.dwell + ' 分停留 · ' + entry.refresh + ' 分更新';
    grid.className = 'form-row';
    function addControl(title, input) {
      const label = document.createElement('label');
      label.textContent = title;
      label.append(input);
      grid.append(label);
    }
    for (const [key, title] of [
      ['dwell', '停留（分）'],
      ['refresh', '刷新週期（分）'],
      ['source', '資料週期（分）'],
    ]) {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '1';
      input.max = '180';
      input.value = entry[key];
      input.onchange = () => {
        entry[key] = StudioCore.clamp(input.value, 1, 180, 5);
        input.value = entry[key];
        summary.textContent = entry.dwell + ' 分停留 · ' + entry.refresh + ' 分更新';
        automationChanged();
      };
      addControl(title, input);
    }
    const label = document.createElement('input');
    label.maxLength = 40;
    label.value = entry.label;
    label.onchange = () => {
      entry.label = label.value.trim();
      name.textContent = entry.label || StudioCore.PAGE_NAMES[entry.template];
      automationChanged();
    };
    addControl('自訂名稱', label);
    addControl(
      '屏幕主題',
      selectElement(
        [
          ['', '沿用模板'],
          ['light', '淺色'],
          ['dark', '深色'],
          ['hybrid', '混合'],
        ],
        entry.theme,
        (value) => {
          entry.theme = value;
          automationChanged();
        },
      ),
    );
    addControl(
      '播放條件',
      selectElement(
        [
          ['always', '不限'],
          ['day', '日間'],
          ['night', '夜間'],
          ['weekday', '工作日'],
          ['weekend', '週末'],
          ['rain', '已確認覆蓋的雷達有回波'],
        ],
        entry.when,
        (value) => {
          entry.when = value;
          automationChanged();
        },
      ),
    );
    addControl(
      '顏色',
      selectElement(
        [
          ['', '沿用模板'],
          ['yes', '黑白紅'],
          ['no', '黑白'],
        ],
        entry.options.accent || '',
        (value) => {
          if (value) entry.options.accent = value;
          else delete entry.options.accent;
          automationChanged();
        },
      ),
    );
    details.append(
      summary,
      grid,
      button('從清單移除', () => {
        preferences.entries.splice(index, 1);
        playlistUI();
        automationChanged();
      }),
    );
    item.append(row, details);
    root.append(item);
  });
}

function bindPreferences() {
  const controls = {
    consoleTheme: 'theme',
    smartConnectMode: 'connectMode',
    smartGps: 'gpsOnConnect',
    smartSend: 'sendOnConnect',
    smartRemember: 'remember',
    smartResume: 'resume',
    locationLock: 'lockLocation',
    locationDistance: 'distance',
    locationFrequency: 'gpsMinutes',
    locationLevel: 'nameLevel',
    protectionPreset: 'protection',
    shufflePlaylist: 'shuffle',
    loopPlaylist: 'loop',
  };
  function updateTheme() {
    document.documentElement.dataset.consoleTheme = preferences.theme;
  }
  for (const [id, key] of Object.entries(controls)) {
    const e = $(id);
    if (e.type === 'checkbox') e.checked = preferences[key];
    else e.value = preferences[key];
    e.onchange = () => {
      const value =
        e.type === 'checkbox'
          ? e.checked
          : e.type === 'number'
            ? Math.max(+e.min, Math.min(+e.max, Number(e.value) || +e.min))
            : e.value;
      preferences[key] = value;
      if (key === 'theme') updateTheme();
      if (key === 'remember' && !value) {
        deviceId17 = '';
        save17();
      }
      if (key === 'lockLocation') locationGeneration++;
      if (key === 'protection') refreshUiKey = '';
      saveAutomation();
      foregroundLoop.wake();
    };
  }
  updateTheme();
  $('recentLocations').replaceChildren(
    new Option('近期位置', ''),
    ...preferences.recent.map((item, i) => new Option(item.name, String(i))),
  );
  $('recentLocations').onchange = () => {
    if ($('recentLocations').value === '') return;
    const item = preferences.recent[+$('recentLocations').value];
    if (item) {
      opt17.locMode17 = 'manual';
      $('locMode17').value = 'manual';
      save17();
      setLoc17(item.lat, item.lon, item.name);
    }
  };
  const entries = Object.entries(StudioCore.PAGE_NAMES);
  $('addPlaylistPage').replaceChildren(...entries.map(([id, name]) => new Option(name, id)));
  $('homePage').replaceChildren(...entries.map(([id, name]) => new Option(name, id)));
  $('homePage').onchange = () => choosePreview($('homePage').value);
  $('addPlaylistItem').onclick = () => {
    if (preferences.entries.length >= 48) return;
    const id = 'page-' + (crypto.randomUUID?.() || Date.now().toString(36));
    preferences.entries.push({
      id,
      template: $('addPlaylistPage').value,
      enabled: true,
      label: '',
      dwell: 5,
      refresh: 5,
      source: 15,
      when: 'always',
      theme: '',
      options: {},
    });
    playlistUI();
    automationChanged();
  };
  playlistUI();
  for (const id of ['quickStart19', 'start19']) $(id).onclick = () => setRun19(true, true);
  for (const id of ['quickStop19', 'stop19']) $(id).onclick = () => setRun19(false);
  for (const [key, id] of [
    [-1, 'prevPage'],
    [1, 'nextPage'],
  ])
    $(id).onclick = () => {
      playlist.jump(key);
      automaticDue = 0;
      foregroundLoop.wake();
    };
  for (const key of Object.keys(OPT17)) {
    const e = $(key);
    if (!e) continue;
    if (e.type === 'checkbox') e.checked = !!opt17[key];
    else e.value = opt17[key];
    e.onchange = () => {
      opt17[key] = e.type === 'checkbox' ? e.checked : e.value;
      if (key === 'autoConnect17' && opt17[key]) {
        manualStop17 = false;
        recoverAt17 = 0;
      }
      if (key === 'locMode17') locationGeneration++;
      const ids = { radius17: 'flight', flightUrl17: 'flight', radarZoom17: 'rain', satUrl17: 'satellite' };
      if (ids[key]) dataManager.cancel((id) => id === ids[key]);
      if (ids[key] === 'flight') flightPreviewIndex = 0;
      if (['flightPick17', 'flightMin17', 'flightHeading17'].includes(key) && productFor('flight')) {
        flightPreviewIndex = 0;
        void loadVisibleFlightRoutes20();
      }
      save17();
      requestPreview();
      foregroundLoop.wake();
    };
  }
  for (const key of [
    'digit18',
    'minute18',
    'rotate18',
    'night18',
    'geo18',
    'radarSource18',
    'hkoRange18',
    'satRange18',
  ]) {
    const e = $(key);
    if (e.type === 'checkbox') e.checked = key === 'rotate18' ? preferences.rotation : !!opt18[key];
    else e.value = opt18[key];
    e.onchange = () => {
      opt18[key] = e.type === 'checkbox' ? e.checked : e.value;
      if (key === 'rotate18') preferences.rotation = e.checked;
      const product = ['radarSource18', 'hkoRange18'].includes(key)
        ? 'rain'
        : key === 'satRange18'
          ? 'satellite'
          : null;
      if (product) {
        dataManager.cancel((id) => id === product);
        const page = product === 'rain' ? 'rain17' : 'sat17';
        if ((previewSelection || cfg.template) === page) void syncData17(page);
      }
      $('hkoRange18').disabled = opt18.radarSource18 === 'rv';
      save18();
      automationChanged();
      requestPreview();
    };
  }
  $('hkoRange18').disabled = opt18.radarSource18 === 'rv';
  $('flightPrev').onclick = () => moveFlightPreview20(-1);
  $('flightNext').onclick = () => moveFlightPreview20(1);
  $('favorite17').onchange = () => {
    const value = $('favorite17').value;
    if (!value) return;
    const [lat, lon, name] = value.split(',');
    opt17.locMode17 = 'manual';
    $('locMode17').value = 'manual';
    save17();
    setLoc17(+lat, +lon, name);
  };
  $('locate17').onclick = () => {
    opt17.locMode17 = 'auto';
    $('locMode17').value = 'auto';
    save17();
    void locate21(true);
  };
  for (const [id, page] of [
    ['flightFetch17', 'flight17'],
    ['rainFetch17', 'rain17'],
    ['satFetch17', 'sat17'],
  ])
    $(id).onclick = () => {
      choosePreview(page);
      void syncData17(page);
    };
  $('rainFrame17').onchange = () => selectRadarFrame(Number($('rainFrame17').value));
  $('rainPlay17').onclick = () => {
    radarPlaying = !radarPlaying;
    changeText('rainPlay17', radarPlaying ? '暫停預覽' : '預覽動畫');
  };
  $('gateway19').value = gateway19;
  $('gateway19').onchange = () => {
    gateway19 = $('gateway19').value.trim();
    save19();
  };
  $('gatewayDefault20').onclick = () => {
    gateway19 = DEFAULT_GATE20;
    $('gateway19').value = gateway19;
    save19();
  };
  $('gatewayTest20').onclick = async () => {
    try {
      const url = new URL('health', gateway19.replace(/\/?$/, '/'));
      const data = await getJson(url, { directOnly: true });
      changeText('gatewayStatus20', 'Gateway ' + data.version + ' · 服務可達');
    } catch (error) {
      changeText('gatewayStatus20', StudioCore.normalizeError(error, 'Gateway').message);
    }
  };
  $('probe19').onclick = () =>
    Promise.allSettled(['flight', 'rain', 'satellite'].map((id) => fetchProduct(id, { force: true })));
  for (const key of ['mode', 'polarity', 'grid', 'map']) {
    const e = $('geo20' + key);
    if (e.type === 'checkbox') e.checked = geo20[key];
    else e.value = geo20[key];
    e.onchange = () => {
      geo20[key] = e.type === 'checkbox' ? e.checked : e.value;
      save20();
      requestPreview();
    };
  }
}

function bindNavigation() {
  for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => navigate(b.dataset.view);
  for (const b of document.querySelectorAll('[data-tab]'))
    b.onclick = () => (b.dataset.tab === 'lab' ? enterLab() : exitLab(b.dataset.tab));
  for (const b of document.querySelectorAll('[data-template]'))
    b.onclick = () => setTemplate(b.dataset.template);
  $('labBack').onclick = () => {
    exitLab();
    navigate('studio');
  };
  for (const [id, className] of [
    ['pixelToggle', 'pixels'],
    ['paperToggle', 'paper'],
  ]) {
    $(id).onclick = () => {
      const enabled = $('canvasSlot').firstElementChild.classList.toggle(className);
      $(id).setAttribute('aria-pressed', String(enabled));
    };
  }
  $('previewFull').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if ($('previewCard').requestFullscreen) await $('previewCard').requestFullscreen();
      else document.querySelector('#previewCard').classList.toggle('preview-expanded');
    } catch {}
  };
}

async function startStudio() {
  for (const [key, name] of Object.entries(sourceLabels)) {
    const row = document.createElement('li'),
      label = document.createElement('span'),
      value = document.createElement('span');
    label.textContent = name;
    value.id = 'home-health-' + key;
    row.append(label, value);
    $('homeHealth').append(row);
  }
  for (const id of fields) {
    const element = $(id);
    if (!element) continue;
    if (element.type === 'checkbox') element.checked = id === 'auto' ? preferences.auto : !!cfg[id];
    else element.value = cfg[id];
    element.addEventListener(
      ['checkbox', 'select-one', 'file'].includes(element.type) ? 'change' : 'input',
      () => changeField(id),
    );
  }
  $('connect').onclick = () => connect();
  $('reconnect').onclick = () => {
    manualStop17 = false;
    recoverAt17 = 0;
    void reconnect17(true);
  };
  $('send').onclick = syncAndSend;
  $('sync').onclick = () => syncData17(previewSelection || cfg.template, { force: true });
  bindPreferences();
  bindLabAddendum();
  bindTemplateEditor();
  bindDeveloper();
  bindLab();
  bindSafe();
  bindDisplay16();
  bindImageEditor();
  bindPersonal();
  bindLayoutEditor();
  bindUpdateManager();
  $('assetSlot').append($('assetFormat').closest('details'), $('png'));
  bindNavigation();
  appState.subscribe(() => updateUI());
  cfg.auto = preferences.auto;
  appState.update('location', { label: cfg.city, key: key17() });
  setTemplate(cfg.template);
  navigate(urlFlags.get('debug') === '1' ? 'device' : 'home');
  if (urlFlags.get('debug') === '1') openTab('developer');
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      refreshQueue.cancelPending((job) => job.auto);
      void keep17();
      return;
    }
    automaticDue = 0;
    requestPreview();
    foregroundLoop.wake();
  });
  window.addEventListener('online', () => {
    requestPreview();
    foregroundLoop.wake();
  });
  foregroundLoop.start();
  void loadDisplayFonts();
  void hydrate17().catch((error) => log('快取 · ' + StudioCore.normalizeError(error, 'cache').message));
  globalThis.studioReady = true;
}
