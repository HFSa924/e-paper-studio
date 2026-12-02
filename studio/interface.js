'use strict';

const workspaceContext = {
  daily: ['content', '編輯日程與待辦'],
  weekly: ['content', '編輯週曆日程'],
  note: ['content', '編輯便箋'],
  weather: ['sources', '設定天氣與位置'],
  rain17: ['live17', '設定降雨雷達'],
  sat17: ['live17', '設定衛星雲圖'],
  flight17: ['live17', '設定航班雷達'],
  solar17: ['live17', '設定天文資料'],
  count17: ['live17', '設定紀念日'],
  variable: ['templateEditor', '編輯自訂模板'],
  image: ['imageEditor', '開啟圖片編輯'],
};

const changeText = (id, value) => {
  const element = $(id);
  if (element && element.textContent !== value) element.textContent = value;
};

function workspacePanel(id) {
  return $(id)?.closest('[data-panel]');
}

function navigate(view, scroll = true) {
  const target = $('view-' + view);
  if (!target) return;
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'location');
    else button.removeAttribute('aria-current');
  }
  if (view === 'studio' && !workspacePanel('design').open) openTab('design', false);
  if (scroll) {
    if (view === 'home') window.scrollTo(0, 0);
    else target.scrollIntoView({ block: 'start' });
  }
}

function openTab(tab, scroll = true) {
  const panel = workspacePanel(tab);
  if (!panel) return;
  panel.open = true;
  if (scroll) panel.scrollIntoView({ block: 'start' });
}

function onPanelOpen(tab) {
  if (tab === 'templateEditor') {
    refreshTemplateFields();
    paintLayoutEditor(true);
  }
  if (tab === 'display') {
    fillDisplay16();
    updateZoom16();
  }
  if (tab === 'updates') updateManagerUI();
  updateUI();
}

function enterLab() {
  if (cfg.template !== 'lab') {
    previousTemplate = cfg.template;
    draftProfile = { ...activeProfile };
  }
  setTemplate('lab');
  updateLab();
  navigate('home');
}

function exitLab() {
  if (cfg.template === 'lab' || cfg.template === 'test') setTemplate(previousTemplate || 'info18');
  openTab('design');
}

let editorPageShown = null;
let holidaySummaryKey = '';
function updateWorkspaceEditor(page) {
  if (page !== editorPageShown) {
    editorPageShown = page;
    changeText('editPageName', StudioCore.PAGE_NAMES[page] || '設備測試');
    for (const element of document.querySelectorAll('[data-page-settings]'))
      element.hidden = !element.dataset.pageSettings.split(' ').includes(page);
    const [panel, label] = workspaceContext[page] || [];
    const details = $('editPageDetails');
    details.hidden = !panel;
    if (panel) {
      details.textContent = label;
      details.onclick = () => openTab(panel);
    }
  }
  if (page !== 'calendar') return;
  const month = calendarMonthFor(now());
  const key = dateStr(month).slice(0, 7) + cfg.macaoHolidays + cfg.language;
  if (key === holidaySummaryKey) return;
  holidaySummaryKey = key;
  const summary = $('calendarHolidays');
  if (!cfg.macaoHolidays) {
    summary.replaceChildren();
    return;
  }
  const year = month.getFullYear();
  if (!StudioCore.hasMacaoHolidays(year)) {
    changeText('calendarHolidays', year + ' 年的澳門假期尚未收錄。');
    return;
  }
  const holidays = StudioCore.macaoHolidaysInMonth(year, month.getMonth() + 1);
  const source = document.createElement('a');
  source.href = StudioCore.macaoHolidaySource(year);
  source.textContent = '澳門政府假期表';
  source.target = '_blank';
  source.rel = 'noopener';
  summary.replaceChildren(
    holidays.length ? holidays.map(({ day, name }) => day + ' 日 ' + name[cfg.language === 'en' ? 1 : 0]).join('、') : '本月無公眾假期。',
    ' ', source,
  );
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
  $('labSend').disabled = $('pageEditorSend').disabled = $('send').disabled;
  $('calendarReset').disabled = !ready || locked;
  $('nativeClock').disabled = !ready || locked;
  $('sync').disabled = fetching;
  $('progress').hidden = !busy || !runInfo;
  afeUI(ready, locked);
  if (workspacePanel('firmwareManager').open) updateFirmwareManager(ready, locked);
  if (workspacePanel('developer').open) developerUI(connected, locked);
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
  const selectedPage = Object.hasOwn(StudioCore.PAGE_NAMES, currentPage) ? currentPage : '';
  if ($('homePage').value !== selectedPage) $('homePage').value = selectedPage;
  $('addCurrentPage').disabled = !selectedPage || studioPrivateTemplate(currentPage) ||
    preferences.entries.length >= StudioCore.MAX_SEGMENTS;
  updateWorkspaceEditor(currentPage);
  const flightBatch = currentPage === 'flight17' ? flightBatch20() : null;
  $('flightPager').hidden = !(flightBatch?.pages > 1);
  if (flightBatch) changeText('flightPageText', flightPageLabel20(flightBatch));
  const entry = preferences.entries.find((item) => item.id === state.playback.segment);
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
  updateTimelineControls();
  for (const [key, name] of Object.entries(sourceLabels)) {
    const source = state.sources[key],
      fetched = productFor(key)?.fetched;
    let value = sourceStates[source?.state] || (fetched ? '快取 · ' + stamp17(fetched) : '未同步');
    if (!enabledSource(key)) value = '已停用';
    if (fetched && Date.now() - fetched > (maxAge[key] || 60) * 60000)
      value = '過期快取 · ' + stamp17(fetched);
    changeText('home-health-' + key, value);
  }
  if (workspacePanel('device').open || workspacePanel('lab').open || gate) {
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
  if (workspacePanel('templateEditor').open) paintLayoutEditor();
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
  timelineTarget = null;
  automationGeneration++;
  refreshQueue.cancelPending((job) => job.auto);
  saveAutomation();
  foregroundLoop.wake();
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
  const diagnostic = new Option('設備測試', '');
  diagnostic.disabled = true;
  $('homePage').replaceChildren(diagnostic, ...entries.map(([id, name]) => new Option(name, id)));
  $('homePage').onchange = () => setTemplate($('homePage').value);
  $('addCurrentPage').onclick = () => {
    addTimelineSegment(previewSelection || cfg.template);
    navigate('automation');
  };
  bindTimeline();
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
      setTemplate(page);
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
  for (const panel of document.querySelectorAll('[data-panel]'))
    panel.addEventListener('toggle', () => {
      if (panel.open) onPanelOpen(panel.dataset.panel);
    });
  for (const b of document.querySelectorAll('[data-template]'))
    b.onclick = () => {
      if (!isDiagnostic()) previousTemplate = cfg.template;
      setTemplate(b.dataset.template);
      navigate('home');
    };
  $('showLabPreview').onclick = enterLab;
  $('labBack').onclick = exitLab;
  $('goPreview').onclick = () => navigate('home');
  $('openPageEditor').onclick = () => openTab(
    { variable: 'templateEditor', image: 'imageEditor' }[previewSelection || cfg.template] || 'design',
  );
  $('pageEditorSend').onclick = () => {
    navigate('home');
    void syncAndSend();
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
  bindFirmwareManager();
  bindLab();
  bindSafe();
  bindDisplay16();
  bindImageEditor();
  bindPersonal();
  bindLayoutEditor();
  bindUpdateManager();
  bindNavigation();
  appState.subscribe(() => updateUI());
  cfg.auto = preferences.auto;
  appState.update('location', { label: cfg.city, key: key17() });
  setTemplate(cfg.template);
  navigate(urlFlags.get('debug') === '1' ? 'device' : 'home', false);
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
