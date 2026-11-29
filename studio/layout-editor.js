'use strict';

let widgetDrag = null,
  layoutLayer = null,
  layoutLastKey = '';
const layoutHistory = [],
  layoutFuture = [];
function keepLayoutBefore() {
  layoutHistory.push(currentTemplate);
  if (layoutHistory.length > 24) layoutHistory.shift();
  layoutFuture.length = 0;
}

function setWidgetLayout(layout, selected) {
  currentTemplate = customLayout = StudioTemplates.readSchema(layout);
  templateKey = 'custom';
  refreshTemplateEditor(false);
  if (currentTemplate.widgets.some((widget) => widget.id === selected)) $('templateWidget').value = selected;
  updateWidgetControls();
  saveTemplateEditor();
  setTemplate('variable');
  paintLayoutEditor(true);
}

function paintLayoutEditor(force = false) {
  if (!layoutLayer || $('templateEditor').hidden || activeView !== 'studio') return;
  const selected = $('templateWidget').value;
  const key = JSON.stringify([renderCount, selected, currentTemplate.widgets, widgetDrag?.xy]);
  if (!force && key === layoutLastKey) return;
  layoutLastKey = key;
  const g = layoutLayer.getContext('2d');
  g.fillStyle = currentTemplate.background === 'black' ? '#151512' : '#fff';
  g.fillRect(0, 0, W, H);
  if (lastPreviewPage === 'variable') {
    const { x, y, w, h } = safeLayout(activeSafe);
    if (w && h) g.drawImage(canvas, x, y, w, h, 0, 0, W, H);
  }
  g.lineWidth = 1;
  for (const widget of currentTemplate.widgets) {
    const slot = widgetDrag?.id === widget.id ? { ...widget, ...widgetDrag.xy } : widget;
    g.strokeStyle = widget.id === selected ? '#ad3831' : '#67806d';
    g.setLineDash(widget.id === selected ? [] : [3, 3]);
    g.strokeRect(slot.x + 0.5, slot.y + 0.5, Math.max(1, slot.w - 1), Math.max(1, slot.h - 1));
    if (widget.id === selected && !widget.locked) {
      g.fillStyle = '#ad3831';
      g.fillRect(slot.x + slot.w - 7, slot.y + slot.h - 7, 7, 7);
    }
  }
}

function updateDataBindingControls(widget) {
  if (!widget || !$('layoutBinding')) return;
  const variables = currentTemplate.variables.filter((item) => item.type !== 'secret');
  $('layoutBinding').replaceChildren(
    new Option('使用文字', ''),
    ...variables.map((item) => new Option(item.label, item.id)),
  );
  $('layoutBinding').value = widget.value?.bind || '';
  $('layoutLiteral').value = typeof widget.value === 'string' ? widget.value : '';
  $('layoutUnit').value = widget.unit || '';
  $('layoutDigits').value = widget.digits ?? '';
  $('layoutThreshold').value = widget.threshold ?? '';
  $('layoutBind').disabled = ![
    'clock',
    'calendar',
    'text',
    'number',
    'progress',
    'sparkline',
    'todo',
    'week',
    'shifts',
    'countdown',
    'qr',
  ].includes(widget.type);
}

function bindLayoutEditor() {
  const details = $('templateEditor').querySelector('details');
  details.insertAdjacentHTML(
    'afterbegin',
    `<div class="layout-studio"><canvas id="layoutCanvas" width="400" height="300" aria-label="圖元位置可拖曳"></canvas>
  <div class="row"><label>版面<select id="layoutPreset"><option value="">自訂</option><option value="full">Full Screen</option><option value="half">50／50</option><option value="split">60／40</option><option value="wide">70／30</option><option value="grid">2 × 2</option><option value="header">Header + Content</option><option value="dashboard">Dashboard</option><option value="sidebar">Sidebar</option></select></label>
  <label><input id="layoutSnap" type="checkbox" checked> 4 px 網格</label></div>
  <div class="row actions"><button id="layoutDuplicate">複製</button><button id="layoutFront">置頂</button><button id="layoutLock">鎖定／解鎖</button>
  <button id="layoutUndo">撤銷</button><button id="layoutRedo">重做</button><button id="layoutExport">匯出版面</button></div>
  <div class="form-row">
    <label>新增圖元<select id="layoutNewType"><option value="text">文字</option><option value="number">數值</option><option value="progress">進度</option><option value="sparkline">趨勢圖</option><option value="qr">QR</option><option value="photo">圖片</option><option value="line">分隔線</option></select></label>
    <button id="layoutAdd">新增</button><button id="layoutRemove">移除目前圖元</button>
    <label>內容或變數<select id="layoutBinding"><option value="">使用文字</option></select><input id="layoutLiteral" maxlength="2400" aria-label="內容文字"></label>
    <label>數值單位<input id="layoutUnit" maxlength="12"></label>
    <label>小數位數<input id="layoutDigits" type="number" min="0" max="4"></label>
    <label>紅色門檻<input id="layoutThreshold" type="number" step="any"></label>
    <button id="layoutBind">套用資料綁定</button>
  </div><p class="note" id="layoutStatus"></p></div>`,
  );
  layoutLayer = $('layoutCanvas');
  const coordinate = (event) => {
    const r = layoutLayer.getBoundingClientRect();
    return [((event.clientX - r.left) * W) / r.width, ((event.clientY - r.top) * H) / r.height];
  };
  const snap = (value) => {
    const n = $('layoutSnap').checked ? 4 : 1;
    return Math.round(value / n) * n;
  };
  layoutLayer.onpointerdown = (event) => {
    const [x, y] = coordinate(event);
    const item = [...currentTemplate.widgets]
      .reverse()
      .find((widget) => x >= widget.x && y >= widget.y && x < widget.x + widget.w && y < widget.y + widget.h);
    if (!item) return;
    $('templateWidget').value = item.id;
    updateWidgetControls();
    paintLayoutEditor(true);
    if (item.locked) return;
    layoutLayer.setPointerCapture(event.pointerId);
    widgetDrag = {
      id: item.id,
      item,
      start: [x, y],
      resize: x > item.x + item.w - 12 && y > item.y + item.h - 12,
      xy: null,
    };
  };
  layoutLayer.onpointermove = (event) => {
    if (!widgetDrag) return;
    const [x, y] = coordinate(event),
      { item, start, resize } = widgetDrag;
    const dx = x - start[0],
      dy = y - start[1];
    const fit = (value, lo, hi) => Math.min(hi, Math.max(lo, snap(value)));
    widgetDrag.xy = resize
      ? { w: fit(item.w + dx, 8, W - item.x), h: fit(item.h + dy, 8, H - item.y) }
      : { x: fit(item.x + dx, 0, W - item.w), y: fit(item.y + dy, 0, H - item.h) };
    paintLayoutEditor(true);
  };
  layoutLayer.onpointerup = () => {
    const drag = widgetDrag;
    widgetDrag = null;
    if (!drag?.xy) return;
    keepLayoutBefore();
    setWidgetLayout(
      {
        ...currentTemplate,
        widgets: currentTemplate.widgets.map((widget) =>
          widget.id === drag.id ? { ...widget, ...drag.xy } : widget,
        ),
      },
      drag.id,
    );
  };
  layoutLayer.onpointercancel = () => {
    widgetDrag = null;
    paintLayoutEditor(true);
  };
  layoutLayer.closest('details').addEventListener('toggle', () => paintLayoutEditor(true));
  $('templateWidget').addEventListener('change', () => paintLayoutEditor(true));
  function selected() {
    return currentTemplate.widgets.find((widget) => widget.id === $('templateWidget').value);
  }
  $('layoutAdd').onclick = () => {
    if (currentTemplate.widgets.length >= 64) return;
    const type = $('layoutNewType').value,
      id = 'widget_' + Date.now().toString(36);
    keepLayoutBefore();
    setWidgetLayout(
      {
        ...currentTemplate,
        widgets: [
          ...currentTemplate.widgets,
          {
            id,
            type,
            x: 16,
            y: 16,
            w: type === 'qr' ? 168 : 170,
            h: type === 'qr' ? 168 : type === 'line' ? 2 : 50,
            ...(['photo', 'line'].includes(type) ? {} : { value: type === 'text' ? '文字' : '' }),
          },
        ],
      },
      id,
    );
  };
  $('layoutRemove').onclick = () => {
    const widget = selected();
    if (!widget || currentTemplate.widgets.length === 1) return;
    if (widget.locked) {
      changeText('layoutStatus', '請先解鎖這個圖元');
      return;
    }
    keepLayoutBefore();
    setWidgetLayout({
      ...currentTemplate,
      widgets: currentTemplate.widgets.filter((item) => item !== widget),
    });
  };
  $('layoutBind').onclick = () => {
    const widget = selected();
    if (!widget || widget.locked) return;
    const binding = $('layoutBinding').value,
      read = (id) => ($(id).value === '' ? undefined : Number($(id).value));
    const replacement = {
      ...widget,
      value: binding ? { bind: binding } : $('layoutLiteral').value,
      unit: $('layoutUnit').value,
      digits: read('layoutDigits'),
      threshold: read('layoutThreshold'),
    };
    try {
      const next = StudioTemplates.readSchema({
        ...currentTemplate,
        widgets: currentTemplate.widgets.map((item) => (item === widget ? replacement : item)),
      });
      keepLayoutBefore();
      setWidgetLayout(next, widget.id);
      changeText('layoutStatus', '已套用資料綁定');
    } catch (error) {
      changeText('layoutStatus', error.message);
    }
  };
  $('layoutDuplicate').onclick = () => {
    const widget = selected();
    if (!widget || currentTemplate.widgets.length >= 64) return;
    keepLayoutBefore();
    const copy = {
      ...widget,
      id: 'copy_' + Date.now().toString(36),
      x: Math.min(W - widget.w, widget.x + 8),
      y: Math.min(H - widget.h, widget.y + 8),
      locked: false,
    };
    setWidgetLayout({ ...currentTemplate, widgets: [...currentTemplate.widgets, copy] }, copy.id);
  };
  $('layoutFront').onclick = () => {
    const widget = selected();
    if (!widget) return;
    keepLayoutBefore();
    setWidgetLayout(
      { ...currentTemplate, widgets: [...currentTemplate.widgets.filter((item) => item !== widget), widget] },
      widget.id,
    );
  };
  $('layoutLock').onclick = () => {
    const widget = selected();
    if (!widget) return;
    keepLayoutBefore();
    setWidgetLayout(
      {
        ...currentTemplate,
        widgets: currentTemplate.widgets.map((item) =>
          item === widget ? { ...item, locked: !widget.locked } : item,
        ),
      },
      widget.id,
    );
    changeText('layoutStatus', widget.locked ? '已解鎖這個圖元' : '已鎖定這個圖元');
  };
  $('layoutUndo').onclick = () => {
    if (layoutHistory.length) {
      layoutFuture.push(currentTemplate);
      setWidgetLayout(layoutHistory.pop());
    }
  };
  $('layoutRedo').onclick = () => {
    if (layoutFuture.length) {
      layoutHistory.push(currentTemplate);
      setWidgetLayout(layoutFuture.pop());
    }
  };
  $('layoutExport').onclick = () =>
    studioDownload('epaper-layout.json', JSON.stringify(currentTemplate, null, 2), 'application/json');
  $('layoutPreset').onchange = () => {
    const mode = $('layoutPreset').value;
    if (!mode) return;
    const placements = {
      full: [[12, 12, 376, 276]],
      half: [
        [12, 12, 182, 276],
        [206, 12, 182, 276],
      ],
      split: [
        [12, 12, 220, 276],
        [244, 12, 144, 276],
      ],
      wide: [
        [12, 12, 258, 276],
        [282, 12, 106, 276],
      ],
      grid: [
        [12, 12, 182, 132],
        [206, 12, 182, 132],
        [12, 156, 182, 132],
        [206, 156, 182, 132],
      ],
      header: [
        [12, 12, 376, 64],
        [12, 88, 376, 200],
      ],
      dashboard: [
        [12, 12, 376, 64],
        [12, 88, 182, 200],
        [206, 88, 182, 200],
      ],
      sidebar: [
        [12, 12, 106, 276],
        [130, 12, 258, 276],
      ],
    }[mode];
    keepLayoutBefore();
    const variables = [
      { id: 'time', type: 'text', scope: 'native', source: 'clock.time' },
      { id: 'date', type: 'date', scope: 'native', source: 'clock.date' },
      { id: 'temperature', type: 'text', scope: 'dynamic', source: 'weather.temperature' },
      { id: 'humidity', type: 'text', scope: 'dynamic', source: 'weather.humidity' },
    ];
    const widgets = placements.map(([x, y, w, h], i) => ({
      id: 'section_' + i,
      type: i === 0 && h >= 90 ? 'clock' : 'text',
      x,
      y,
      w,
      h,
      value: { bind: variables[i].id },
      size: i === 0 ? 28 : 20,
      color: i === 2 ? 'red' : 'black',
    }));
    setWidgetLayout({
      schema: 1,
      name: $('layoutPreset').selectedOptions[0].textContent,
      background: 'white',
      variables,
      widgets,
    });
  };
  paintLayoutEditor(true);
}
