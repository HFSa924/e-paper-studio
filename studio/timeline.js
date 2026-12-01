'use strict';

const timelineColours = {
  info18: 'clock',
  digital18: 'clock',
  clock: 'clock',
  offline17: 'clock',
  rain17: 'rain',
  flight17: 'flight',
  sat17: 'rain',
  weather: 'rain',
};
const timelineAbbreviations = {
  info18: '鐘',
  digital18: '鐘',
  clock: '鐘',
  offline17: '鐘',
  rain17: '雨',
  flight17: '航',
  sat17: '雲',
  weather: '天',
  calendar: '曆',
  weekly: '週',
};
let activeTimelineSegment = null;

const timelineName = (entry) => entry.label || StudioCore.PAGE_NAMES[entry.template];
const timelineButton = (label, action, description = '') => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  if (description) button.setAttribute('aria-label', description);
  button.onclick = action;
  return button;
};

function timings() {
  return StudioCore.timelineLayout(preferences.entries, preferences.cycleMinutes);
}

function changeTimeline({ rows = true, focusId } = {}) {
  automationChanged({ reset: true });
  playlistUI(rows);
  if (focusId) {
    const item = document.querySelector('#rotationList18 [data-segment="' + focusId + '"]');
    item?.querySelector('.segment-grip')?.focus({ preventScroll: true });
  }
}

function moveSegment(id, to) {
  const entries = preferences.entries;
  const from = entries.findIndex((entry) => entry.id === id);
  if (!entries[to] || from < 0 || from === to) return;
  const [entry] = entries.splice(from, 1);
  entries.splice(to, 0, entry);
  changeTimeline({ focusId: id });
}

function addTimelineSegment(template) {
  if (
    !Object.hasOwn(StudioCore.PAGE_NAMES, template) ||
    preferences.entries.length >= StudioCore.MAX_SEGMENTS
  )
    return;
  preferences.entries.push({
    id:
      'page-' +
      (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + preferences.entries.length),
    template,
    enabled: true,
    label: '',
    dwell: 1,
    refresh: null,
    source: null,
    when: 'always',
    theme: '',
    options: {},
  });
  changeTimeline();
}

function moveOrResize(element, { entry, container, axis, resize, onClick }) {
  let drag = null;
  element.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    element.setPointerCapture(event.pointerId);
    drag = { origin: event[axis], id: event.pointerId, value: entry.dwell };
  };
  element.onpointermove = (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const delta = event[axis] - drag.origin;
    if (!drag.moved && Math.abs(delta) < 5) return;
    drag.moved = true;
    if (resize) {
      const width = container.getBoundingClientRect().width;
      const { total, used } = timings();
      drag.value = StudioCore.clamp(
        entry.dwell + (delta * Math.max(total, used)) / width,
        1,
        StudioCore.MAX_DWELL,
        1,
      );
      element.parentElement.style.flexGrow = String(drag.value);
      element.previousElementSibling.textContent = drag.value + '分';
      return;
    }
    if (axis === 'clientX') {
      const viewport = $('timelineViewport');
      const { left, right } = viewport.getBoundingClientRect();
      if (event.clientX > right - 24) viewport.scrollLeft += 16;
      if (event.clientX < left + 24) viewport.scrollLeft -= 16;
    }
    const items = Array.from(container.children).filter((item) => item.dataset.segment);
    drag.target?.classList.remove('segment-drop');
    drag.target = items.reduce(
      (closest, item) => {
        const box = item.getBoundingClientRect();
        const midpoint = axis === 'clientX' ? box.left + box.width / 2 : box.top + box.height / 2;
        const distance = Math.abs(midpoint - event[axis]);
        return distance < closest.distance ? { item, distance } : closest;
      },
      { distance: Infinity },
    ).item;
    drag.target?.classList.add('segment-drop');
  };
  element.onlostpointercapture = () => {
    if (!drag) return;
    drag.target?.classList.remove('segment-drop');
    if (resize && drag.moved) drawTimelineTrack();
    drag = null;
  };
  element.onpointerup = () => {
    if (!drag?.moved) return;
    const { value, target } = drag;
    drag = null;
    target?.classList.remove('segment-drop');
    if (resize) {
      entry.dwell = value;
      changeTimeline({ rows: false });
    } else if (target) {
      moveSegment(
        entry.id,
        preferences.entries.findIndex((item) => item.id === target.dataset.segment),
      );
    }
  };
  if (onClick) element.onclick = onClick;
}

function drawTimelineTrack(layout = timings()) {
  const { slots, total, used, remaining } = layout;
  const track = $('timelineTrack');
  const ruler = $('timelineRuler');
  const span = Math.max(total, used);
  const width = Math.min(1500, Math.max(0, Math.min(slots.length * 26 + 60, span * 24)));
  track.style.minWidth = ruler.style.minWidth = width + 'px';
  track.replaceChildren();
  ruler.replaceChildren();
  const last = document.createElement('span');
  last.className = 'timeline-limit';
  last.style.left = Math.min(100, (total / span) * 100) + '%';
  last.textContent = total + ' 分';
  const spacing = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480, 720, 1440, 2880].find((unit) => unit >= total / 4);
  for (let minute = 0; minute < total; minute += spacing) {
    const tick = document.createElement('span');
    tick.textContent = minute;
    tick.style.left = (minute / span) * 100 + '%';
    ruler.append(tick);
  }
  ruler.append(last);
  for (const { entry } of slots) {
    const clip = document.createElement('div');
    clip.className = 'timeline-clip';
    clip.dataset.segment = entry.id;
    clip.toggleAttribute('data-current', entry.id === activeTimelineSegment);
    clip.dataset.colour = timelineColours[entry.template] || 'page';
    clip.style.flexGrow = String(entry.dwell);
    const label = timelineName(entry);
    const body = timelineButton(label, null, label + '，' + entry.dwell + ' 分鐘');
    body.className = 'clip-body';
    body.title = label;
    const full = document.createElement('span');
    full.textContent = label;
    const short = document.createElement('span');
    short.className = 'clip-short';
    short.textContent = timelineAbbreviations[entry.template] || Array.from(label)[0];
    body.replaceChildren(full, short);
    const duration = document.createElement('small');
    duration.textContent = entry.dwell + '分';
    const focusMinutes = () => {
      const field = $(entry.id + '-minutes');
      field?.scrollIntoView({ block: 'nearest' });
      field?.focus({ preventScroll: true });
    };
    const grip = timelineButton('', focusMinutes, '調整 ' + label + ' 的分鐘數');
    grip.className = 'clip-resize';
    clip.append(body, duration, grip);
    track.append(clip);
    moveOrResize(body, {
      entry,
      container: track,
      axis: 'clientX',
      onClick: focusMinutes,
    });
    moveOrResize(grip, { entry, container: track, axis: 'clientX', resize: true });
  }
  if (remaining > 0) {
    const gap = document.createElement('div');
    gap.className = 'timeline-gap';
    gap.style.flexGrow = String(remaining);
    gap.textContent = '空白';
    track.append(gap);
  }
}

function timelineField(title, input) {
  const label = document.createElement('label');
  label.append(title, input);
  return label;
}

function segmentSettings(entry) {
  const details = document.createElement('details');
  details.className = 'segment-settings';
  const summary = document.createElement('summary');
  summary.textContent = '⋯';
  summary.title = '段落設定';
  summary.setAttribute('aria-label', '段落設定 ' + timelineName(entry));
  const row = document.createElement('div');
  row.className = 'form-row';
  for (const [key, name, hint] of [
    ['refresh', '段內再次刷新（分鐘）', '只在段落開始刷新'],
    ['source', '資料更新（分鐘）', '自動'],
  ]) {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.max = StudioCore.MAX_DWELL;
    input.placeholder = hint;
    input.value = entry[key] ?? '';
    input.onchange = () => {
      entry[key] = StudioCore.clamp(input.value, 1, StudioCore.MAX_DWELL, null);
      input.value = entry[key] ?? '';
      automationChanged();
    };
    row.append(timelineField(name, input));
  }
  const rename = document.createElement('input');
  rename.maxLength = 40;
  rename.value = entry.label;
  rename.onchange = () => {
    entry.label = rename.value.trim();
    playlistUI(false);
    automationChanged();
  };
  row.append(timelineField('自訂名稱', rename));
  for (const [key, label, options] of [
    [
      'theme',
      '屏幕主題',
      [
        ['', '沿用版面'],
        ['light', '淺色'],
        ['dark', '深色'],
        ['hybrid', '混合'],
      ],
    ],
    [
      'when',
      '播放條件',
      [
        ['always', '不限'],
        ['day', '日間'],
        ['night', '夜間'],
        ['weekday', '工作日'],
        ['weekend', '週末'],
        ['rain', '雷達有有效回波'],
      ],
    ],
    [
      'accent',
      '顏色',
      [
        ['', '沿用版面'],
        ['yes', '黑白紅'],
        ['no', '黑白'],
      ],
    ],
  ]) {
    const target = key === 'accent' ? entry.options : entry;
    row.append(
      timelineField(
        label,
        selectElement(options, target[key] || '', (value) => {
          if (key === 'accent' && !value) delete target[key];
          else target[key] = value;
          automationChanged();
        }),
      ),
    );
  }
  details.append(
    summary,
    row,
    timelineButton('停用此段', () => {
      entry.enabled = false;
      changeTimeline();
    }),
    timelineButton('移除此段', () => {
      preferences.entries = preferences.entries.filter((item) => item !== entry);
      changeTimeline();
    }),
  );
  return details;
}

function playlistUI(buildRows = true) {
  const layout = timings();
  const { slots, total, used, remaining } = layout;
  const list = $('rotationList18');
  const length = $('cycleMinutes');
  length.value = total;
  length.setAttribute('aria-invalid', String(remaining < 0));
  changeText('cycleSummary', slots.length + ' 段 · 已排 ' + used + ' 分鐘');
  changeText(
    'cycleBalance',
    !slots.length
      ? '加入版面即可開始編排。'
      : remaining > 0
        ? '剩餘 ' + remaining + ' 分鐘會保留末段畫面。'
        : remaining < 0
          ? '超出總週期 ' + -remaining + ' 分鐘。'
          : '已排滿總週期。',
  );
  $('fillCycle').hidden = !(
    slots.length &&
    remaining > 0 &&
    slots.at(-1).entry.dwell + remaining <= StudioCore.MAX_DWELL
  );
  $('addPlaylistItem').disabled = preferences.entries.length >= StudioCore.MAX_SEGMENTS;
  drawTimelineTrack(layout);
  if (buildRows) {
    list.replaceChildren();
    slots.forEach(({ entry }, index) => {
      const item = document.createElement('div');
      item.className = 'timeline-segment';
      item.dataset.segment = entry.id;
      const line = document.createElement('div');
      line.className = 'segment-line';
      const grip = timelineButton('⋮⋮', null, '拖曳排序 ' + timelineName(entry));
      grip.className = 'segment-grip';
      const info = document.createElement('div');
      info.className = 'segment-info';
      info.append(document.createElement('strong'), document.createElement('small'));
      const minutes = document.createElement('input');
      minutes.id = entry.id + '-minutes';
      minutes.type = 'number';
      minutes.min = '1';
      minutes.max = StudioCore.MAX_DWELL;
      minutes.inputMode = 'numeric';
      minutes.onchange = () => {
        entry.dwell = StudioCore.clamp(minutes.value, 1, StudioCore.MAX_DWELL, entry.dwell);
        changeTimeline({ rows: false });
      };
      const up = timelineButton(
        '↑',
        () => moveSegment(entry.id, preferences.entries.indexOf(slots[index - 1].entry)),
        '向前移 ' + timelineName(entry),
      );
      const down = timelineButton(
        '↓',
        () => moveSegment(entry.id, preferences.entries.indexOf(slots[index + 1].entry)),
        '向後移 ' + timelineName(entry),
      );
      up.disabled = index === 0;
      down.disabled = index === slots.length - 1;
      const controls = document.createElement('div');
      controls.className = 'segment-steps';
      controls.append(up, down);
      line.append(grip, info, timelineField('分鐘', minutes), controls);
      item.append(line, segmentSettings(entry));
      list.append(item);
      moveOrResize(grip, { entry, container: list, axis: 'clientY' });
    });
    const inactive = preferences.entries.filter((entry) => !entry.enabled);
    $('inactivePlaylist').hidden = !inactive.length;
    $('inactivePlaylistItems').replaceChildren(
      ...inactive.map((entry) =>
        timelineButton('＋ ' + timelineName(entry), () => {
          entry.enabled = true;
          changeTimeline();
        }),
      ),
    );
  }
  slots.forEach(({ entry, start, end }, index) => {
    const row = list.children[index];
    row.querySelector('strong').textContent = timelineName(entry);
    row.querySelector('small').textContent = start + '–' + end + ' 分';
    const input = $(entry.id + '-minutes');
    input.value = entry.dwell;
    input.setAttribute('aria-label', timelineName(entry) + '第 ' + (index + 1) + ' 段的分鐘數');
  });
  activeTimelineSegment = null;
  updateTimelineControls();
}

function updateTimelineControls() {
  const rotating = !safeMode && !nativeHold17 && preferences.auto && preferences.rotation;
  const { slots, remaining } = timings();
  const current = rotating ? appState.state.playback.segment : null;
  if (current !== activeTimelineSegment) {
    activeTimelineSegment = current;
    for (const item of document.querySelectorAll('[data-segment]'))
      item.toggleAttribute('data-current', item.dataset.segment === current);
  }
  $('start19').hidden = rotating;
  $('start19').disabled = safeMode || !slots.length || remaining < 0;
  $('stop19').hidden = !rotating;
  $('prevPage').disabled = $('nextPage').disabled = !rotating || slots.length < 2 || remaining < 0;
}

function bindTimeline() {
  const input = $('cycleMinutes');
  input.max = StudioCore.MAX_CYCLE_MINUTES;
  input.onchange = () => {
    const length = StudioCore.clamp(input.value, 1, StudioCore.MAX_CYCLE_MINUTES, timings().total);
    input.value = length;
    if (length === preferences.cycleMinutes) return;
    preferences.cycleMinutes = length;
    changeTimeline({ rows: false });
  };
  $('fillCycle').onclick = () => {
    const { slots, remaining } = timings();
    slots.at(-1).entry.dwell += remaining;
    changeTimeline({ rows: false });
  };
  $('addPlaylistItem').onclick = () => addTimelineSegment($('addPlaylistPage').value);
  $('start19').onclick = () => {
    if (preferences.cycleMinutes === null) {
      preferences.cycleMinutes = timings().total;
      playlist.reset();
    }
    setRun19(true, true);
  };
  $('stop19').onclick = () => setRun19(false);
  for (const [step, id] of [
    [-1, 'prevPage'],
    [1, 'nextPage'],
  ])
    $(id).onclick = () => {
      playlist.jump(step);
      automaticDue = 0;
      foregroundLoop.wake();
    };
  playlistUI();
}
