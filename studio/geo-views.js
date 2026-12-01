function cv20(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
function projection20(bounds, w, h) {
  return (lat, lon) => [
    ((lon - bounds.w) / (bounds.e - bounds.w)) * w,
    ((bounds.n - lat) / (bounds.n - bounds.s)) * h,
  ];
}
function flightView20([lat, lon], range) {
  const w = 216,
    h = 206;
  const regionalContext = range >= 90 && range <= 150 && lat >= 21.9 && lat <= 23 && lon >= 113 && lon <= 115;
  const viewRadius = Math.max(range * 1.08, regionalContext ? 155 : 0);
  const z = Math.max(
    1,
    Math.min(13, Math.log2((40075.0167 * Math.cos((lat * Math.PI) / 180) * (h / 2)) / (256 * viewRadius))),
  );
  const [x, y] = merc17(lat, lon, z);
  const world = 256 * 2 ** z;
  const inverse = (position) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * position) / world))) * 180) / Math.PI;
  return {
    z,
    w,
    h,
    project: (a, b) => StudioCore.offsetMercator(a, b, z, x, y, w, h),
    bounds: {
      w: ((x - w / 2) / world) * 360 - 180,
      e: ((x + w / 2) / world) * 360 - 180,
      n: inverse(y - h / 2),
      s: inverse(y + h / 2),
    },
  };
}
function vec20(g, project, w, h, bounds) {
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  g.strokeStyle = '#000';
  g.lineWidth = 1.6;
  const paths =
    bounds && bounds.w >= 108 && bounds.e <= 120 && bounds.s >= 18 && bounds.n <= 27 ? PRD_COASTLINE : NE20;
  for (const path of paths) {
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
const routeCache = new Map();
async function routes20(items) {
  await Promise.all(
    items.map(async (q) => {
      if (!/^[A-Z0-9]{2,8}$/.test(q.name) || (/^[A-F0-9]{6}$/.test(q.name) && q.name === q.id.toUpperCase()))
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
let flightPreviewIndex = 0;
const flightCursors20 = new Map();

function flightBatch20(spec = null) {
  const record = productFor('flight');
  const key = spec
    ? JSON.stringify([
        spec.entryId,
        flightKey17(),
        opt17.flightPick17,
        opt17.flightMin17,
        opt17.flightHeading17,
      ])
    : null;
  const index = key ? flightCursors20.get(key) || 0 : flightPreviewIndex;
  return { ...StudioCore.flightPage(filteredFlights(record?.items || []), index), record, key };
}

function flightPageLabel20(batch) {
  return batch.total ? `${batch.start + 1}–${batch.start + batch.flights.length} / ${batch.total}` : '0 架';
}

async function loadVisibleFlightRoutes20(batch = flightBatch20()) {
  if (!batch.record || !batch.flights.length) return;
  await routes20(batch.flights);
  if (flight17 !== batch.record || flight17.key !== flightKey17()) return;
  cachePut17('flight', batch.record);
  requestPreview('flight17');
}

function advanceFlightBatch20(batch, spec) {
  if (!batch?.key || batch.pages <= 1) return;
  flightCursors20.delete(batch.key);
  flightCursors20.set(batch.key, (batch.index + 1) % batch.pages);
  if (flightCursors20.size > 64) flightCursors20.delete(flightCursors20.keys().next().value);
  void loadVisibleFlightRoutes20(flightBatch20(spec));
}

function moveFlightPreview20(delta) {
  const batch = flightBatch20();
  flightPreviewIndex = (batch.index + delta + batch.pages) % batch.pages;
  void loadVisibleFlightRoutes20();
  requestPreview('flight17');
  updateUI();
}

const regionalCities20 = [
  ['澳門', 22.1987, 113.5439],
  ['香港', 22.3193, 114.1694],
  ['深圳', 22.5431, 114.0579],
  ['廣州', 23.1291, 113.2644],
];
const regionalAirports20 = [
  ['MFM', 22.1496, 113.5921],
  ['HKG', 22.308, 113.9185],
  ['SZX', 22.6393, 113.8107],
  ['CAN', 23.3924, 113.2988],
];
const mapCjkFont20 = '700 15px "Studio Ink TC","PingFang TC","Noto Sans CJK TC",sans-serif';
const mapCodeFont20 = '700 12px "Studio Sans",sans-serif';

function insideMap20([x, y], w, h, margin = 0) {
  return x >= margin && x < w - margin && y >= margin && y < h - margin;
}

function plotCenter20(g, x, y) {
  g.fillStyle = '#fff';
  g.fillRect(Math.round(x) - 6, Math.round(y) - 6, 13, 13);
  g.fillStyle = redEnabled() ? '#f00' : '#000';
  g.fillRect(Math.round(x) - 5, Math.round(y) - 1, 11, 3);
  g.fillRect(Math.round(x) - 1, Math.round(y) - 5, 3, 11);
}

function mapOccupancy20(w, h, center) {
  return [
    [2, h - 27, 84, h - 1],
    [w - 23, 2, w - 2, 24],
    ...(insideMap20(center, w, h) ? [[center[0] - 7, center[1] - 7, center[0] + 7, center[1] + 7]] : []),
  ];
}

function mapLeader20(g, [x, y], [l, t, r, b], color = '#000') {
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(Math.max(l, Math.min(r, x)), Math.max(t, Math.min(b, y)));
  g.stroke();
}

function mapPlaces20(g, project, w, h, occupied, airports) {
  if (!geo20.map) return;
  const plot = ([name, lat, lon], airport) => {
    const point = project(lat, lon);
    if (!insideMap20(point, w, h, 7)) return;
    const [x, y] = point;
    g.font = airport ? mapCodeFont20 : mapCjkFont20;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    const box = StudioCore.placeMapLabel(
      point,
      [Math.ceil(g.measureText(name).width) + 5, airport ? 16 : 20],
      { w, h },
      occupied,
    );
    if (!box) return;

    occupied.push(box);
    const [l, t, r, b] = box;
    mapLeader20(g, point, box);
    g.fillStyle = '#fff';
    g.fillRect(l, t, r - l, b - t);
    g.fillStyle = '#000';
    if (airport) {
      g.beginPath();
      g.moveTo(x, y - 3);
      g.lineTo(x + 3, y);
      g.lineTo(x, y + 3);
      g.lineTo(x - 3, y);
      g.fill();
    } else g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 3, 3);
    g.fillText(name, l + 2, b - (airport ? 4 : 5));
  };
  regionalCities20.forEach((city) => plot(city, false));
  if (airports) regionalAirports20.forEach((airport) => plot(airport, true));
}

function placeAircraft20(g, batch, project, w, h, occupied) {
  const labels = [];
  g.save();
  g.font = '700 14px "Studio Sans",sans-serif';
  batch.flights.forEach((flight, index) => {
    const point = project(flight.lat, flight.lon);
    if (!insideMap20(point, w, h)) return;
    const rank = String(batch.start + index + 1);
    const wide = Math.max(21, Math.ceil(g.measureText(rank).width) + 8);
    const box = StudioCore.placeMapLabel(point, [wide, 20], { w, h }, occupied, true);
    if (!box) return;
    occupied.push(box);
    labels.push({ point, box, rank, heading: flight.heading });
  });
  for (const { point, box, heading } of labels) {
    const [x, y] = point;
    if (finite(heading)) {
      const r = (heading * Math.PI) / 180;
      const vx = Math.sin(r),
        vy = -Math.cos(r);
      g.strokeStyle = '#000';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 10 * vx, y + 10 * vy);
      g.stroke();
    }
    mapLeader20(g, point, box);
    g.fillStyle = '#000';
    g.fillRect(Math.round(x) - 2, Math.round(y) - 2, 4, 4);
  }
  for (const {
    box: [l, t, r, b],
    rank,
  } of labels) {
    g.fillStyle = '#fff';
    g.fillRect(l, t, r - l, b - t);
    g.strokeStyle = rank === '1' && redEnabled() ? '#f00' : '#000';
    g.lineWidth = 2;
    g.strokeRect(l + 1, t + 1, r - l - 2, b - t - 2);
    g.fillStyle = '#000';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText(rank, (l + r) / 2, b - 5);
  }
  g.restore();
}

function drawFlight20(d) {
  header('航班雷達', d);
  const batch = renderContext.flightBatch || flightBatch20();
  const f = batch.record;
  const location = coords17();
  const range = Number(opt17.radius17) || 100;
  const v = flightView20(location, range);
  const c = cv20(v.w, v.h);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, v.w, v.h);
  vec20(g, v.project, v.w, v.h, v.bounds);
  const center = v.project(...location);
  rings21(g, v.project, ...location, v.w, v.h, [range / 2, range]);
  scaleMerc21(g, v.z, location[0], v.w, v.h);
  const occupied = mapOccupancy20(v.w, v.h, center);
  placeAircraft20(g, batch, v.project, v.w, v.h, occupied);
  mapPlaces20(g, v.project, v.w, v.h, occupied, true);
  plotCenter20(g, ...center);
  mapPanel20(ctx, c, 12, 62, v.w, v.h);

  text(StudioCore.shortLocation(cfg.city) + ' · ' + range + ' km', 16, 53, 17, { max: 221 });
  if (batch.total) text(flightPageLabel20(batch), 384, 53, 16, { align: 'right', max: 142 });

  for (const [i, row] of StudioCore.flightRows(batch.flights.length).entries()) {
    const q = batch.flights[i];
    const [nameY, routeY, dataY] = row.baselines;
    ctx.save();
    ctx.beginPath();
    ctx.rect(row.x, row.y, row.w, row.h);
    ctx.clip();
    text(`${batch.start + i + 1}  ${q.name}`, row.x, nameY, 17, { weight: 700, max: row.w });
    text(`${q.from || '—'} → ${q.to || '—'}`, row.x, routeY, 15, { max: row.w - 48 });
    text(num(q.distance, ' km'), row.x + row.w, routeY, 14, { align: 'right', max: 45 });
    const altitude = finite(q.alt) ? ' · ' + num(q.alt, ' m') : '';
    const speed = finite(q.speed) ? ' · ' + num(q.speed * 3.6, ' km/h') : '';
    const detail = q.type || '—';
    text(detail + (altitude || speed), row.x, dataY, 14, { max: row.w });
    ctx.restore();
  }
  if (!batch.flights.length)
    text(f?.items?.length ? '無符合篩選' : f ? '視野內 0 架' : '等候航班資料', 238, 100, 16, { max: 145 });
  foot(
    f
      ? f.source + ' · ' + stamp17(f.observed || f.time) + (usable17('flight17') ? '' : ' · 舊資料')
      : '航班動態待同步',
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
  text(StudioCore.shortLocation(cfg.city), 16, 54, 17, { max: 365 });
  if (!p?.im) {
    text('尚無有效影像', 200, 155, 23, { align: 'center' });
    foot(health18['衛星'] || '等候衛星雲圖');
    return;
  }
  let c = satRaster20(p.im, 376, 184),
    g = c.getContext('2d');
  if (!opt17.satUrl17 && p.source?.includes('Himawari')) {
    let b = p.bounds || satelliteBounds20(),
      project = projection20(b, 376, 184);
    vec20(g, project, 376, 184, b);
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
    (p.source?.includes('Himawari') ? 'GIBS IR · ' : '自訂影像 · ') +
      (p.observed ? stamp17(p.observed) : p.requested ? stamp17(p.requested) : '影格時間未標示') +
      (!usable17('sat17') || (p.requested && Date.now() - p.requested > 100 * 60000) ? ' · 較早影格' : ''),
  );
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
function rings21(g, project, lat, lon, w, h, distances) {
  g.save();
  if (geo20.grid) {
    for (const km of distances) {
      const points = Array.from({ length: 73 }, (_, i) =>
        project(...StudioCore.destination(lat, lon, km, i * 5)),
      );
      if (!points.every((point) => insideMap20(point, w, h, 2))) continue;
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.setLineDash([4, 5]);
      g.strokeStyle = '#fff';
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = '#000';
      g.lineWidth = 1.5;
      g.stroke();
    }
  }
  g.fillStyle = '#fff';
  g.fillRect(w - 22, 3, 18, 19);
  g.fillStyle = '#000';
  g.font = mapCodeFont20;
  g.textAlign = 'center';
  g.fillText('N', w - 13, 16);
  g.restore();
}

const distance17 = StudioCore.distance;
const merc17 = StudioCore.mercator;
function drawRain20(date) {
  header('降雨雷達', date);
  const selected =
    !renderContext?.detached && historicalFrame?.key === rainKey17() ? historicalFrame : rain17;
  const product = selected?.key === rainKey17() ? selected : null;
  const location = coords17();
  const place = StudioCore.shortLocation(cfg.city);
  const isHko = product?.provider === 'hko' || product?.source?.startsWith('HKO ');
  text(isHko ? '香港天文台 ' + (product.range || 256) + ' km' : product?.source || place, 16, 53, 17, {
    max: 235,
  });
  if (!product?.im) {
    text('暫無有效雷達影格', 200, 153, 23, { align: 'center' });
    foot(health18['雷達'] || '等候資料');
    return;
  }
  text(place, 384, 53, 16, { align: 'right', max: 130 });
  const w = 252,
    h = 184;
  const c = cv20(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  const rv = product.source === 'RainViewer';
  let bounds, projection, kmPerPixel;
  if (rv) {
    const zoom = Number(opt17.radarZoom17) || 7;
    const [px, py] = merc17(...location, zoom);
    projection = (a, b) => StudioCore.offsetMercator(a, b, zoom, px, py, w, h);
    kmPerPixel = StudioCore.kmPerMercatorPixel(location[0], zoom);
    const [lat, lon] = location;
    const dx = (kmPerPixel * w) / 2 / (111 * Math.cos((lat * Math.PI) / 180));
    const dy = (kmPerPixel * h) / 2 / 111;
    bounds = { w: lon - dx, e: lon + dx, s: lat - dy, n: lat + dy };
  } else if (product.bounds) {
    bounds = StudioCore.radarViewport(product.bounds, location, w, h);
    projection = projection20(bounds, w, h);
    const latitude = Math.min(bounds.n, Math.max(bounds.s, location[0]));
    kmPerPixel = distance17(latitude, bounds.w, latitude, bounds.e) / w;
  }

  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  if (projection) {
    vec20(g, projection, w, h, bounds);
    const middle = insideMap20(projection(...location), w, h)
      ? location
      : [(bounds.n + bounds.s) / 2, (bounds.w + bounds.e) / 2];
    const radius = kmPerPixel * 56;
    const rings = radius < 50 ? [10, 25] : radius < 100 ? [25, 50] : [50, 100];
    rings21(g, projection, ...middle, w, h, rings);
  }

  let raster = product.radar;
  if (!raster) {
    const raw = cv20(product.im.width, product.im.height);
    const context = raw.getContext('2d');
    context.drawImage(product.im, 0, 0);
    raster = product.radar = StudioCore.radarClasses(
      context.getImageData(0, 0, raw.width, raw.height),
      rv ? 'rainviewer' : 'hko',
      540,
    );
  }
  const frame = g.getImageData(0, 0, w, h);
  const data = frame.data;
  const levels = new Uint8Array(w * h);
  let echoes = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const level = rv
        ? raster.classes[y * raster.width + x + Math.floor((raster.width - w) / 2)]
        : bounds
          ? StudioCore.radarPeak(raster, product.bounds, bounds, x, y, w, h)
          : 0;
      if (level) {
        levels[y * w + x] = level;
        echoes++;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const level = levels[p];
      if (!level) continue;
      let ink = StudioCore.radarInk(level, x, y, redEnabled());
      if (
        ink === 0 &&
        x > 0 &&
        x + 1 < w &&
        !levels[p - 1] &&
        !levels[p + 1] &&
        !levels[p - w] &&
        !levels[p + w]
      )
        ink = 1;
      const k = p * 4;
      data[k] = ink === 1 ? 0 : 255;
      data[k + 1] = data[k + 2] = ink === 0 ? 255 : 0;
      data[k + 3] = 255;
    }
  }
  g.putImageData(frame, 0, 0);
  if (projection) {
    const center = projection(...location);
    const occupied = mapOccupancy20(w, h, center);
    scale21(g, w, h, kmPerPixel);
    mapPlaces20(g, projection, w, h, occupied, false);
    if (insideMap20(center, w, h, 6)) plotCenter20(g, ...center);
  }
  mapPanel20(ctx, c, 12, 66, w, h);
  text('回波強度', 277, 84, 17, { max: 108 });
  for (const [index, [level, label]] of [
    [1, '微弱'],
    [2, '較弱'],
    [4, '較強'],
    [6, '強'],
  ].entries()) {
    const ox = 277,
      oy = 94 + index * 25;
    for (let y = 0; y < 13; y++)
      for (let x = 0; x < 21; x++) {
        const ink = StudioCore.radarInk(level, x, y, redEnabled());
        ctx.fillStyle = ink === 2 ? '#f00' : ink === 1 ? '#000' : '#fff';
        ctx.fillRect(ox + x, oy + y, 1, 1);
      }
    text(label, 306, oy + 13, 16, { max: 74 });
  }
  const observed = product.observed || product.time;
  if (observed) {
    const time = isHko
      ? new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Hong_Kong',
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(observed) + ' HKT'
      : hm(new Date(observed));
    text(time, 277, 214, 16, { max: 107 });
  }
  if (isHko) text('站點未標示', 277, 239, 15, { max: 107 });
  if (!isHko) text(product.coverage || '覆蓋未知', 277, 239, 15, { max: 107 });
  const condition =
    product.coverage === '本地在範圍外' ? '本地在範圍外' : echoes ? '圖內有回波' : '圖內未見回波';
  foot(
    `${condition} · ${observed ? stamp17(observed) : '時間未標示'}${usable17('rain17') ? '' : ' · 舊資料'}`,
  );
}
