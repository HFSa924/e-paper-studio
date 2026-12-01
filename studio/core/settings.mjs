import { clamp, MAX_CYCLE_MINUTES, MAX_DWELL, MAX_SEGMENTS } from './automation.mjs';

export const SETTINGS_KEY = 'epaper-studio-v030';
export const SETTINGS_KEYS = Object.freeze([
  SETTINGS_KEY,
  'epaper-studio-v01',
  'epaper17',
  'epaper18',
  'epaper19',
  'epaper20',
  'epaper21',
  'epaper-display-profile',
  'epaper-display-profile-v014',
  'epaper-display-v016',
  'epaper-safe-v014',
  'epaper-template-layout-v1',
  'epaper-lab-presets-v1',
  'epaper-transfer-v1',
  'epaper-personal-v1',
]);
export const PAGE_NAMES = Object.freeze({
  info18: '資訊時鐘',
  digital18: '七段式時鐘',
  clock: '極簡時鐘',
  calendar: '月曆',
  weekly: '週曆',
  daily: '今日總覽',
  weather: '天氣預報',
  rain17: '降雨雷達',
  sat17: '衛星雲圖',
  flight17: '航班雷達',
  image: '相框',
  offline17: '離線時鐘',
  note: '備箋',
  solar17: '日月天文',
  count17: '倒數 · 紀念日',
  variable: '自訂模板',
});
const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
const locationDistance = (value) => (Number.isFinite(value) ? Math.min(100, Math.max(0.1, value)) : 0.5);
const conditions = ['always', 'day', 'night', 'weekday', 'weekend', 'rain'];
const normalizeOptions = (obj, a, b) =>
  typeof obj === 'object' && obj
    ? Object.fromEntries(Object.entries(obj).filter(([k, v]) => a.includes(k) && b[k]?.includes(v)))
    : {};
export function entriesFrom(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  return input.slice(0, MAX_SEGMENTS).flatMap((entry, index) => {
    if (!entry || !Object.hasOwn(PAGE_NAMES, entry.template)) return [];
    const id =
      typeof entry.id === 'string' && /^[\w-]{1,48}$/.test(entry.id) && !seen.has(entry.id)
        ? entry.id
        : 'entry-' + index;
    if (seen.has(id)) return [];
    seen.add(id);
    const theme = ['light', 'dark', 'hybrid'].includes(entry.theme) ? entry.theme : '';
    return [
      {
        id,
        template: entry.template,
        label: typeof entry.label === 'string' ? entry.label.trim().slice(0, 40) : '',
        enabled: entry.enabled !== false,
        dwell: clamp(entry.dwell, 1, MAX_DWELL, 5),
        refresh: entry.refresh === null ? null : clamp(entry.refresh, 1, MAX_DWELL, 5),
        source: entry.source === null ? null : clamp(entry.source, 1, MAX_DWELL, 15),
        when: conditions.includes(entry.when) ? entry.when : 'always',
        theme,
        options: normalizeOptions(entry.options, ['accent', 'language'], {
          accent: ['yes', 'no'],
          language: ['zh', 'en'],
        }),
      },
    ];
  });
}

export function readJson(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

export function loadSettings(storage) {
  const legacy = readJson(storage, 'epaper-studio-v01') ?? {};
  const live = readJson(storage, 'epaper17') ?? {};
  const rotation = readJson(storage, 'epaper18') ?? {};
  const v21 = readJson(storage, 'epaper21') ?? {};
  const oldRun = readJson(storage, 'epaper19') ?? {};
  const saved = readJson(storage, SETTINGS_KEY) ?? {};
  const previous = new Map(
    (Array.isArray(rotation.pages) ? rotation.pages : [])
      .filter((item) => item && typeof item.id === 'string')
      .map((item) => [item.id, item]),
  );
  const order = [...new Set([...(Array.isArray(v21.order) ? v21.order : []), ...Object.keys(PAGE_NAMES)])];
  const initial = order.map((template) => ({
    id: 'preset-' + template,
    template,
    enabled: previous.get(template)?.on ?? ['info18', 'calendar', 'weather'].includes(template),
    dwell: previous.get(template)?.min ?? (template === 'calendar' ? 3 : 5),
    refresh: rotation.minute18 || 5,
    source:
      { flight17: v21.flight, rain17: v21.radar, sat17: v21.satellite, weather: v21.weather }[template] ?? 15,
  }));
  return {
    schema: 1,
    theme: ['light', 'dark', 'system'].includes(saved.theme) ? saved.theme : 'system',
    connectMode: ['only', 'sync'].includes(saved.connectMode)
      ? saved.connectMode
      : v21.smart === false
        ? 'only'
        : 'sync',
    gpsOnConnect: bool(saved.gpsOnConnect, live.opt?.locMode17 === 'auto'),
    sendOnConnect: bool(saved.sendOnConnect, v21.send === true),
    remember: saved.remember !== false,
    resume: saved.resume !== false,
    auto: bool(saved.auto, legacy.auto === true || oldRun.run === true),
    rotation: bool(saved.rotation, rotation.rotate18 === true),
    cycleMinutes: clamp(saved.cycleMinutes, 1, MAX_CYCLE_MINUTES, null),
    shuffle: saved.shuffle === true,
    loop: saved.loop !== false,
    lockLocation: saved.lockLocation === true,
    distance: locationDistance(saved.distance),
    gpsMinutes: clamp(saved.gpsMinutes, 1, 120, 5),
    nameLevel: saved.nameLevel === 'short' ? 'short' : 'full',
    recent: Array.isArray(saved.recent)
      ? saved.recent
          .filter(
            (item) =>
              item &&
              typeof item.name === 'string' &&
              Number.isFinite(item.lat) &&
              Math.abs(item.lat) <= 90 &&
              Number.isFinite(item.lon) &&
              Math.abs(item.lon) <= 180,
          )
          .slice(0, 8)
      : [],
    protection: ['conservative', 'standard', 'experimental', 'custom'].includes(saved.protection)
      ? saved.protection
      : legacy.refreshWait && +legacy.refreshWait !== 60
        ? 'custom'
        : 'standard',
    entries: entriesFrom(Array.isArray(saved.entries) ? saved.entries : initial),
  };
}

export function saveSettings(storage, value) {
  storage.setItem(SETTINGS_KEY, JSON.stringify(value));
}

export function exportSettings(storage) {
  const settings = {};
  for (const key of SETTINGS_KEYS) {
    const data = readJson(storage, key);
    if (data !== null) settings[key] = data;
  }
  return { schema: 1, app: 'epaper-studio', settings };
}

export function importSettings(storage, backup) {
  if (
    backup?.schema !== 1 ||
    backup?.app !== 'epaper-studio' ||
    !backup.settings ||
    Array.isArray(backup.settings) ||
    typeof backup.settings !== 'object'
  )
    throw Error('無法識別設定備份');
  const changes = SETTINGS_KEYS.filter((key) => Object.hasOwn(backup.settings, key)).map((key) => {
    const value = backup.settings[key];
    if (!value || typeof value !== 'object') throw Error('設定格式錯誤 ' + key);
    return [key, JSON.stringify(value)];
  });
  const old = changes.map(([key]) => [key, storage.getItem(key)]);
  try {
    for (const [key, value] of changes) storage.setItem(key, value);
  } catch (error) {
    for (const [key, value] of old)
      try {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
      } catch {}
    throw error;
  }
}
