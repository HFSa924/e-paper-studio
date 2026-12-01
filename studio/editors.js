'use strict';

function studioDownload(name, bytes, type = 'application/octet-stream') {
  const url = URL.createObjectURL(bytes instanceof Blob ? bytes : new Blob([bytes], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function blankRaster(width = W, height = H) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

function canvasPng(element) {
  return new Promise((resolve, reject) =>
    element.toBlob((blob) => (blob ? resolve(blob) : reject(Error('無法匯出 PNG'))), 'image/png'),
  );
}

function paintPlanePreview(planes) {
  const element = blankRaster(),
    g = element.getContext('2d');
  const frame = g.createImageData(W, H);
  const pixels = StudioBitmap.indicesFromPlanes(planes, W, H);
  pixels.forEach((pixel, index) => {
    const i = index * 4;
    frame.data[i] = pixel === 1 ? 0 : 255;
    frame.data[i + 1] = frame.data[i + 2] = pixel ? 0 : 255;
    frame.data[i + 3] = 255;
  });
  g.putImageData(frame, 0, 0);
  return element;
}

async function exportScreenAsset() {
  if (!lastPlanes || (templateRenderError && cfg.template === 'variable')) return;
  const format = $('assetFormat').value;
  const planes = lastPlanes.map((plane) => plane.slice());
  const asset = StudioBitmap.compile(planes, W, H);
  const meta = asset.metadata;
  const artifacts = {
    raw: ['screen.bin', asset.raw],
    black: ['screen.black.bin', asset.black],
    red: ['screen.red.bin', asset.red],
    packed: ['screen.bwr2.bin', asset.packed],
    rle: ['screen.rle', asset.rle],
    bmp: ['screen.bmp', asset.bmp, 'image/bmp'],
  };
  const button = $('assetDownload');
  button.disabled = true;
  try {
    if (artifacts[format]) studioDownload(...artifacts[format]);
    else if (format === 'png') studioDownload('screen.png', await canvasPng(paintPlanePreview(planes)));
    else if (format === 'c') studioDownload('screen.h', StudioBitmap.cArray(...planes, W, H), 'text/plain');
    else {
      const png = new Uint8Array(await (await canvasPng(paintPlanePreview(planes))).arrayBuffer());
      const header = new TextEncoder().encode(StudioBitmap.cArray(...planes, W, H));
      for (const [name, data, format] of [
        ['screen.png', png, 'PNG RGB'],
        ['screen.h', header, 'C header: B1+R1'],
      ]) {
        meta.files[name] = {
          format,
          bytes: data.length,
          crc32: StudioBitmap.hex32(StudioBitmap.crc32(data)),
        };
      }
      studioDownload('screen.json', JSON.stringify(meta, null, 2), 'application/json');
    }
    $('assetStatus').textContent =
      `400 × 300 · 黑紅共 ${asset.raw.length} bytes · CRC32 ${meta.files['screen.bin'].crc32} · RLE ${asset.rle.length} bytes`;
  } catch (error) {
    $('assetStatus').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

const TEMPLATE_STORAGE = 'epaper-template-layout-v1';
let templateKey = 'info';
let templateValues = Object.create(null);
const savedTemplateValues = Object.create(null);
let customLayout = StudioTemplates.readSchema({
  schema: 1,
  name: '自訂便箋',
  background: 'white',
  variables: [
    { id: 'heading', type: 'text', scope: 'static', label: '標題', default: '我的桌面' },
    { id: 'date', type: 'date', scope: 'native', source: 'clock.date', label: '日期' },
    { id: 'note', type: 'text', scope: 'dynamic', source: 'json.note.body', label: 'JSON 便箋' },
  ],
  widgets: [
    { id: 'title', type: 'text', x: 16, y: 16, w: 368, h: 42, value: { bind: 'heading' }, size: 30 },
    { id: 'date', type: 'text', x: 16, y: 72, w: 368, h: 26, value: { bind: 'date' }, size: 20 },
    { id: 'rule', type: 'line', x: 16, y: 110, w: 368, h: 2, color: 'red' },
    { id: 'note', type: 'text', x: 16, y: 133, w: 368, h: 50, value: { bind: 'note' }, size: 20 },
  ],
});
try {
  const saved = JSON.parse(localStorage.getItem(TEMPLATE_STORAGE) || 'null');
  if (saved?.values && typeof saved.values === 'object') Object.assign(savedTemplateValues, saved.values);
  if (saved?.custom) customLayout = StudioTemplates.readSchema(saved.custom);
  if (saved?.key === 'custom' || Object.hasOwn(StudioTemplates.builtins, saved?.key)) templateKey = saved.key;
} catch {}
let currentTemplate =
  templateKey === 'custom' ? customLayout : StudioTemplates.readSchema(StudioTemplates.builtins[templateKey]);
let templateRenderError = false;

function loadTemplateValues() {
  templateValues = Object.create(null);
  if (templateKey === 'card' || StudioTemplates.hasSecrets(currentTemplate)) return;
  const values = savedTemplateValues[templateKey];
  for (const variable of currentTemplate.variables) {
    const value = values?.[variable.id];
    if (variable.scope === 'static' && variable.type !== 'secret' && typeof value === 'string')
      templateValues[variable.id] = value.slice(0, 2400);
  }
}

function saveTemplateEditor() {
  if (templateKey !== 'card' && !StudioTemplates.hasSecrets(currentTemplate)) {
    const values = Object.create(null);
    for (const variable of currentTemplate.variables)
      if (
        variable.scope === 'static' &&
        variable.type !== 'secret' &&
        Object.hasOwn(templateValues, variable.id)
      )
        values[variable.id] = String(templateValues[variable.id]).slice(0, 2400);
    savedTemplateValues[templateKey] = values;
  }
  try {
    localStorage.setItem(
      TEMPLATE_STORAGE,
      JSON.stringify({ key: templateKey, custom: customLayout, values: savedTemplateValues }),
    );
  } catch {
    $('templateStatus').textContent = '瀏覽器無法保存模板版面';
  }
}

function templateData(time) {
  const data = weather();
  return {
    now: time,
    weather: {
      location: data.city,
      temperature: num(data.temp, '°C'),
      description: data.desc,
      humidity: num(data.humidity, '%'),
      rain: num(data.rain, '%'),
    },
    json: cfg.jsonEnabled ? templateExternal || external : {},
  };
}

let templateExternal = null;
function drawBoundTemplate(time) {
  const errors = StudioTemplates.draw(ctx, currentTemplate, templateValues, {
    ...templateData(time),
    red: redEnabled(),
    scale: profile().scale,
    macaoHolidays: cfg.macaoHolidays,
    writeText: text,
    writeHolidayMark: holidayMark,
    writeClock(value, x, y, width, height, color) {
      const gap = width * 0.022,
        colon = width * 0.11;
      const digit = (width - gap * 4 - colon) / 4;
      let left = x;
      for (const character of value) {
        if (character === ':') {
          ctx.fillStyle = color;
          const dot = Math.min(8, colon * 0.28);
          ctx.fillRect(left + (colon - dot) / 2, y + height * 0.27, dot, dot);
          ctx.fillRect(left + (colon - dot) / 2, y + height * 0.65, dot, dot);
          left += colon + gap;
        } else {
          if (digit >= 12 && height >= 24) seg18(character, left, y, digit, height, color);
          left += digit + gap;
        }
      }
    },
    writePhoto: drawTemplatePhoto,
    markExact: markExactRect,
  });
  templateRenderError = errors.length > 0;
  if (!renderContext?.detached) $('templateRenderError').textContent = errors.join(' · ');
}

function markExactRect({ x, y, width, height }) {
  if (width && height) textRects16.push({ x0: x, y0: y, x1: x + width, y1: y + height, kind: 'exact' });
}

function drawTemplatePhoto(widget) {
  if (!photo) throw Error('請在模板版面匯入照片');
  const settings = profile(),
    scale = settings.scale;
  const rect = StudioRender.nativeRect(ctx, widget, scale, true);
  const { width, height } = rect;
  if (!width || !height) return;
  const source = blankRaster(width * scale, height * scale);
  const g = source.getContext('2d', { willReadFrequently: true });
  const widthRatio = width / photo.width,
    heightRatio = height / photo.height;
  const fit =
    widget.fit === 'contain' ? Math.min(widthRatio, heightRatio) : Math.max(widthRatio, heightRatio);
  const w = widget.fit === 'stretch' ? width : photo.width * fit;
  const h = widget.fit === 'stretch' ? height : photo.height * fit;
  g.scale(scale, scale);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, width, height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, (width - w) / 2, (height - h) / 2, w, h);
  const output = areaAverage(g.getImageData(0, 0, source.width, source.height), width, height, scale);
  if (display16.photoBoost !== 'off') photoComp16(output, rect.x, rect.y);
  StudioRender.quantize(
    output,
    {},
    { ...settings, algorithm: settings.dither, content: 'photo', redAllowed: redEnabled() },
  );
  const layer = blankRaster(width, height);
  layer.getContext('2d').putImageData(output, 0, 0);
  StudioRender.placeNative(ctx, layer, rect, scale);
  markExactRect(rect);
}

function templatePreview() {
  setTemplate('variable');
  $('templateStatus').textContent = '已更新 400 × 300 本機預覽';
}

function refreshTemplateFields() {
  const root = $('templateVariables');
  root.replaceChildren();
  const context = templateData(now());
  const values = StudioTemplates.resolve(currentTemplate, templateValues, context);
  for (const variable of currentTemplate.variables) {
    const label = document.createElement('label');
    label.textContent = variable.label;
    const isStatic = variable.scope === 'static';
    const field = document.createElement(
      variable.type === 'lines' ? 'textarea' : variable.type === 'security' ? 'select' : 'input',
    );
    if (variable.type === 'lines') field.rows = 3;
    else if (variable.type === 'security') {
      for (const [key, text] of [
        ['WPA', 'WPA／WPA2'],
        ['WEP', 'WEP'],
        ['nopass', '開放網絡'],
      ])
        field.add(new Option(text, key));
    } else field.type = { secret: 'password', date: 'date', number: 'number' }[variable.type] || 'text';
    field.value = values.get(variable.id) || (variable.type === 'security' ? 'WPA' : '');
    field.disabled = !isStatic;
    field.autocomplete = 'off';
    if (isStatic) {
      field.oninput = () => {
        templateValues[variable.id] = field.value;
        if (variable.type !== 'secret') saveTemplateEditor();
        appState.update('edit', { revision: appState.state.edit.revision + 1 });
        if (cfg.template === 'variable') render();
      };
    } else {
      const hint = document.createElement('small');
      hint.textContent = ' · ' + (variable.scope === 'native' ? '本機變數' : variable.source);
      label.append(hint);
    }
    label.append(field);
    root.append(label);
  }
}

function refreshWidgetEditor() {
  const select = $('templateWidget');
  const selected = select.value;
  select.replaceChildren(
    ...currentTemplate.widgets.map((widget) => new Option(widget.id + ' · ' + widget.type, widget.id)),
  );
  if (currentTemplate.widgets.some((widget) => widget.id === selected)) select.value = selected;
  updateWidgetControls();
}

const geometry = { x: 'templateX', y: 'templateY', w: 'templateW', h: 'templateH' };
function updateWidgetControls() {
  const selected = currentTemplate.widgets.find((widget) => widget.id === $('templateWidget').value);
  if (selected) for (const [key, id] of Object.entries(geometry)) $(id).value = selected[key];
  updateDataBindingControls(selected);
}

function resetTemplateVars(empty) {
  templateValues = Object.create(null);
  if (empty)
    for (const variable of currentTemplate.variables)
      if (variable.scope === 'static') templateValues[variable.id] = '';
  saveTemplateEditor();
  refreshTemplateFields();
  templatePreview();
}

function refreshTemplateEditor(resetValues = true) {
  $('templateType').value = templateKey;
  $('templateNative').hidden = !['info', 'calendar'].includes(templateKey);
  $('templateNative').textContent = templateKey === 'calendar' ? '切換設備原生日曆' : '啟動設備自主資訊時鐘';
  $('templateJson').value = JSON.stringify(currentTemplate, null, 2);
  if (resetValues) loadTemplateValues();
  refreshTemplateFields();
  refreshWidgetEditor();
  updateUI();
}

function bindTemplateEditor() {
  const select = $('templateType');
  for (const [key, template] of Object.entries(StudioTemplates.builtins))
    select.add(new Option(template.name, key));
  select.add(new Option('自訂 JSON', 'custom'));
  select.onchange = () => {
    templateKey = select.value;
    currentTemplate =
      templateKey === 'custom'
        ? customLayout
        : StudioTemplates.readSchema(StudioTemplates.builtins[templateKey]);
    refreshTemplateEditor();
    saveTemplateEditor();
    templatePreview();
  };
  $('templatePreview').onclick = templatePreview;
  $('templateDefaults').onclick = () => resetTemplateVars(false);
  $('templateClear').onclick = () => resetTemplateVars(true);
  $('templateNative').onclick = () => nativeCalendar(templateKey === 'info' ? 3 : 1);
  $('templateDataFetch').onclick = async () => {
    if (busy || fetching) return;
    setTemplate('variable');
    const key = templateKey;
    const result = await refreshSources();
    if (key !== templateKey) return;
    refreshTemplateFields();
    templatePreview();
    if (!result) $('templateStatus').textContent = '資料更新未完成，預覽使用現有資料';
  };
  $('templateJsonApply').onclick = () => {
    try {
      customLayout = StudioTemplates.readSchema($('templateJson').value);
      templateKey = 'custom';
      currentTemplate = customLayout;
      refreshTemplateEditor(false);
      saveTemplateEditor();
      templatePreview();
    } catch (error) {
      $('templateStatus').textContent = error.message;
    }
  };
  $('templateWidget').onchange = updateWidgetControls;
  $('templateGeometry').onclick = () => {
    try {
      const target = $('templateWidget').value;
      const widgets = currentTemplate.widgets.map((widget) =>
        widget.id === target
          ? {
              ...widget,
              ...Object.fromEntries(
                Object.entries(geometry).map(([key, id]) => [
                  key,
                  $(id).value === '' ? NaN : Number($(id).value),
                ]),
              ),
            }
          : widget,
      );
      currentTemplate = customLayout = StudioTemplates.readSchema({ ...currentTemplate, widgets });
      templateKey = 'custom';
      refreshTemplateEditor(false);
      saveTemplateEditor();
      templatePreview();
    } catch (error) {
      $('templateStatus').textContent = error.message;
    }
  };
  $('templatePhoto').onchange = async () => {
    const file = $('templatePhoto').files[0];
    if (!file) return;
    const url = URL.createObjectURL(file),
      image = new Image();
    try {
      image.src = url;
      await image.decode();
      if ($('templatePhoto').files[0] !== file) return;
      photo = image;
      templatePreview();
    } catch {
      $('templateStatus').textContent = '無法解碼模板照片';
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  $('assetDownload').onclick = exportScreenAsset;
  refreshTemplateEditor();
}
