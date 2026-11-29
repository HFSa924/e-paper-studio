'use strict';

let afeProtocol = 0;
let afeCapabilities = 0;
let afePending = null;
let afeStatusWaiter = null;
let afeLastStatus = null;
let afeSequence = 0;
const afeNextTransaction = () => ++afeSequence & 255;

function afeDisconnected() {
  afeProtocol = afeCapabilities = 0;
  afeLastStatus = null;
  afePending?.reject(Error('BLE 已斷開，設備操作結果未知'));
  afeStatusWaiter?.reject(Error('BLE 已斷開'));
}

function afeDiscovered(value) {
  if (value.byteLength !== 5 || value.getUint32(0) !== 0x41464501 || !(value.getUint8(4) & 1)) return false;
  afeProtocol = value.getUint8(3);
  afeCapabilities = value.getUint8(4);
  return true;
}

function afeUI(ready, locked) {
  $('afeClock').disabled = !ready || locked || !(afeCapabilities & 1);
  $('afeControls').disabled = !ready || locked || !(afeCapabilities & 2);
  $('afeDiag').disabled = !ready || locked || !(afeCapabilities & 4);
  $('templateNative').disabled = !ready || locked || (templateKey === 'info' && !(afeCapabilities & 1));
}

function afeAcknowledged(bytes) {
  if (!afeCapabilities || bytes[1] !== 1) return false;
  if (bytes.length === 16 && bytes[0] === 0x42) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const flags = bytes[3], enhanced = (afeCapabilities & 16) !== 0;
    afeLastStatus = {
      page:bytes[2], lowSupply:(flags & 1) !== 0, busyFault:(flags & 2) !== 0,
      timeValid:enhanced ? (flags & 4) !== 0 : null, autonomous:enhanced ? (flags & 8) !== 0 : null,
      total:view.getUint32(4,true), today:view.getUint32(8,true), ticks:view.getUint32(12,true)
    };
    const pages = ['圖片','月曆','原生時鐘','資訊時鐘','天氣'];
    $('afeState').textContent = [
      afeLastStatus.autonomous === null ? null : afeLastStatus.autonomous ? '自主運行' : '自主模式已停止',
      pages[afeLastStatus.page] || '頁面未回報',
      afeLastStatus.timeValid === null ? null : afeLastStatus.timeValid ? '時間有效' : '需要校時',
      `自主全刷 ${afeLastStatus.total} 次（今日 ${afeLastStatus.today} 次）`,
      `上次操作 ${Math.round(afeLastStatus.ticks * 1000 / 16384)} ms`,
      afeLastStatus.busyFault ? 'BUSY 故障' : null, afeLastStatus.lowSupply ? '供電偏低' : null
    ].filter(Boolean).join(' · ');
    afeStatusWaiter?.resolve(afeLastStatus);
    return true;
  }
  if (bytes.length !== 4 || ![0x41,0x44,0x45].includes(bytes[0])) return false;
  if (afePending?.command === bytes[0] && afePending.id === bytes[2]) {
    if (bytes[3] === 1) afePending.resolve();
    else {
      const code = (bytes[3] << 24) >> 24;
      const messages = bytes[0] === 0x41 ?
        {'-1':'設定格式或 CRC 錯誤','-2':'前一筆設定尚未寫完','-3':'設備 Flash 寫入失敗'} :
        {'-1':'目標面板或命令長度不符','-2':'BUSY 或控制器故障','-3':'位面長度、順序、CRC 或交易期限不符'};
      afePending.reject(Error(messages[code] || '設備錯誤 ' + code));
    }
  }
  return true;
}

async function afeRequest(packet, channel, id, timeoutMs = 10000) {
  if (afePending) throw Error('已有設備交易進行中');
  const reply = new Promise((resolve,reject) => { afePending = {command:packet[0], id, resolve, reject}; });
  const timer = setTimeout(() => afePending?.reject(Error('設備回覆逾時，操作結果未知')), timeoutMs);
  try { await Promise.all([reply, write(packet, {channel})]); }
  finally { clearTimeout(timer); afePending = null; }
}

async function afeStatus(channel, timeoutMs = 2000) {
  if (afeStatusWaiter) throw Error('已在讀取設備狀態');
  const reply = new Promise((resolve,reject) => { afeStatusWaiter = {resolve,reject}; });
  const timer = setTimeout(() => afeStatusWaiter?.reject(Error('未收到設備狀態')), timeoutMs);
  try {
    const [state] = await Promise.all([reply, write([0x42], {channel})]);
    return state;
  } finally { clearTimeout(timer); afeStatusWaiter = null; }
}

async function afeCommitSnapshot(bytes, channel) {
  if (!(afeCapabilities & 2) || ch !== channel) throw Error('設定同步能力或連線已變更');
  bytes.set([0x41,1,afeNextTransaction()]);
  new DataView(bytes.buffer).setUint32(16, StudioBitmap.crc32(bytes.subarray(0,16)), true);
  await afeRequest(bytes, channel, bytes[2]);
}

async function afeSyncProfile() {
  if (busy || $('afeControls').disabled) return;
  const channel = ch;
  busy = true;
  updateUI();
  try {
    const bytes = new Uint8Array(20);
    const fields = new DataView(bytes.buffer);
    bytes[3] = Number($('afeTheme').value);
    bytes[4] = Number($('afeRotate').checked) | (Number($('afePolicy').value) << 1) |
      (Number($('afeNight').checked) << 4) | (Number($('afe12').checked) << 6);
    if ($('afeWeather').checked) {
      const lat = Number(cfg.lat), lon = Number(cfg.lon);
      if (!finite(cfg.lat) || !finite(cfg.lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw Error('無效經緯度');
      const params = new URLSearchParams({latitude:lat,longitude:lon,timeformat:'unixtime',
        current:'temperature_2m,relative_humidity_2m,weather_code',daily:'precipitation_probability_max',forecast_days:'1'});
      const result = await getJson('https://api.open-meteo.com/v1/forecast?' + params);
      const c = result?.current;
      const values = [c?.temperature_2m,c?.relative_humidity_2m,result?.daily?.precipitation_probability_max?.[0],c?.weather_code];
      const limits = [[-100,100],[0,100],[0,100],[0,99]];
      if (!values.every((v,i) => Number.isFinite(v) && v >= limits[i][0] && v <= limits[i][1]) ||
          !Number.isInteger(c.time) || c.time < 1 || c.time > 0xffffffff) throw Error('氣象模型資料不完整');
      bytes.set([1,...values.map(Math.round)],5);
      fields.setUint32(10,c.time,true);
      fields.setUint16(14,60,true);
    }
    await afeCommitSnapshot(bytes, channel);
    $('afeState').textContent = '設備已確認保存設定，下一次自主刷新時生效';
  } catch (error) { $('afeState').textContent = error.message; }
  finally { busy = false; updateUI(); }
}

async function afeReadDiagnostics() {
  if ($('afeDiag').disabled || busy) return;
  busy = true;
  updateUI();
  try { await afeStatus(ch); }
  catch (error) { $('afeState').textContent = error.message; }
  finally { busy = false; updateUI(); }
}
