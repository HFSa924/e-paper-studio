'use strict';

const StudioTemplates = (() => {
  const width = 400,
    height = 300;
  const colors = { white: '#ffffff', black: '#000000', red: '#ff0000' };
  const nativeSources = ['time', 'date', 'weekday', 'lunar'];
  const weatherSources = ['location', 'temperature', 'description', 'humidity', 'rain'];
  const variableTypes = ['text', 'lines', 'date', 'number', 'series', 'secret', 'security'];
  const widgetTypes = [
    'text',
    'line',
    'box',
    'clock',
    'calendar',
    'todo',
    'week',
    'shifts',
    'countdown',
    'qr',
    'wifi',
    'photo',
    'number',
    'progress',
    'sparkline',
  ];
  const bindings = {
    text: ['value'],
    number: ['value'],
    progress: ['value'],
    sparkline: ['value'],
    clock: ['value'],
    calendar: ['value'],
    todo: ['value'],
    week: ['value'],
    shifts: ['value'],
    countdown: ['value'],
    qr: ['value', 'fallback'],
    wifi: ['ssid', 'password', 'security'],
  };
  const identifier = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
  const jsonPath = /^json(?:\.[a-zA-Z0-9_-]{1,40}){1,6}$/;
  const pad = (n) => String(n).padStart(2, '0');
  const nativeDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];

  function dateParts(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const parts = value.split('-').map(Number);
    const [year, month, day] = parts;
    if (
      year < 1900 ||
      year > 2199 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > new Date(Date.UTC(year, month, 0)).getUTCDate()
    )
      return null;
    return parts;
  }

  function readSchema(input) {
    if (typeof input === 'string' && input.length > 65536) throw Error('模板 JSON 超過 64 KiB');
    const template = typeof input === 'string' ? JSON.parse(input) : input;
    if (
      !template ||
      template.schema !== 1 ||
      typeof template.name !== 'string' ||
      !template.name.trim() ||
      template.name.length > 60 ||
      !['white', 'black'].includes(template.background) ||
      !Array.isArray(template.variables) ||
      template.variables.length > 32 ||
      !Array.isArray(template.widgets) ||
      !template.widgets.length ||
      template.widgets.length > 64
    )
      throw Error('模板需提供 schema 1、名稱、背景、變數及圖元');

    const variables = new Map();
    for (const variable of template.variables) {
      if (
        !variable ||
        typeof variable.id !== 'string' ||
        !identifier.test(variable.id) ||
        variables.has(variable.id) ||
        !variableTypes.includes(variable.type) ||
        !['static', 'native', 'dynamic'].includes(variable.scope)
      ) {
        throw Error('變數 ID、資料型別或來源無效');
      }
      const { id, type, scope, source } = variable;
      const label =
        typeof variable.label === 'string' && variable.label.trim() ? variable.label.slice(0, 60) : id;
      if (scope === 'native' && !nativeSources.some((key) => source === 'clock.' + key))
        throw Error('未知的 Native 來源 ' + id);
      if (
        scope === 'dynamic' &&
        !(
          typeof source === 'string' &&
          (jsonPath.test(source) || weatherSources.some((key) => source === 'weather.' + key))
        )
      )
        throw Error('未知的 Dynamic 綁定 ' + id);
      if (type === 'secret' && (scope !== 'static' || variable.default))
        throw Error('密碼欄位只接受本次手動輸入');
      if (scope === 'static' && type !== 'secret' && variable.default !== undefined) {
        const value = coerce(type, variable.default);
        if (value === '' && variable.default !== '') throw Error('預設值格式錯誤 ' + id);
        variables.set(id, { id, label, type, scope, default: value });
      } else variables.set(id, { id, label, type, scope, ...(scope === 'static' ? {} : { source }) });
    }

    const seen = new Set();
    const widgets = template.widgets.map((widget, index) => {
      const name = widget?.id ?? 'widget_' + (index + 1);
      if (
        typeof name !== 'string' ||
        !identifier.test(name) ||
        seen.has(name) ||
        !widgetTypes.includes(widget?.type)
      ) {
        throw Error('圖元 ID 或類型無效');
      }
      seen.add(name);
      const { x, y, w, h, type } = widget;
      if (
        ![x, y, w, h].every(Number.isInteger) ||
        x < 0 ||
        y < 0 ||
        w < 1 ||
        h < 1 ||
        x + w > width ||
        y + h > height
      ) {
        throw Error('圖元超出 400 × 300 像素範圍 ' + name);
      }
      const row = { id: name, type, x, y, w, h };
      if (widget.color !== undefined) {
        if (!Object.hasOwn(colors, widget.color)) throw Error('圖元顏色無效 ' + name);
        row.color = widget.color;
      }
      if (widget.size !== undefined) {
        if (!Number.isInteger(widget.size) || widget.size < 8 || widget.size > 100)
          throw Error('字號無效 ' + name);
        row.size = widget.size;
      }
      if (widget.align !== undefined) {
        if (!['left', 'center', 'right'].includes(widget.align)) throw Error('對齊方式無效 ' + name);
        row.align = widget.align;
      }
      for (const key of ['min', 'max', 'threshold']) {
        if (widget[key] !== undefined) {
          if (!Number.isFinite(widget[key])) throw Error('數值格式無效 ' + name);
          row[key] = widget[key];
        }
      }
      if (row.min !== undefined && row.max !== undefined && row.min >= row.max)
        throw Error('數值範圍無效 ' + name);
      if (widget.unit !== undefined && typeof widget.unit === 'string') row.unit = widget.unit.slice(0, 12);
      if (widget.missing !== undefined && typeof widget.missing === 'string')
        row.missing = widget.missing.slice(0, 32);
      if (Number.isInteger(widget.digits) && widget.digits >= 0 && widget.digits <= 4)
        row.digits = widget.digits;
      if (widget.hideIfEmpty === true) row.hideIfEmpty = true;
      if (widget.locked === true) row.locked = true;
      if (widget.fill === true) row.fill = true;
      if (type === 'photo') {
        if (widget.fit !== undefined && !['contain', 'cover', 'stretch'].includes(widget.fit))
          throw Error('照片裁切方式無效 ' + name);
        row.fit = widget.fit || 'cover';
      }
      for (const key of bindings[type] || []) {
        const value = widget[key];
        if (value === undefined) {
          if (type === 'wifi' && key === 'ssid') throw Error('Wi-Fi QR 缺少 SSID 綁定');
          continue;
        }
        if (
          value &&
          typeof value === 'object' &&
          typeof value.bind === 'string' &&
          variables.has(value.bind)
        ) {
          if (variables.get(value.bind).type === 'secret' && !(type === 'wifi' && key === 'password')) {
            throw Error('密碼只可綁定至 Wi-Fi QR');
          }
          row[key] = { bind: value.bind };
        } else if (
          typeof value === 'string' &&
          value.length <= 2400 &&
          !(type === 'wifi' && key === 'password')
        ) {
          row[key] = value;
        } else throw Error('圖元資料或綁定無效 ' + name);
      }
      if (row.type === 'wifi' && row.password && variables.get(row.password.bind)?.type !== 'secret') {
        throw Error('Wi-Fi 密碼必須綁定 secret 變數');
      }
      return row;
    });
    return {
      schema: 1,
      name: template.name.trim(),
      background: template.background,
      variables: [...variables.values()],
      widgets,
    };
  }

  function coerce(type, value) {
    if (value == null || value === '') return '';
    if (type === 'lines' && Array.isArray(value)) {
      value = value
        .slice(0, 12)
        .map((item) => {
          if (Array.isArray(item))
            return item
              .slice(0, 8)
              .map((cell) => (typeof cell === 'string' ? cell : ''))
              .join('|');
          return typeof item === 'string' ? item : '';
        })
        .join('\n');
    }
    if (type === 'date') return dateParts(value) ? value : '';
    if (type === 'series') {
      const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\s,]+/) : [];
      return items
        .slice(0, 64)
        .map((item) => coerce('number', item))
        .filter(Boolean)
        .join(',');
    }
    if (type === 'number') {
      if (
        !['string', 'number'].includes(typeof value) ||
        !String(value).trim() ||
        !Number.isFinite(Number(value))
      )
        return '';
      return String(Number(value));
    }
    if (type === 'security') return ['WPA', 'WEP', 'nopass'].includes(value) ? value : '';
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return '';
    return String(value).slice(0, type === 'lines' ? 2400 : type === 'secret' ? 128 : 240);
  }

  function nativeValue(key, time) {
    if (key === 'time') return pad(time.getHours()) + ':' + pad(time.getMinutes());
    if (key === 'date') return nativeDate(time);
    if (key === 'weekday') return '星期' + weekdays[time.getDay()];
    if (key === 'lunar') {
      try {
        return new Intl.DateTimeFormat('zh-Hant-u-ca-chinese', { month: 'long', day: 'numeric' }).format(
          time,
        );
      } catch {
        return '';
      }
    }
    return '';
  }

  function dynamicValue(source, context) {
    const [group, ...keys] = source.split('.');
    let value = group === 'weather' ? context.weather : context.json;
    for (const key of keys) {
      if (['__proto__', 'prototype', 'constructor'].includes(key) || !value || !Object.hasOwn(value, key))
        return '';
      value = value[key];
    }
    return value;
  }

  function resolve(template, values, context) {
    return new Map(
      template.variables.map((variable) => {
        const { id, type, scope, source } = variable;
        let value;
        if (scope === 'static') value = Object.hasOwn(values, id) ? values[id] : variable.default;
        else if (scope === 'native') value = nativeValue(source.split('.')[1], context.now);
        else value = dynamicValue(source, context);
        return [id, coerce(type, value)];
      }),
    );
  }

  function wifiPayload(ssid, password, security) {
    if (!ssid.trim()) return '';
    const encode = (value) => value.replace(/[\\;,:"]/g, (token) => '\\' + token);
    const mode = security || 'WPA';
    if (mode !== 'nopass' && !password) throw Error('請輸入 Wi-Fi 密碼或選擇開放網絡');
    return `WIFI:T:${mode};S:${encode(ssid)};P:${mode === 'nopass' ? '' : encode(password)};;`;
  }

  function drawQr(ctx, box, text, sampleScale) {
    if (!text) return;
    const qr = qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    const rect = StudioRender.nativeRect(ctx, box, sampleScale, true);
    const count = qr.getModuleCount(),
      quiet = 4;
    const side = Math.floor(Math.min(rect.width, rect.height) / (count + quiet * 2));
    if (side < 2) throw Error('QR 圖元太小。請縮短內容或放大區塊');
    const size = side * (count + quiet * 2);
    const x = rect.x + Math.floor((rect.width - size) / 2);
    const y = rect.y + Math.floor((rect.height - size) / 2);
    ctx.save();
    ctx.setTransform(sampleScale, 0, 0, sampleScale, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#000000';
    for (let row = 0; row < count; row++)
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) ctx.fillRect(x + (quiet + col) * side, y + (quiet + row) * side, side, side);
      }
    ctx.restore();
    return { x, y, width: size, height: size };
  }

  function draw(ctx, template, values, context) {
    const resolved = resolve(template, values, context);
    const isDark = template.background === 'black';
    const ink = isDark ? colors.white : colors.black;
    const value = (field) => (typeof field === 'string' ? field : resolved.get(field?.bind) || '');
    const errors = new Set();
    if (typeof qrcode !== 'undefined') qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

    for (const widget of template.widgets) {
      const { type, x, y, w, h } = widget;
      let color = colors[widget.color] ?? ink;
      if (color === colors.red && !context.red) color = ink;
      const size = widget.size ?? 18;
      const txt = value(widget.value);
      const hasNumber = txt.trim() !== '' && Number.isFinite(Number(txt));
      if (widget.hideIfEmpty && !txt && widget.value !== undefined) continue;
      if (hasNumber && context.red && widget.threshold !== undefined && +txt >= widget.threshold)
        color = colors.red;
      const paint = (text, left, base, fontSize, max, align = 'left') =>
        context.writeText(text, left, base, fontSize, { color, max, align });
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      try {
        switch (type) {
          case 'text': {
            const align = widget.align ?? 'left';
            const left = x + (align === 'center' ? w / 2 : align === 'right' ? w : 0);
            paint(txt, left, y + Math.min(h, size), size, w, align);
            break;
          }
          case 'number': {
            const align = widget.align ?? 'left';
            const left = x + (align === 'center' ? w / 2 : align === 'right' ? w : 0);
            const label = hasNumber
              ? Number(txt).toFixed(widget.digits ?? 0) + (widget.unit || '')
              : (widget.missing ?? '—');
            paint(label, left, y + Math.min(h, size), size, w, align);
            break;
          }
          case 'progress': {
            if (!hasNumber) {
              paint(widget.missing ?? '—', x, y + Math.min(h, size), size, w);
              break;
            }
            const min = widget.min ?? 0,
              max = widget.max ?? 100;
            if (max <= min) throw Error('進度圖元範圍無效');
            const ratio = Math.min(1, Math.max(0, (+txt - min) / (max - min)));
            ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
            ctx.fillRect(x + 2, y + 2, Math.round(Math.max(0, w - 4) * ratio), Math.max(0, h - 4));
            break;
          }
          case 'sparkline': {
            const points = txt ? txt.split(',').slice(0, 64).map(Number).filter(Number.isFinite) : [];
            if (points.length < 2) {
              paint(widget.missing ?? '—', x, y + Math.min(h, size), size, w);
              break;
            }
            const low = widget.min ?? Math.min(...points),
              high = widget.max ?? Math.max(...points);
            const span = high - low || 1;
            ctx.lineWidth = 2;
            ctx.beginPath();
            points.forEach((v, i) => {
              const xx = x + 1 + (i * (w - 2)) / (points.length - 1);
              const yy = y + h - 1 - Math.min(1, Math.max(0, (v - low) / span)) * (h - 2);
              if (!i) ctx.moveTo(xx, yy);
              else ctx.lineTo(xx, yy);
            });
            ctx.stroke();
            break;
          }
          case 'line':
            ctx.fillRect(x, y, w, h);
            break;
          case 'box':
            if (widget.fill) ctx.fillRect(x, y, w, h);
            else ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
            break;
          case 'clock':
            if (/^\d\d:\d\d$/.test(txt)) context.writeClock(txt, x, y, w, h, color);
            else paint('—:—', x + w / 2, y + Math.min(h, size), size, w, 'center');
            break;
          case 'calendar': {
            const [year, month] = dateParts(txt) ?? [context.now.getFullYear(), context.now.getMonth() + 1];
            const cell = w / 7,
              line = h / 8;
            const start = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
            const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
            paint(`${year} / ${pad(month)}`, x, y + line * 0.8, Math.min(size, line), w);
            weekdays.forEach((day, i) =>
              paint(day, x + (i + 0.5) * cell, y + line * 1.8, Math.min(15, line), cell, 'center'),
            );
            for (let d = 1; d <= days; d++) {
              const n = start + d - 1,
                yy = y + line * (2.8 + Math.floor(n / 7));
              color =
                year === context.now.getFullYear() &&
                month === context.now.getMonth() + 1 &&
                d === context.now.getDate() &&
                context.red
                  ? colors.red
                  : ink;
              const center = x + ((n % 7) + 0.5) * cell;
              paint(d, center, yy, Math.min(size, line), cell, 'center');
              if (context.macaoHolidays && line >= 13 && cell >= 12 && StudioCore.macaoHoliday(year, month, d))
                context.writeHolidayMark(center, yy + 1, Math.min(3, line * 0.14));
            }
            break;
          }
          case 'todo': {
            const line = Math.floor(h / 6);
            txt
              .split(/\r?\n/)
              .filter((item) => item.trim())
              .slice(0, 6)
              .forEach((item, i) => {
                const top = y + i * line;
                ctx.strokeRect(x + 1.5, top + 3.5, 10, 10);
                paint(item, x + 22, top + Math.min(line - 2, size + 1), Math.min(size, line), w - 22);
              });
            break;
          }
          case 'week':
          case 'shifts': {
            const headers =
              type === 'week'
                ? ['時段', '一', '二', '三', '四', '五', '六', '日']
                : ['日期', '班別', '開始', '結束', '備註'];
            const rows = txt
              .split(/\r?\n/)
              .filter((line) => line.trim())
              .slice(0, 8)
              .map((line) => line.split('|'));
            const cell = w / headers.length,
              line = h / (Math.max(rows.length, 4) + 1);
            [headers, ...rows].forEach((row, i) => {
              const top = Math.round(y + line * i);
              ctx.fillRect(x, top, w, 1);
              for (let col = 0; col < headers.length; col++) {
                const left = x + Math.round(cell * col);
                ctx.fillRect(left, top, 1, Math.ceil(line));
                paint(
                  row[col] || '',
                  left + cell / 2,
                  top + Math.min(line - 1, size + 3),
                  Math.min(size, line - 2),
                  cell - 4,
                  'center',
                );
              }
            });
            ctx.fillRect(x + w - 1, y, 1, Math.round(line * (rows.length + 1)));
            ctx.fillRect(x, Math.min(y + h - 1, Math.round(y + line * (rows.length + 1))), w, 1);
            break;
          }
          case 'countdown': {
            const target = dateParts(txt);
            const today = [context.now.getFullYear(), context.now.getMonth() + 1, context.now.getDate()];
            const day = ([yy, mm, dd]) => Date.UTC(yy, mm - 1, dd) / 86400000;
            const days = target ? day(target) - day(today) : null;
            const result =
              days === null
                ? '請設定目標日期'
                : days < 0
                  ? '已過 ' + -days + ' 天'
                  : days > 0
                    ? days + ' 天'
                    : '今天';
            paint(result, x + w / 2, y + Math.min(h, size + 2), days === null ? 20 : size, w, 'center');
            break;
          }
          case 'photo':
            context.writePhoto(widget);
            break;
          case 'qr':
          case 'wifi': {
            let content = txt || value(widget.fallback);
            if (type === 'wifi')
              content = wifiPayload(value(widget.ssid), value(widget.password), value(widget.security));
            const rect = drawQr(ctx, widget, content, context.scale);
            if (rect) context.markExact(rect);
            break;
          }
        }
      } catch (error) {
        errors.add(error instanceof Error ? error.message : 'QR 內容超出可編碼長度');
      } finally {
        ctx.restore();
      }
    }
    return [...errors];
  }

  const variable = (id, label, type, scope, value) => ({
    id,
    label,
    type,
    scope,
    ...(scope === 'static' ? { default: value } : { source: value }),
  });
  const field = (id, label, value = '', type = 'text') => variable(id, label, type, 'static', value);
  const clockVar = (id, label, source = id) =>
    variable(id, label, source === 'date' ? 'date' : 'text', 'native', 'clock.' + source);
  const bind = (id) => ({ bind: id });
  const block = (id, type, x, y, w, h, value, options) => ({ id, type, x, y, w, h, value, ...options });
  const label = (id, value, x, y, w, size, options) =>
    block(id, 'text', x, y, w, size + 8, value, { size, ...options });
  const rule = (y) => block('rule', 'line', 16, y, 368, 2);
  const title = () => label('title', bind('title'), 16, 10, 368, 24);
  const day = () => label('day', bind('date'), 16, 44, 368, 16);
  const schema = (name, variables, widgets) => ({ schema: 1, name, background: 'white', variables, widgets });
  const builtins = {
    info: schema(
      '資訊時鐘',
      [
        clockVar('date', '日期'),
        clockVar('time', '時間'),
        clockVar('weekday', '星期'),
        clockVar('lunar', '農曆'),
        ...[
          ['location', '地點'],
          ['temperature', '氣溫'],
          ['description', '天氣'],
          ['humidity', '濕度'],
          ['rain', '降雨'],
        ].map(([id, name]) => variable(id, name, 'text', 'dynamic', 'weather.' + id)),
      ],
      [
        label('date', bind('date'), 16, 10, 230, 23),
        label('location', bind('location'), 244, 12, 140, 17, { align: 'right' }),
        label('weekday', bind('weekday'), 16, 42, 160, 17),
        label('lunar', bind('lunar'), 180, 42, 204, 17, { align: 'right' }),
        rule(68),
        block('time', 'clock', 21, 83, 358, 110, bind('time')),
        label('temp', bind('temperature'), 16, 208, 130, 28, { color: 'red' }),
        label('weather', bind('description'), 160, 214, 224, 22),
        label('rh', '濕度', 16, 257, 73, 17),
        label('humidity', bind('humidity'), 86, 257, 89, 17),
        label('rainLabel', '降雨', 210, 257, 80, 17),
        label('rain', bind('rain'), 293, 257, 91, 17),
      ],
    ),
    calendar: schema(
      '月曆',
      [field('title', '標題', '月曆'), field('month', '月份（填該月任一天）', '', 'date')],
      [title(), rule(45), block('calendar', 'calendar', 16, 53, 368, 229, bind('month'), { size: 22 })],
    ),
    todo: schema(
      '待辦',
      [
        field('title', '標題', '今日待辦'),
        clockVar('date', '日期'),
        field('items', '待辦（每行一項）', '整理筆記\n預約維修\n回覆訊息', 'lines'),
        field('footer', '備註', ''),
      ],
      [
        title(),
        day(),
        rule(70),
        block('items', 'todo', 16, 83, 368, 180, bind('items')),
        label('footer', bind('footer'), 16, 270, 368, 15),
      ],
    ),
    week: schema(
      '每週課表',
      [
        field('title', '標題', '每週課表'),
        field('subtitle', '副標題', ''),
        field(
          'rows',
          '時段｜週一至週日（以 | 分隔）',
          '09:00|閱讀|數學|英文|閱讀|體育||\n11:00|自然|美術|歷史|音樂|數學||',
          'lines',
        ),
      ],
      [
        title(),
        label('subtitle', bind('subtitle'), 16, 42, 368, 16),
        rule(70),
        block('week', 'week', 16, 84, 368, 198, bind('rows'), { size: 14 }),
      ],
    ),
    shifts: schema(
      '工作輪班表',
      [
        field('title', '標題', '工作輪班表'),
        field(
          'rows',
          '日期 | 班別 | 開始 | 結束 | 備註',
          '一|早班|08:00|16:00|\n二|晚班|14:00|22:00|\n三|休息|||',
          'lines',
        ),
      ],
      [title(), rule(50), block('shifts', 'shifts', 16, 66, 368, 214, bind('rows'), { size: 15 })],
    ),
    countdown: schema(
      '倒數',
      [field('title', '事件', '目標日'), clockVar('date', '今天'), field('target', '目標日期', '', 'date')],
      [
        title(),
        day(),
        rule(78),
        block('countdown', 'countdown', 16, 110, 368, 105, bind('target'), { size: 58, color: 'red' }),
        label('target', bind('target'), 16, 240, 368, 23, { align: 'center' }),
      ],
    ),
    card: schema(
      '個人名片',
      [
        field('name', '姓名', ''),
        field('role', '職稱', ''),
        field('phone', '電話', ''),
        field('email', '電郵', ''),
        field('website', '網址', ''),
        field('qrPayload', 'QR 內容（留空使用網址）', ''),
        field('footer', '備註', ''),
      ],
      [
        label('name', bind('name'), 16, 26, 211, 29, { color: 'red' }),
        label('role', bind('role'), 16, 68, 211, 18),
        rule(102),
        label('phone', bind('phone'), 16, 122, 205, 17),
        label('email', bind('email'), 16, 155, 205, 17),
        label('site', bind('website'), 16, 187, 205, 17),
        block('qr', 'qr', 230, 115, 152, 152, bind('qrPayload'), { fallback: bind('website') }),
        label('footer', bind('footer'), 16, 258, 205, 14),
      ],
    ),
    qr: schema(
      'QR Code',
      [field('title', '標題', '掃描 QR Code'), field('content', '內容', 'https://example.com')],
      [title(), rule(50), block('qr', 'qr', 86, 56, 228, 228, bind('content'))],
    ),
    wifi: schema(
      'Wi-Fi QR Code',
      [
        field('title', '標題', '連接 Wi-Fi'),
        field('ssid', 'SSID', ''),
        field('password', '密碼', '', 'secret'),
        field('security', '加密方式', 'WPA', 'security'),
      ],
      [
        title(),
        label('ssid', bind('ssid'), 16, 43, 368, 17),
        rule(68),
        block('wifi', 'wifi', 94, 72, 212, 212, undefined, {
          ssid: bind('ssid'),
          password: bind('password'),
          security: bind('security'),
        }),
      ],
    ),
  };
  const requiresData = (template) => template.variables.some((variable) => variable.scope === 'dynamic');
  const requiresJson = (template) =>
    template.variables.some(
      (variable) => variable.scope === 'dynamic' && variable.source.startsWith('json.'),
    );
  const hasSecrets = (template) => template.variables.some((variable) => variable.type === 'secret');
  return Object.freeze({
    builtins,
    readSchema,
    resolve,
    draw,
    requiresData,
    requiresJson,
    hasSecrets,
    wifiPayload,
    dateParts,
  });
})();
if (typeof module !== 'undefined') module.exports = StudioTemplates;
