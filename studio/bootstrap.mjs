import * as state from './core/state.mjs';
import * as automation from './core/automation.mjs';
import * as refresh from './core/refresh.mjs';
import * as settings from './core/settings.mjs';
import * as device from './core/device.mjs';
import * as firmware from './core/firmware.mjs';
import * as providers from './core/providers.mjs';
import * as geography from './core/geography.mjs';

import * as personal from './core/personal.mjs';
import * as macaoHolidays from './core/macao-holidays.mjs';

globalThis.StudioCore = Object.freeze({
  ...state,
  ...automation,
  ...refresh,
  ...settings,
  ...device,
  ...firmware,
  ...providers,
  ...geography,
  ...personal,
  ...macaoHolidays,
});
const scripts = [
  './vendor/qrcode.js',
  './rendering.js',
  './bitmap.js',
  './transfer.js',
  './templates.js',
  './editors.js',
  './lab.js',
  './developer.js',
  './firmware-manager.js',
  '../afe.js',
  './coastlines.js',
  './regional-coastlines.js',
  './presentation.js',
  './geo-views.js',
  './frame-renderer.js',
  './app.js',
  './runtime.js',
  './source-products.js',
  './image-editor.js',
  './personal.js',
  './layout-editor.js',
  './updates.js',
  './timeline.js',
  './interface.js',
];
function load(source) {
  return new Promise((resolve, reject) => {
    const element = document.createElement('script');
    element.async = false;
    element.src = new URL(source, import.meta.url).href;
    element.onload = resolve;
    element.onerror = () => reject(Error('無法載入 Studio 資源'));
    document.head.append(element);
  });
}
try {
  await Promise.all(scripts.map(load));
  await globalThis.startStudio();
  window.dispatchEvent(new Event('studio-ready'));
} catch (error) {
  const status = document.getElementById('status');
  status.textContent = 'Studio 啟動失敗 · ' + (error?.message || String(error));
  status.classList.add('err');
  console.error(error);
}
