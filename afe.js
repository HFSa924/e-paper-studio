// One profile transaction fits an ATT write at the minimum MTU.
let afeMinuteOffset=false;
let afePending = null;
let afeSequence = 0;
function afeDisconnected() {
  afeMinuteOffset=false;
  if (afePending) afePending.reject(Error('BLE 已斷開，提交結果未知'));
  document.getElementById('afeControls').disabled = true;
  document.getElementById('afeDiag').disabled = true;
}
function afeAcknowledged(bytes) {
  if (bytes.length===16 && bytes[0]===0x42 && bytes[1]===1) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    $('afeState').textContent='開機至今完整刷新嘗試 '+view.getUint32(4,true)+' 次，當日 '+view.getUint32(8,true)+' 次，上次操作 '+view.getUint32(12,true)+' RTC ticks，狀態 '+bytes[3];
    return true;
  }
  if (bytes.length !== 4 || bytes[0] !== 0x41 || bytes[1] !== 1) return false;
  if (afePending && afePending.id === bytes[2]) {
    if (bytes[3] === 1) afePending.resolve();
    else afePending.reject(Error('設備拒絕提交，錯誤碼 '+(bytes[3]-256)));
  }
  return true;
}
async function afeSyncProfile() {
  if (busy || afePending || $('afeControls').disabled) return;
  const channel = ch;
  busy = true;
  updateUI();
  try {
    const bytes = new Uint8Array(20);
    const fields = new DataView(bytes.buffer);
    bytes.set([0x41,1,++afeSequence & 255,Number($('afeTheme').value),Number($('afeRotate').checked) | (Number($('afePolicy').value)<<1) | (Number($('afeNight').checked)<<4) | (Number($('afe12').checked)<<6)]);
    if ($('afeWeather').checked) {
      const params = new URLSearchParams({latitude:cfg.lat,longitude:cfg.lon,timeformat:'unixtime',
        current:'temperature_2m,relative_humidity_2m,weather_code',daily:'precipitation_probability_max',forecast_days:'1'});
      const result=await getJson('https://api.open-meteo.com/v1/forecast?'+params);
      const c=result?.current;
      const values=[c?.temperature_2m,c?.relative_humidity_2m,result.daily?.precipitation_probability_max?.[0],c?.weather_code];
      const limits=[[-100,100],[0,100],[0,100],[0,99]];
      if(!values.every((v,i)=>Number.isFinite(v)&&v>=limits[i][0]&&v<=limits[i][1]) ||
        !Number.isInteger(c.time) || c.time<1 || c.time>0xffffffff) throw Error('氣象模型資料不完整');
      bytes.set([1,...values.map(Math.round)],5);
      fields.setUint32(10,c.time,true);
      fields.setUint16(14,60,true);
    }
    let crc=0xffffffff;
    for(const value of bytes.slice(0,16)) {
      crc^=value;
      for(let i=0;i<8;i++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    fields.setUint32(16,~crc,true);
    if(ch!==channel || !device?.gatt.connected) throw Error('BLE 連線已變更');
    const ack=new Promise((resolve,reject)=>{afePending={id:bytes[2],resolve,reject}});
    const timeout=setTimeout(()=>afePending?.reject(Error('未收到設備提交確認')),10000);
    try { await Promise.all([ack,write(bytes)]); }
    finally { clearTimeout(timeout); afePending=null; }
    $('afeState').textContent='設備已確認保存設定，下一次自主刷新時生效';
  } catch(error) { $('afeState').textContent=error.message; }
  finally { busy=false; updateUI(); }
}

async function afeReadDiagnostics() {
  if ($('afeDiag').disabled || busy) return;
  try { await write([0x42]); } catch(e) { $('afeState').textContent=e.message; }
}
