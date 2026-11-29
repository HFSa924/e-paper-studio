'use strict';

const comparisonFields = {
  strength:'labStrength', gamma:'labGamma', brightness:'labBrightness',
  contrast:'labContrast', serpentine:'labSerpentine'
};
const labSamples = {
  gray:'灰階映射', red:'紅色濃淡', photo:'同一張相片', map:'地理線條',
  radar:'雷達回波分級', satellite:'衛星雲圖分級', pixels:'原生像素對齊', fonts:'字型與邊緣補償'
};
const labStorage = 'epaper-lab-presets-v1';
let labPhoto = null;
let photoGeneration = 0;
let comparisonKey = '';
let comparisonFrames = new Map();
let comparisonSelected = '';
let savedPresets = [];

function syncComparisonControls() {
  for (const [key, id] of Object.entries(comparisonFields)) {
    const element = $(id);
    if (element.type === 'checkbox') element.checked = draftProfile[key];
    else element.value = draftProfile[key];
  }
}

function rasterSource(mode, scale) {
  const source = blankRaster(W * scale, H * scale);
  const g = source.getContext('2d', {willReadFrequently:true});
  g.scale(scale,scale);
  g.fillStyle = '#fff';
  g.fillRect(0,0,W,H);

  if (mode === 'photo') {
    const image = labPhoto || photo;
    if (!image) return null;
    const ratio = Math.min(W / image.width, H / image.height);
    const w = ratio * image.width, h = ratio * image.height;
    g.imageSmoothingQuality = 'high';
    g.drawImage(image, (W-w)/2, (H-h)/2, w, h);
  } else {
    const gradient = g.createLinearGradient(0,0,W,0);
    gradient.addColorStop(0, mode === 'red' ? '#f00' : '#000');
    gradient.addColorStop(1,'#fff');
    g.fillStyle = gradient;
    g.fillRect(0,0,W,151);
    const shades = mode === 'red' ? [0,38,72,103,132,155,182,210] : [24,51,85,105,125,145,172,219];
    shades.forEach((value,i) => {
      g.fillStyle = mode === 'red' ? `rgb(255,${value},${value})` : `rgb(${value},${value},${value})`;
      g.fillRect(i * 50,151,50,149);
    });
  }
  return areaAverage(g.getImageData(0,0,W * scale,H * scale), W,H,scale);
}

function geoLabFrame(mode) {
  const canvas = blankRaster(), g = canvas.getContext('2d',{willReadFrequently:true});
  g.fillStyle = '#fff';
  g.fillRect(0,0,W,H);
  if (mode === 'satellite') {
    g.fillStyle = '#202020';
    g.fillRect(0,0,W,H);
    for (const [x,y,radius] of [[85,75,80],[210,118,112],[331,188,85],[112,233,75]]) {
      const shade = g.createRadialGradient(x,y,0,x,y,radius);
      shade.addColorStop(0,'rgba(255,255,255,.95)');
      shade.addColorStop(.6,'rgba(130,130,130,.85)');
      shade.addColorStop(1,'rgba(32,32,32,0)');
      g.fillStyle = shade;
      g.fillRect(x-radius,y-radius,radius*2,radius*2);
    }
    g.putImageData(StudioRender.classifySatellite(g.getImageData(0,0,W,H),geo20),0,0);
  } else {
    g.strokeStyle = '#444';
    for (let index = 1; index <= 4; index++) {
      g.beginPath();
      g.moveTo(6,58 * index + .5);
      g.bezierCurveTo(121,19 + 29 * index,234,275 - 21 * index,393,45 + 51 * index);
      g.lineWidth = index;
      g.stroke();
    }
    g.putImageData(StudioRender.classifyMap(g.getImageData(0,0,W,H)),0,0);
    if (mode === 'radar') {
      const layer = blankRaster(), overlay = layer.getContext('2d',{willReadFrequently:true});
      for (const [x,y,radius,color] of [[109,107,55,'#35aee9'],[196,135,61,'#349a75'],[267,171,45,'#f14920']]) {
        overlay.fillStyle = color;
        overlay.beginPath();
        overlay.arc(x,y,radius,0,Math.PI*2);
        overlay.fill();
      }
      const image = overlay.getImageData(0,0,W,H);
      StudioRender.classifyRadar(image);
      overlay.putImageData(image,0,0);
      g.drawImage(layer,0,0);
    }
  }
  g.fillStyle = '#fff';
  g.fillRect(130,258,140,29);
  g.fillStyle = '#000';
  g.font = '14px Arial, sans-serif';
  g.textAlign = 'center';
  g.fillText('SYNTHETIC SAMPLE',200,278);
  return StudioRender.quantize(g.getImageData(0,0,W,H),{}, {content:'ink'});
}

function comparisonFrame(mode, algorithm) {
  if (mode === 'pixels') return rawDiagnostic('rawWidthGrid');
  if (mode === 'fonts') return lab16('edgeAB');
  if (['map','radar','satellite'].includes(mode)) return geoLabFrame(mode);
  const source = rasterSource(mode,draftProfile.scale);
  if (!source) return null;
  if (mode === 'photo' && display16.photoBoost !== 'off') photoComp16(source);
  return StudioRender.quantize(source,{}, {...draftProfile,algorithm,content:'photo'});
}

function compareLab() {
  if ($('lab').hidden || !$('labComparison').open) return;
  const mode = $('labSource').value, view = $('labCompareView').value;
  const photoSource = labPhoto || photo;
  const tone = ['photo','gray','red'].includes(mode);
  const profiles = tone ? view === 'all' ? Object.keys(StudioRender.algorithms) :
    [...new Set([$('labAlgorithmA').value,$('labAlgorithmB').value])] : ['classified'];
  const key = JSON.stringify({mode,view,profiles,photoGeneration,currentPhoto:photoSource?.src,
    profile:draftProfile,edges:display16,geo:geo20});
  if (key === comparisonKey) return;
  comparisonKey = key;
  comparisonFrames = new Map();
  const grid = $('labComparisonGrid');
  grid.replaceChildren();
  const first = tone ? rasterSource(mode,draftProfile.scale) : comparisonFrame(mode,'none');
  if (!first) {
    $('labCompareStatus').textContent = '選擇圖片，或先在「自訂圖片」匯入相片。';
    return;
  }
  if (tone && mode === 'photo' && display16.photoBoost !== 'off') photoComp16(first);
  for (const algorithm of profiles) {
    const result = tone ? StudioRender.quantize(new ImageData(first.data.slice(),W,H),{},
      {...draftProfile,algorithm,content:'photo'}) : first;
    comparisonFrames.set(algorithm,result);
    const preview = blankRaster();
    preview.getContext('2d').putImageData(result,0,0);
    const button = document.createElement('button');
    button.className = 'lab-choice';
    button.type = 'button';
    const name = StudioRender.algorithms[algorithm] ?? labSamples[mode];
    button.setAttribute('aria-label',name + ' · 套用至主預覽');
    const label = document.createElement('span');
    label.textContent = name;
    button.append(preview,label);
    button.onclick = () => {
      comparisonSelected = algorithm;
      if (algorithm !== 'classified') draftProfile.dither = algorithm;
      labPattern = 'advanced';
      if (cfg.template !== 'lab') enterLab();
      else updateLab();
      $('labCompareStatus').textContent = `主預覽使用 ${name} · 可用原有「傳送測試圖」`;
    };
    grid.append(button);
  }
  $('labCompareStatus').textContent = tone ?
    '各格使用同一張輸入和同一組參數。選取任一結果可在主預覽放大或傳送。' :
    '選取結果以原生 400 × 300 送至主預覽。';
}

function advancedLabImage() {
  if (comparisonFrames.has(comparisonSelected)) return comparisonFrames.get(comparisonSelected);
  return comparisonFrame($('labSource').value, comparisonSelected || draftProfile.dither) ?? rawDiagnostic('rawWidthGrid');
}

function showPresets() {
  const selection = $('labPresetList').value;
  $('labPresetList').replaceChildren(new Option('選擇已驗證預設',''),
    ...savedPresets.map(p => new Option(p.name + ' · ' + p.validatedAt.slice(0,10),p.name)));
  if (savedPresets.some(p => p.name === selection)) $('labPresetList').value = selection;
}

function bindLabAddendum() {
  for (const id of ['labAlgorithmA','labAlgorithmB','labDither','dither16']) {
    $(id).replaceChildren(...Object.entries(StudioRender.algorithms).map(([id,text]) => new Option(text,id)));
  }
  $('labAlgorithmA').value = 'floyd';
  $('labAlgorithmB').value = 'jjn';
  for (const [key,id] of Object.entries(comparisonFields)) {
    const el = $(id);
    el.onchange = () => {
      draftProfile[key] = el.type === 'checkbox' ? el.checked : Number(el.value);
      draftProfile = validProfile(draftProfile);
      updateLab();
    };
  }
  syncComparisonControls();
  for (const [key,label] of Object.entries(labSamples)) $('labSource').add(new Option(label,key));
  for (const id of ['labSource','labCompareView','labAlgorithmA','labAlgorithmB']) {
    $(id).onchange = () => { compareLab(); if (cfg.template === 'lab' && labPattern === 'advanced') render(); };
  }
  $('labComparison').ontoggle = compareLab;
  $('labCompareFile').onchange = async () => {
    const file = $('labCompareFile').files[0];
    if (!file) return;
    if (file.size > 24 * 1024 * 1024) { $('labCompareStatus').textContent = '圖片上限 24 MiB'; return; }
    const generation = ++photoGeneration;
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
      image.src = url;
      await image.decode();
      if (generation !== photoGeneration) return;
      labPhoto = image;
      $('labSource').value = 'photo';
      compareLab();
      if (labPattern === 'advanced') render();
    } catch { $('labCompareStatus').textContent = '無法解碼圖片'; }
    finally { URL.revokeObjectURL(url); }
  };
  try {
    const values = JSON.parse(localStorage.getItem(labStorage) || '[]');
    if (Array.isArray(values)) savedPresets = values.filter(p => typeof p?.name === 'string' &&
      typeof p.validatedAt === 'string' && p.profile && p.display && p.safe).slice(0,20);
  } catch {}
  showPresets();
  $('labPresetSave').onclick = () => {
    const name = $('labPresetName').value.trim();
    if (!name || !$('labPresetVerified').checked) {
      $('labPresetStatus').textContent = '輸入名稱，並確認已在實體屏幕驗證。';
      return;
    }
    const stored = {name, profile:validProfile(draftProfile),display:validDisplay16(display16),
      safe:validSafe(activeSafe),validatedAt:new Date().toISOString(),device:device?.name || null};
    const presets = [stored,...savedPresets.filter(p => p.name !== name)].slice(0,20);
    try {
      localStorage.setItem(labStorage,JSON.stringify(presets));
      savedPresets = presets;
      showPresets();
      $('labPresetList').value = name;
      $('labPresetVerified').checked = false;
      $('labPresetStatus').textContent = '已保存，驗證來源為使用者的實體屏幕檢查。';
    } catch { $('labPresetStatus').textContent = '瀏覽器儲存失敗。'; }
  };
  $('labPresetLoad').onclick = () => {
    const preset = savedPresets.find(p => p.name === $('labPresetList').value);
    if (!preset) return;
    if (!safeLayout(validSafe(preset.safe)).w) { $('labPresetStatus').textContent = '預設的安全區無效'; return; }
    activeProfile = validProfile(preset.profile);
    draftProfile = {...activeProfile};
    display16 = validDisplay16(preset.display);
    draftSafe = activeSafe = validSafe(preset.safe);
    storeDisplay16();
    try { localStorage.setItem('epaper-safe-v014',JSON.stringify(activeSafe)); } catch {}
    lastHash = null;
    fillSafe();
    updateLab();
    $('labPresetStatus').textContent = '已套用 ' + preset.name;
  };
}
