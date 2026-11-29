'use strict';

const hardwareProfilePath = './firmware/hardware_profiles/nrf52811-ssd1619-bwr.json';
let studioHardware = null;
let developerChannel = null;
let developerDeadline = 0;
let developerGatt = null;
let failedTransfer = null;
let lastTransfer = null;

const defaultTransfer = { payload: 244, batched: false, interval: 10, rle: true };
let studioTransfer = { ...defaultTransfer };
try {
  const stored = JSON.parse(localStorage.getItem('epaper-transfer-v1') || '{}') || {};
  if (Number.isInteger(stored.payload) && stored.payload >= 20 && stored.payload <= 244)
    studioTransfer.payload = stored.payload;
  if (Number.isInteger(stored.interval) && stored.interval >= 1 && stored.interval <= 30)
    studioTransfer.interval = stored.interval;
  studioTransfer.batched = stored.batched === true;
  studioTransfer.rle = stored.rle !== false;
} catch {}

function decodeHardwareProfile(input) {
  const normalized = input.replace(/\s+/g, '').replace(/^0x/i, '').toUpperCase();
  if (!/^(?:[0-9A-F]{18}|[0-9A-F]{26})$/.test(normalized)) throw Error('請輸入 9 或 13 bytes 的 HEX');
  const bytes = [...normalized.matchAll(/../g)].map(([byte]) => parseInt(byte, 16));
  const hardwareMatch =
    studioHardware &&
    (bytes.length === 13
      ? normalized.slice(0, 22) === studioHardware.fullConfiguration.slice(0, 22)
      : normalized === studioHardware.miniProgramGpio);
  const pinOrder =
    bytes.length === 13
      ? { MOSI: 0, SCLK: 1, CS: 2, DC: 3, RST: 4, BUSY: 5, BS: 6, EN: 10, LED: 9, Wakeup: 8 }
      : { MOSI: 0, SCLK: 1, CS: 2, DC: 3, RST: 4, BUSY: 5, BS: 6, EN: 7, LED: 8 };
  return {
    format: bytes.length === 13 ? 'EPD Config' : 'Mini Program GPIO',
    hex: normalized,
    matches: !!hardwareMatch,
    pins: Object.fromEntries(Object.entries(pinOrder).map(([label, index]) => [label, bytes[index]])),
    modelId: bytes.length === 13 ? bytes[7] : null,
    mode: bytes.length === 13 ? bytes[11] : null,
    weekStart: bytes.length === 13 ? bytes[12] : null,
  };
}

function hardwareReadout(input) {
  const result = decodeHardwareProfile(input);
  const pins = Object.entries(result.pins).map(
    ([label, pin]) => `${label.padEnd(8)} ${pin === 255 ? '0xFF' : 'P0.' + String(pin).padStart(2, '0')}`,
  );
  if (result.modelId !== null) {
    pins.push('Model    0x' + result.modelId.toString(16).padStart(2, '0'));
    pins.push('Mode     ' + (['Picture', 'Calendar', 'Clock', 'INFO_CLOCK'][result.mode] || result.mode));
    pins.push('Week     ' + result.weekStart);
  }
  return [result.format + (result.matches ? ' · 符合候選配置' : ''), ...pins].join('\n');
}

function writeLog(message) {
  $('devActionStatus').textContent = message;
  log(message);
}

function developerDisarm() {
  developerChannel = null;
  developerDeadline = 0;
  $('devArm').checked = false;
  $('devConfirm').value = '';
  $('devRawHex').value = '';
}

function developerDisconnected() {
  developerGatt = null;
  developerDisarm();
  $('devGattOutput').textContent = '等待連線';
}

function developerCompatible() {
  if (!ch || !device?.gatt?.connected || !studioHardware || !configHex) return false;
  try {
    return (
      decodeHardwareProfile(configHex).matches &&
      (version === studioHardware.legacyVersion || !!afeCapabilities)
    );
  } catch {
    return false;
  }
}

function developerUI(connected, locked) {
  if (developerChannel && (developerChannel !== ch || Date.now() >= developerDeadline)) developerDisarm();
  const candidate = developerCompatible();
  const armed = candidate && developerChannel === ch && !locked;
  const afeReset = (afeCapabilities & 2) !== 0;
  const legacyReset = !afeCapabilities && version === studioHardware?.legacyVersion;
  $('devFactory').textContent = legacyReset ? '重設 0x19 裝置設定' : '重設 AFE 設定';
  $('devResetScope').textContent = legacyReset
    ? '0x19 重設會刪除保存的腳位、面板、模式和週首設定，並按裝置韌體的出廠配置重啟。'
    : afeReset
      ? '重設 AFE 主題、輪播、顯示間隔和天氣快取。GPIO 與開機頁面沿用設備現有設定。'
      : '連線後顯示重設範圍。';
  $('devArm').disabled = !candidate || locked;
  for (const id of ['devReboot', 'devRawSend', 'devRawHex', 'devConfirm']) $(id).disabled = !armed;
  $('devFactory').disabled = !armed || !(afeReset || legacyReset);
  $('devInspectGatt').disabled = !connected || locked;
  $('devReadProfile').disabled = !configHex;
  $('devRetry').disabled =
    !failedTransfer ||
    failedTransfer.deviceId !== device?.id ||
    !connected ||
    driver !== 2 ||
    locked ||
    fetching;
  const connection = connected
    ? (afeCapabilities ? 'AFE 協議 ' + afeProtocol : 'Legacy') + ' · 0x' + version?.toString(16)
    : '未連接';
  const received = connected ? ' · 已回報寫入上限 ' + mtu + ' bytes' : '';
  $('devCompatibility').textContent = connection + received + (candidate ? ' · 符合 nRF52811 候選配置' : '');
  const active =
    studioTransfer.batched && ch?.properties?.writeWithoutResponse && ch?.writeValueWithoutResponse;
  $('devTransferActual').textContent = connected
    ? `此連線 payload ≤ ${Math.min(studioTransfer.payload, mtu, 244)} bytes · ${active ? '每 ' + studioTransfer.interval + ' 包及每個位面末包要求 ATT 回應' : '每包要求 ATT 回應'}`
    : '連線後顯示實際 payload 上限';
  $('devStats').textContent = lastTransfer
    ? `${lastTransfer.result}\n${lastTransfer.count}/${lastTransfer.total} 包，${lastTransfer.responses} 個 ATT 回應，${lastTransfer.bytes} bytes\n` +
      `${lastTransfer.sendMs} ms 傳資料，${lastTransfer.rate} bytes/s，CRC32 ${lastTransfer.crc32}\n` +
      `${lastTransfer.compressed ? 'RLE' : '原始位面'} · 含命令／刷新回覆 ${lastTransfer.totalMs} ms`
    : '尚無傳輸記錄';
}

async function inspectDeviceGatt() {
  if ($('devInspectGatt').disabled) return;
  const channel = ch;
  busy = true;
  updateUI();
  try {
    const services = await device.gatt.getPrimaryServices();
    const list = [];
    for (const service of services) {
      const characteristics = await service.getCharacteristics();
      list.push({
        uuid: service.uuid,
        characteristics: characteristics.map((c) => ({
          uuid: c.uuid,
          properties: ['read', 'write', 'writeWithoutResponse', 'notify', 'indicate'].filter(
            (key) => c.properties[key],
          ),
        })),
      });
    }
    if (channel !== ch) return;
    developerGatt = list;
    $('devGattOutput').textContent =
      list
        .map(
          (item) =>
            item.uuid +
            '\n' +
            item.characteristics.map((c) => '  ' + c.uuid + ' · ' + c.properties.join(', ')).join('\n'),
        )
        .join('\n') || '此連線未授權任何服務';
  } catch (error) {
    if (channel === ch) $('devGattOutput').textContent = error.message;
  } finally {
    busy = false;
    updateUI();
  }
}

async function developerAction(action) {
  if (
    $(action).disabled ||
    busy ||
    !developerCompatible() ||
    developerChannel !== ch ||
    Date.now() >= developerDeadline ||
    Date.now() < cooldown
  )
    return;
  const channel = ch;
  let command;
  if (action === 'devRawSend') {
    const hex = $('devRawHex').value.trim().replace(/^0x/i, '').toLowerCase();
    if (hex === '01') command = [1];
    else if (hex === '42' && afeCapabilities & 4) command = [0x42];
    else {
      $('devActionStatus').textContent = '只接受 01（控制器初始化並回報 MTU／時間）或 AFE 42（統計）';
      return;
    }
  } else if (action === 'devReboot') {
    if (!confirm('重新啟動 ' + device.name + '？設備時間可能需要重新同步。')) return;
    command = [0x91];
  } else if (action === 'devFactory') {
    if ($('devConfirm').value.trim() !== 'RESET ' + device.name) {
      $('devActionStatus').textContent = '請輸入 RESET ' + device.name + ' 確認重設';
      return;
    }
    if (!(afeCapabilities & 2)) {
      if (
        afeCapabilities ||
        version !== studioHardware.legacyVersion ||
        !confirm('清除 ' + device.name + ' 的 0x19 裝置設定並重啟？')
      )
        return;
      command = [0x99];
    }
  } else return;
  developerDisarm();
  busy = true;
  updateUI();
  try {
    if (action === 'devFactory' && !command) {
      await afeCommitSnapshot(new Uint8Array(20), channel);
      $('afeTheme').value = '0';
      $('afePolicy').value = '0';
      for (const id of ['afeRotate', 'afeNight', 'afe12', 'afeWeather']) $(id).checked = false;
      writeLog('設備已確認重設 AFE 設定及天氣快取');
    } else {
      if (action !== 'devRawSend') {
        manualStop17 = true;
        armedRecovery = false;
        save17();
      }
      await write(command, { channel });
      writeLog(
        action === 'devReboot'
          ? '已送出重啟指令'
          : action === 'devFactory'
            ? '已送出 0x19 設定重設指令'
            : '已送出開發指令 ' + command[0].toString(16).padStart(2, '0'),
      );
    }
  } catch (error) {
    writeLog('操作結果未確認 · ' + error.message);
  } finally {
    busy = false;
    updateUI();
  }
}

function bindDeveloper() {
  fetch(hardwareProfilePath)
    .then((response) => {
      if (!response.ok) throw Error('無法讀取硬件 profile');
      return response.json();
    })
    .then((profile) => {
      studioHardware = profile;
      $('devProfileInput').placeholder = profile.fullConfiguration;
      $('devProfileSource').textContent =
        profile.target +
        ' · ' +
        profile.flashKiB +
        ' KiB Flash · ' +
        profile.ramKiB +
        ' KiB RAM · ' +
        profile.panel.width +
        '×' +
        profile.panel.height +
        ' BWR';
      updateUI();
    })
    .catch((error) => {
      $('devProfileSource').textContent = error.message;
    });
  const ids = { payload: 'devPayload', batched: 'devBatch', interval: 'devAck', rle: 'devRle' };
  for (const [name, id] of Object.entries(ids)) {
    const el = $(id);
    if (el.type === 'checkbox') el.checked = studioTransfer[name];
    else el.value = studioTransfer[name];
    el.onchange = () => {
      studioTransfer[name] =
        el.type === 'checkbox'
          ? el.checked
          : Math.max(
              Number(el.min),
              Math.min(Number(el.max), Math.trunc(Number(el.value) || defaultTransfer[name])),
            );
      if (el.type !== 'checkbox') el.value = studioTransfer[name];
      try {
        localStorage.setItem('epaper-transfer-v1', JSON.stringify(studioTransfer));
      } catch {}
      updateUI();
    };
  }
  $('devInspectGatt').onclick = inspectDeviceGatt;
  $('devDecode').onclick = () => {
    try {
      $('devProfileOutput').textContent = hardwareReadout(
        $('devProfileInput').value || studioHardware?.fullConfiguration || '',
      );
    } catch (error) {
      $('devProfileOutput').textContent = error.message;
    }
  };
  $('devReadProfile').onclick = () => {
    $('devProfileInput').value = configHex;
    $('devDecode').click();
  };
  $('devArm').onchange = () => {
    if (!$('devArm').checked || !developerCompatible()) developerDisarm();
    else {
      developerChannel = ch;
      developerDeadline = Date.now() + 60000;
      $('devActionStatus').textContent = '開發指令已解鎖 60 秒，執行一次後鎖定';
    }
    updateUI();
  };
  for (const id of ['devReboot', 'devFactory', 'devRawSend']) $(id).onclick = () => developerAction(id);
  $('devRetry').onclick = () => {
    if (failedTransfer) void transmit(false, failedTransfer);
  };
  $('devExport').onclick = () =>
    studioDownload(
      'epaper-diagnostics.json',
      JSON.stringify(
        {
          capturedAt: new Date().toISOString(),
          firmware: version,
          model: driver,
          config: configHex,
          reportedPayload: mtu,
          afe: { protocol: afeProtocol, capabilities: afeCapabilities, status: afeLastStatus },
          gatt: developerGatt,
          transfer: lastTransfer,
          refresh: refreshLog.history,
          log: $('logs').textContent,
          api: apiLog,
          scheduler: appState.state.playback,
          render: { firstPreviewMs, lastRenderMs, renderCount, frames: renderTimes },
          memory: performance.memory?.usedJSHeapSize ?? null,
        },
        null,
        2,
      ),
      'application/json',
    );
}
