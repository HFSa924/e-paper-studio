'use strict';
const $ = (id) => document.getElementById(id),
  W = 400,
  H = 300;
const defaults = {
  template: 'info18',
  language: 'zh',
  heading: '',
  accent: 'yes',
  agenda: '',
  tasks: '',
  noteTitle: '今日便箋',
  noteBody: '',
  calendarMonth: '',
  macaoHolidays: true,
  city: '澳門',
  lat: '22.1987',
  lon: '113.5439',
  weatherEnabled: true,
  infoLocation: true,
  infoLunar: true,
  infoWeather: true,
  infoWeek: true,
  jsonEnabled: false,
  sourceUrl: '',
  mapping:
    '{\n  "agenda": "agenda",\n  "tasks": "tasks",\n  "noteTitle": "note.title",\n  "noteBody": "note.body"\n}',
  interval: '30',
  auto: false,
  imageFit: 'contain',
  imageRotation: 'auto',
  scheduleMode: 'interval',
  scheduleTimes: '07:00, 12:00, 18:00',
  refreshMode: 'standard',
  refreshWait: '60',
  maintenanceEvery: '10',
};
let editorSettings = { ...defaults };
try {
  editorSettings = { ...defaults, ...JSON.parse(localStorage.getItem('epaper-studio-v01') || '{}') };
} catch {}
let renderContext = null;
const cfg = new Proxy(editorSettings, {
  get: (target, name) =>
    renderContext && Object.hasOwn(renderContext.settings, name)
      ? renderContext.settings[name]
      : target[name],
});
if (['image', 'lab', 'test'].includes(cfg.template)) cfg.template = 'daily';
cfg.auto = cfg.auto === true;
cfg.refreshMode = ['standard', 'clean', 'deep', 'double'].includes(cfg.refreshMode)
  ? cfg.refreshMode
  : 'standard';
cfg.refreshWait = String(Math.max(45, Math.min(180, Number(cfg.refreshWait) || 60)));
cfg.maintenanceEvery = ['0', '5', '10', '20'].includes(String(cfg.maintenanceEvery))
  ? String(cfg.maintenanceEvery)
  : '10';
const fields = Object.keys(defaults).filter((x) => x !== 'template');
let wx = null,
  external = {},
  photo = null,
  device = null,
  ch = null,
  version = null,
  driver = null,
  mtu = 20,
  newProtocol = false,
  busy = false,
  fetching = false,
  cooldown = 0,
  lastHash = null,
  configHex = '',
  sourceError = false,
  sourceStamp = null,
  wxKey = '',
  extKey = '';
const canvas = $('screen'),
  outCtx = canvas.getContext('2d', { willReadFrequently: true }),
  work = document.createElement('canvas');
let ctx = outCtx,
  lastPlanes = null,
  previewMinute = '';
const PROFILE_DEFAULT = {
  ...StudioRender.formatOptions({}),
  black: 130,
  red: 55,
  regular: 400,
  bold: 500,
  line: 1,
  dither: 'floyd',
  font: 'serif',
  scale: 2,
  number: 700,
  latin: 500,
  stroke: 1,
};
function validProfile(o) {
  const pick = (k, valid) => (valid.includes(Number(o?.[k])) ? Number(o[k]) : PROFILE_DEFAULT[k]);
  const clamp = (k, lo, hi) =>
    Number.isFinite(Number(o?.[k])) && o?.[k] != null
      ? Math.max(lo, Math.min(hi, Math.round(Number(o[k]))))
      : PROFILE_DEFAULT[k];
  return {
    ...StudioRender.formatOptions(o || {}),
    black: clamp('black', 100, 210),
    red: clamp('red', 20, 100),
    regular: pick('regular', [400, 500, 600, 700]),
    bold: pick('bold', [400, 500, 600, 700]),
    line: pick('line', [1, 2, 3]),
    dither: Object.hasOwn(StudioRender.algorithms, o?.dither)
      ? o.dither
      : o?.dither === true
        ? 'bayer'
        : o?.dither === false
          ? 'none'
          : PROFILE_DEFAULT.dither,
    font: ['serif', 'sans'].includes(o?.font) ? o.font : PROFILE_DEFAULT.font,
    scale: pick('scale', [1, 2, 3, 4]),
    number: pick('number', [400, 500, 600, 700]),
    latin: pick('latin', [400, 500, 600, 700]),
    stroke: pick('stroke', [1, 2]),
  };
}
let activeProfile = { ...PROFILE_DEFAULT };
try {
  activeProfile = validProfile(
    JSON.parse(localStorage.getItem('epaper-display-profile-v014') || 'null') || {
      ...JSON.parse(localStorage.getItem('epaper-display-profile') || '{}'),
      font: 'serif',
    },
  );
} catch {}
let draftProfile = { ...activeProfile },
  labPattern = 'pixels',
  previousTemplate = cfg.template;
const SAFE_DEFAULT = {
  enabled: true,
  top: 12,
  right: 16,
  bottom: 8,
  left: 8,
  keep: false,
  x: 320,
  y: 0,
  w: 80,
  h: 30,
};
function validSafe(o = {}) {
  const i = (k, min, max) => {
    let v = Number(o[k]);
    return o[k] !== '' && o[k] != null && Number.isFinite(v)
      ? Math.max(min, Math.min(max, Math.round(v)))
      : SAFE_DEFAULT[k];
  };
  const x = i('x', 0, 399),
    y = i('y', 0, 299);
  return {
    enabled: o.enabled !== false,
    top: i('top', 0, 80),
    right: i('right', 0, 100),
    bottom: i('bottom', 0, 80),
    left: i('left', 0, 100),
    keep: o.keep === true,
    x,
    y,
    w: Math.min(W - x, i('w', 1, 400)),
    h: Math.min(H - y, i('h', 1, 300)),
  };
}
let activeSafe = { ...SAFE_DEFAULT };
try {
  activeSafe = validSafe(JSON.parse(localStorage.getItem('epaper-safe-v014') || '{}'));
} catch {}
let draftSafe = { ...activeSafe };
function safeLayout(s) {
  let a = { x: 0, y: 0, w: W, h: H };
  if (!s.enabled) return a;
  a = { x: s.left, y: s.top, w: W - s.left - s.right, h: H - s.top - s.bottom };
  let choices = [a];
  if (s.keep) {
    const l = Math.max(a.x, s.x),
      t = Math.max(a.y, s.y),
      r = Math.min(a.x + a.w, s.x + s.w),
      b = Math.min(a.y + a.h, s.y + s.h);
    if (r > l && b > t)
      choices = [
        { x: a.x, y: a.y, w: l - a.x, h: a.h },
        { x: r, y: a.y, w: a.x + a.w - r, h: a.h },
        { x: a.x, y: a.y, w: a.w, h: t - a.y },
        { x: a.x, y: b, w: a.w, h: a.y + a.h - b },
      ];
  }
  let best = null;
  for (const c of choices) {
    const k = Math.min(c.w / W, c.h / H);
    if (k <= 0) continue;
    const w = Math.floor(W * k + 1e-8),
      h = Math.floor(H * k + 1e-8);
    if (w < 1 || h < 1) continue;
    const v = { x: c.x + Math.floor((c.w - w) / 2), y: c.y + Math.floor((c.h - h) / 2), w, h };
    if (!best || w * h > best.w * best.h) best = v;
  }
  return best || { x: 0, y: 0, w: 0, h: 0 };
}
const DISPLAY_DEFAULT = {
  theme: 'light',
  per: {},
  boost: 'mild',
  top: 16,
  right: 16,
  bottom: 16,
  left: 16,
  transition: 8,
  regions: [],
  cjk: 130,
  num: 130,
  white: 130,
  spacing: 0,
  leading: 30,
  size: 20,
  photoBoost: 'off',
  preset: 'custom',
};
const MODES16 = ['off', 'mild', 'normal', 'strong'],
  THEMES16 = ['light', 'dark', 'hybrid'];
const clamp16 = (v, a, b, d) =>
  v !== '' && v != null && Number.isFinite(Number(v)) ? Math.min(b, Math.max(a, Number(v))) : d;
function validDisplay16(v = {}) {
  v = v && typeof v === 'object' ? v : {};
  const d = { ...DISPLAY_DEFAULT, per: {}, regions: [] };
  for (const k of ['top', 'right', 'bottom', 'left']) d[k] = Math.round(clamp16(v[k], 0, 80, d[k]));
  for (const [k, a, b] of [
    ['transition', 0, 32],
    ['cjk', 100, 210],
    ['num', 100, 210],
    ['white', 100, 210],
    ['spacing', 0, 2],
    ['leading', 26, 32],
    ['size', 16, 24],
  ])
    d[k] = clamp16(v[k], a, b, d[k]);
  d.theme = THEMES16.includes(v.theme) ? v.theme : d.theme;
  d.boost = MODES16.includes(v.boost) ? v.boost : d.boost;
  d.photoBoost = ['off', 'contrast', 'tone'].includes(v.photoBoost) ? v.photoBoost : 'off';
  d.preset = ['text', 'balanced', 'photo', 'contrast', 'custom'].includes(v.preset) ? v.preset : 'custom';
  for (const k of [
    'daily',
    'clock',
    'calendar',
    'weather',
    'note',
    'offline17',
    'solar17',
    'count17',
    'flight17',
    'rain17',
    'sat17',
    'info18',
    'digital18',
  ])
    if (THEMES16.includes(v.per?.[k])) d.per[k] = v.per[k];
  if (Array.isArray(v.regions))
    d.regions = v.regions
      .slice(0, 8)
      .filter((r) => r && typeof r === 'object')
      .map((r) => {
        let x = Math.round(clamp16(r.x, 0, 399, 320)),
          y = Math.round(clamp16(r.y, 0, 299, 0));
        return {
          x,
          y,
          w: Math.round(clamp16(r.w, 1, W - x, Math.min(80, W - x))),
          h: Math.round(clamp16(r.h, 1, H - y, Math.min(30, H - y))),
          mode: MODES16.includes(r.mode) ? r.mode : 'mild',
          enabled: r.enabled !== false,
          black: r.black !== false,
          red: r.red !== false,
          white: r.white !== false,
        };
      });
  return d;
}
let display16 = validDisplay16({
  ...DISPLAY_DEFAULT,
  cjk: activeProfile.black,
  num: activeProfile.black,
});
try {
  const saved = localStorage.getItem('epaper-display-v016');
  if (saved) display16 = validDisplay16(JSON.parse(saved));
} catch {}
let textRects16 = [],
  renderSafe16 = null,
  band16 = null,
  themeNow16 = 'light',
  abOff16 = false;
const themed16 = () => !isDiagnostic() && cfg.template !== 'image';
function themeFor16() {
  if (renderContext?.theme) return renderContext.theme;
  if (cfg.template === 'variable') return currentTemplate.background === 'black' ? 'dark' : 'light';
  return display16.per[cfg.template] || display16.theme;
}
function bandFor16() {
  return (
    {
      info18: [12, 63, 376, 105],
      digital18: [12, 63, 376, 157],
      daily: [12, 40, 376, 92],
      clock: [12, 42, 376, 125],
      calendar: [12, 39, 376, 49],
      weather: [12, 40, 376, 109],
      note: [12, 40, 376, 44],
      offline17: [12, 40, 376, 125],
      solar17: [12, 40, 376, 44],
      count17: [12, 40, 376, 126],
      flight17: [12, 40, 376, 34],
      rain17: [12, 40, 376, 34],
      sat17: [12, 40, 376, 34],
    }[cfg.template] || null
  );
}
function darkAt16(x, y) {
  return (
    themed16() &&
    (themeNow16 === 'dark' ||
      (themeNow16 === 'hybrid' &&
        band16 &&
        x >= band16[0] &&
        x < band16[0] + band16[2] &&
        y >= band16[1] &&
        y < band16[1] + band16[3]))
  );
}
function ink16(x, y, red = false) {
  return red && redEnabled() ? '#ff0000' : darkAt16(x, y) ? '#ffffff' : '#000000';
}
function edgeStrength16(x, y, color = 'black', d = display16) {
  if (abOff16) return 0;
  const n = MODES16.indexOf(d.boost);
  let a = 0;
  for (const [dist, extent] of [
    [x, d.left],
    [W - 1 - x, d.right],
    [y, d.top],
    [H - 1 - y, d.bottom],
  ]) {
    if (extent <= 0) continue;
    const t = dist < extent ? 1 : d.transition > 0 ? Math.max(0, 1 - (dist - extent + 1) / d.transition) : 0;
    a = Math.max(a, n * t);
  }
  for (const r of d.regions) {
    if (!r.enabled || !r[color] || x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.h) continue;
    a = Math.max(a, MODES16.indexOf(r.mode));
  }
  return a;
}
function physical16(x, y) {
  const m = ctx.getTransform(),
    n = work.width / W;
  return [(m.a * x + m.e) / n, (m.d * y + m.f) / n];
}
function storeDisplay16() {
  try {
    localStorage.setItem('epaper-display-v016', JSON.stringify(display16));
    localStorage.setItem('epaper-display-profile-v014', JSON.stringify(activeProfile));
    $('displayStatus16').textContent = '已套用並保存至本瀏覽器。';
  } catch (e) {
    $('displayStatus16').textContent = '已套用，瀏覽器儲存失敗。';
  }
}
const safeFields = {
  enabled: 'safeEnabled',
  top: 'safeTop',
  right: 'safeRight',
  bottom: 'safeBottom',
  left: 'safeLeft',
  keep: 'safeKeep',
  x: 'safeX',
  y: 'safeY',
  w: 'safeW',
  h: 'safeH',
};
function safeUI() {
  const s = validSafe(draftSafe),
    r = safeLayout(s),
    svg = $('safeDiagram');
  svg.innerHTML = `<rect width="400" height="300" fill="#ecece6"/><rect x="${s.enabled ? s.left : 0}" y="${s.enabled ? s.top : 0}" width="${s.enabled ? W - s.left - s.right : W}" height="${s.enabled ? H - s.top - s.bottom : H}" fill="#fff" stroke="#888"/>${s.enabled && s.keep ? `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="#f1b5b5" stroke="#a52b2c" stroke-width="2"/>` : ''}<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#d6e9d9" fill-opacity=".8" stroke="#36694b" stroke-width="2"/>`;
  const pct = Math.round(((r.w * r.h) / (W * H)) * 100);
  $('safeInfo').textContent =
    `有效內容區 X=${r.x}, Y=${r.y}, ${r.w}×${r.h} px（${pct}% 面積）；${!r.w ? '避讓區覆蓋全部可用範圍，不能套用。' : r.w < 240 || r.h < 180 ? '警告：可用範圍過小，文字可能難以閱讀。' : '實際傳圖仍為 400×300。'}`;
  if (cfg.template === 'lab' && labPattern === 'safeMap') render();
}
function fillSafe() {
  for (const [k, id] of Object.entries(safeFields)) {
    const e = $(id);
    if (e.type === 'checkbox') e.checked = draftSafe[k];
    else e.value = draftSafe[k];
  }
  safeUI();
}
function bindSafe() {
  for (const [k, id] of Object.entries(safeFields)) {
    const e = $(id);
    e.addEventListener(e.type === 'checkbox' ? 'change' : 'input', () => {
      draftSafe[k] = e.type === 'checkbox' ? e.checked : e.value;
      safeUI();
    });
  }
  $('safeReset').onclick = () => {
    draftSafe = { ...SAFE_DEFAULT };
    fillSafe();
    $('safeSaved').textContent = '已載入建議值，尚未套用。';
  };
  $('safeApply').onclick = () => {
    const p = validSafe(draftSafe),
      r = safeLayout(p);
    if (!r.w || !r.h) {
      $('safeSaved').textContent = '無可用區域，未套用。';
      return;
    }
    activeSafe = p;
    draftSafe = { ...p };
    lastHash = null;
    try {
      localStorage.setItem('epaper-safe-v014', JSON.stringify(p));
      $('safeSaved').textContent = '已套用並保存。';
    } catch {
      $('safeSaved').textContent = '已套用，本機儲存失敗。';
    }
    fillSafe();
    render();
  };
  fillSafe();
}
function isDiagnostic() {
  return ['lab', 'test'].includes(cfg.template);
}
function profile() {
  return cfg.template === 'lab' ? draftProfile : activeProfile;
}
function redEnabled() {
  return cfg.template === 'lab' || cfg.accent === 'yes';
}
function updateLab() {
  for (const [k, id] of Object.entries({
    black: 'labBlack',
    red: 'labRed',
    regular: 'labRegular',
    bold: 'labBold',
    line: 'labLine',
    dither: 'labDither',
    font: 'labFont',
    scale: 'labScale',
    number: 'labNumber',
    latin: 'labLatin',
    stroke: 'labStroke',
  })) {
    const el = $(id);
    el.value = String(draftProfile[k]);
    if ($(id + 'Val')) $(id + 'Val').textContent = String(draftProfile[k]);
  }
  document
    .querySelectorAll('[data-pattern]')
    .forEach((b) => b.classList.toggle('active', b.dataset.pattern === labPattern));
  $('labHint').textContent = {
    pixels: '觀察 1、2、3、4 px 的水平／垂直條紋、棋盤格及黑紅細線。邊框應完整，最細可辨條紋即是實機極限。',
    fonts:
      '比較相同中文字在 10、12、14、16、20、24 px 與字重 400／500／600／700 的清晰度；底部顯示目前設定。',
    threshold:
      '同一段文字在閾值 110、120、130、140、150 的實際二值化比較。選擇筆畫不斷裂、筆畫之間不黏連的設定。此圖固定五種閾值，滑桿不改變比較組。',
    colors:
      '比較純黑、白、紅，以及黃色輸入經 BWR 量化的結果。灰階與紅色濃淡為輸入樣本；開啟抖動後觀察網點效果。',
    supersample: '每列獨立使用 1–4 倍畫布，再以面積平均縮回原生像素。',
    serif: '黑體和宋體採用相同字號、字重、閾值。若系統缺少宋體，兩欄可能相近。',
    dither: '四種算法使用相同灰階及紅色濃淡輸入。上面的比較區可檢查全部八種算法。',
    advanced: '主預覽採用比較區所選結果。',
    fullWhite: '全白，無文字、無邊框。觀察殘影及色偏。',
    fullBlack: '全黑，觀察淡色點、邊緣衰減。',
    fullRed: '全紅，觀察紅色濃度與黑／白殘留。',
    borders: '邊界距離為 0、4、8、12、16、24 px，黑紅交替。',
    grid: '原生座標，左上 (0,0)，右下 (399,299)。每 10 px 小格，每 20 px 大格；每 40 px 標記 X、Y。',
    corners: '四角完全相同的黑紅色塊及 1–3 px 細線，對比右上與其他角落。',
    mixed: '混合字體實際渲染：中文字宋體或黑體，數字與英文固定無襯線。',
    safeMap: '顯示待套用安全區，黑框為實際內容區，紅框為局部避讓區。此圖可傳送以確認位置。',
    rawBlackGrid: '純黑 1 px 格線，直接點陣輸出。',
    rawRedGrid: '與 11A 同座標，純紅 1 px。',
    rawWidthGrid: '各 100×100 區塊重複 1–4 px 黑或紅格線，同寬可跨位置比較。',
    rawText: '同一 100×60 點陣複製 20 次，固定閾值 130；檢查位置差異。',
    rawInverse: '11D 的逐像素黑白反相，沒有重新排版。',
    rawDensity: '同密度黑白／紅白棋盤格重複於各象限。',
    edgeAB: '同屏交錯四種強度；觀察細線和文字。',
    themeAB: '五種背景與字色直接比較。',
    edgeDistance: '標示距離，底部黑紅短線為實際物理偏移。',
    fineStroke: '細線、閾值與反向字比較。',
    spatial: '各位置標示實際配置的補償強度。',
  }[labPattern];
  $('labSaved').textContent =
    '已套用：黑色 ' +
    activeProfile.black +
    ' / 紅色 ' +
    activeProfile.red +
    ' / 字重 ' +
    activeProfile.regular +
    '–' +
    activeProfile.bold +
    ' / 線寬 ' +
    activeProfile.line +
    ' px' +
    ' / ' +
    activeProfile.dither +
    ' / ' +
    activeProfile.font +
    ' / ' +
    activeProfile.scale +
    '×';
  syncComparisonControls();
  compareLab();
  render();
}
function bindLab() {
  document.querySelectorAll('[data-pattern]').forEach(
    (b) =>
      (b.onclick = () => {
        labPattern = b.dataset.pattern;
        updateLab();
      }),
  );
  for (const [k, id] of Object.entries({
    black: 'labBlack',
    red: 'labRed',
    regular: 'labRegular',
    bold: 'labBold',
    line: 'labLine',
    dither: 'labDither',
    font: 'labFont',
    scale: 'labScale',
    number: 'labNumber',
    latin: 'labLatin',
    stroke: 'labStroke',
  })) {
    const el = $(id);
    el.addEventListener(el.type === 'range' ? 'input' : 'change', () => {
      draftProfile[k] = ['dither', 'font'].includes(k) ? el.value : Number(el.value);
      if (k === 'dither' && labPattern === 'advanced') comparisonSelected = el.value;
      updateLab();
    });
  }
  $('labApply').onclick = () => {
    activeProfile = validProfile(draftProfile);
    display16.cjk = display16.num = activeProfile.black;
    storeDisplay16();
    try {
      localStorage.setItem('epaper-display-profile-v014', JSON.stringify(activeProfile));
      updateLab();
      $('labSaved').textContent = '已套用並保存。' + $('labSaved').textContent;
    } catch (e) {
      updateLab();
      $('labSaved').textContent = '已套用至本次頁面，瀏覽器儲存失敗。';
    }
  };
  $('labReset').onclick = () => {
    draftProfile = { ...PROFILE_DEFAULT };
    updateLab();
  };
  $('labBack').onclick = () => exitLab();
  $('labSend').onclick = () => syncAndSend();
}
function save() {
  try {
    localStorage.setItem(
      'epaper-studio-v01',
      JSON.stringify({ ...cfg, template: cfg.template === 'lab' ? previousTemplate : cfg.template }),
    );
  } catch {}
}
function log(t) {
  let el = $('logs');
  el.textContent = (el.textContent + '\n' + new Date().toLocaleTimeString('en-GB') + ' ' + t)
    .split('\n')
    .slice(-120)
    .join('\n');
  el.scrollTop = el.scrollHeight;
}
function status(t, kind = '') {
  $('status').textContent = t;
  $('status').className = 'status ' + kind;
  log(t);
}
function setTemplate(t) {
  if (t !== 'lab' && t !== 'test' && !Object.hasOwn(StudioCore.PAGE_NAMES, t)) return;
  cfg.template = t;
  previewSelection = null;
  appState.update('edit', { page: t, revision: appState.state.edit.revision + 1 });
  manualPendingGeneration++;
  refreshQueue.cancelPending((job) => !job.auto);
  document
    .querySelectorAll('[data-template]')
    .forEach((b) => b.classList.toggle('active', b.dataset.template === t));
  save();
  render();
  updateUI();
}
const RAW_PATTERNS = ['rawBlackGrid', 'rawRedGrid', 'rawWidthGrid', 'rawText', 'rawInverse', 'rawDensity'];
const NEW_LABS16 = ['edgeAB', 'themeAB', 'edgeDistance', 'fineStroke', 'spatial'];
function updateZoom16() {
  const el = $('zoomImage16');
  if (!el || !workspacePanel('display').open) return;
  el.src = canvas.toDataURL();
  el.style.width = W * Number($('zoom16').value || 1) + 'px';
}
function zoneMap16() {
  const d = display16,
    r = safeLayout(activeSafe);
  let l = d.left,
    rr = d.right,
    tt = d.top,
    b = d.bottom,
    z = d.transition;
  let svg =
    '<rect width="400" height="300" fill="#e6b6a8"/><rect x="' +
    l +
    '" y="' +
    tt +
    '" width="' +
    (400 - l - rr) +
    '" height="' +
    (300 - tt - b) +
    '" fill="#f0dfb5"/><rect x="' +
    (l + z) +
    '" y="' +
    (tt + z) +
    '" width="' +
    Math.max(0, 400 - l - rr - 2 * z) +
    '" height="' +
    Math.max(0, 300 - tt - b - 2 * z) +
    '" fill="#f8f8f2"/>';
  if (d.boost === 'off') svg = '<rect width="400" height="300" fill="#f8f8f2"/>';
  for (const a of d.regions)
    if (a.enabled && a.mode !== 'off')
      svg += `<rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" fill="#c96265" fill-opacity=".45" stroke="#a52b2c"/>`;
  svg += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="none" stroke="#386d50" stroke-dasharray="5 3"/>`;
  if (activeSafe.enabled && activeSafe.keep)
    svg += `<rect x="${activeSafe.x}" y="${activeSafe.y}" width="${activeSafe.w}" height="${activeSafe.h}" fill="#777" fill-opacity=".45"/>`;
  $('zoneMap16').innerHTML = svg;
}
function zonesUI16() {
  const root = $('zones16');
  root.innerHTML = '';
  display16.regions.forEach((r, i) => {
    const el = document.createElement('div');
    el.className = 'zone-card';
    el.innerHTML = `<div class="row between"><b>區域 ${i + 1}</b><button class="mini" data-delete>移除</button></div><label><input type="checkbox" data-k="enabled" ${r.enabled ? 'checked' : ''}> 啟用</label><div class="two">${['x', 'y', 'w', 'h'].map((k) => `<div><label>${k.toUpperCase()} px</label><input type="number" data-k="${k}" value="${r[k]}"></div>`).join('')}</div><label>強度</label><select data-k="mode">${MODES16.map((m) => `<option ${m === r.mode ? 'selected' : ''}>${m}</option>`).join('')}</select><div class="row">${['black', 'red', 'white'].map((k) => `<label><input type="checkbox" data-k="${k}" ${r[k] ? 'checked' : ''}> ${k}</label>`).join('')}</div>`;
    root.append(el);
    el.querySelector('[data-delete]').onclick = () => {
      display16.regions.splice(i, 1);
      changed16(true);
    };
    el.querySelectorAll('[data-k]').forEach(
      (e) =>
        (e.onchange = () => {
          r[e.dataset.k] = e.type === 'checkbox' ? e.checked : e.value;
          display16 = validDisplay16(display16);
          changed16(true);
        }),
    );
  });
  $('addZone16').disabled = display16.regions.length >= 8;
}
function fillDisplay16() {
  const d = display16;
  const supported = [
    'daily',
    'clock',
    'calendar',
    'weather',
    'note',
    'offline17',
    'solar17',
    'count17',
    'flight17',
    'rain17',
    'sat17',
    'info18',
    'digital18',
  ].includes(cfg.template);
  $('theme16').value = themeFor16();
  $('perTemplate16').checked = !!d.per[cfg.template];
  $('perTemplate16').disabled = !supported;
  $('themeInfo16').textContent = supported
    ? d.per[cfg.template]
      ? '此模板獨立主題'
      : '跟隨全局主題'
    : '相片／硬件測試不使用主題；選擇一般模板查看效果。';
  for (const [k, id] of Object.entries({
    boost: 'boost16',
    transition: 'transition16',
    photoBoost: 'photoBoost16',
    preset: 'preset16',
    cjk: 'cjk16',
    num: 'num16',
    white: 'white16',
    spacing: 'spacing16',
    leading: 'leading16',
    size: 'size16',
  }))
    $(id).value = d[k];
  for (const k of ['top', 'right', 'bottom', 'left']) $('edge_' + k).value = d[k];
  for (const k of ['font', 'scale', 'red', 'regular', 'bold', 'number', 'dither'])
    $(k + '16').value = activeProfile[k];
  $('fontStatus16').textContent =
    '使用本機 ' +
    (activeProfile.font === 'serif' ? '宋體／明體候選字族' : '黑體候選字族') +
    '；Canvas 無法可靠確認每個中文字的實際字型，可能 Font Fallback。';
  zonesUI16();
  zoneMap16();
}
function changed16(rebuild = false) {
  display16 = validDisplay16(display16);
  storeDisplay16();
  $('comparison16').hidden = true;
  if (rebuild) fillDisplay16();
  else zoneMap16();
  render();
}
function bindDisplay16() {
  $('theme16').onchange = () => {
    if ($('perTemplate16').checked && !$('perTemplate16').disabled)
      display16.per[cfg.template] = $('theme16').value;
    else display16.theme = $('theme16').value;
    changed16(true);
  };
  $('perTemplate16').onchange = () => {
    if ($('perTemplate16').checked) display16.per[cfg.template] = themeFor16();
    else delete display16.per[cfg.template];
    changed16(true);
  };
  for (const [k, id] of Object.entries({
    boost: 'boost16',
    transition: 'transition16',
    photoBoost: 'photoBoost16',
    cjk: 'cjk16',
    num: 'num16',
    white: 'white16',
    spacing: 'spacing16',
    leading: 'leading16',
    size: 'size16',
    top: 'edge_top',
    right: 'edge_right',
    bottom: 'edge_bottom',
    left: 'edge_left',
  }))
    $(id).onchange = () => {
      display16[k] = $(id).value;
      display16.preset = 'custom';
      changed16(true);
    };
  for (const k of ['font', 'scale', 'red', 'regular', 'bold', 'number', 'dither'])
    $(k + '16').onchange = () => {
      activeProfile = validProfile({ ...activeProfile, [k]: $(k + '16').value });
      draftProfile = { ...activeProfile };
      display16.preset = 'custom';
      changed16(true);
    };
  $('applyPreset16').onclick = () => {
    let v = $('preset16').value;
    if (v === 'custom') return;
    let q = {
      text: [120, 130, 2, 'none', 'mild'],
      balanced: [130, 130, 2, 'bayer', 'mild'],
      photo: [145, 130, 4, 'floyd', 'off'],
      contrast: [145, 155, 2, 'none', 'normal'],
    }[v];
    Object.assign(display16, { cjk: q[0], num: q[1], white: q[1], boost: q[4], preset: v });
    activeProfile = validProfile({
      ...activeProfile,
      black: q[0],
      scale: q[2],
      dither: q[3],
      font: 'serif',
      regular: 400,
      bold: 500,
      number: 700,
    });
    draftProfile = { ...activeProfile };
    changed16(true);
  };
  $('addZone16').onclick = () => {
    if (display16.regions.length < 8) {
      display16.regions.push({
        x: 320,
        y: 0,
        w: 80,
        h: 30,
        mode: 'mild',
        enabled: true,
        black: true,
        red: true,
        white: true,
      });
      changed16(true);
    }
  };
  $('compare16').onclick = () => {
    if (isDiagnostic()) return;
    try {
      abOff16 = true;
      render();
      $('before16').src = canvas.toDataURL();
    } finally {
      abOff16 = false;
      render();
      $('after16').src = canvas.toDataURL();
      $('comparison16').hidden = false;
    }
  };
  $('zoom16').onchange = updateZoom16;
  $('export16').onclick = () => {
    let a = document.createElement('a'),
      u = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              { version: '0.1.8', display: display16, profile: activeProfile, safe: activeSafe },
              null,
              2,
            ),
          ],
          { type: 'application/json' },
        ),
      );
    a.href = u;
    a.download = 'epaper-display-v016.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 2000);
  };
  $('import16').onchange = async () => {
    try {
      let f = $('import16').files[0];
      if (!f) return;
      let v = JSON.parse(await f.text());
      if (!v.display || typeof v.display !== 'object') throw Error('缺少 display 設定');
      display16 = validDisplay16(v.display);
      if (v.profile) activeProfile = validProfile(v.profile);
      if (v.safe) {
        activeSafe = validSafe(v.safe);
        draftSafe = { ...activeSafe };
        localStorage.setItem('epaper-safe-v014', JSON.stringify(activeSafe));
        fillSafe();
      }
      draftProfile = { ...activeProfile };
      changed16(true);
    } catch (e) {
      $('displayStatus16').textContent = '匯入失敗：' + e.message;
    } finally {
      $('import16').value = '';
    }
  };
  $('reset16').onclick = () => {
    display16 = validDisplay16(DISPLAY_DEFAULT);
    activeProfile = validProfile(PROFILE_DEFAULT);
    draftProfile = { ...activeProfile };
    changed16(true);
  };
  fillDisplay16();
}
function hashPlanes(p) {
  let h = 2166136261;
  for (let a of p) for (let n of a) h = Math.imul(h ^ n, 16777619);
  return h >>> 0;
}
const REFRESH_PLANS = {
  standard: ['target'],
  clean: ['white', 'target'],
  deep: ['black', 'white', 'target'],
  double: ['target', 'target'],
};
const stageNames = { target: '目標圖', white: '全白', black: '全黑' };
let refreshLog = { total: 0, standard: 0, sinceClean: 0, history: [], daily: {} };
let refreshSession = 0;
try {
  const v = JSON.parse(localStorage.getItem('epaper-refresh-v015') || 'null');
  if (v && Array.isArray(v.history))
    refreshLog = {
      total: Number(v.total) || 0,
      standard: Number(v.standard) || 0,
      sinceClean: Number(v.sinceClean) || 0,
      history: v.history.slice(-40),
      daily: Object.fromEntries(
        Object.entries(v.daily || {})
          .filter(
            ([date, count]) => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isSafeInteger(count) && count >= 0,
          )
          .slice(-14),
      ),
    };
} catch {}
let gate = null,
  runInfo = null;
const waitSeconds = () => StudioCore.protectionSeconds(preferences.protection, cfg.refreshWait);
function persistRefresh() {
  try {
    localStorage.setItem('epaper-refresh-v015', JSON.stringify(refreshLog));
  } catch {}
}
function refreshUI() {
  const plan = REFRESH_PLANS[cfg.refreshMode] || REFRESH_PLANS.standard;
  const wait = waitSeconds();
  $('refreshPlan').textContent =
    plan.map((k) => stageNames[k]).join(' → ') +
    ' · 每段最低 ' +
    wait +
    ' 秒；' +
    (plan.length > 1 ? '各中間段需目視確認；目標圖在開始時鎖定' : '單次傳圖') +
    '。定時排程固定標準模式。';
  $('refreshMode').disabled = busy;
  $('refreshWait').disabled = busy;
  $('maintenanceEvery').disabled = busy;
  $('resetRefresh').disabled = busy;
  const remain = Math.max(0, Math.ceil((cooldown - Date.now()) / 1000));
  let n = Number(cfg.maintenanceEvery);
  $('refreshSummary').textContent =
    (runInfo ? `策略 ${runInfo.mode} · 第 ${runInfo.stage}/${runInfo.total} 段 · ` : '') +
    (remain ? `最低等待剩餘 ${remain} 秒 · ` : '') +
    `本機已送刷新指令 ${refreshLog.total} 次` +
    (n > 0 && refreshLog.sinceClean >= n ? ' · 建議手動清屏診斷' : '');
  $('refreshGate').hidden = !gate;
  if (gate) {
    const ok =
      Date.now() >= gate.until && !!device?.gatt?.connected && ch === gate.channel && !document.hidden;
    $('refreshContinue').disabled = !ok;
    $('refreshGateText').textContent =
      `${stageNames[gate.previous]} 指令已送出；下一段：${stageNames[gate.next]}。` +
      (ok
        ? '請目視確認屏幕已停止閃爍再繼續。'
        : `最低等待剩餘 ${Math.max(0, Math.ceil((gate.until - Date.now()) / 1000))} 秒（需保持連線及前景）。`);
  }
  $('refreshStats').textContent = '';
  for (const [k, v] of [
    ['Studio 傳圖刷新指令已送', refreshLog.total],
    ['標準傳圖完成（指令）', refreshLog.standard],
    ['自上次清屏策略後標準傳圖', refreshLog.sinceClean],
    ['今日傳圖刷新指令', refreshLog.daily[dateStr()] ?? 0],
    ['本次開啟頁面傳圖刷新指令', refreshSession],
    ['最近資料寫入', lastTransfer ? lastTransfer.sendMs + ' ms' : '—'],
    ['設備回覆等待', lastTransfer?.deviceVerified ? lastTransfer.panelReplyMs + ' ms' : '未回報'],
    ['局部刷新', '目前協議未使用'],
  ]) {
    let el = document.createElement('div'),
      b = document.createElement('b');
    el.textContent = k;
    b.textContent = String(v);
    el.append(b);
    $('refreshStats').append(el);
  }
  $('refreshHistory').textContent =
    refreshLog.history
      .map(
        (x) => `${x.time} ${x.mode} ${x.stage} ${x.kind} · ${x.packets} 包 · 寫入 ${x.ms} ms · ${x.result}`,
      )
      .join('\n') || '尚無記錄';
}
function recordRefresh(entry) {
  refreshLog.history.push(entry);
  refreshLog.history = refreshLog.history.slice(-40);
  persistRefresh();
  refreshUI();
}
function settleGate(ok) {
  if (!gate) return;
  const g = gate;
  if (ok && (Date.now() < g.until || document.hidden || ch !== g.channel || !device?.gatt?.connected)) return;
  gate = null;
  g.resolve(ok);
  refreshUI();
}
function waitForConfirmation(previous, next, channel, until) {
  return new Promise((resolve) => {
    gate = { previous, next, channel, until, expires: until + 300000, resolve };
    refreshUI();
  });
}
function solidPlanes(kind) {
  const b = new Uint8Array(15000),
    r = new Uint8Array(15000);
  b.fill(kind === 'black' ? 0 : 255);
  r.fill(255);
  return [b, r];
}
async function sendStage(planes, kind, mode, stage, total, channel, wait) {
  const connected = () => ch === channel && device?.gatt?.connected;
  if (!connected()) throw Error('設備已斷線');
  const started = performance.now();
  const guarded = Boolean(afeCapabilities & 16);
  const settings = { ...studioTransfer };
  const transfer = StudioTransfer.packets(planes, {
    reported: mtu,
    requested: settings.payload,
    modern: newProtocol || !!afeCapabilities,
    rle: settings.rle && newProtocol,
  });
  const batch =
    settings.batched && channel.properties?.writeWithoutResponse && channel.writeValueWithoutResponse;
  const id = guarded ? afeNextTransaction() : null;
  let sent = { count: 0, responses: 0, bytes: 0 },
    sendMs = 0,
    writeStart = started,
    panelReplyMs = null,
    result,
    pictureStarted = false,
    refreshing = false;
  try {
    if (guarded) {
      const start = new Uint8Array([0x44, id, 0, 0, 0, 0]);
      new DataView(start.buffer).setUint32(2, transfer.crc, true);
      pictureStarted = true;
      await afeRequest(start, channel, id);
    } else {
      await write([1], { channel });
      await delay(100);
    }
    log(
      `TX ${mode} ${stage}/${total} ${kind} · ${transfer.output.length} 包 · CRC32 ${StudioBitmap.hex32(transfer.crc)}`,
    );
    writeStart = performance.now();
    await StudioTransfer.send(transfer, {
      ackEvery: batch ? settings.interval : 1,
      connected,
      write: (packet, response) => write(packet, { channel, response }),
      progress(stats) {
        sent = stats;
        $('progress').value = ((stage - 1 + (stats.count / stats.total) * 0.95) / total) * 100;
        if (stats.count % 8 === 0)
          $('status').textContent =
            `第 ${stage}/${total} 段 ${stageNames[kind]} · ${stats.count}/${stats.total} 包`;
      },
    });
    sendMs = Math.round(performance.now() - writeStart);
    refreshing = true;
    appState.update('refresh', { phase: guarded ? 'WAITING_FOR_PANEL' : 'REFRESH_REQUESTED' });
    if (guarded) {
      $('status').textContent = '設備正在核對位面 CRC 並刷新';
      const panelStart = performance.now();
      await afeRequest([0x45, id], channel, id, 90000);
      panelReplyMs = Math.round(performance.now() - panelStart);
      result = '設備已核對 CRC32，面板 BUSY 未逾時';
    } else {
      await write([5], { channel });
      result = '刷新指令已送出，待目視確認';
    }
    const today = dateStr();
    refreshSession++;
    refreshLog.total++;
    refreshLog.daily[today] = (refreshLog.daily[today] || 0) + 1;
    refreshLog.daily = Object.fromEntries(Object.entries(refreshLog.daily).sort().slice(-14));
    cooldown = Date.now() + wait * 1000;
    $('progress').value = (stage / total) * 100;
    return cooldown;
  } catch (error) {
    if (!sendMs && sent.count) sendMs = Math.round(performance.now() - writeStart);
    result = refreshing ? '刷新結果未確認 · ' + error.message : '資料傳輸中止 · ' + error.message;
    if (pictureStarted && connected()) {
      try {
        await write([0x44, id], { channel });
      } catch {}
    }
    throw error;
  } finally {
    const totalMs = Math.round(performance.now() - started);
    lastTransfer = {
      ...sent,
      total: transfer.output.length,
      payloadLimit: transfer.limit,
      sendMs,
      panelReplyMs,
      totalMs,
      result,
      rate: Math.round((sent.bytes * 1000) / Math.max(1, sendMs)),
      crc32: StudioBitmap.hex32(transfer.crc),
      compressed: transfer.compressed,
      deviceVerified: guarded && result === '設備已核對 CRC32，面板 BUSY 未逾時',
    };
    recordRefresh({
      time: new Date().toISOString(),
      mode,
      stage: `${stage}/${total}`,
      kind,
      packets: sent.count,
      ms: totalMs,
      result,
      ...lastTransfer,
    });
  }
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
function studioPrivateTemplate(page = cfg.template) {
  return page === 'variable' && (templateKey === 'card' || StudioTemplates.hasSecrets(currentTemplate));
}
async function synchronizeLegacyRecovery(channel) {
  const timezone = -new Date().getTimezoneOffset() / 60;
  if (!Number.isInteger(timezone)) {
    log('原韌體僅支援整數時區，將直接恢復圖片');
    return true;
  }
  const timestamp = Math.floor(Date.now() / 1000);
  await write(
    [
      0x20,
      timestamp >>> 24,
      (timestamp >>> 16) & 255,
      (timestamp >>> 8) & 255,
      timestamp & 255,
      timezone & 255,
      0,
    ],
    { channel },
  );
  cooldown = Date.now() + Math.max(60, waitSeconds()) * 1000;
  status('已送出設備校時。請確認屏幕狀態後繼續恢復圖片。');
  return waitForConfirmation('target', 'target', channel, cooldown);
}

async function performTransfer(auto, retryFrame, spec) {
  if (busy || Date.now() < cooldown || !readyDevice()) return false;
  if (auto && (safeMode || document.hidden || nativeHold17)) return false;
  if (!retryFrame && spec.page === 'image' && !photo) {
    if (!auto) status('請先選擇圖片', 'err');
    return false;
  }
  const privateFrame = retryFrame?.privateFrame ?? studioPrivateTemplate(spec.page);
  if (privateFrame && (auto || !confirm('將含有個人內容的畫面傳送到 ' + device.name + '？'))) return false;
  let frame;
  const mode = auto || retryFrame ? 'standard' : cfg.refreshMode;
  const plan = REFRESH_PLANS[mode] || REFRESH_PLANS.standard,
    channel = ch,
    wait = waitSeconds();
  busy = true;
  appState.update('refresh', { phase: 'PREPARE' });
  runInfo = { mode, stage: 1, total: plan.length };
  updateUI();
  $('progress').value = 0;
  try {
    if (auto && recoveryTimePending && !afeCapabilities) {
      recoveryTimePending = false;
      if (!(await synchronizeLegacyRecovery(channel))) return false;
    }
    if (spec.latestAt && Date.now() >= spec.latestAt) return false;
    const flightBatch = spec.page === 'flight17' && !retryFrame ? flightBatch20(auto ? spec : null) : null;
    frame = retryFrame || renderFrame({ ...spec, flightBatch });
    if (frame && flightBatch) frame.flightDisplay = flightPageLabel20(flightBatch);
    if (!frame || frame.invalid) {
      status('請先修正模板或圖片。', 'err');
      return false;
    }
    frame.privateFrame = privateFrame;
    frame.deviceId = device?.id;
    const h = hashPlanes(frame.planes);
    if (auto && lastHash === h) {
      log('畫面相同，略過刷新');
      if (auto) advanceFlightBatch20(flightBatch, spec);
      return true;
    }
    lastHash = null;
    failedTransfer = null;
    appState.update('refresh', { phase: 'TRANSFERRING', renderMs: frame.renderMs });
    for (let i = 0; i < plan.length; i++) {
      runInfo.stage = i + 1;
      const kind = plan[i];
      if (i > 0 && document.hidden) throw Error('網頁進入背景');
      const until = await sendStage(
        kind === 'target' ? frame.planes : solidPlanes(kind),
        kind,
        mode,
        i + 1,
        plan.length,
        channel,
        wait,
      );
      if (i < plan.length - 1) {
        if (ch !== channel || !device?.gatt?.connected) throw Error('設備已斷線');
        status('中間刷新指令已送出。請等候並目視確認後再繼續。');
        if (!(await waitForConfirmation(kind, plan[i + 1], channel, until))) {
          status('已取消後續刷新。屏幕可能保留中間圖案。', 'err');
          return false;
        }
      }
    }
    lastHash = h;
    nativeHold17 = false;
    save17();
    if (mode === 'standard') {
      refreshLog.standard++;
      refreshLog.sinceClean++;
    } else if (mode === 'clean' || mode === 'deep') refreshLog.sinceClean = 0;
    persistRefresh();
    const receipt = {
      page: frame.template,
      entry: spec.entryId,
      detail: frame.flightDisplay,
      time: Date.now(),
      crc: lastTransfer.crc32,
    };
    appState.update('screen', {
      requested: receipt,
      reported: lastTransfer.deviceVerified ? receipt : null,
    });
    if (!frame.privateFrame && frame.image) {
      const preview = blankRaster();
      preview.getContext('2d').putImageData(frame.image, 0, 0);
      cachePut17('lastFrame', { png: preview.toDataURL(), template: frame.template, time: receipt.time });
    }
    if (auto) advanceFlightBatch20(flightBatch, spec);
    latency.sample(frame.renderMs + lastTransfer.sendMs);
    appState.update('refresh', { phase: 'COOLDOWN', until: cooldown, transfer: lastTransfer });

    status(
      lastTransfer.deviceVerified
        ? '設備已核對圖片 CRC32 並回報 BUSY 未逾時。'
        : '全部刷新指令已送出；請目視確認屏幕，最低 ' + wait + ' 秒保護。',
      'good',
    );
    return true;
  } catch (error) {
    lastHash = null;
    cooldown = Math.max(cooldown, Date.now() + wait * 1000);
    failedTransfer = privateFrame ? null : (frame ?? null);
    status(
      '傳送失敗：' + error.message + (privateFrame ? '；請重新發送模板。' : '；可在開發工具完整重傳。'),
      'err',
    );
    return false;
  } finally {
    runInfo = null;
    busy = false;
    updateUI();
  }
}
$('afeClock').onclick = () => nativeCalendar(3);
async function nativeCalendar(mode = 1) {
  if (mode === 3 && $('afeClock').disabled) return;
  if (busy || Date.now() < cooldown || driver !== 2) return;
  if (
    !confirm(
      mode === 3
        ? '同步時間並啟動自主資訊時鐘？'
        : mode === 2
          ? '切換原生時鐘並同步手機時間？這會停止自訂排程。'
          : '切回原生日曆並同步手機時間？',
    )
  )
    return;
  let tz = -new Date().getTimezoneOffset() / 60;
  if ((mode !== 3 || !(afeCapabilities & 8)) && !Number.isInteger(tz)) {
    status('原韌體只支援整數時區，請用原網頁處理。', 'err');
    return;
  }
  busy = true;
  updateUI();
  try {
    let t = Math.floor(Date.now() / 1000);
    if (mode === 3 && afeCapabilities & 8) {
      const b = new Uint8Array(7),
        v = new DataView(b.buffer);
      b[0] = 0x43;
      v.setUint32(1, t, true);
      v.setInt16(5, -new Date().getTimezoneOffset(), true);
      await write(b);
    } else await write([0x20, t >>> 24, (t >>> 16) & 255, (t >>> 8) & 255, t & 255, tz & 255, mode]);
    lastHash = null;
    setRun19(false, false);
    nativeHold17 = true;
    $('rotate18').checked = false;
    save18();
    save19();
    armedRecovery = false;
    $('auto').checked = false;
    automaticDue = 0;
    save();
    save17();
    cooldown = Date.now() + waitSeconds() * 1000;
    status(
      (mode === 3 ? '自主資訊時鐘' : mode === 2 ? '原生時鐘' : '原生日曆') + '指令已送出，請等候屏幕刷新。',
      'good',
    );
  } catch (e) {
    cooldown = Date.now() + waitSeconds() * 1000;
    status('日曆同步失敗：' + e.message, 'err');
  } finally {
    busy = false;
    updateUI();
  }
}
function atPath(o, path) {
  if (typeof path !== 'string' || !path) return undefined;
  return path.split('.').reduce((a, k) => (a != null && Object.hasOwn(Object(a), k) ? a[k] : undefined), o);
}
const allowed = [
  'agenda',
  'tasks',
  'noteTitle',
  'noteBody',
  'temperature',
  'weather',
  'humidity',
  'high',
  'low',
  'rain',
  'city',
];
function mapJson(raw, mapping, allowEmpty = false) {
  let m = JSON.parse(mapping);
  if (!m || Array.isArray(m) || typeof m !== 'object') throw Error('映射須為 JSON 物件');
  let result = {};
  for (let k of allowed) {
    if (!Object.hasOwn(m, k)) continue;
    let v = atPath(raw, m[k]);
    if (v === undefined || v === null) continue;
    if (['temperature', 'humidity', 'high', 'low', 'rain'].includes(k)) {
      if (finite(v)) result[k] = Number(v);
      else throw Error(k + ' 不是有效數值');
    } else if (['agenda', 'tasks'].includes(k)) {
      if (typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string'))) result[k] = v;
      else throw Error(k + ' 須為字串或字串陣列');
    } else if (typeof v === 'string') result[k] = v;
    else throw Error(k + ' 須為字串');
  }
  if (!Object.keys(result).length && !allowEmpty) throw Error('沒有任何映射欄位符合資料');
  return result;
}
function changeField(id) {
  const field = $(id),
    value = field.type === 'checkbox' ? field.checked : field.value;
  if (cfg[id] === value) return;
  cfg[id] = value;
  if (['lat', 'lon', 'city'].includes(id)) {
    locationGeneration++;
    invalidateLocation();
    appState.update('location', { label: cfg.city, key: key17() });
  }
  if (id === 'weatherEnabled') {
    dataManager.cancel((id) => id === 'weather');
    weatherReset();
    appState.update('sources', { weather: null });
  }
  if (['sourceUrl', 'mapping', 'jsonEnabled'].includes(id)) {
    dataManager.cancel((key) => key === 'json');
    templateExternal = null;
    external = {};
    extKey = '';
    extStamp17 = 0;
    sourceStamp = wxStamp17 || null;
    appState.update('sources', { json: null });
  }
  appState.update('edit', { revision: appState.state.edit.revision + 1 });
  if (id === 'auto') setRun19(cfg.auto);
  save();
  requestPreview();
  updateUI();
}
$('calendarReset').onclick = () => nativeCalendar(1);
$('nativeClock').onclick = () => nativeCalendar(2);
$('rotatePhoto').onclick = () => {
  $('imageRotation').value = String((photoAngle() + 90) % 360);
  changeField('imageRotation');
};
$('forgetHash').onclick = () => {
  lastHash = null;
  status('已清除本次畫面同步記憶');
};
$('clearLog').onclick = () => {
  $('logs').textContent = '';
};
$('copyLog').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('logs').textContent);
    status('已複製日誌');
  } catch (e) {
    status('無法自動複製，請手動選取日誌。', 'err');
  }
};
$('sample').onclick = () => {
  $('mapping').value = defaults.mapping;
  changeField('mapping');
};
$('png').onclick = () => {
  render();
  canvas.toBlob((b) => {
    if (!b) return;
    let a = document.createElement('a'),
      u = URL.createObjectURL(b);
    a.href = u;
    a.download = 'epaper-' + cfg.template + '-' + dateStr() + '.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 2000);
  }, 'image/png');
};
$('imageFile').onchange = () => {
  let f = $('imageFile').files[0];
  if (!f) return;
  let url = URL.createObjectURL(f),
    im = new Image();
  im.onload = () => {
    URL.revokeObjectURL(url);
    photo = im;
    setTemplate('image');
  };
  im.onerror = () => {
    URL.revokeObjectURL(url);
    status('無法讀取圖片', 'err');
  };
  im.src = url;
};
function showSource(message, kind = '') {
  const el = $('sourceSummary');
  el.textContent = '資料源：' + message;
  el.className = 'source-summary ' + kind;
}
function localTemplate() {
  if (cfg.template === 'variable') return !StudioTemplates.requiresData(currentTemplate);
  return ['test', 'image', 'lab', 'clock', 'offline17', 'solar17', 'count17'].includes(cfg.template);
}
$('refreshContinue').onclick = () => settleGate(true);
$('refreshCancel').onclick = () => settleGate(false);
$('resetRefresh').onclick = () => {
  if (!busy && confirm('清除本瀏覽器刷新統計？')) {
    refreshLog = { total: 0, standard: 0, sinceClean: 0, history: [], daily: {} };
    refreshSession = 0;
    persistRefresh();
    refreshUI();
  }
};
$('exportRefresh').onclick = () => {
  const a = document.createElement('a'),
    u = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              version: CURRENT_VERSION,
              device: device?.name || null,
              driver,
              firmware: version,
              stats: refreshLog,
            },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      ),
    );
  a.href = u;
  a.download = 'epaper-refresh-log-' + dateStr() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 2000);
};
$('refreshWait').addEventListener('change', () => {
  preferences.protection = 'custom';
  cfg.refreshWait = String(StudioCore.protectionSeconds('custom', $('refreshWait').value));
  $('refreshWait').value = cfg.refreshWait;
  $('protectionPreset').value = 'custom';
  save();
  saveAutomation();
  refreshUI();
});
const NEW17 = ['offline17', 'solar17', 'count17', 'flight17', 'rain17', 'sat17', 'info18', 'digital18'];
const OPT17 = {
  locMode17: 'manual',
  radius17: '100',
  flightUrl17: '',
  flightPick17: '',
  flightMin17: '',
  flightHeading17: '',

  radarZoom17: '7',
  satUrl17: '',
  eventName17: '紀念日',
  eventDate17: '',
  worldZone17: 'Asia/Macau',
  autoConnect17: true,
  autoRestore17: true,
  autoTime17: false,
  offlineCache17: true,
  keepAwake17: false,
};
let opt17 = { ...OPT17 },
  manualStop17 = false,
  nativeHold17 = false,
  deviceId17 = '';
try {
  const a = JSON.parse(localStorage.getItem('epaper17') || '{}');
  opt17 = { ...opt17, ...a.opt };
  manualStop17 = !!a.manual;
  nativeHold17 = !!a.native;
  deviceId17 = a.device || '';
} catch {}
let remote17 = null,
  wxStamp17 = 0,
  wxObserved17 = null,
  extStamp17 = 0,
  recoverAt17 = 0,
  flight17 = null,
  rain17 = null,
  sat17 = null,
  frames17 = [],
  wake17 = null,
  keepBusy17 = false;
function save17() {
  try {
    localStorage.setItem(
      'epaper17',
      JSON.stringify({
        opt: opt17,
        manual: manualStop17,
        native: nativeHold17,
        device: preferences.remember ? deviceId17 : '',
      }),
    );
  } catch {}
}
function rec17(t) {
  $('recoverStatus17').textContent = t;
  log(t);
}
function liveMsg17(t) {
  $('liveStatus17').textContent = t;
}
let db17;
function database17() {
  if (!db17)
    db17 = new Promise((resolve, reject) => {
      if (!window.indexedDB) return reject(Error('IndexedDB unavailable'));
      const r = indexedDB.open('epaper-offline-v17', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('cache');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  return db17;
}
async function cachePut17(k, v) {
  if (!opt17.offlineCache17) return;
  try {
    let d = await database17();
    let tx = d.transaction('cache', 'readwrite');
    tx.objectStore('cache').put(v, k);
  } catch (e) {
    log('快取寫入失敗 ' + e.message);
  }
}
async function cacheGet17(k) {
  try {
    const d = await database17();
    return await new Promise((res, rej) => {
      const r = d.transaction('cache').objectStore('cache').get(k);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  } catch {
    return null;
  }
}
async function hydrate17() {
  if (!opt17.offlineCache17) return;
  const keys = {
    weather: providerKey('weather'),
    json: providerKey('json'),
    flight: providerKey('flight'),
    rain: providerKey('rain'),
    satellite: providerKey('satellite'),
  };
  const legacyWeatherKey = JSON.stringify([cfg.city, cfg.lat, cfg.lon]);
  const slots = { weather: 'wx', json: 'external', flight: 'flight', rain: 'rain', satellite: 'sat' };
  await Promise.all(
    Object.entries(slots).map(async ([id, slot]) => {
      let record = await cacheGet17(slot);
      if (!record || (record.key !== keys[id] && !(id === 'weather' && record.key === legacyWeatherKey)))
        return;
      if (id === 'weather' || id === 'json') {
        if (!record.data || !Number.isFinite(record.time)) return;
        record = { ...record, key: keys[id], fetched: record.time };
      }
      if (id === 'flight' && !Array.isArray(record.items)) return;
      if (id === 'rain' || id === 'satellite') {
        if (!/^data:image\/png[;,]/.test(record.png || '')) return;
        try {
          record = { ...record, im: await loadImage17(record.png) };
        } catch {
          return;
        }
      }
      if (
        !Number.isFinite(record.fetched) ||
        !enabledSource(id) ||
        providerKey(id) !== keys[id] ||
        productFor(id)
      )
        return;
      dataManager.seed(id, keys[id], record);
      publishProduct(id, record, false);
    }),
  );
}
function key17() {
  return JSON.stringify([Number(cfg.lat), Number(cfg.lon)]);
}
function flightKey17() {
  return JSON.stringify([key17(), opt17.radius17, opt17.flightUrl17]);
}
function rainKey17() {
  return JSON.stringify([key17(), opt17.radarZoom17, opt18.radarSource18, opt18.hkoRange18]);
}
function stamp17(t) {
  return t ? dateStr(new Date(t)).slice(5) + ' ' + hm(new Date(t)) : '—';
}
function coords17() {
  let a = Number(cfg.lat),
    b = Number(cfg.lon);
  if (!finite(cfg.lat) || !finite(cfg.lon) || Math.abs(a) > 90 || Math.abs(b) > 180)
    throw Error('無效經緯度');
  return [a, b];
}
function fillFlights17() {
  const el = $('flightPick17');
  el.replaceChildren(new Option('最近航班', ''));
  if (flight17?.key === flightKey17())
    for (const a of flight17.items) el.add(new Option(a.name + ' · ' + a.distance.toFixed(1) + ' km', a.id));
  el.value = opt17.flightPick17 || '';
}
async function keep17() {
  if (keepBusy17) return;
  keepBusy17 = true;
  try {
    if (!opt17.keepAwake17 || document.hidden) {
      if (wake17) {
        await wake17.release().catch(() => {});
        wake17 = null;
      }
      if (navigator.bluetooth?.setScreenDimEnabled) await navigator.bluetooth.setScreenDimEnabled(true);
      return;
    }
    if (navigator.bluetooth?.setScreenDimEnabled) {
      await navigator.bluetooth.setScreenDimEnabled(false);
      $('awakeStatus17').textContent = 'Bluefy 防休眠已請求；請實機確認。';
    } else if (navigator.wakeLock?.request) {
      if (!wake17 || wake17.released) wake17 = await navigator.wakeLock.request('screen');
      $('awakeStatus17').textContent = 'Screen Wake Lock 已請求；只限前景。';
    } else $('awakeStatus17').textContent = '瀏覽器不支援防休眠，請調整 iPhone 自動鎖定。';
  } catch (e) {
    $('awakeStatus17').textContent = '防休眠請求失敗：' + e.message;
  } finally {
    keepBusy17 = false;
  }
}
const OPT18 = {
  digit18: '8',
  minute18: '5',
  rotate18: false,
  night18: true,
  geo18: true,
  radarSource18: 'auto',
  hkoRange18: '128',
  satRange18: '10',
  pages: [
    { id: 'info18', on: true, min: 5 },
    { id: 'calendar', on: true, min: 2 },
    { id: 'weather', on: true, min: 2 },
    { id: 'flight17', on: false, min: 5 },
    { id: 'rain17', on: false, min: 5 },
    { id: 'sat17', on: false, min: 5 },
  ],
};
let opt18 = { ...OPT18 },
  health18 = {};
try {
  const a = JSON.parse(localStorage.getItem('epaper18') || 'null');
  if (a) {
    for (const k of ['digit18', 'minute18', 'radarSource18', 'hkoRange18', 'satRange18'])
      if (a[k] != null) opt18[k] = String(a[k]);
    for (const k of ['rotate18', 'night18', 'geo18']) if (typeof a[k] === 'boolean') opt18[k] = a[k];
    for (const p of opt18.pages) {
      let q = a.pages?.find((x) => x.id === p.id);
      if (q) {
        p.on = !!q.on;
        p.min = Math.max(2, Math.min(60, Number(q.min) || 5));
      }
    }
  } else {
    cfg.template = 'info18';
    nativeHold17 = false;
    manualStop17 = false;
    save();
  }
} catch (e) {
  console.warn(e);
}
function save18() {
  try {
    localStorage.setItem('epaper18', JSON.stringify(opt18));
  } catch {}
}
function healthSet18(k, t) {
  health18[k] = t;
  if (
    (k === '航班' && cfg.template === 'flight17') ||
    (k === '雷達' && cfg.template === 'rain17') ||
    (k === '衛星' && cfg.template === 'sat17')
  )
    showSource(k + '：' + t);
  const el = $('health18');
  if (el)
    el.textContent = Object.entries(health18)
      .map(([a, b]) => a + '：' + b)
      .join('\n');
}
function satKey18() {
  return opt17.satUrl17 || JSON.stringify([key17(), opt18.satRange18, 'GIBS']);
}
let gateway19 = '';
try {
  gateway19 = JSON.parse(localStorage.getItem('epaper19') || '{}').gateway || '';
} catch {}
function save19() {
  try {
    localStorage.setItem('epaper19', JSON.stringify({ gateway: gateway19, run: preferences.auto }));
  } catch {}
}
const DEFAULT_GATE20 = 'https://epaper-gateway.sithoufai.workers.dev';
const geo20 = { mode: 'standard', polarity: 'bright', grid: true, map: true };
try {
  Object.assign(geo20, JSON.parse(localStorage.getItem('epaper20') || '{}'));
} catch {}
gateway19 = gateway19 || DEFAULT_GATE20;
function save20() {
  localStorage.setItem('epaper20', JSON.stringify(geo20));
}
