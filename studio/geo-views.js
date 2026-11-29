function cv20(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
function bounds20(a, b, dx, dy) {
  return { w: b - dx, e: b + dx, s: a - dy, n: a + dy };
}
function projection20(bounds, w, h) {
  return (lat, lon) => [
    ((lon - bounds.w) / (bounds.e - bounds.w)) * w,
    ((bounds.n - lat) / (bounds.n - bounds.s)) * h,
  ];
}
function flightView20() {
  let [a, b] = coords17(),
    r = +opt17.radius17 || 100;
  let z = Math.max(
    2,
    Math.min(10, Math.floor(Math.log2((40075 * Math.cos((a * Math.PI) / 180) * 216) / (512 * r)))),
  );
  let [x, y] = merc17(a, b, z),
    s = 256 * 2 ** z,
    inv = (p) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * p) / s))) * 180) / Math.PI;
  let x0 = x - 108,
    y0 = y - 108;
  return {
    z,
    x0,
    y0,
    w: 216,
    h: 216,
    project: (lat, lon) => {
      let [xx, yy] = merc17(lat, lon, z);
      return [((xx - x + s * 1.5) % s) - s / 2 + 108, yy - y + 108];
    },
    bounds: { w: (x0 / s) * 360 - 180, e: ((x0 + 216) / s) * 360 - 180, n: inv(y0), s: inv(y0 + 216) },
  };
}
function vec20(g, project, w, h) {
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  g.strokeStyle = '#000';
  g.lineWidth = 1.6;
  for (let path of NE20) {
    g.beginPath();
    let prev = null;
    for (let [lon, lat] of path) {
      let p = project(lat, lon);
      if (!prev || Math.abs(p[0] - prev[0]) > w * 2) g.moveTo(...p);
      else g.lineTo(...p);
      prev = p;
    }
    g.strokeStyle = '#fff';
    g.lineWidth = 3.5;
    g.stroke();
    g.strokeStyle = '#000';
    g.lineWidth = 1.6;
    g.stroke();
  }
  g.restore();
}
function grid20(g, b, p, w, h) {
  if (!geo20.grid) return;
  const span = b.e - b.w,
    step = span > 15 ? 5 : span > 7 ? 2 : span > 3 ? 1 : 0.5;
  g.save();
  g.strokeStyle = '#000';
  g.lineWidth = 1.5;
  g.setLineDash([4, 5]);
  for (let lon = Math.ceil(b.w / step) * step; lon < b.e; lon += step) {
    let x = p(b.n, lon)[0];
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, h);
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.stroke();
    g.strokeStyle = '#000';
    g.lineWidth = 1.5;
    g.stroke();
  }
  for (let lat = Math.ceil(b.s / step) * step; lat < b.n; lat += step) {
    let y = p(lat, b.w)[1];
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(w, y);
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.stroke();
    g.strokeStyle = '#000';
    g.lineWidth = 1.5;
    g.stroke();
  }
  g.setLineDash([]);
  g.restore();
}
async function getMap20() {
  if (!geo20.map) return;
  const v = flightView20(),
    key = flightKey17();
  if (map20?.key === key || mapPending20 === key) return;
  mapPending20 = key;
  try {
    let c = cv20(216, 216),
      g = c.getContext('2d'),
      n = 2 ** v.z,
      jobs = [];
    for (let tx = Math.floor(v.x0 / 256); tx <= Math.floor((v.x0 + 215) / 256); tx++)
      for (let ty = Math.floor(v.y0 / 256); ty <= Math.floor((v.y0 + 215) / 256); ty++) {
        if (ty < 0 || ty >= n) continue;
        jobs.push(
          loadImage17(`https://tile.openstreetmap.org/${v.z}/${((tx % n) + n) % n}/${ty}.png`).then((im) =>
            g.drawImage(im, tx * 256 - v.x0, ty * 256 - v.y0),
          ),
        );
      }
    await Promise.all(jobs);
    g.putImageData(StudioRender.classifyMap(g.getImageData(0, 0, 216, 216), 165), 0, 0);
    if (key === flightKey17()) {
      map20 = { key, c };
      requestPreview('flight17');
      healthSet18('底圖', 'OSM 已載入');
    }
  } catch (e) {
    healthSet18('底圖', 'OSM 不可用；Natural Earth 概略輪廓 ' + e.message);
  } finally {
    if (mapPending20 === key) mapPending20 = null;
  }
}
const routeCache = new Map();
async function routes20(items) {
  await Promise.all(
    filteredFlights(items)
      .slice(0, 4)
      .map(async (q) => {
        if (
          !/^[A-Z0-9]{2,8}$/.test(q.name) ||
          (/^[A-F0-9]{6}$/.test(q.name) && q.name === q.id.toUpperCase())
        )
          return;
        try {
          let record = routeCache.get(q.name);
          if (!record || record.expires < Date.now()) {
            const value = await getJson('https://api.adsbdb.com/v0/callsign/' + q.name);
            record = { route: value.response?.flightroute, expires: Date.now() + 1800000 };
            routeCache.set(q.name, record);
            if (routeCache.size > 64) routeCache.delete(routeCache.keys().next().value);
          }
          const r = record.route;
          q.from = r?.origin?.iata_code || r?.origin?.icao_code;
          q.to = r?.destination?.iata_code || r?.destination?.icao_code;
        } catch {}
      }),
  );
}
function mapPanel20(g, c, x, y, w, h) {
  const layer = c.getContext('2d'),
    image = layer.getImageData(0, 0, c.width, c.height);
  StudioRender.quantize(
    image,
    {},
    { content: 'ink', redAllowed: redEnabled(), black: profile().black, red: profile().red },
  );
  layer.putImageData(image, 0, 0);
  layer.strokeStyle = '#000';
  layer.lineWidth = 2;
  layer.strokeRect(1, 1, c.width - 2, c.height - 2);
  const scale = profile().scale,
    target = StudioRender.nativeRect(g, { x, y, w, h }, scale);
  StudioRender.placeNative(g, c, target, scale);
  markExactRect(target);
}
function filteredFlights(items) {
  const center = { N: 0, E: 90, S: 180, W: 270 }[opt17.flightHeading17];
  const min = opt17.flightMin17;
  const selected = opt17.flightPick17;
  return items
    .filter(
      (q) =>
        (min === '' || (finite(q.alt) && q.alt >= Number(min))) &&
        (center === undefined ||
          (finite(q.heading) && Math.abs(StudioCore.longitudeDelta(q.heading, center)) <= 45)),
    )
    .sort((a, b) => Number(b.id === selected) - Number(a.id === selected) || a.distance - b.distance);
}
function drawFlight20(d) {
  header('航班雷達', d);
  let f = flight17?.key === flightKey17() ? flight17 : null,
    v = flightView20(),
    c = cv20(216, 216),
    g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 216, 216);
  let osm = geo20.map && map20?.key === flightKey17();
  if (osm) g.drawImage(map20.c, 0, 0);
  else vec20(g, v.project, 216, 216);
  rings21(g, v.project, ...coords17(), 216, 216);
  g.fillStyle = '#f00';
  g.fillRect(104, 107, 9, 2);
  g.fillRect(107, 104, 2, 9);
  let selected = filteredFlights(f?.items || []).slice(0, 4);
  let used = [[108, 108]];
  selected.forEach((q, i) => {
    let [x, y] = v.project(q.lat, q.lon);
    if (x < 0 || y < 0 || x > 216 || y > 216) return;
    let ox = x,
      oy = y;
    for (let j = 0; j < 8 && used.some((p) => Math.hypot(x - p[0], y - p[1]) < 19); j++) {
      x = Math.max(10, Math.min(206, ox + 24 * Math.cos((j * Math.PI) / 4)));
      y = Math.max(10, Math.min(206, oy + 24 * Math.sin((j * Math.PI) / 4)));
    }
    used.push([x, y]);
    if (finite(q.heading)) {
      const radians = (q.heading * Math.PI) / 180;
      g.strokeStyle = '#000';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(ox, oy);
      g.lineTo(ox + 18 * Math.sin(radians), oy - 18 * Math.cos(radians));
      g.stroke();
    }
    if (Math.hypot(x - ox, y - oy) > 3) {
      g.strokeStyle = '#000';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(ox, oy);
      g.lineTo(x, y);
      g.stroke();
    }
    g.fillStyle = i === 0 && redEnabled() ? '#f00' : '#000';
    g.beginPath();
    g.arc(Math.max(9, Math.min(207, x)), Math.max(9, Math.min(207, y)), 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = 'bold 13px sans-serif';
    g.textAlign = 'center';
    g.fillText(i + 1, Math.max(9, Math.min(207, x)), Math.max(9, Math.min(207, y)) + 4);
  });
  scaleMerc21(g, v.z, coords17()[0], 216, 216);
  mapPanel20(ctx, c, 12, 66, 204, 204);
  text(cfg.city + ' · ' + opt17.radius17 + 'km', 16, 49, 13, { max: 366 });
  selected.forEach((q, i) => {
    let y = 74 + i * 48;
    text(`${i + 1} ${q.name}`, 237, y, 17, { bold: true, max: 150 });
    text(`${q.type || '機型 —'} · ${Math.round(q.distance)}km`, 237, y + 17, 13, { max: 150 });
    text(`${q.from || '—'} > ${q.to || '—'}`, 237, y + 30, 13, { max: 145 });
    text(num(q.alt, ' m') + ' · ' + num(finite(q.speed) ? q.speed * 3.6 : null, ' km/h'), 237, y + 43, 11, {
      max: 147,
    });
  });
  if (!selected.length)
    text(
      f?.items?.length ? '無符合篩選' : f ? '0 架 · 覆蓋未知' : health18['航班'] || '等候資料',
      237,
      103,
      15,
      { max: 150 },
    );
  foot(
    (f
      ? f.source + ' ' + stamp17(f.observed || f.time) + ' ' + (!usable17('flight17') ? '舊 ' : '')
      : '無資料 ') +
      (osm ? '© OpenStreetMap' : 'Natural Earth') +
      ' · 航線參考',
  );
}
function satelliteBounds20() {
  let [a, b] = coords17(),
    s = +opt18.satRange18 || 10;
  return {
    w: Math.max(-180, b - s / 2),
    e: Math.min(180, b + s / 2),
    n: Math.min(85, a + s / 4),
    s: Math.max(-85, a - s / 4),
  };
}
function satRaster20(im, w, h) {
  const c = cv20(w, h),
    g = c.getContext('2d');
  g.drawImage(im, 0, 0, w, h);
  g.putImageData(
    StudioRender.classifySatellite(g.getImageData(0, 0, w, h), { ...geo20, redAllowed: redEnabled() }),
    0,
    0,
  );
  return c;
}
function drawSat20(d) {
  header('衛星影像', d);
  let p = sat17?.key === satKey18() ? sat17 : null;
  text(cfg.city, 16, 54, 16, { max: 365 });
  if (!p?.im) {
    text('尚無有效影像', 200, 155, 23, { align: 'center' });
    foot('離線／無資料');
    return;
  }
  let c = satRaster20(p.im, 376, 184),
    g = c.getContext('2d');
  if (!opt17.satUrl17 && p.source?.includes('Himawari')) {
    let b = satelliteBounds20(),
      project = projection20(b, 376, 184);
    vec20(g, project, 376, 184);
    grid20(g, b, project, 376, 184);
    let [a, l] = coords17(),
      [x, y] = project(a, l);
    g.fillStyle = '#fff';
    g.fillRect(x - 6, y - 6, 13, 13);
    g.fillStyle = '#f00';
    g.fillRect(x - 5, y - 1, 11, 3);
    g.fillRect(x - 1, y - 5, 3, 11);
    scale21(g, 376, 184, distance17(a, b.w, a, b.e) / 376);
  }
  mapPanel20(ctx, c, 12, 66, 376, 184);
  text(
    geo20.mode === 'outline' ? '輪廓模式' : opt17.satUrl17 ? '紅：相對影像色階' : '紅：相對影像強度',
    16,
    267,
    13,
    { max: 365 },
  );
  foot(
    (p.source?.includes('Himawari') ? 'GIBS IR ' : '自訂影像 ') +
      (p.observed
        ? '觀測 ' + stamp17(p.observed)
        : p.requested
          ? '請求 ' + stamp17(p.requested)
          : '時間未知') +
      (!usable17('sat17') ? ' 舊' : '') +
      ' · NE',
  );
}
async function getRainMap20() {
  if (!geo20.map || rain17?.source !== 'RainViewer') return;
  const key = rainKey17();
  if (rainMap20?.key === key || rainMapPending20 === key) return;
  rainMapPending20 = key;
  try {
    let [a, b] = coords17(),
      z = +opt17.radarZoom17,
      n = 2 ** z,
      [x, y] = merc17(a, b, z),
      x0 = Math.floor(x - 188) + 62,
      y0 = Math.floor(y - 92),
      c = cv20(252, 184),
      g = c.getContext('2d'),
      jobs = [];
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + 251) / 256); tx++)
      for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + 183) / 256); ty++) {
        if (ty < 0 || ty >= n) continue;
        jobs.push(
          loadImage17(`https://tile.openstreetmap.org/${z}/${((tx % n) + n) % n}/${ty}.png`).then((im) =>
            g.drawImage(im, tx * 256 - x0, ty * 256 - y0),
          ),
        );
      }
    await Promise.all(jobs);
    g.putImageData(StudioRender.classifyMap(g.getImageData(0, 0, 252, 184), 145), 0, 0);
    if (key === rainKey17()) {
      rainMap20 = { key, c };
      requestPreview('rain17');
      healthSet18('雷達底圖', 'OSM 已載入');
    }
  } catch (e) {
    healthSet18('雷達底圖', 'OSM 不可用，使用 Natural Earth 概略輪廓');
  } finally {
    if (rainMapPending20 === key) rainMapPending20 = null;
  }
}
function scale21(g, w, h, kmPerPixel) {
  const scale = StudioCore.scaleBar(kmPerPixel, Math.min(72, w / 3));
  if (!scale) return;
  g.save();
  g.fillStyle = '#fff';
  g.fillRect(3, h - 25, Math.max(66, scale.pixels + 9), 22);
  g.fillStyle = '#000';
  g.font = 'bold 11px sans-serif';
  g.textAlign = 'left';
  g.fillText(scale.label, 7, h - 14);
  g.fillRect(7, h - 9, Math.round(scale.pixels), 2);
  g.fillRect(7, h - 12, 2, 7);
  g.fillRect(7 + Math.round(scale.pixels), h - 12, 2, 7);
  g.restore();
}
function scaleMerc21(g, z, lat, w, h) {
  scale21(g, w, h, StudioCore.kmPerMercatorPixel(lat, z));
}
function rings21(g, project, lat, lon, w, h) {
  if (!geo20.grid) return;
  g.save();
  g.font = 'bold 10px sans-serif';
  g.textAlign = 'left';
  for (const km of [25, 50, 100, 200, 300, 500]) {
    const points = Array.from({ length: 73 }, (_, i) =>
      project(...StudioCore.destination(lat, lon, km, i * 5)),
    );
    if (!points.every(([x, y]) => x > 1 && x < w - 1 && y > 1 && y < h - 1)) continue;
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.stroke();
    g.strokeStyle = '#000';
    g.lineWidth = 1;
    g.stroke();
    const [x, y] = points[0];
    g.fillStyle = '#fff';
    g.fillRect(x + 2, y - 10, 27, 12);
    g.fillStyle = '#000';
    g.fillText(String(km), x + 4, y);
  }
  g.fillStyle = '#fff';
  g.fillRect(w - 22, 3, 18, 19);
  g.fillStyle = '#000';
  g.fillText('N', w - 16, 16);
  g.restore();
}

const distance17 = StudioCore.distance,
  deltaLon17 = StudioCore.longitudeDelta,
  merc17 = StudioCore.mercator;
function drawRain20(date) {
  header('降雨雷達', date);
  const selected =
    !renderContext?.detached && historicalFrame?.key === rainKey17() ? historicalFrame : rain17;
  const product = selected?.key === rainKey17() ? selected : null;
  text(cfg.city, 16, 53, 17, { max: 368 });
  if (!product?.im) {
    text('暫無有效雷達影格', 200, 153, 23, { align: 'center' });
    foot(health18['雷達'] || '等候資料');
    return;
  }
  const w = 252,
    h = 184,
    c = cv20(w, h),
    g = c.getContext('2d', { willReadFrequently: true });
  const [lat, lon] = coords17(),
    rv = product.source === 'RainViewer',
    zoom = +opt17.radarZoom17;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  let projection = null,
    kmPerPixel = null,
    x = 0,
    y = 0,
    iw = w,
    ih = h;
  if (rv) {
    const [px, py] = merc17(lat, lon, zoom);
    projection = (a, b) => StudioCore.offsetMercator(a, b, zoom, px, py, w, h);
    kmPerPixel = StudioCore.kmPerMercatorPixel(lat, zoom);
    if (geo20.map && rainMap20?.key === rainKey17()) g.drawImage(rainMap20.c, 0, 0);
  } else if (product.bounds) {
    const bounds = product.bounds;
    const ratio = ((bounds.e - bounds.w) * Math.cos((lat * Math.PI) / 180)) / (bounds.n - bounds.s);
    iw = Math.min(w, h * ratio);
    ih = iw / ratio;
    x = (w - iw) / 2;
    y = (h - ih) / 2;
    const project = projection20(bounds, iw, ih);
    projection = (a, b) => {
      const [u, v] = project(a, b);
      return [x + u, y + v];
    };
    kmPerPixel = distance17(lat, bounds.w, lat, bounds.e) / iw;
  }
  let raster = product.radar;
  if (!raster) {
    const raw = cv20(product.im.width, product.im.height),
      context = raw.getContext('2d');
    context.drawImage(product.im, 0, 0);
    raster = product.radar = StudioCore.radarClasses(
      context.getImageData(0, 0, raw.width, raw.height),
      rv ? 'rainviewer' : 'hko',
    );
  }
  const frame = g.getImageData(0, 0, w, h),
    data = frame.data;
  for (let py = 0; py < h; py++)
    for (let px = 0; px < w; px++) {
      if (px < x || py < y || px >= x + iw || py >= y + ih) continue;
      const sx = rv ? Math.floor(px + (raster.width - w) / 2) : Math.floor(((px - x) * raster.width) / iw);
      const sy = rv ? py : Math.floor(((py - y) * raster.height) / ih);
      const level = raster.classes[sy * raster.width + sx];
      const ink = StudioCore.radarInk(level, px, py, redEnabled());
      if (ink === null) continue;
      const k = 4 * (py * w + px);
      data[k] = ink === 1 ? 0 : 255;
      data[k + 1] = data[k + 2] = ink === 0 ? 255 : 0;
      data[k + 3] = 255;
    }
  g.putImageData(frame, 0, 0);
  if (projection) {
    vec20(g, projection, w, h);
    rings21(g, projection, lat, lon, w, h);
    const [u, v] = projection(lat, lon);
    if (u >= 0 && u < w && v >= 0 && v < h) {
      g.fillStyle = '#fff';
      g.fillRect(u - 6, v - 6, 13, 13);
      g.fillStyle = redEnabled() ? '#f00' : '#000';
      g.fillRect(u - 5, v - 1, 11, 3);
      g.fillRect(u - 1, v - 5, 3, 11);
    }
    scale21(g, w, h, kmPerPixel);
  }
  mapPanel20(ctx, c, 12, 66, w, h);
  text('相對回波', 276, 85, 17, { bold: true, max: 108 });
  for (let i = 1; i < 7; i++) {
    const ox = 276,
      oy = 94 + (i - 1) * 18;
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 20; x++) {
        const ink = StudioCore.radarInk(i, x, y, redEnabled());
        ctx.fillStyle = ink === 2 ? '#f00' : ink === 1 ? '#000' : '#fff';
        ctx.fillRect(ox + x, oy + y, 1, 1);
      }
    text(['', '微弱', '弱', '中', '較強', '強', '極強'][i], 305, oy + 11, 14, { max: 74 });
  }
  text(product.coverage || '覆蓋未知', 276, 221, 13, { max: 108 });
  if (Date.now() - product.fetched > 1500000) text('過期快取', 276, 243, 13, { red: true });
  foot(
    product.source +
      ' · ' +
      stamp17(product.observed || product.time) +
      ' · ' +
      (rv ? '瓦片色階' : 'NE／原圖色階'),
  );
}
