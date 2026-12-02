'use strict';

const firmwareLogKey = 'afe-firmware-log-v1';
const firmwareDiscoveryText = {
  disconnected: '等待連線',
  pending: '正在唯讀探索',
  'without-bonds': 'FE59 · Buttonless DFU Without Bonds',
  'with-bonds': 'FE59 · Buttonless DFU With Bonds',
  'service-only': '已找到 FE59，未見相符的 Buttonless Characteristic',
  'unexpected-properties': 'FE59 的 Characteristic 屬性與參考紀錄不同',
  permission: '瀏覽器未授權 FE59。重新選取設備或使用 nRF Connect',
  'not-visible': '瀏覽器未見 FE59。可用 nRF Connect 核對實機服務',
  error: 'DFU 探索逾時或讀取失敗',
};
let firmwareDiscovery = null;
let firmwareCatalog = null;
let firmwareCatalogFailed = false;
let experimentalPackages = [];
let firmwareFile = null;
let firmwareFileGeneration = 0;
let firmwareLog = [];
try {
  const saved = JSON.parse(localStorage.getItem(firmwareLogKey) || '[]');
  if (Array.isArray(saved))
    firmwareLog = saved
      .filter((row) => typeof row?.time === 'string' && typeof row?.message === 'string')
      .slice(0, 30);
} catch {}

function appendFirmwareLog(message) {
  firmwareLog = [{ time: new Date().toISOString(), message }, ...firmwareLog].slice(0, 30);
  try {
    localStorage.setItem(firmwareLogKey, JSON.stringify(firmwareLog));
  } catch {}
  paintFirmwareLog();
}

function paintFirmwareLog() {
  changeText(
    'fwLog',
    firmwareLog.map(({ time, message }) => time + ' · ' + message).join('\n') || '尚無紀錄',
  );
  $('fwExport').disabled = firmwareLog.length === 0;
}

function firmwareDisconnected() {
  firmwareDiscovery = null;
}

function currentFirmwareIdentity() {
  return {
    firmware: version,
    afe: Boolean(afeProtocol),
    configuration: configHex.toUpperCase(),
    dfu: firmwareDiscovery?.state,
  };
}

function updateFirmwareManager(ready, locked) {
  const installed = currentFirmwareIdentity();
  const hexVersion = Number.isInteger(installed.firmware)
    ? '0x' + installed.firmware.toString(16).padStart(2, '0')
    : '等待連線';
  changeText('fwVersion', hexVersion);
  changeText('fwAfe', ready ? (installed.afe ? 'AFE 協議 ' + afeProtocol : 'Legacy') : '等待連線');
  let hardware = '等待連線';
  if (ready && installed.configuration) {
    const model = /^.{14}02/.test(installed.configuration) ? 'SSD1619_420_BWR' : '配置待核對';
    const matched =
      studioHardware &&
      installed.configuration.length === 26 &&
      installed.configuration.startsWith(studioHardware.fullConfiguration.slice(0, 22));
    hardware = [model, matched ? '符合 nRF52811 候選腳位' : '候選腳位待核對', installed.configuration].join(
      ' · ',
    );
  }
  changeText('fwHardware', hardware);
  changeText('fwDfu', ready ? firmwareDiscoveryText[firmwareDiscovery?.state] || '等待唯讀查核' : '等待連線');
  $('fwInspect').disabled = !ready || locked || firmwareDiscovery?.state === 'pending';
  $('fwRecord').disabled = !ready || locked;
  $('fwGatt').hidden = !ready || !firmwareDiscovery?.uuid;
  if (!$('fwGatt').hidden)
    changeText(
      'fwGatt',
      [
        firmwareDiscovery.uuid,
        ...firmwareDiscovery.characteristics.map(
          ({ uuid, properties }) => uuid + ' · ' + properties.join(', '),
        ),
      ].join('\n'),
    );
  changeText(
    'fwRelease',
    firmwareCatalogFailed
      ? 'Blocked · 相容性清單無法載入'
      : firmwareCatalog === null
        ? '載入相容性清單'
        : firmwareCatalog.length
          ? '有通過樣機驗收的套件，請核對板版及 SHA-256'
          : 'Blocked · 暫無相容性與恢復均已驗證的 OTA 套件',
  );
  if (!firmwareFile) return;
  const { sha, size } = firmwareFile;
  const match = StudioCore.matchFirmwareFile(firmwareCatalog ?? [], sha, size);
  const experimental = experimentalPackages.find((file) => file.sha256 === sha && file.bytes === size);
  const result = match
    ? ready && StudioCore.firmwareGattMatch(match.release, match.file, installed)
      ? '套件指紋及 GATT 相符。請按相容性報告核對實機板版及 Bootloader'
      : '套件指紋相符，尚未取得相符的設備 GATT 證據'
    : experimental
      ? 'Experimental · 符合離線驗證的 App-only ZIP · 測試金鑰簽章已核對 · 請勿刷入'
      : '此指紋未列入已驗證套件';
  changeText('fwChecksum', result + ' · SHA-256 ' + sha);
}

async function inspectFirmwareDfu() {
  if ($('fwInspect').disabled) return;
  const epoch = deviceSession.epoch;
  firmwareDiscovery = { state: 'pending' };
  // Avoid running beside a normal mode transition or picture transfer.
  busy = true;
  updateUI();
  try {
    const found = await deviceSession.inspectDfu();
    if (epoch !== deviceSession.epoch) return;
    firmwareDiscovery = found;
    appendFirmwareLog(firmwareDiscoveryText[found.state]);
  } finally {
    busy = false;
    updateUI();
    foregroundLoop.wake();
  }
}

async function readFirmwareZip(file) {
  const generation = ++firmwareFileGeneration;
  firmwareFile = null;
  if (!file) {
    changeText('fwChecksum', 'SHA-256 會在瀏覽器內計算。');
    return;
  }
  if (!/\.zip$/i.test(file.name) || !file.size || file.size > StudioCore.MAX_DFU_ZIP) {
    changeText('fwChecksum', '請選擇不超過 1 MiB 的 DFU ZIP。');
    return;
  }
  changeText('fwChecksum', '正在計算 SHA-256');
  try {
    const bytes = await file.arrayBuffer();
    const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    if (generation !== firmwareFileGeneration) return;
    firmwareFile = { sha, size: file.size };
    appendFirmwareLog('已查核 ZIP 指紋 · ' + sha);
    updateUI();
  } catch {
    if (generation === firmwareFileGeneration) changeText('fwChecksum', '無法讀取 ZIP 或計算 SHA-256。');
  }
}

function bindFirmwareManager() {
  $('fwInspect').onclick = inspectFirmwareDfu;
  $('fwZip').onchange = (event) => void readFirmwareZip(event.target.files?.[0]);
  $('fwRecord').onclick = () => {
    if (!readyDevice()) return;
    const installed = currentFirmwareIdentity();
    appendFirmwareLog(
      [
        '版本 0x' + installed.firmware.toString(16),
        installed.afe ? 'AFE 協議 ' + afeProtocol : 'Legacy',
        installed.configuration,
        firmwareDiscoveryText[installed.dfu] || 'DFU 待查核',
      ]
        .filter(Boolean)
        .join(' · '),
    );
  };
  $('fwExport').onclick = () =>
    studioDownload(
      'afe-firmware-log.json',
      JSON.stringify({ schema: 1, entries: firmwareLog }, null, 2),
      'application/json',
    );
  paintFirmwareLog();
  fetch('./firmware/ota/candidates.json')
    .then((response) => {
      if (!response.ok) throw Error('Experimental OTA catalog');
      return response.json();
    })
    .then((catalog) => {
      experimentalPackages = StudioCore.experimentalFirmwareCatalog(catalog, 'nrf52811-ssd1619-bwr-420');
      const rows = experimentalPackages.map((file) => {
        const row = document.createElement('li');
        const size = new Intl.NumberFormat('en-US');
        const name = file.variant === 'upstream' ? 'Upstream v1.9' : 'AFE Lite';
        const space = file.appHeadroomBytes < 0
          ? '超出 App 分區 ' + size.format(-file.appHeadroomBytes) + ' B'
          : file.maxExistingAppBytesForDualBank === 0
            ? '參考分區僅可單銀行'
            : '雙銀行須核對既有 App 容量';
        row.textContent = name + ' · App-only ' + size.format(file.appBytes) + ' B · ' + space + ' · P-256 測試簽章已核對';
        return row;
      });
      $('fwExperiments').replaceChildren(...rows);
      if (rows.length) updateUI();
    })
    .catch(() => changeText('fwExperiments', '暫時無法讀取研究套件資料。'));
  fetch('./firmware/ota/catalog.json')
    .then((response) => {
      if (!response.ok) throw Error('OTA catalog');
      return response.json();
    })
    .then((catalog) => {
      firmwareCatalog = StudioCore.approvedFirmwareCatalog(catalog, 'nrf52811-ssd1619-bwr-420');
      const packages = firmwareCatalog.flatMap((release) =>
        release.packages.map((item) => {
          const row = document.createElement('li');
          row.textContent = release.boardRevision + ' · ' + item.name + ' · SHA-256 ' + item.sha256;
          return row;
        }),
      );
      $('fwPackages').replaceChildren(...packages);
      $('fwPackages').hidden = packages.length === 0;
    })
    .catch(() => {
      firmwareCatalogFailed = true;
    })
    .finally(updateUI);
}
