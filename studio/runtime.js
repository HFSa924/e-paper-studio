'use strict';

const appState = new StudioCore.AppStore();
const preferences = StudioCore.loadSettings(localStorage);
const urlFlags = new URLSearchParams(location.search);
const safeMode = urlFlags.get('safe') === '1';
const playlist = new StudioCore.Playlist();
const latency = new StudioCore.LatencyEstimate();
let previewSelection = null;
let manualPendingGeneration = 0;
let armedRecovery = false,
  recoveryTimePending = false,
  firstConnected = false,
  checkingConnection = false;
let reconnectFailures = 0,
  reconnectJob = null,
  automationGeneration = 0;
let currentAutoJob = null,
  automaticDue = 0,
  timelineTarget = null,
  nextWakeProbe = 0,
  lastPrefetch = 0;
let lastPlaybackNote = '',
  radarAnimationAt = 0,
  radarPlaying = false;
const deviceSession = new StudioCore.DeviceSession({
  publish: (status) => appState.update('device', status),
  onNotification: (value) => {
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    return afeAcknowledged(bytes);
  },
  onDisconnect: (manual) => {
    recoveryTimePending = false;
    ch = null;
    version = driver = remote17 = null;
    configHex = '';
    mtu = 20;
    newProtocol = false;
    lastHash = null;
    if (gate) settleGate(false);
    afeDisconnected();
    developerDisconnected();
    firmwareDisconnected();
    refreshQueue.cancelPending();
    appState.update('refresh', { phase: 'IDLE', pending: null });
    if (manual) {
      manualStop17 = true;
      armedRecovery = false;
      save17();
    }
    recoverAt17 = Date.now() + 5000;
    updateUI();
  },
});
const refreshQueue = new StudioCore.RefreshQueue({
  ready: () => fontReady && readyDevice() && !document.hidden && !busy && Date.now() >= cooldown,
  changed: (queue) => {
    appState.update('refresh', {
      pending: queue.pending?.label || null,
      phase: queue.active ? appState.state.refresh.phase : Date.now() < cooldown ? 'COOLDOWN' : 'IDLE',
      until: cooldown,
    });
    updateUI();
  },
});
const foregroundLoop = new StudioCore.ForegroundLoop(schedulerTick);

function saveAutomation() {
  try {
    StudioCore.saveSettings(localStorage, preferences);
  } catch {}
}

function readyDevice() {
  return !!(
    ch &&
    device?.gatt?.connected &&
    driver === 2 &&
    version >= 0x16 &&
    deviceSession.phase === 'READY' &&
    !checkingConnection
  );
}

const write = (data, options) => deviceSession.write(data, options);

function applyDeviceMetadata(metadata) {
  const previousId = appState.state.screen.deviceId;
  device = deviceSession.target;
  if (previousId !== device?.id)
    appState.update('screen', { deviceId: device?.id ?? null, requested: null, reported: null });
  ch = deviceSession.channel;
  version = metadata.firmware;
  driver = metadata.driver;
  mtu = metadata.mtu;
  newProtocol = metadata.rle;
  configHex = metadata.config;
  remote17 = metadata.time;
  const capable = metadata.capabilities && afeDiscovered(metadata.capabilities);
  $('afeState').textContent = capable ? '支援自主資訊時鐘' : 'Legacy · 原生時鐘及圖片';
  $('deviceTime17').textContent =
    remote17 === null
      ? '設備時間未回報'
      : '設備時間 ' + new Date(remote17 * 1000).toISOString().slice(0, 16).replace('T', ' ');
  if (preferences.remember) deviceId17 = device?.id || '';
  save17();
}

async function connect(reuse = false) {
  if (busy || checkingConnection) return;
  if (device?.gatt?.connected && !reuse) {
    deviceSession.disconnect();
    status('設備已斷線。已暫停自動重連。');
    return;
  }
  if (deviceSession.job) return;
  manualStop17 = false;
  checkingConnection = true;
  updateUI();
  try {
    const metadata = await deviceSession.connect({ reuse, reconnect: reuse, target: reuse ? device : null });
    if (!metadata) {
      const issue = appState.state.device.error;
      if (issue) status(issue.phase + ' · ' + issue.message + ' · ' + issue.action, 'err');
      return;
    }
    applyDeviceMetadata(metadata);
    reconnectFailures = 0;
    render();
    if ((afeCapabilities & 20) === 20) {
      try {
        const current = await afeStatus(ch, 1200);
        nativeHold17 = current.autonomous;
      } catch {}
    } else {
      const mode = parseInt(configHex.slice(22, 24), 16);
      if (mode === 2) nativeHold17 = true;
      else if (mode === 0 || mode === 1) nativeHold17 = false;
    }
    const resetTime = Number.isFinite(remote17) && remote17 < Date.now() / 1000 - 172800;
    if (resetTime) cooldown = Math.max(cooldown, Date.now() + waitSeconds() * 1000);
    $('boot18').textContent = resetTime ? '設備時間疑似重置，等待面板保護期。' : '已連接';
    const recovering = firstConnected || reuse;
    firstConnected = true;
    save17();
    status('已連接 ' + device.name, 'good');
    const captured = deviceSession.epoch;
    void afterConnect(captured, recovering);
  } finally {
    checkingConnection = false;
    updateUI();
    foregroundLoop.wake();
  }
}

async function afterConnect(epoch, recovery) {
  if (preferences.connectMode === 'sync') {
    const page = previewSelection || cfg.template;
    const gps =
      preferences.gpsOnConnect && !recovery
        ? locate21(true)
        : preferences.gpsOnConnect
          ? locate21()
          : Promise.resolve();
    void fetchPage21(page);
    await gps;
    if (epoch !== deviceSession.epoch) return;
    await fetchPage21(page);
  }
  if (epoch !== deviceSession.epoch || safeMode || nativeHold17) return;
  if (
    (preferences.sendOnConnect || (recovery && opt17.autoRestore17)) &&
    !isDiagnostic() &&
    !studioPrivateTemplate()
  ) {
    armedRecovery = true;
    recoveryTimePending =
      recovery && opt17.autoTime17 && !['info18', 'digital18'].includes(previewSelection || cfg.template);
  }
  if (recovery && preferences.resume) automaticDue = 0;
  if (recovery && !preferences.resume && preferences.auto) setRun19(false, preferences.rotation);
  foregroundLoop.wake();
}

function reconnect17(user = false) {
  if (
    reconnectJob ||
    checkingConnection ||
    busy ||
    device?.gatt?.connected ||
    document.hidden ||
    (!user && (!opt17.autoConnect17 || !preferences.remember || manualStop17 || Date.now() < recoverAt17))
  )
    return reconnectJob;
  reconnectJob = (async () => {
    if (!device) {
      if (!preferences.remember || !deviceId17 || !navigator.bluetooth?.getDevices) {
        recoverAt17 = Infinity;
        return;
      }
      device = (await navigator.bluetooth.getDevices()).find((target) => target.id === deviceId17) || null;
      if (!device) {
        recoverAt17 = Infinity;
        return;
      }
    }
    await connect(true);
    if (!readyDevice() && !deviceSession.job) {
      reconnectFailures++;
      recoverAt17 = Date.now() + Math.min(120000, 5000 * 2 ** Math.min(5, reconnectFailures));
    }
  })()
    .catch((error) => {
      const issue = StudioCore.normalizeError(error, 'RECONNECTING');
      recoverAt17 = Date.now() + 30000;
      rec17(issue.message);
    })
    .finally(() => {
      reconnectJob = null;
    });
  return reconnectJob;
}

function setRun19(enabled, rotation = preferences.rotation) {
  if (enabled && safeMode) {
    status('安全模式已停用自動傳送及輪播。');
    return;
  }
  const wasRotating = preferences.auto && preferences.rotation;
  preferences.auto = !!enabled;
  preferences.rotation = !!rotation;
  const willRotate = preferences.auto && preferences.rotation;
  if (wasRotating !== willRotate) playlist.setTimelineRunning(willRotate, Date.now());
  cfg.auto = preferences.auto;
  opt18.rotate18 = preferences.rotation;
  if (enabled) {
    nativeHold17 = false;
    manualStop17 = false;
    recoverAt17 = 0;
  }
  automationGeneration++;
  automaticDue = 0;
  timelineTarget = null;
  armedRecovery = false;
  recoveryTimePending = false;
  refreshQueue.cancelPending((job) => job.auto);
  $('auto').checked = preferences.auto;
  $('rotate18').checked = preferences.rotation;
  save();
  save17();
  save18();
  saveAutomation();
  updateUI();
  foregroundLoop.wake();
}

function queueSpec(page, entry) {
  return { page, options: entry?.options ?? {}, theme: entry?.theme ?? '', entryId: entry?.id || page };
}

function automaticDeadline(time, page, entry, slotEnd = 0) {
  if (slotEnd)
    return entry?.refresh ? Math.min(slotEnd, StudioCore.nextBoundary(time, entry.refresh)) : slotEnd;
  if (entry?.refresh) return StudioCore.nextBoundary(time, entry.refresh);
  if (['times', 'daily'].includes(cfg.scheduleMode)) return StudioCore.nextClockSlot(time, cfg.scheduleTimes);
  if (['info18', 'clock', 'digital18', 'offline17'].includes(page))
    return StudioCore.nextBoundary(time, Number(opt18.minute18) || 5);
  return StudioCore.nextBoundary(time, Number(cfg.interval) || 30);
}

function schedulerTick(time) {
  if (gate && time >= gate.expires) settleGate(false);
  const page = previewSelection || cfg.template;
  const updatesByMinute = [
    'info18',
    'clock',
    'digital18',
    'offline17',
    'variable',
    'daily',
    'weather',
    'flight17',
    'rain17',
    'sat17',
    'calendar',
    'weekly',
    'solar17',
    'count17',
  ].includes(page);
  if (
    !isDiagnostic() &&
    (lastPreviewPage !== page || (updatesByMinute && previewMinute !== Math.floor(time / 60000)))
  )
    requestPreview(page);
  if (appState.state.refresh.phase === 'COOLDOWN' && time >= cooldown && !busy)
    appState.update('refresh', { phase: 'IDLE' });
  if (time >= nextWakeProbe) {
    nextWakeProbe = time + 30000;
    void keep17();
  }
  if (radarPlaying && frames17.length && time >= radarAnimationAt) {
    radarAnimationAt = time + 2000;
    const index = (Number($('rainFrame17').value) + 1) % frames17.length;
    $('rainFrame17').value = String(index);
    void selectRadarFrame(index);
  }
  if (opt17.locMode17 === 'auto' && preferences.gpsOnConnect) void locate21();
  if (!device?.gatt?.connected) void reconnect17();
  const enabled = !safeMode && preferences.auto && !nativeHold17;
  const night = opt18.night18 && (new Date(time).getHours() >= 23 || new Date(time).getHours() < 7);
  const rotating = enabled && preferences.rotation && !night && !isDiagnostic();
  const fixedCycle = rotating && preferences.cycleMinutes !== null;
  let proposed = null,
    nextEntry = null,
    plan = null;
  if (rotating) {
    const context = {
      rain: validRadarCondition(time),
      available: (entry) => !studioPrivateTemplate(entry.template) &&
        usable17(entry.template, time) && (entry.template !== 'image' || !!photo),
      shuffle: preferences.shuffle,
      loop: preferences.loop,
    };
    plan = fixedCycle
      ? playlist.planTimeline(preferences.entries, preferences.cycleMinutes, time, { ...context, ready: readyDevice() })
      : playlist.plan(preferences.entries, time, context);
    if (plan.ended) {
      if (fixedCycle) playlist.reset();
      setRun19(false, true);
      return;
    }
    proposed = plan.entry;
    nextEntry = plan.next || plan.prefetch.find((entry) => entry.id !== proposed?.id);
    if (time - lastPrefetch >= 4000 && (playlist.due - time <= latency.lead() || !proposed)) {
      lastPrefetch = time;
      for (const entry of plan.prefetch) void fetchPage21(entry.template, { interval: entry.source });
      if (preferences.entries.some((entry) => entry.enabled && entry.when === 'rain'))
        void fetchPage21('rain17');
    }
    if (!fixedCycle && plan.changed && proposed && readyDevice() && !busy && !currentAutoJob && time >= cooldown)
      automaticDue = 0;
  }
  const target = fixedCycle ? plan.key + ':' + (proposed?.id || (plan.hold ? 'hold' : 'fallback')) : null;
  if (timelineTarget !== target) {
    timelineTarget = target;
    automaticDue = 0;
  }
  const desired =
    night && enabled
      ? queueSpec('info18')
      : proposed
        ? queueSpec(proposed.template, proposed)
        : rotating
          ? plan.hold ? null : queueSpec('info18')
          : queueSpec(armedRecovery && !usable17(page, time) ? 'offline17' : page);
  if (fixedCycle && desired) desired.latestAt = plan.until;
  if (
    desired &&
    (enabled || armedRecovery) &&
    time - lastPrefetch >= 4000 &&
    (!automaticDue || automaticDue - time <= latency.lead())
  ) {
    lastPrefetch = time;
    void fetchPage21(desired.page, { interval: proposed?.source });
  }
  if (
    (enabled || armedRecovery) &&
    desired &&
    !currentAutoJob &&
    readyDevice() &&
    !busy &&
    time >= cooldown &&
    (!automaticDue || time >= automaticDue) &&
    !isDiagnostic() &&
    !studioPrivateTemplate(desired.page) &&
    usable17(desired.page, time) &&
    (desired.page !== 'image' || photo)
  ) {
    const generation = automationGeneration,
      job = transmit(true, null, desired);
    currentAutoJob = job;
    void job
      .then((sent) => {
        if (generation !== automationGeneration || target !== timelineTarget) return;
        armedRecovery = false;
        const done = Date.now();
        if (sent && proposed) {
          if (fixedCycle) playlist.current = proposed.id;
          else if (playlist.current !== proposed.id || time >= playlist.due || playlist.step)
            playlist.activate(proposed, done);
        }
        automaticDue = sent
          ? automaticDeadline(done, desired.page, proposed, desired.latestAt)
          : Math.max(cooldown, done + 15000);
      })
      .finally(() => {
        if (currentAutoJob === job) currentAutoJob = null;
        updateUI();
      });
  }
  lastPlaybackNote = safeMode
    ? '安全模式'
    : nativeHold17
      ? '設備原生模式'
      : !enabled && !armedRecovery
        ? '已暫停'
        : plan?.invalid
          ? '請調整輪播時間軸'
          : !readyDevice()
          ? '等待設備'
          : cooldown > time
            ? '面板保護中'
            : !desired
              ? plan?.scheduled ? '等候版面資料或播放條件' : '保留末段畫面'
              : night
                ? '夜間資訊時鐘'
                : currentAutoJob
                  ? '傳送中'
                  : proposed?.label || StudioCore.PAGE_NAMES[desired.page] || '準備中';
  let due = automaticDue || 0;
  if (rotating && !plan?.invalid && playlist.due > 0) due = due ? Math.min(due, playlist.due) : playlist.due;
  appState.update('playback', {
    enabled,
    current: playlist.current,
    segment: fixedCycle ? plan.scheduled?.id ?? null : playlist.current,
    next: nextEntry?.id || null,
    due: enabled || armedRecovery ? Math.max(due, cooldown) : 0,
    note: lastPlaybackNote,
  });
  refreshQueue.drain();
  updateUI();
}

function invalidateLocation() {
  dataManager.cancel((id) => id !== 'json');
  weatherReset();
  flight17 = rain17 = sat17 = null;
  appState.update('sources', { weather: null, flight: null, rain: null, satellite: null, geo: null });
  historicalJob?.abort();
  historicalFrame = null;
  frames17 = [];
  $('radarPreview17').hidden = true;
  fillFlights17();
  automaticDue = 0;
  refreshQueue.cancelPending((job) => job.auto);
}

function weatherReset() {
  wx = null;
  wxKey = '';
  wxStamp17 = 0;
  wxObserved17 = null;
  sourceStamp = extStamp17 || null;
}

let locateJob = null,
  lastLocate = 0,
  locationGeneration = 0,
  gpsKey = null;

function rememberLocation(name, lat, lon) {
  preferences.recent = [
    { name, lat, lon },
    ...preferences.recent.filter((item) => item.lat !== lat || item.lon !== lon),
  ].slice(0, 8);
  $('recentLocations').replaceChildren(
    new Option('近期位置', ''),
    ...preferences.recent.map((item, i) => new Option(item.name, String(i))),
  );
  saveAutomation();
}

function setLoc17(lat, lon, name, expected) {
  if (expected !== undefined && expected !== locationGeneration) return false;
  if (!finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  const key = key17();
  gpsKey = null;
  locationGeneration++;
  cfg.lat = Number(lat).toFixed(5);
  cfg.lon = Number(lon).toFixed(5);
  cfg.city = String(name || '手機位置').slice(0, 60);
  for (const id of ['lat', 'lon', 'city']) $(id).value = cfg[id];
  if (key17() !== key) invalidateLocation();
  $('locStatus17').textContent = cfg.city;
  rememberLocation(cfg.city, Number(cfg.lat), Number(cfg.lon));
  appState.update('location', { label: cfg.city, key: key17() });
  save();
  requestPreview();
  foregroundLoop.wake();
  return true;
}

function locate21(force = false) {
  if (locateJob) return locateJob;
  if (
    document.hidden ||
    preferences.lockLocation ||
    (!force && opt17.locMode17 !== 'auto') ||
    !navigator.geolocation ||
    (!force && Date.now() - lastLocate < preferences.gpsMinutes * 60000)
  )
    return Promise.resolve();
  const generation = locationGeneration;
  lastLocate = Date.now();
  locateJob = (async () => {
    try {
      const fix = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: force ? 0 : 120000,
        }),
      );
      if (generation !== locationGeneration || preferences.lockLocation) return;
      const { latitude, longitude, accuracy } = fix.coords;
      const old = [Number(cfg.lat), Number(cfg.lon)];
      if (gpsKey !== key17() || distance17(...old, latitude, longitude) > preferences.distance) {
        if (!setLoc17(latitude, longitude, '手機位置', generation)) return;
        gpsKey = key17();
      }
      $('locStatus17').textContent = cfg.city + ' · 精度約 ' + Math.round(accuracy) + ' m';
      if (!opt18.geo18 || navigator.onLine === false) return;
      const key = key17(),
        revision = locationGeneration,
        [lat, lon] = coords17();
      const u = new URL('https://api.bigdatacloud.net/data/reverse-geocode-client');
      u.search = new URLSearchParams({ latitude: lat, longitude: lon, localityLanguage: 'zh' });
      const result = await dataManager.load('geo', key, {
        ttl: 3600000,
        load: async ({ signal }) => {
          const data = await getJson(u, { signal, directOnly: true });
          if (!data?.city && !data?.locality) throw Error('地名服務未回傳地方資料');
          return { data };
        },
      });
      if (revision !== locationGeneration || key !== key17() || !result.record || preferences.lockLocation)
        return;
      const data = result.record.data;
      const admin = (data.localityInfo?.administrative || [])
        .map((item) => item.name)
        .filter((name) => typeof name === 'string' && /[區区鎮镇街道縣县]$/.test(name));
      const parts = [...new Set([data.city, ...admin, data.locality].filter(Boolean))];
      const label = (preferences.nameLevel === 'short' ? parts.slice(-2) : parts).join(' · ');
      if (label && label !== cfg.city && setLoc17(lat, lon, label, revision)) gpsKey = key17();
    } catch (error) {
      if (generation === locationGeneration)
        $('locStatus17').textContent =
          '定位未取得，使用上次位置 · ' + StudioCore.normalizeError(error, 'GPS').message;
    }
  })().finally(() => {
    locateJob = null;
  });
  return locateJob;
}

async function syncAndSend() {
  if (!readyDevice()) return;
  const page = previewSelection || cfg.template,
    generation = ++manualPendingGeneration;
  const before = appState.state.edit.revision;
  if (pageProviders[page]) {
    status('正在同步此頁資料');
    await syncData17(page, { force: false });
  }
  if (generation !== manualPendingGeneration || before !== appState.state.edit.revision || document.hidden)
    return;
  if (!usable17(page)) {
    status('此頁暫無可傳送的有效資料', 'err');
    return;
  }
  await transmit(false, null, queueSpec(page));
}
