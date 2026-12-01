function tr(zh, en) {
  return cfg.language === 'en' ? en : zh;
}
function now() {
  return new Date();
}
function pad(n) {
  return String(n).padStart(2, '0');
}
function dateStr(d = now()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function hm(d = now()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function wd(d) {
  return tr(
    ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()],
    ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()],
  );
}
function lines(v) {
  return (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\r?\n/) : [])
    .map((x) => String(x).trim())
    .filter(Boolean);
}
function value(k) {
  return cfg.jsonEnabled && Object.hasOwn(external, k) ? external[k] : cfg[k];
}
function finite(v) {
  return v !== null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
}
function num(v, unit = '', digits = 0) {
  return finite(v) ? Number(v).toFixed(digits) + unit : '—';
}
function weatherCode(c) {
  if (!finite(c)) return tr('未取得', 'Unavailable');
  c = Number(c);
  if (c === 0) return tr('晴朗', 'Clear');
  if (c <= 2) return tr('局部多雲', 'Partly cloudy');
  if (c === 3) return tr('多雲', 'Overcast');
  if (c <= 48) return tr('有霧', 'Fog');
  if (c <= 57) return tr('毛毛雨', 'Drizzle');
  if (c <= 67) return tr('有雨', 'Rain');
  if (c <= 77) return tr('降雪', 'Snow');
  if (c <= 82) return tr('驟雨', 'Showers');
  if (c <= 86) return tr('陣雪', 'Snow showers');
  return tr('雷雨', 'Thunderstorm');
}
function weather() {
  let c = cfg.weatherEnabled ? wx?.current : null,
    d = cfg.weatherEnabled ? wx?.daily : null;
  let ext = cfg.jsonEnabled ? external : {};
  return {
    city: ext.city ?? cfg.city,
    temp: ext.temperature ?? c?.temperature_2m,
    desc: ext.weather ?? weatherCode(c?.weather_code),
    humidity: ext.humidity ?? c?.relative_humidity_2m,
    hi: ext.high ?? d?.temperature_2m_max?.[0],
    lo: ext.low ?? d?.temperature_2m_min?.[0],
    rain: ext.rain ?? d?.precipitation_probability_max?.[0],
    wind: c?.wind_speed_10m,
    daily: d,
    code: c?.weather_code,
  };
}
function family(kind = profile().font) {
  return kind === 'serif'
    ? '"Studio Serif","Songti TC","Noto Serif CJK TC","Noto Serif TC","PMingLiU","MingLiU",serif'
    : '"Studio Sans",-apple-system,BlinkMacSystemFont,"PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",Arial,sans-serif';
}
function mixedRuns(v, size, opt = {}) {
  const p = profile(),
    runs = [];
  for (const c of String(v ?? '')) {
    const kind = /[\u2e80-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef\u{20000}-\u{323af}]/u.test(c)
      ? 'cjk'
      : /[0-9:.°%+−/\-]/.test(c)
        ? 'number'
        : 'latin';
    const prev = runs[runs.length - 1];
    if (prev?.kind === kind) prev.s += c;
    else runs.push({ kind, s: c });
  }
  return runs.map((r) => {
    const wt =
      opt.weight ??
      (r.kind === 'cjk'
        ? opt.bold
          ? p.bold
          : p.regular
        : r.kind === 'number' && size >= 24
          ? p.number
          : opt.bold
            ? Math.max(p.latin, 500)
            : p.latin);
    const fine = themed16() && size <= (r.kind === 'cjk' ? 22 : 19);
    const typeface =
      fine && r.kind === 'cjk'
        ? '"Studio Ink TC","PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",sans-serif'
        : family(r.kind === 'cjk' ? p.font : 'sans');
    const f = `${fine ? Math.max(700, wt) : wt} ${size}px ${typeface}`;
    ctx.font = f;
    return {
      ...r,
      fine,
      f,
      w:
        ctx.measureText(r.s).width +
        (!isDiagnostic() && cfg.template !== 'image'
          ? Math.max(0, Array.from(r.s).length - 1) * display16.spacing
          : 0),
    };
  });
}
function mixedWidth(v, size, opt = {}) {
  return mixedRuns(v, size, opt).reduce((a, r) => a + r.w, 0);
}
function text(s, x, y, size = 14, opt = {}) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const normal = themed16();
  let v = String(s ?? '');
  if (opt.max && mixedWidth(v, size, opt) > opt.max) {
    const chars = Array.from(v);
    let low = 0,
      high = chars.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (mixedWidth(chars.slice(0, mid).join('') + '…', size, opt) <= opt.max) low = mid;
      else high = mid - 1;
    }
    v = low ? chars.slice(0, low).join('') + '…' : '';
  }
  const runs = mixedRuns(v, size, opt),
    width = runs.reduce((a, r) => a + r.w, 0);
  let xx = x - (opt.align === 'right' ? width : opt.align === 'center' ? width / 2 : 0);
  for (const r of runs) {
    ctx.font = r.f;
    const onDark = normal && darkAt16(xx + r.w / 2, y - size * 0.45);
    const whiteOnDark = onDark && (r.fine || opt.whiteOnDark);
    const color =
      (opt.color === '#ff0000' && whiteOnDark ? '#ffffff' : opt.color) ||
      (normal
        ? ink16(
            xx + r.w / 2,
            y - size * 0.45,
            opt.red && !whiteOnDark,
          )
        : opt.red && redEnabled()
          ? '#ff0000'
          : '#000000');
    ctx.fillStyle = color;
    if (normal) {
      let m = ctx.measureText(r.s),
        p = physical16(xx - 1, y - (m.actualBoundingBoxAscent || size)),
        q = physical16(xx + r.w + 1, y + (m.actualBoundingBoxDescent || 3));
      textRects16.push({
        x0: Math.floor(p[0]),
        y0: Math.floor(p[1]) - 1,
        x1: Math.ceil(q[0]),
        y1: Math.ceil(q[1]) + 1,
        kind: r.kind,
        fine: r.fine,
        color,
      });
    }
    if (normal && display16.spacing > 0) {
      let at = xx;
      for (const c of Array.from(r.s)) {
        ctx.fillText(c, at, y);
        at += ctx.measureText(c).width + display16.spacing;
      }
    } else ctx.fillText(r.s, xx, y);
    xx += r.w;
  }
}
function line(x1, y1, x2, y2, red = false) {
  const p = profile(),
    normal = themed16();
  ctx.strokeStyle = normal
    ? ink16((x1 + x2) / 2, (y1 + y2) / 2, red)
    : red && redEnabled()
      ? '#ff0000'
      : '#000';
  const width = red ? Math.max(2, p.line) : p.line;
  if (!isDiagnostic() && (x1 === x2 || y1 === y2)) {
    const a = physical16(x1, y1),
      b = physical16(x2, y2),
      m = ctx.getTransform(),
      n = work.width / W,
      base = Math.max(p.stroke || 1, red ? 2 : 1, Math.round((width * Math.min(m.a, m.d)) / n));
    let x = Math.round(a[0]),
      y = Math.round(a[1]),
      x2p = Math.round(b[0]),
      y2p = Math.round(b[1]),
      h = y1 === y2;
    const color = ctx.strokeStyle,
      kind = color === '#ffffff' ? 'white' : color === '#ff0000' ? 'red' : 'black';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = color;
    let start = h ? Math.min(x, x2p) : Math.min(y, y2p),
      end = h ? Math.max(x, x2p) : Math.max(y, y2p);
    for (let i = start; i < Math.max(start + 1, end); i++) {
      const strength = normal ? edgeStrength16(h ? i : x, h ? y : i, kind) : 0;
      const w = Math.max(base, strength >= 0.75 ? 2 : 1);
      if (h) ctx.fillRect(i * n, (y - Math.floor((w - 1) / 2)) * n, n, w * n);
      else ctx.fillRect((x - Math.floor((w - 1) / 2)) * n, i * n, w * n, n);
    }
    ctx.restore();
    return;
  }
  ctx.lineWidth = width;
  const shift = width % 2 ? 0.5 : 0;
  ctx.beginPath();
  ctx.moveTo(x1 + shift, y1 + shift);
  ctx.lineTo(x2 + shift, y2 + shift);
  ctx.stroke();
}
function header(title, d = now()) {
  text(cfg.heading || title, 16, 25, themed16() ? 18 : 17, { bold: true, max: 230 });
  text(dateStr(d), 384, 25, 15, { align: 'right' });
  line(16, 34, 384, 34);
}
function foot(s) {
  line(16, 274, 384, 274);
  text(s, 16, 291, themed16() ? 15 : 14, { max: 365 });
}

function calendarMonthFor(date) {
  const selected = /^\d{4}-(0[1-9]|1[0-2])$/.test(cfg.calendarMonth)
    ? new Date(cfg.calendarMonth + '-01T12:00:00')
    : null;
  return selected && !isNaN(selected) ? selected : new Date(date.getFullYear(), date.getMonth(), 1, 12);
}

function holidayOn(date) {
  if (!cfg.macaoHolidays) return null;
  const name = StudioCore.macaoHoliday(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return name ? tr(...name) : null;
}

function holidayMark(x, y, size = 3) {
  ctx.fillStyle = redEnabled() ? '#ff0000' : ink16(x, y);
  ctx.fillRect(x - size * 2, y, size * 1.5, size);
  ctx.fillRect(x + size / 2, y, size * 1.5, size);
}
function box(x, y, w, h, red = false) {
  ctx.strokeStyle = themed16()
    ? ink16(x + w / 2, y + h / 2, red)
    : red && cfg.accent === 'yes'
      ? '#ff0000'
      : '#000';
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}
function drawRows(a, x, y, maxW, n, task = false) {
  const arr = lines(a);
  if (!arr.length) {
    text(tr('暫無事項', 'Nothing scheduled'), x, y, 13, { max: maxW });
    return;
  }
  for (let i = 0; i < Math.min(n, arr.length); i++) {
    let s = arr[i],
      done = /^\[x\]/i.test(s);
    if (task) {
      box(x, y - 11 + i * 20, 10, 10);
      if (done) {
        line(x + 2, y - 6 + i * 20, x + 4, y - 3 + i * 20);
        line(x + 4, y - 3 + i * 20, x + 9, y - 10 + i * 20);
      }
      s = s.replace(/^\[[ xX]\]\s*/, '');
      text(s, x + 17, y + i * 20, 13, { max: maxW - 17 - (i === n - 1 && arr.length > n ? 26 : 0) });
    } else {
      text(s, x, y + i * 20, 13, { max: maxW - (i === n - 1 && arr.length > n ? 26 : 0) });
    }
  }
  if (arr.length > n)
    text(`+${arr.length - n}`, x + maxW, y + (n - 1) * 20, 10, { red: true, align: 'right' });
}
function largeRows(v, x, y, maxW, task) {
  const arr = lines(v);
  if (!arr.length) {
    text(tr('暫無事項', 'No items'), x, y, display16.size, { max: maxW });
    return;
  }
  for (let i = 0; i < Math.min(3, arr.length); i++) {
    let yy = y + i * display16.leading,
      str = arr[i],
      done = /^\[x\]/i.test(str);
    if (task) {
      box(x, yy - 14, 13, 13);
      if (done) {
        line(x + 2, yy - 8, x + 5, yy - 4);
        line(x + 5, yy - 4, x + 12, yy - 13);
      }
      str = str.replace(/^\[[ xX]\]\s*/, '');
    }
    const extra = i === 2 && arr.length > 3;
    text(str, x + (task ? 19 : 0), yy, display16.size, {
      max: maxW - (task ? 19 : 0) - (extra ? 31 : 0),
    });
    if (extra) text('+' + (arr.length - 3), x + maxW, yy, 14, { red: true, align: 'right' });
  }
}
function wrap(s, maxW, size) {
  let out = [];
  ctx.font = `${profile().regular} ${size}px ${family()}`;
  for (const para of String(s || '').split('\n')) {
    let cur = '';
    for (const c of Array.from(para)) {
      if (cur && mixedWidth(cur + c, size) > maxW) {
        out.push(cur);
        cur = c;
      } else cur += c;
    }
    out.push(cur);
  }
  return out;
}
function weatherIcon(x, y, code) {
  ctx.strokeStyle = themed16() ? ink16(x, y, true) : cfg.accent === 'yes' ? '#ff0000' : '#000';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, 15, 0, Math.PI * 2);
  ctx.stroke();
  for (let a = 0; a < 8; a++) {
    let t = (a * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(x + 20 * Math.cos(t), y + 20 * Math.sin(t));
    ctx.lineTo(x + 26 * Math.cos(t), y + 26 * Math.sin(t));
    ctx.stroke();
  }
  if (finite(code) && Number(code) > 0) {
    ctx.fillStyle = darkAt16(x, y) ? 'black' : 'white';
    ctx.strokeStyle = ink16(x, y);
    ctx.beginPath();
    ctx.moveTo(x - 38, y + 18);
    ctx.bezierCurveTo(x - 48, y + 2, x - 26, y - 8, x - 18, y + 1);
    ctx.bezierCurveTo(x - 9, y - 17, x + 15, y - 8, x + 14, y + 3);
    ctx.bezierCurveTo(x + 37, y - 1, x + 36, y + 18, x + 25, y + 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}
function labText(s, x, y, size = 14, weight = 500, color = '#000', align = 'left') {
  ctx.font = `${weight} ${size}px -apple-system,BlinkMacSystemFont,"PingFang TC","Microsoft JhengHei",Arial,sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.fillText(String(s), x, y);
}
function labRect(x, y, w, h, c = '#000') {
  ctx.fillStyle = c;
  ctx.fillRect(x, y, w, h);
}
function labBorder(x, y, w, h) {
  labRect(x, y, w, 1);
  labRect(x, y + h - 1, w, 1);
  labRect(x, y, 1, h);
  labRect(x + w - 1, y, 1, h);
}
function drawFullLab() {
  const k = labPattern;
  if (k === 'fullWhite' || k === 'fullBlack' || k === 'fullRed') {
    labRect(0, 0, W, H, { fullWhite: '#fff', fullBlack: '#000', fullRed: '#f00' }[k]);
    return true;
  }
  if (k === 'borders') {
    [0, 4, 8, 12, 16, 24].forEach((m, i) => {
      let c = i % 2 ? '#f00' : '#000';
      labRect(m, m, W - 2 * m, 1, c);
      labRect(m, H - 1 - m, W - 2 * m, 1, c);
      labRect(m, m, 1, H - 2 * m, c);
      labRect(W - 1 - m, m, 1, H - 2 * m, c);
    });
    labText('EDGE / 0 4 8 12 16 24 px', 200, 150, 18, 500, '#000', 'center');
    return true;
  }
  if (k === 'grid') {
    for (let x = 0; x < W; x += 10) {
      labRect(x, 0, 1, H, x % 20 === 0 ? '#000' : '#f00');
    }
    for (let y = 0; y < H; y += 10) {
      labRect(0, y, W, 1, y % 20 === 0 ? '#000' : '#f00');
    }
    for (let x = 0; x < W; x += 40) {
      labRect(x + 1, 1, Math.min(35, W - x - 1), 13, '#fff');
      labText(x, x + 2, 12, 10, 500);
    }
    for (let y = 40; y < H; y += 40) {
      labRect(1, y + 1, 27, 13, '#fff');
      labText(y, 2, y + 12, 10, 500);
    }
    return true;
  }
  if (k === 'corners') {
    for (const [x, y] of [
      [0, 0],
      [W - 100, 0],
      [0, H - 80],
      [W - 100, H - 80],
    ]) {
      labRect(x, y, 50, 26, '#000');
      labRect(x + 50, y, 50, 26, '#f00');
      for (let i = 0; i < 3; i++) {
        labRect(x, y + 30 + i * 6, 100, i + 1, i % 2 ? '#f00' : '#000');
        for (let j = 0; j < 100; j += 2 * (i + 1))
          labRect(x + j, y + 50 + i * 10, Math.min(i + 1, 100 - j), 8, i === 1 ? '#f00' : '#000');
      }
    }
    labText('CORNER / 100×80', 200, 132, 17, 500, '#000', 'center');
    labText('BLACK / RED / 1–3 px', 200, 155, 13, 500, '#000', 'center');
    labText('X 0–399 / Y 0–299', 200, 177, 13, 500, '#000', 'center');
    return true;
  }
  if (k === 'mixed') {
    labText('DISPLAY LAB / 09 MIXED', 12, 23, 15, 600);
    [16, 18, 20, 24].forEach((n, i) => {
      text('總覽 濕度 39%  24.8°', 14, 56 + i * 43, n);
      labText(n + ' px', 386, 56 + i * 43, 12, 400, '#000', 'right');
    });
    text('28 / 14:35', 200, 264, 48, { align: 'center', red: true });
    return true;
  }
  if (k === 'safeMap') {
    let p = validSafe(draftSafe),
      r = safeLayout(p);
    labBorder(0, 0, W, H);
    if (p.enabled && p.keep) {
      labRect(p.x, p.y, p.w, p.h, '#f00');
    }
    if (r.w && r.h) labBorder(r.x, r.y, r.w, r.h);
    labText('SAFE AREA / ' + r.w + '×' + r.h, 200, 150, 16, 500, '#000', 'center');
    return true;
  }
  return false;
}
function drawLab() {
  if (drawFullLab()) return;
  const p = draftProfile;
  labBorder(0, 0, 400, 300);
  labText(
    'DISPLAY LAB / ' +
      {
        pixels: '01 PIXELS',
        fonts: '02 FONTS',
        threshold: '03 A/B',
        colors: '04 COLOR',
        supersample: '05 SSAA',
        serif: '06 FONTS',
        dither: '07 DITHER',
      }[labPattern],
    12,
    23,
    15,
    600,
  );
  labRect(12, 31, 376, 1);
  labText('400×300', 388, 23, 12, 500, '#000', 'right');
  if (labPattern === 'pixels') {
    for (let i = 0; i < 4; i++) {
      let x = 12 + i * 95,
        n = i + 1;
      labText(n + ' px', x, 49, 14, 600);
      for (let k = 0; k < 76; k += 2 * n) labRect(x + k, 55, Math.min(n, 76 - k), 42);
      for (let k = 0; k < 42; k += 2 * n) labRect(x, 106 + k, 76, Math.min(n, 42 - k));
      for (let a = 0; a < 76; a += n)
        for (let b = 0; b < 44; b += n)
          if ((a / n + b / n) % 2 === 0) labRect(x + a, 157 + b, Math.min(n, 76 - a), Math.min(n, 44 - b));
      for (let k = 0; k < 3; k++) {
        labRect(x, 215 + k * 12, 76, n, '#000');
        labRect(x, 255 + k * 9, 76, n, '#f00');
      }
    }
    labText('VERTICAL / HORIZONTAL / CHECKER', 12, 289, 12, 500);
  } else if (labPattern === 'fonts') {
    let sizes = [10, 12, 14, 16, 20, 24],
      weights = [400, 500, 600, 700];
    weights.forEach((w, i) => labText(w, 92 + i * 83, 49, 13, 600, '#000', 'center'));
    let y = 73;
    for (const size of sizes) {
      labText(size + 'px', 12, y, 12, 500);
      weights.forEach((w, i) => labText('濕度', 92 + i * 83, y, size, w, '#000', 'center'));
      y += size + 13;
    }
    labRect(12, 242, 376, 1);
    labText('目前：澳門天氣 24.8°', 12, 266, 19, p.regular);
    labText('總覽 11月', 12, 290, 20, p.bold);
  } else if (labPattern === 'threshold') {
    [110, 120, 130, 140, 150].forEach((t, i) => {
      let y = 37 + i * 47;
      labText('T ' + t, 12, y + 21, 15, 500);
      labText('今日總覽 濕度 39%', 90, y + 19, 17, p.regular);
      labText('澳門 多雲 24.8°', 90, y + 38, 18, p.bold);
      labRect(12, y + 45, 376, 1);
    });
    labText('SAME FONT / DIFFERENT THRESHOLD', 12, 289, 12, 500);
  } else if (labPattern === 'supersample') {
    [1, 2, 3, 4].forEach((n, i) => {
      const y = 40 + i * 59;
      labText(n + '×', 12, y + 22, 17, 500);
      const c = document.createElement('canvas');
      c.width = 320 * n;
      c.height = 48 * n;
      const q = c.getContext('2d');
      q.scale(n, n);
      q.fillStyle = 'white';
      q.fillRect(0, 0, 320, 48);
      q.fillStyle = 'black';
      q.font = `${p.regular} 18px ${family(p.font)}`;
      q.fillText('今日總覽 濕度 39%', 4, 19);
      q.font = `${p.bold} 22px ${family(p.font)}`;
      q.fillText('澳門 多雲 24.8°', 4, 43);
      const z = document.createElement('canvas');
      z.width = 320;
      z.height = 48;
      z.getContext('2d').putImageData(areaAverage(q.getImageData(0, 0, c.width, c.height), 320, 48, n), 0, 0);
      ctx.drawImage(z, 65, y);
      labRect(12, y + 52, 376, 1);
    });
    labText('AREA AVERAGE / NATIVE 400×300', 12, 289, 12, 500);
  } else if (labPattern === 'serif') {
    ['sans', 'serif'].forEach((f, j) => {
      let x = 13 + j * 190;
      labText(j ? 'SERIF / 宋體' : 'SANS / 黑體', x, 55, 15, 500);
      [16, 18, 20, 24].forEach((sz, i) => {
        let y = 91 + i * 45;
        ctx.font = `${p.regular} ${sz}px ${family(f)}`;
        ctx.fillStyle = 'black';
        ctx.textAlign = 'left';
        ctx.fillText('總覽 濕度 39%', x, y);
        labText(sz + ' px', x, y + 15, 10, 400);
      });
    });
    labText('LOCAL FONT / FALLBACK POSSIBLE', 12, 289, 12, 500);
  } else if (labPattern === 'dither') {
    ['none', 'bayer', 'floyd', 'atkinson'].forEach((a, i) => {
      let y = 39 + i * 58;
      labText(a.toUpperCase(), 12, y + 12, 12, 500);
      for (let j = 0; j < 8; j++) {
        let g = Math.round((j * 255) / 7);
        labRect(12 + j * 47, y + 16, 46, 17, `rgb(${g},${g},${g})`);
        labRect(12 + j * 47, y + 34, 46, 17, `rgb(255,${g},${g})`);
      }
    });
    labText('B/W/R PALETTE ONLY', 12, 289, 12, 500);
  } else {
    const colors = ['#000', '#fff', '#f00', '#ffdf00'];
    ['BLACK', 'WHITE', 'RED', 'YELLOW*'].forEach((n, i) => {
      let x = 12 + i * 95;
      labRect(x, 42, 82, 49, colors[i]);
      labBorder(x, 42, 82, 49);
      labText(n, x + 41, 108, 12, 600, '#000', 'center');
    });
    labText('GRAY INPUT 0–255', 12, 132, 13, 600);
    for (let i = 0; i < 8; i++) {
      let g = Math.round((i * 255) / 7),
        x = 12 + i * 47;
      labRect(x, 139, 45, 40, `rgb(${g},${g},${g})`);
      labBorder(x, 139, 45, 40);
      labText(g, x + 22, 195, 11, 500, '#000', 'center');
    }
    labText('RED TINT INPUT', 12, 217, 13, 600);
    for (let i = 0; i < 8; i++) {
      let g = Math.round((i * 255) / 7),
        x = 12 + i * 47;
      labRect(x, 224, 45, 32, `rgb(255,${g},${g})`);
      labBorder(x, 224, 45, 32);
      labText(i + 1, x + 22, 269, 11, 500, '#000', 'center');
    }
    labText('* YELLOW SOURCE → B/W/R ONLY', 12, 289, 12, 600);
  }
}
function rawDiagnostic(k) {
  const img = new ImageData(W, H),
    a = img.data;
  a.fill(255);
  function px(x, y, c) {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const i = (y * W + x) * 4;
    a[i] = c === 0 ? 0 : 255;
    a[i + 1] = a[i + 2] = c === 1 ? 255 : 0;
  }
  if (k === 'rawBlackGrid' || k === 'rawRedGrid') {
    const c = k === 'rawRedGrid' ? 2 : 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x % 10 === 0 || y % 10 === 0) px(x, y, c);
  } else if (k === 'rawWidthGrid') {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const col = Math.floor(x / 100),
          row = Math.floor(y / 100),
          w = 1 + ((col + row) % 4),
          c = Math.floor((y % 100) / 50) ? 2 : 0;
        if ((x % 100) % 10 < w || (y % 100) % 10 < w) px(x, y, c);
      }
  } else if (k === 'rawDensity') {
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const xx = x % 100,
          yy = y % 75,
          n = xx < 50 ? 1 : 2,
          c = yy < 37 ? 0 : 2;
        if ((Math.floor(xx / n) + Math.floor(yy / n)) % 2 === 0) px(x, y, c);
      }
  } else {
    const tile = document.createElement('canvas');
    tile.width = 100;
    tile.height = 60;
    const t = tile.getContext('2d');
    t.fillStyle = '#fff';
    t.fillRect(0, 0, 100, 60);
    t.fillStyle = '#000';
    t.textAlign = 'center';
    t.font = '400 16px ' + family('serif');
    t.fillText('澳門天氣', 50, 22);
    t.font = '500 20px Arial,sans-serif';
    t.fillText('24.8°', 50, 46);
    const d = t.getImageData(0, 0, 100, 60).data;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = ((y % 60) * 100 + (x % 100)) * 4;
        const black = d[i] < 130;
        px(x, y, (k === 'rawInverse' ? !black : black) ? 0 : 1);
      }
  }
  return img;
}
function encodeExact(img, paint = true) {
  const pixels = StudioBitmap.imageIndices(img);
  if (renderContext) renderContext.image = img;
  else if (paint) outCtx.putImageData(img, 0, 0);
  return StudioBitmap.planesFromIndices(pixels, img.width, img.height);
}
function drawLegacyFrame() {
  let d = renderContext.at,
    w = weather();
  textRects16 = [];
  themeNow16 = themeFor16();
  band16 = themeNow16 === 'hybrid' ? bandFor16() : null;
  renderSafe16 = null;
  if (cfg.template === 'lab' && labPattern === 'advanced') {
    lastPlanes = encodeExact(advancedLabImage());
    previewMinute = hm(d);
    return;
  }
  if (cfg.template === 'lab' && NEW_LABS16.includes(labPattern)) {
    lastPlanes = encodeExact(lab16(labPattern));
    previewMinute = hm(d);
    return;
  }
  if (cfg.template === 'lab' && RAW_PATTERNS.includes(labPattern)) {
    lastPlanes = encodeExact(rawDiagnostic(labPattern));
    previewMinute = hm(d);
    return;
  }
  const n = cfg.template === 'lab' ? 1 : profile().scale;
  work.width = W * n;
  work.height = H * n;
  ctx = work.getContext('2d', { willReadFrequently: true });
  ctx.scale(n, n);
  ctx.fillStyle = themed16() && themeNow16 === 'dark' ? 'black' : 'white';
  ctx.fillRect(0, 0, W, H);
  if (!isDiagnostic()) {
    const r = safeLayout(activeSafe);
    renderSafe16 = r;
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.translate(r.x, r.y);
    ctx.scale(r.w / W, r.h / H);
    if (themed16() && band16) {
      ctx.fillStyle = '#000';
      ctx.fillRect(...band16);
    }
  }
  if (cfg.template === 'lab') {
    drawLab();
  } else if (cfg.template === 'variable') {
    drawBoundTemplate(d);
  } else if (cfg.template === 'weekly') {
    drawWeeklyCalendar(d);
  } else if (cfg.template === 'daily') {
    header(tr('今日總覽', 'TODAY / DESK'), d);
    text(pad(d.getDate()), 16, 103, 68, { bold: true, red: true });
    text(d.getMonth() + 1 + tr('月', ' / ' + d.getFullYear()), 111, 70, 21, { bold: true, max: 92 });
    text(wd(d), 111, 96, 17, { max: 90 });
    line(204, 44, 204, 126);
    text(w.city, 220, 59, 17, { bold: true, max: 164 });
    text(num(w.temp, '°', 1), 220, 99, 40, { bold: true, max: 164 });
    text(w.desc, 220, 121, 16, { max: 164 });
    line(16, 133, 384, 133);
    text(tr('日程', 'AGENDA'), 16, 157, 21, { bold: true });
    text(tr('待辦', 'TASKS'), 211, 157, 21, { bold: true });
    line(198, 143, 198, 263);
    largeRows(value('agenda'), 16, 182, 174, false);
    largeRows(value('tasks'), 211, 182, 173, true);
    const summary =
      tr('濕度', 'RH') +
      ' ' +
      num(w.humidity, '%') +
      '  ' +
      tr('降雨', 'RAIN') +
      ' ' +
      num(w.rain, '%') +
      '  ' +
      (sourceError
        ? tr('未更新 ', 'STALE ') +
          (sourceStamp ? dateStr(new Date(sourceStamp)).slice(5) + ' ' + hm(new Date(sourceStamp)) : '')
        : sourceStamp
          ? hm(new Date(sourceStamp))
          : tr('未同步', 'NOT SYNCED'));
    foot(summary);
  } else if (cfg.template === 'clock') {
    header(tr('桌面時鐘', 'DESK CLOCK'), d);
    text(hm(d), 200, 157, 102, { align: 'center', weight: profile().number, max: 368 });
    line(16, 174, 384, 174);
    text(wd(d), 200, 217, 26, { align: 'center', red: true, max: 368 });
    text(`${d.getFullYear()} / ${pad(d.getMonth() + 1)} / ${pad(d.getDate())}`, 200, 250, 23, {
      align: 'center',
    });
    foot(tr('時間以最近一次刷新為準', 'TIME AT LAST REFRESH'));
  } else if (cfg.template === 'calendar') {
    header(tr('月曆', 'MONTHLY CALENDAR'), d);
    const m = calendarMonthFor(d);
    text(`${m.getFullYear()} / ${pad(m.getMonth() + 1)}`, 16, 63, 23, { bold: true });
    if (cfg.macaoHolidays) {
      if (StudioCore.hasMacaoHolidays(m.getFullYear())) {
        holidayMark(224, 54);
        text(tr('澳門公眾假期', 'Macao public holiday'), 237, 63, 16, { max: 147 });
      } else text(tr('澳門假期尚未收錄', 'Holiday dates unavailable'), 384, 63, 15, { align: 'right', max: 190 });
    }
    let days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(),
      start = m.getDay();
    for (let j = 0; j < 7; j++)
      text(
        tr(['日', '一', '二', '三', '四', '五', '六'][j], ['S', 'M', 'T', 'W', 'T', 'F', 'S'][j]),
        42 + j * 52,
        83,
        16,
        { align: 'center', red: j === 0 || j === 6 },
      );
    line(16, 89, 384, 89);
    for (let i = 1; i <= days; i++) {
      let k = start + i - 1,
        x = 42 + (k % 7) * 52,
        y = 112 + Math.floor(k / 7) * 26,
        today = i === d.getDate() && m.getMonth() === d.getMonth() && m.getFullYear() === d.getFullYear();
      const holiday = holidayOn(new Date(m.getFullYear(), m.getMonth(), i, 12));
      if (today) box(x - 16, y - 20, 32, 25, true);
      text(i, x, y, 19, { bold: today || !!holiday, red: today || !!holiday, align: 'center' });
      if (holiday) holidayMark(x, y + 2);
    }
    const agenda = [holidayOn(d), lines(value('agenda'))[0]].filter(Boolean).join(' · ');
    text(tr('今日 ', 'Today ') + (agenda || tr('暫無日程', 'No agenda')), 16, 265, 15, {
      max: 368,
    });
    foot(wd(d) + ' · ' + dateStr(d));
  } else if (cfg.template === 'weather') {
    header(tr('天氣資訊', 'WEATHER'), d);
    text(w.city, 16, 59, 19, { bold: true, max: 220 });
    text(num(w.temp, '°', 1), 16, 119, 57, { bold: true, red: true, max: 270 });
    text(w.desc, 19, 140, 18, { max: 250 });
    if (finite(w.code)) weatherIcon(332, 92, w.code);
    line(16, 150, 384, 150);
    text(`${tr('最高 / 最低', 'H / L')} ${num(w.hi, '°')} / ${num(w.lo, '°')}`, 16, 171, 16, {
      max: 194,
    });
    text(`${tr('濕度', 'RH')} ${num(w.humidity, '%')}`, 217, 171, 16);
    text(`${tr('降雨機率', 'RAIN')} ${num(w.rain, '%')}`, 16, 192, 16);
    text(`${tr('風速', 'WIND')} ${num(w.wind, ' km/h')}`, 217, 192, 16);
    line(16, 198, 384, 198);
    for (let i = 0; i < 3; i++) {
      let x = 16 + i * 124;
      const a = w.daily;
      text(a?.time?.[i]?.slice(5) || '—', x, 218, 15, { bold: true });
      text(`${num(a?.temperature_2m_max?.[i], '°')}/${num(a?.temperature_2m_min?.[i], '°')}`, x, 239, 19, {
        bold: true,
      });
      text(weatherCode(a?.weather_code?.[i]), x, 260, 15, { max: 115 });
    }
    foot(
      sourceError
        ? tr('資料未更新 ', 'STALE ') +
            (sourceStamp ? dateStr(new Date(sourceStamp)).slice(5) + ' ' + hm(new Date(sourceStamp)) : '')
        : sourceStamp
          ? tr('資料更新 ', 'DATA ') + hm(new Date(sourceStamp)) + ' · Open-Meteo / JSON'
          : tr('尚未取得天氣資料', 'NO WEATHER DATA'),
    );
  } else if (cfg.template === 'note') {
    header(tr('個人便箋', 'PERSONAL NOTE'), d);
    text(value('noteTitle') || tr('便箋', 'Note'), 16, 72, 28, { bold: true, red: true, max: 368 });
    let arr = wrap(value('noteBody'), 368, 20);
    for (let i = 0; i < Math.min(7, arr.length); i++) text(arr[i], 16, 107 + i * 23, 20);
    if (arr.length > 7) text('…', 384, 265, 14, { align: 'right' });
    foot(tr('個人桌面資訊', 'MY DESK'));
  } else if (['info18', 'digital18'].includes(cfg.template)) {
    drawInfo18(d);
  } else if (NEW17.includes(cfg.template)) {
    draw17(d);
  } else if (cfg.template === 'image') {
    if (photo) {
      drawPhoto();
    } else {
      text(tr('請選擇圖片', 'Choose an image'), 200, 150, 20, { align: 'center' });
    }
  } else {
    header('HARDWARE TEST', d);
    box(1, 1, 398, 298);
    ctx.fillStyle = 'black';
    ctx.fillRect(17, 49, 109, 75);
    box(145, 49, 109, 75);
    ctx.fillStyle = cfg.accent === 'yes' ? 'red' : 'black';
    ctx.fillRect(273, 49, 109, 75);
    ['BLACK', 'WHITE', 'RED'].forEach((s, i) =>
      text(s, 71 + i * 128, 144, 13, { align: 'center', bold: true }),
    );
    text('400 × 300', 200, 193, 33, { bold: true, align: 'center' });
    text('SSD1619 / DRIVER 0x02', 200, 217, 15, { align: 'center' });
    text('TOP ↑  ·  LEFT ←  → RIGHT', 200, 242, 13, { align: 'center' });
    line(16, 254, 384, 254);
    line(16, 258, 384, 258);
    line(16, 264, 384, 264);
    foot('NRF_EPD_A2BB / E-PAPER STUDIO V0.2.0');
  }
  if (!isDiagnostic()) ctx.restore();
  const raw = areaAverage(ctx.getImageData(0, 0, W * n, H * n), W, H, n);
  ctx = outCtx;
  lastPlanes = quantize(raw, redEnabled(), true);
  previewMinute = hm(d);
}
function areaAverage(img, w, h, n) {
  if (n === 1) return img;
  const out = new ImageData(w, h),
    stride = w * n;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let k = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let a = 0; a < n; a++)
          for (let b = 0; b < n; b++) sum += img.data[((y * n + a) * stride + x * n + b) * 4 + c];
        out.data[k + c] = Math.round(sum / (n * n));
      }
    }
  return out;
}
function photoAngle() {
  if (!photo) return 0;
  if (cfg.imageRotation !== 'auto') return Number(cfg.imageRotation) || 0;
  let a = photo.width / photo.height,
    b = W / H;
  const fit = (r) => Math.min(r / b, b / r);
  return fit(1 / a) > fit(a) ? 90 : 0;
}
let annotationRaster;
function drawPhoto() {
  const angle = photoAngle(),
    swap = angle % 180 !== 0,
    pw = photo.width,
    ph = photo.height,
    rw = swap ? ph : pw,
    rh = swap ? pw : ph;
  let sx = W / rw,
    sy = H / rh;
  if (cfg.imageFit !== 'stretch') sx = sy = cfg.imageFit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(sx, sy);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo, -pw / 2, -ph / 2, pw, ph);
  if (photo.editorOverlay) {
    annotationRaster ??= blankRaster();
    const g = annotationRaster.getContext('2d', { willReadFrequently: true });
    const n = work.width / W,
      m = ctx.getTransform();
    g.resetTransform();
    g.clearRect(0, 0, W, H);
    g.setTransform(m.a / n, m.b / n, m.c / n, m.d / n, m.e / n, m.f / n);
    g.drawImage(photo.editorOverlay, -pw / 2, -ph / 2, pw, ph);
    renderContext.annotation = g.getImageData(0, 0, W, H);
  }
  ctx.restore();
  if (!renderContext?.detached)
    $('imageInfo').textContent = `${pw}×${ph} → 400×300 · ${angle}° · ${cfg.imageFit}`;
}
function paletteRegion(img, x, y, width, height, algorithm, redAllowed, threshold, redMin, content = 'ink') {
  return StudioRender.quantize(
    img,
    { x, y, width, height },
    { ...profile(), black: threshold, red: redMin, algorithm, redAllowed, content },
  );
}
function quantize(img, redAllowed = true, paint = false) {
  if (themed16()) return quantTheme16(img, redAllowed, paint);
  if (cfg.template === 'image' && display16.photoBoost !== 'off' && !abOff16) photoComp16(img);
  const pr = profile(),
    region = (x, y, w, h, a = 'none', t = pr.black) =>
      paletteRegion(img, x, y, w, h, a, redAllowed, t, pr.red, a === 'none' ? 'ink' : 'tone');
  if (cfg.template === 'image' && photo) {
    const tone = { ...pr, ...photo.editorTone };
    StudioRender.quantize(
      img,
      {},
      {
        ...tone,
        algorithm: tone.dither,
        content: 'photo',
        redAllowed: redAllowed && tone.redAllowed !== false,
      },
    );
    if (renderContext.annotation) StudioRender.compositeInk(img, renderContext.annotation, redAllowed);
  } else if (cfg.template === 'lab' && labPattern === 'threshold') {
    region(0, 0, W, 37);
    [110, 120, 130, 140, 150].forEach((t, i) => region(0, 37 + i * 47, W, 47, 'none', t));
    region(0, 272, W, 28);
  } else if (cfg.template === 'lab' && ['colors', 'dither'].includes(labPattern)) {
    // preserve unquantized samples until their individual regions are processed
    if (labPattern === 'colors') {
      region(0, 0, W, 139);
      region(0, 139, W, 40, pr.dither);
      region(0, 179, W, 45);
      region(0, 224, W, 32, pr.dither);
      region(0, 256, W, 44);
    } else {
      let y = 0;
      ['none', 'bayer', 'floyd', 'atkinson'].forEach((a, i) => {
        let z = 39 + i * 58 + 16;
        region(0, y, W, z - y);
        region(12, z, 376, 35, a);
        region(0, z, 12, 35);
        region(388, z, 12, 35);
        y = z + 35;
      });
      region(0, y, W, H - y);
    }
  } else region(0, 0, W, H);
  if (!isDiagnostic()) {
    const a = safeLayout(activeSafe);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if (x < a.x || x >= a.x + a.w || y < a.y || y >= a.y + a.h) {
          const i = (y * W + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = 255;
        }
  }
  return encodeExact(img, paint);
}
function photoComp16(img, x0 = 0, y0 = 0) {
  const a = img.data;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      let f = edgeStrength16(x + x0, y + y0, 'black');
      if (!f) continue;
      let i = (y * img.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = a[i + c];
        a[i + c] =
          display16.photoBoost === 'contrast'
            ? Math.max(0, Math.min(255, 128 + (v - 128) * (1 + 0.035 * f)))
            : Math.max(0, Math.min(255, v - 3 * f));
      }
    }
}
function quantTheme16(img, redAllowed, paint) {
  const a = img.data,
    meta = new Uint8Array(W * H),
    fg = new Uint8Array(W * H),
    raw = a.slice();
  for (const r of textRects16) {
    let type =
      r.kind === 'exact'
        ? 5
        : r.color === '#ffffff'
          ? 3
          : r.color === '#ff0000'
            ? 4
            : r.kind === 'cjk'
              ? 1
              : 2;
    if (r.fine && type < 4) type |= 8;
    for (let y = Math.max(0, r.y0); y < Math.min(H, r.y1); y++)
      for (let x = Math.max(0, r.x0); x < Math.min(W, r.x1); x++) meta[y * W + x] = type;
  }
  const safe = renderSafe16 || { x: 0, y: 0, w: W, h: H };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = y * W + x,
        i = p * 4,
        r = raw[i],
        g = raw[i + 1],
        b = raw[i + 2],
        type = meta[p] & 7,
        fineInk = meta[p] & 8 ? 14 : 0,
        lx = ((x + 0.5 - safe.x) * W) / safe.w,
        ly = ((y + 0.5 - safe.y) * H) / safe.h,
        inside = x >= safe.x && x < safe.x + safe.w && y >= safe.y && y < safe.y + safe.h;
      const dark = inside ? darkAt16(lx, ly) : themeNow16 === 'dark';
      let v = r * 0.299 + g * 0.587 + b * 0.114;
      const isRed =
        redAllowed &&
        r > Math.max(g, b) * 1.25 &&
        r - Math.max(g, b) > profile().red - Math.round(edgeStrength16(x, y, 'red') * 4) &&
        r > (dark ? 95 : 150);
      let color;
      if (type === 5) color = g === 255 ? 1 : r === 255 && redAllowed ? 2 : 0;
      else if (isRed) color = 2;
      else if (type === 3) {
        color = v > 255 - display16.white - edgeStrength16(x, y, 'white') * 9 - fineInk ? 1 : 0;
      } else if (type === 1 || type === 2) {
        color =
          v < (type === 1 ? display16.cjk : display16.num) + edgeStrength16(x, y, 'black') * 9 + fineInk
            ? 0
            : 1;
      } else if (type === 4) {
        color = dark ? 0 : 1;
      } else color = v < profile().black ? 0 : 1;
      fg[p] = color;
      a[i] = color === 0 ? 0 : 255;
      a[i + 1] = a[i + 2] = color === 1 ? 255 : 0;
      a[i + 3] = 255;
    }
  // Normal/Strong only: shared single-pass directional protection, constrained to original antialias coverage.
  protectStrokes16(a, raw, meta, fg, edgeStrength16);
  // Preserve hard keep-out / outer margins with the theme background (no glyph compensation leakage).
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (x < safe.x || x >= safe.x + safe.w || y < safe.y || y >= safe.y + safe.h) {
        let i = (y * W + x) * 4;
        a[i] = a[i + 1] = a[i + 2] = themeNow16 === 'dark' ? 0 : 255;
      }
  return encodeExact(img, paint);
}
function protectStrokes16(a, raw, meta, fg, strengthAt) {
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      let p = y * W + x,
        t = meta[p] & 7;
      if (t === 0 || t >= 4) continue;
      const target = t === 3 ? 1 : 0,
        background = 1 - target,
        kind = t === 3 ? 'white' : 'black';
      let strength = strengthAt(x, y, kind);
      if (strength < 1.75 || fg[p] !== background) continue;
      let i = p * 4,
        v = raw[i],
        coverage = target === 0 ? 255 - v : v;
      if (coverage < (strength >= 2.75 ? 35 : 65)) continue;
      const nei = [p - 1, p + 1, p - W, p + W];
      let match = nei.filter((q) => fg[q] === target && (meta[q] & 7) === t);
      if (match.length !== 1 || nei.some((q) => fg[q] === 2)) continue;
      const q = match[0],
        vertical = q === p - W || q === p + W;
      const perp = vertical ? 1 : W;
      if (fg[q - perp] === target || fg[q + perp] === target) continue;
      const opposite = p + (p - q);
      if (fg[opposite] === target) continue;
      a[i] = a[i + 1] = a[i + 2] = target === 0 ? 0 : 255;
    }
}
function lab16(k) {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const t = c.getContext('2d', { willReadFrequently: true });
  t.fillStyle = '#fff';
  t.fillRect(0, 0, W, H);
  const label = (s, x, y, size = 12, color = '#000', font = 'Studio Sans,Arial,sans-serif') => {
    t.fillStyle = color;
    t.font = '500 ' + size + 'px ' + font;
    t.fillText(s, x, y);
  };
  const rect = (x, y, w, h, color = '#000') => {
    t.fillStyle = color;
    t.fillRect(x, y, w, h);
  };
  const patch = (x, y, level, back = '#fff', color = '#000') => {
    rect(x, y, 76, 48, back);
    label('澳門天氣', x + 2, y + 18, 16, color, family('serif'));
    label('24.8°', x + 2, y + 34, 16, color);
    rect(x + 2, y + 40, 64, level >= 1 ? 2 : 1, color);
  };
  if (k === 'edgeAB') {
    // Latin square: each strength appears at edges and interior, identical text raster / variable threshold.
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 4; i++) {
        let l = (i + j) % 4,
          x = i * 100 + 8,
          y = j * 60;
        label(['OFF', 'MILD', 'NORMAL', 'STRONG'][l], x, y + 11, 10);
        patch(x, y + 12, l);
      }
  } else if (k === 'themeAB') {
    [
      ['#fff', '#000'],
      ['#000', '#fff'],
      ['#fff', '#f00'],
      ['#000', '#f00'],
      ['#f00', '#fff'],
    ].forEach(([bg, fg], j) => {
      rect(0, j * 60, W, 60, bg);
      label(
        ['WHITE / BLACK', 'BLACK / WHITE', 'WHITE / RED', 'BLACK / RED', 'RED / WHITE'][j],
        10,
        j * 60 + 15,
        12,
        fg,
      );
      label('澳門天氣 24.8°', 10, j * 60 + 40, 22, fg, family('serif'));
      rect(258, j * 60 + 26, 110, 1, fg);
      rect(258, j * 60 + 35, 110, 2, fg);
    });
  } else if (k === 'edgeDistance') {
    const ds = [0, 4, 8, 12, 16, 24, 32, 48, 64];
    ds.forEach((m, i) => {
      let xx = 83 + i * 26,
        yy = 78 + i * 16;
      rect(xx, m, 18, 1);
      rect(xx, H - 1 - m, 18, 1, '#f00');
      rect(m, yy, 1, 12);
      rect(W - 1 - m, yy, 1, 12, '#f00');
      rect(xx, m + 2, 18, 2);
      rect(xx, H - 4 - m, 18, 2, '#f00');
      rect(m + 2, yy, 2, 12);
      rect(W - 4 - m, yy, 2, 12, '#f00');
    });
    label('EDGE DISTANCE / PHYSICAL PX', 82, 116, 14);
    label('0  4  8  12  16  24  32  48  64', 82, 140, 12);
    label('TOP / LEFT: BLACK', 82, 164, 12);
    label('BOTTOM / RIGHT: RED', 82, 184, 12, '#f00');
    label('1 px + 2 px at each distance', 82, 204, 12);
  } else if (k === 'fineStroke') {
    for (let j = 0; j < 5; j++) {
      const bg = j === 4 ? '#000' : '#fff',
        fg = j === 4 ? '#fff' : '#000';
      rect(0, j * 60, W, 60, bg);
      label(['1 PX', 'DIRECTIONAL', '2 PX', 'LOCAL THRESHOLD', 'WHITE CUTOUT'][j], 8, j * 60 + 14, 11, fg);
      patch(120, j * 60 + 8, j === 1 || j === 2 || j === 4 ? 1 : 0, bg, fg);
      for (let i = 0; i < 10; i++) rect(236 + i * 12, j * 60 + 23, j === 2 || j === 4 ? 2 : 1, 23, fg);
    }
  } else {
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 4; i++) {
        let x = i * 100 + 5,
          y = j * 60;
        label(x + ',' + y + ' ' + edgeStrength16(x + 20, y + 25).toFixed(1), x, y + 11, 10);
        patch(x, y + 12, edgeStrength16(x + 20, y + 25) >= 0.75 ? 1 : 0);
      }
  }
  let img = t.getImageData(0, 0, W, H);
  if (k === 'edgeAB' || k === 'fineStroke' || k === 'spatial') {
    const a = img.data,
      raw = a.slice(),
      meta = new Uint8Array(W * H),
      fg = new Uint8Array(W * H);
    const strengthAt = (x, y, color = 'black') =>
      k === 'edgeAB'
        ? (Math.floor(x / 100) + Math.floor(y / 60)) % 4
        : k === 'fineStroke'
          ? [0, 2, 0, 1, 2][Math.floor(y / 60)]
          : edgeStrength16(x, y, color);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const p = y * W + x,
          i = p * 4;
        let glyph =
          k === 'fineStroke'
            ? x >= 120 && x < 196 && y % 60 >= 9 && y % 60 < 44
            : x % 100 >= 5 && x % 100 < 84 && y % 60 >= 12 && y % 60 < 49;
        const dark = k === 'fineStroke' && Math.floor(y / 60) === 4;
        const level = glyph ? strengthAt(x, y) : 0,
          v = a[i],
          red = a[i] > 150 && a[i] - a[i + 1] > 55 && a[i] - a[i + 2] > 55;
        const black = dark ? v <= 255 - display16.white - level * 9 : v < display16.cjk + level * 9;
        meta[p] = glyph ? (dark ? 3 : 1) : 0;
        fg[p] = red ? 2 : black ? 0 : 1;
        a[i] = black && !red ? 0 : 255;
        a[i + 1] = a[i + 2] = red || black ? 0 : 255;
        a[i + 3] = 255;
      }
    protectStrokes16(a, raw, meta, fg, strengthAt);
  } else if (k === 'themeAB') {
    // quantize toward known panel colors, including white on red.
    const a = img.data;
    for (let i = 0; i < a.length; i += 4) {
      const r = a[i],
        g = a[i + 1],
        b = a[i + 2];
      const palette = [
        [0, 0, 0],
        [255, 255, 255],
        [255, 0, 0],
      ];
      let p = palette.reduce(
        (best, c) =>
          (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2 <
          (r - best[0]) ** 2 + (g - best[1]) ** 2 + (b - best[2]) ** 2
            ? c
            : best,
        palette[0],
      );
      a[i] = p[0];
      a[i + 1] = p[1];
      a[i + 2] = p[2];
      a[i + 3] = 255;
    }
  } else paletteRegion(img, 0, 0, W, H, 'none', true, 130, 55);
  return img;
}
function solar17(d) {
  let [lat, lon] = coords17(),
    N =
      Math.floor(
        (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 864e5,
      ) + 1,
    g = ((2 * Math.PI) / 365) * (N - 1),
    eq =
      229.18 *
      (0.000075 +
        0.001868 * Math.cos(g) -
        0.032077 * Math.sin(g) -
        0.014615 * Math.cos(2 * g) -
        0.040849 * Math.sin(2 * g)),
    dec =
      0.006918 -
      0.399912 * Math.cos(g) +
      0.070257 * Math.sin(g) -
      0.006758 * Math.cos(2 * g) +
      0.000907 * Math.sin(2 * g) -
      0.002697 * Math.cos(3 * g) +
      0.00148 * Math.sin(3 * g),
    p = (lat * Math.PI) / 180,
    h = (Math.cos((90.833 * Math.PI) / 180) - Math.sin(p) * Math.sin(dec)) / (Math.cos(p) * Math.cos(dec)),
    noon = 720 - 4 * lon - eq - d.getTimezoneOffset();
  const fmt = (m) =>
    pad(Math.floor((((Math.round(m) % 1440) + 1440) % 1440) / 60)) +
    ':' +
    pad(((Math.round(m) % 60) + 60) % 60);
  return {
    rise: Math.abs(h) <= 1 ? fmt(noon - (4 * Math.acos(h) * 180) / Math.PI) : '—',
    set: Math.abs(h) <= 1 ? fmt(noon + (4 * Math.acos(h) * 180) / Math.PI) : '—',
    moon: ((((+d - Date.UTC(2000, 0, 6, 18, 14)) / 864e5) % 29.53059) + 29.53059) % 29.53059,
  };
}
function draw17(d) {
  const t = cfg.template;
  if (t === 'flight17') return drawFlight20(d);
  if (t === 'rain17') return drawRain20(d);
  if (t === 'sat17') return drawSat20(d);
  if (t === 'offline17') {
    header('離線時鐘', d);
    text(hm(d), 200, 145, 92, { align: 'center', weight: 700, max: 365 });
    text(wd(d), 200, 194, 25, { align: 'center' });
    let lunar = '';
    try {
      lunar = new Intl.DateTimeFormat('zh-Hant-u-ca-chinese', { month: 'long', day: 'numeric' }).format(d);
    } catch {}
    text(lunar, 16, 226, 19, { max: 180 });
    let world = '';
    try {
      world = new Intl.DateTimeFormat('en-GB', {
        timeZone: opt17.worldZone17,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(d);
    } catch {}
    text(world, 384, 226, 24, { align: 'right', weight: 700 });
    text(opt17.worldZone17, 384, 247, 12, { align: 'right', max: 180 });
    let year =
      (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) /
      (Date.UTC(d.getFullYear() + 1, 0, 1) - Date.UTC(d.getFullYear(), 0, 1));
    foot('年度進度 ' + Math.floor(year * 100) + '% · 本地時間');
    return;
  }
  if (t === 'count17') {
    header('紀念日 / COUNTDOWN', d);
    let event = opt17.eventDate17 && new Date(opt17.eventDate17 + 'T00:00:00Z'),
      delta =
        event && !isNaN(event)
          ? Math.round((+event - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5)
          : null;
    text(opt17.eventName17, 200, 70, 23, { align: 'center', max: 355 });
    text(delta === null ? '—' : Math.abs(delta), 200, 155, 76, {
      align: 'center',
      weight: 700,
      max: 360,
    });
    text(
      delta === null
        ? '請設定日期'
        : delta > 0
          ? '距離事件尚餘日數'
          : delta === 0
            ? '就是今天'
            : '已經過日數',
      200,
      201,
      23,
      { align: 'center' },
    );
    text(opt17.eventDate17 || '—', 200, 239, 22, { align: 'center' });
    foot('本地計算 · 不需網絡');
    return;
  }
  if (t === 'solar17') {
    header('日月天文', d);
    try {
      let s = solar17(d);
      text(cfg.city, 16, 70, 20, { max: 350 });
      text('日出', 16, 115, 20);
      text('日落', 215, 115, 20);
      text(s.rise, 16, 158, 39, { weight: 700 });
      text(s.set, 215, 158, 39, { weight: 700 });
      line(16, 177, 384, 177);
      text('月齡', 16, 212, 20);
      text(s.moon.toFixed(1) + ' 日', 16, 251, 32, { weight: 700 });
      text(
        '照明率 ' + Math.round((1 - Math.cos((s.moon / 29.53059) * 2 * Math.PI)) * 50) + '%',
        384,
        248,
        18,
        { align: 'right', max: 180 },
      );
      foot('近似天文模型 · 手機時區');
    } catch (e) {
      text(e.message, 16, 105, 18);
    }
    return;
  }
  if (t === 'flight17') {
    header('航班雷達', d);
    let f = flight17?.key === flightKey17() ? flight17 : null,
      r = Number(opt17.radius17);
    text(cfg.city + ' · ' + r + ' km', 16, 59, 17, { max: 365 });
    let [a, b] = [Number(cfg.lat) || 0, Number(cfg.lon) || 0],
      cx = 200,
      cy = 151,
      k = 82 / r;
    ctx.save();
    ctx.strokeStyle = ink16(cx, cy);
    ctx.lineWidth = 1;
    for (let i of [0.33, 0.66, 1]) {
      ctx.beginPath();
      ctx.arc(cx, cy, 82 * i, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    let pick = f?.items.find((x) => x.id === opt17.flightPick17) || f?.items[0];
    for (let q of (f?.items || []).slice(0, 80)) {
      let x = cx + deltaLon17(q.lon, b) * 111 * Math.cos((a * Math.PI) / 180) * k,
        y = cy - (q.lat - a) * 111 * k;
      if (Math.hypot(x - cx, y - cy) > 84) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(((q.heading || 0) * Math.PI) / 180);
      ctx.fillStyle = q === pick && redEnabled() ? '#f00' : ink16(x, y);
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(4, 4);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4, 4);
      ctx.fill();
      ctx.restore();
    }
    text('+', cx, cy + 4, 13, { align: 'center', red: true });
    text(f ? (f.items.length ? f.items.length + ' 架' : '無可見航班') : '未取得航班', 16, 251, 19, {
      max: 170,
    });
    text(pick ? pick.name + ' ' + pick.distance.toFixed(1) + 'km' : '—', 384, 251, 17, {
      align: 'right',
      max: 195,
    });
    foot(
      (f ? '資料 ' + stamp17(f.time) + (Date.now() - f.time > 600000 ? ' · 舊' : '') : '無資料') +
        ' · ' +
        (f?.source || 'ADS-B') +
        ' / 無底圖',
    );
    return;
  }
  let isRain = t === 'rain17',
    p = isRain ? (rain17?.key === rainKey17() ? rain17 : null) : sat17?.key === satKey18() ? sat17 : null;
  header(isRain ? '降雨雷達' : '衛星影像', d);
  text(isRain ? cfg.city + ' · Z' + opt17.radarZoom17 : p?.source || cfg.city, 16, 59, 16, { max: 370 });
  if (p?.im) {
    const c = document.createElement('canvas');
    c.width = 376;
    c.height = 184;
    let g = c.getContext('2d');
    g.fillStyle = 'white';
    g.fillRect(0, 0, 376, 184);
    g.drawImage(p.im, 0, 0, 376, 184);
    let im = g.getImageData(0, 0, 376, 184);
    paletteRegion(im, 0, 0, 376, 184, profile().dither, redEnabled(), profile().black, profile().red);
    g.putImageData(im, 0, 0);
    ctx.drawImage(c, 12, 68);
    if (isRain && !p.noCenter) {
      ctx.fillStyle = '#000';
      ctx.fillRect(198, 154, 5, 12);
      ctx.fillRect(194, 158, 13, 4);
    }
  } else text('尚無有效影像', 200, 156, 23, { align: 'center' });
  foot(
    p
      ? (p.source || (isRain ? 'RainViewer' : '自訂')) +
          ' ' +
          stamp17(p.time) +
          (Date.now() - p.time > 1800000 ? ' · 舊' : '')
      : '離線／無資料',
  );
}
function seg18(value, x, y, w, h, color) {
  const map = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  const t = Math.max(5, Math.min(12, +opt18.digit18 || 8)),
    s = t / 2,
    g = 1.5,
    mid = h / 2;
  const poly = (pts) => {
    ctx.beginPath();
    pts.forEach(([a, b], i) => (i ? ctx.lineTo(x + a, y + b) : ctx.moveTo(x + a, y + b)));
    ctx.closePath();
    ctx.fill();
  };
  const hor = (v) =>
    poly([
      [s + g, v + s],
      [t + g, v],
      [w - t - g, v],
      [w - s - g, v + s],
      [w - t - g, v + t],
      [t + g, v + t],
    ]);
  const vert = (a, b, c) =>
    poly([
      [a + s, b],
      [a + t, b + s],
      [a + t, c - s],
      [a + s, c],
      [a, c - s],
      [a, b + s],
    ]);
  ctx.fillStyle = color || ink16(x + w / 2, y + h / 2);
  const p = map[Number(value)] || '';
  if (p.includes('a')) hor(0);
  if (p.includes('g')) hor(mid - s);
  if (p.includes('d')) hor(h - t);
  if (p.includes('f')) vert(0, t * 0.65 + g, mid - g);
  if (p.includes('b')) vert(w - t, t * 0.65 + g, mid - g);
  if (p.includes('e')) vert(0, mid + g, h - t * 0.65 - g);
  if (p.includes('c')) vert(w - t, mid + g, h - t * 0.65 - g);
}
function drawWeeklyCalendar(date) {
  const monday = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - ((date.getDay() + 6) % 7),
    12,
  );
  header(tr('本週日程', 'THIS WEEK'), date);
  for (let i = 0; i < 7; i++) {
    const day = new Date(monday);
    day.setDate(monday.getDate() + i);
    const top = 45 + i * 33,
      today = dateStr(day) === dateStr(date);
    const items = StudioCore.summarizePersonal(personalRecords, dateStr(day)).agenda;
    const content = today ? items[0] || lines(value('agenda'))[0] : items[0];
    const holiday = holidayOn(day);
    line(16, top, 384, top);
    text(day.getMonth() + 1 + '/' + pad(day.getDate()), 16, top + 23, 19, {
      weight: 700,
      red: today,
      max: 73,
    });
    if (holiday) holidayMark(73, top + 20);
    text(wd(day), 95, top + 23, 17, { max: 100 });
    text(holiday || content || '—', 206, top + (holiday && content ? 16 : 23), holiday && content ? 15 : 17, {
      max: 174, red: !!holiday,
    });
    if (holiday && content) text(content, 206, top + 30, 14, { max: 174 });
  }
  foot(cfg.macaoHolidays && (StudioCore.hasMacaoHolidays(date.getFullYear()) ||
    StudioCore.hasMacaoHolidays(monday.getFullYear()))
    ? tr('本機日程 · 澳門公眾假期', 'LOCAL AGENDA · MACAO HOLIDAYS')
    : tr('本機日程', 'LOCAL AGENDA'));
}
function drawInfo18(d) {
  let w = weather(),
    large = cfg.template === 'digital18' || (!cfg.infoWeather && !cfg.infoWeek);
  text(dateStr(d).replace(/-/g, '.'), 16, 27, 23, { weight: 700, max: 224 });
  if (cfg.infoLocation) text(StudioCore.shortLocation(w.city), 384, 27, 18, { align: 'right', max: 160 });
  let lunar = '';
  try {
    if (cfg.infoLunar)
      lunar = new Intl.DateTimeFormat('zh-Hant-u-ca-chinese', { month: 'long', day: 'numeric' }).format(d);
  } catch {}
  text(wd(d) + (lunar ? ' · ' + lunar : ''), 16, 50, 19, { max: 368 });
  line(16, 58, 384, 58);
  let xs = large ? [24, 104, 211, 291] : [21, 75, 147, 201],
    dw = large ? 69 : 46,
    hh = large ? 132 : 91,
    yy = large ? 77 : 70;
  hm(d)
    .replace(':', '')
    .split('')
    .forEach((v, i) => seg18(v, xs[i], yy, dw, hh));
  ctx.fillStyle = ink16(large ? 192 : 133, yy + hh / 2);
  const cx = large ? 188 : 131;
  ctx.fillRect(cx, yy + hh * 0.29, 8, 8);
  ctx.fillRect(cx, yy + hh * 0.64, 8, 8);
  if (!large) {
    if (cfg.infoWeather)
      text(num(w.temp, '°', 1), 384, 113, 39, {
        align: 'right',
        weight: 700,
        red: true,
        whiteOnDark: true,
        max: 126,
      });
    if (cfg.infoWeather) text(w.desc, 384, 145, 18, { align: 'right', max: 126 });
    line(16, 176, 384, 176);
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay(), 12);
    for (let i = 0; cfg.infoWeek && i < 7; i++) {
      let a = new Date(start);
      a.setDate(a.getDate() + i);
      let x = 42 + 52 * i;
      text('日一二三四五六'[i], x, 196, 19, { align: 'center', weight: 700 });
      if (dateStr(a) === dateStr(d)) {
        ctx.fillStyle = redEnabled() ? '#f00' : ink16(x, 215);
        ctx.fillRect(x - 17, 202, 34, 3);
      }
      text(a.getDate(), x, 229, 22, {
        align: 'center',
        weight: 700,
        red: dateStr(a) === dateStr(d),
        whiteOnDark: true,
      });
      if (holidayOn(a)) holidayMark(x, 232);
    }
    line(16, 239, 384, 239);
    if (cfg.infoWeather) text('濕度 ' + num(w.humidity, '%'), 16, 263, 19, { max: 180 });
    if (cfg.infoWeather) text('降雨 ' + num(w.rain, '%'), 384, 263, 19, { align: 'right', max: 180 });
  } else {
    line(16, 224, 384, 224);
    if (cfg.infoWeather || cfg.infoLocation)
      text(
        (cfg.infoLocation ? StudioCore.shortLocation(w.city) : '') + (cfg.infoWeather ? ' ' + w.desc : ''),
        16,
        250,
        20,
        {
          max: 210,
        },
      );
    if (cfg.infoWeather)
      text(num(w.temp, '°', 1), 384, 257, 33, { align: 'right', weight: 700, red: true, max: 145 });
  }
  foot(
    cfg.infoWeather && wxStamp17
      ? '天氣 ' +
          stamp17(wxObserved17 || wxStamp17) +
          (Date.now() - (wxObserved17 || wxStamp17) > 3600000
            ? ' · 過期模型'
            : sourceError
              ? ' · 模型快取'
              : ' · 模型')
      : cfg.infoWeather
        ? '本地時間 · 天氣未取得'
        : '本地時間',
  );
}
