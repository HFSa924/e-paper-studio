'use strict';

const sourceNames = {
  weather: '天氣',
  flight: '航班',
  rain: '雷達',
  satellite: '衛星',
  json: 'JSON',
  geo: '地名',
};
const apiLog = [];
const dataManager = new StudioCore.DataSources({
  publish: (source) => {
    appState.update('sources', { [source.id]: source });
    const words = {
      loading: '讀取中',
      refreshing: '更新中',
      ok: '已更新',
      empty: '視野內 0 架 · 覆蓋未確認',
      coverage: '覆蓋不可用',
      denied: '拒絕存取',
      limited: '限流',
      error: '請求失敗',
      idle: '等候更新',
    };
    healthSet18(
      sourceNames[source.id] || source.id,
      (words[source.state] || source.state) + (source.error ? ' · ' + source.error.message : ''),
    );
  },
});

const http = new StudioCore.PublicHttp({
  gateway: () => gateway19,
  allowGateway: (url) =>
    (['api.adsb.lol', 'api.airplanes.live'].includes(url.hostname) &&
      url.pathname.startsWith('/v2/point/')) ||
    (url.hostname === 'opensky-network.org' && url.pathname === '/api/states/all') ||
    (url.hostname === 'api.adsbdb.com' && /^\/v0\/callsign\/[A-Z0-9]{2,8}$/.test(url.pathname)) ||
    (url.hostname === 'api.rainviewer.com' && url.pathname === '/public/weather-maps.json') ||
    (url.hostname === 'tilecache.rainviewer.com' && /^\/v2\/(radar|coverage)\//.test(url.pathname)) ||
    (['www.hko.gov.hk', 'www.weather.gov.hk', 'my.weather.gov.hk'].includes(url.hostname) &&
      url.pathname.startsWith('/wxinfo/radars/')) ||
    (url.hostname === 'gibs.earthdata.nasa.gov' && url.pathname === '/wms/epsg4326/best/wms.cgi'),
  report: (entry) => {
    apiLog.push({ time: Date.now(), ...entry });
    if (apiLog.length > 100) apiLog.shift();
  },
});
const getJson = (url, options = {}) => http.request(url, { ...options, kind: 'json' });
const getText = (url, options = {}) => http.request(url, { ...options, kind: 'text' });

async function loadImage17(src, options = {}) {
  const remote = String(src).startsWith('https:');
  const url = remote ? URL.createObjectURL(await http.request(src, { ...options, kind: 'image' })) : src;
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 12_000_000)
      throw Error('資料源影像超出尺寸上限');
    return image;
  } finally {
    if (remote) URL.revokeObjectURL(url);
  }
}

function providerKey(id) {
  if (id === 'weather') return key17();
  if (id === 'flight') return flightKey17();
  if (id === 'rain') return rainKey17();
  if (id === 'satellite') return satKey18();
  if (id === 'json') return JSON.stringify([cfg.sourceUrl, cfg.mapping]);
  return key17();
}

const ttlBySource = { weather: 15, flight: 3, rain: 6, satellite: 15, json: 15, geo: 60 };
const maxAge = { weather: 60, flight: 15, rain: 25, satellite: 100 };
const pageProviders = {
  info18: ['weather', 'json'],
  daily: ['weather', 'json'],
  calendar: ['json'],
  weather: ['weather', 'json'],
  note: ['json'],
  variable: ['weather', 'json'],
  flight17: ['flight'],
  rain17: ['rain'],
  sat17: ['satellite'],
};

function enabledSource(id) {
  return id === 'weather' ? cfg.weatherEnabled : id === 'json' ? cfg.jsonEnabled : true;
}

function productFor(id) {
  if (id === 'weather' && wx && wxKey === key17())
    return { fetched: wxStamp17, observed: wxObserved17, data: wx };
  if (id === 'flight' && flight17?.key === flightKey17()) return flight17;
  if (id === 'rain' && rain17?.key === rainKey17() && !rain17.historical) return rain17;
  if (id === 'satellite' && sat17?.key === satKey18()) return sat17;
  if (id === 'json' && extStamp17 && extKey === providerKey('json'))
    return { fetched: extStamp17, data: external, raw: templateExternal };
  return null;
}

function usable17(page, time = Date.now()) {
  const required = { flight17: 'flight', rain17: 'rain', sat17: 'satellite', weather: 'weather' }[page];
  if (!required) return true;
  if (!enabledSource(required)) return false;
  const record = productFor(required);
  if (!record) return false;
  const fetched = time - record.fetched;
  const observed = record.observed ?? record.time;
  return fetched <= maxAge[required] * 60000 && (!observed || time - observed <= maxAge[required] * 60000);
}

function validRadarCondition(time) {
  if (!usable17('rain17', time) || rain17.coverage !== '中心有覆蓋' || rain17.source !== 'RainViewer')
    return 'unknown';
  return rain17.echoes === true ? 'echoes' : rain17.echoes === false ? 'none' : 'unknown';
}

async function fetchPage21(page, { force = false, interval } = {}) {
  const names = (pageProviders[page] || []).filter(enabledSource);
  const results = await Promise.all(names.map((id) => fetchProduct(id, { force, interval })));
  return { usable: usable17(page), results };
}

function fetchProduct(id, { force = false, interval } = {}) {
  if (!enabledSource(id)) return Promise.resolve({ state: 'disabled' });
  if (navigator.onLine === false) return Promise.resolve({ state: 'offline', record: productFor(id) });
  const key = providerKey(id),
    record = productFor(id);
  if (record && !dataManager.record(id, key)) dataManager.seed(id, key, record);
  const ttl = (interval || ttlBySource[id]) * 60000;
  return dataManager
    .load(id, key, {
      ttl,
      force,
      load: async ({ signal, isCurrent }) => {
        const settings = { ...editorSettings },
          p = id === 'json' ? null : coords17();
        const result = await loaders[id]({ key, settings, p, signal });
        if (!isCurrent() || key !== providerKey(id) || !enabledSource(id)) return null;
        return { ...result, key };
      },
    })
    .then((result) => {
      if (
        result.record &&
        key === providerKey(id) &&
        enabledSource(id) &&
        productFor(id)?.fetched !== result.record.fetched
      )
        publishProduct(id, result.record, ['ok', 'empty'].includes(result.state));
      return result;
    });
}

function publishProduct(id, record, persist) {
  const { key, fetched, observed } = record;
  if (id === 'weather') {
    wx = record.data;
    wxKey = key;
    wxStamp17 = fetched;
    wxObserved17 = observed ?? null;
    sourceStamp = fetched;
    if (persist) cachePut17('wx', { key, time: fetched, observed, data: wx });
  } else if (id === 'json') {
    external = record.data;
    templateExternal = record.raw;
    extKey = key;
    extStamp17 = fetched;
    sourceStamp = wxStamp17 || fetched;
    if (persist) cachePut17('external', { key, time: fetched, data: external });
  } else if (id === 'flight') {
    flight17 = record;
    fillFlights17();
    if (persist) cachePut17('flight', record);
    if (geo20.map) void getMap20();
    if (persist)
      void routes20(record.items).then(() => {
        if (flight17 === record) {
          cachePut17('flight', record);
          requestPreview('flight17');
        }
      });
  } else if (id === 'rain') {
    rain17 = record;
    frames17 = record.frames || [];
    $('rainFrame17').replaceChildren(
      ...(frames17.length
        ? frames17.map((frame, i) => new Option(stamp17(frame.time), String(i)))
        : [new Option(record.source, '0')]),
    );
    if (frames17.length) $('rainFrame17').value = String(frames17.length - 1);
    $('radarPreview17').src = record.png;
    $('radarPreview17').hidden = false;
    if (persist) cachePut17('rain', { ...record, im: undefined });
    if (record.source === 'RainViewer' && geo20.map) void getRainMap20();
  } else if (id === 'satellite') {
    sat17 = record;
    if (persist) cachePut17('sat', { ...record, im: undefined });
  }
  if (id === 'weather') sourceError = !persist;
  sourceStamp =
    Math.max(
      wxStamp17 || 0,
      extStamp17 || 0,
      flight17?.fetched || 0,
      rain17?.fetched || 0,
      sat17?.fetched || 0,
    ) || null;
  requestPreview(
    id === 'weather' || id === 'json' ? null : { flight: 'flight17', rain: 'rain17', satellite: 'sat17' }[id],
  );
  if (['flight', 'rain', 'satellite'].includes(id))
    liveMsg17(record.source + ' · ' + (observed ? stamp17(observed) : '觀測時間未知'));
}

async function weatherProduct({ p, signal }) {
  const u = new URL('https://api.open-meteo.com/v1/forecast');
  u.search = new URLSearchParams({
    latitude: p[0],
    longitude: p[1],
    current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,surface_pressure',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
    forecast_days: '3',
    timezone: 'auto',
  });
  const data = await getJson(u, { signal });
  if (!finite(data?.current?.temperature_2m) || !Array.isArray(data?.daily?.time))
    throw Error('Open-Meteo 格式不符');
  const offset = Number(data.utc_offset_seconds);
  const observed =
    Number.isFinite(offset) && typeof data.current.time === 'string'
      ? Date.parse(data.current.time + 'Z') - offset * 1000
      : null;
  return {
    data: { current: data.current, daily: data.daily },
    source: 'Open-Meteo 模型',
    observed: Number.isFinite(observed) ? observed : null,
    fetched: Date.now(),
  };
}

async function jsonProduct({ settings, signal }) {
  const raw = await getJson(settings.sourceUrl, { signal, directOnly: true });
  const data = mapJson(raw, settings.mapping, true);
  return { data, raw, source: '自訂 JSON', fetched: Date.now() };
}

function ingestAircraft(raw, [a, b], range) {
  let aircraft;
  if (Array.isArray(raw?.ac)) aircraft = raw.ac;
  else if (Array.isArray(raw?.aircraft)) aircraft = raw.aircraft;
  else if (Array.isArray(raw?.states) || (raw?.states === null && finite(raw.time))) {
    aircraft = (raw.states || []).filter(Array.isArray).map((q) => ({
      hex: q[0],
      flight: q[1],
      lat: q[6],
      lon: q[5],
      ground: q[8],
      altitude: q[7],
      speed: q[9],
      track: q[10],
      updated: q[3],
    }));
  } else throw Error('航班回應格式不符');
  const nowSeconds = Date.now() / 1000;
  return aircraft
    .filter(
      (q) =>
        q &&
        finite(q.lat) &&
        finite(q.lon) &&
        (!finite(q.seen_pos) || +q.seen_pos <= 180) &&
        (!finite(q.updated) || nowSeconds - Number(q.updated) <= 180) &&
        Math.abs(+q.lat) <= 90 &&
        Math.abs(+q.lon) <= 180 &&
        q.ground !== true &&
        q.alt_baro !== 'ground',
    )
    .map((q) => ({
      id: String(q.hex ?? q.icao24 ?? ''),
      name: String(q.flight || q.callsign || q.hex || '—')
        .trim()
        .slice(0, 16),
      type: String(q.t || q.type || '').slice(0, 14),
      lat: +q.lat,
      lon: +q.lon,
      distance: distance17(a, b, +q.lat, +q.lon),
      heading: finite(q.track) ? Number(q.track) : null,
      alt: finite(q.alt_baro) ? Number(q.alt_baro) * 0.3048 : finite(q.altitude) ? Number(q.altitude) : null,
      speed: finite(q.gs) ? Number(q.gs) * 0.514444 : finite(q.speed) ? Number(q.speed) : null,
    }))
    .filter((q) => q.distance <= range)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 300);
}

async function flightProduct({ p, signal }) {
  const [a, b] = p,
    range = Number(opt17.radius17) || 100,
    span = range / 111,
    lon = span / Math.max(0.05, Math.cos((a * Math.PI) / 180));
  const latValue = a.toFixed(3),
    lonValue = b.toFixed(3),
    radius = Math.min(270, Math.ceil(range / 1.852));
  const box = new URLSearchParams({
    lamin: Math.max(-90, a - span).toFixed(3),
    lomin: Math.max(-180, b - lon).toFixed(3),
    lamax: Math.min(90, a + span).toFixed(3),
    lomax: Math.min(180, b + lon).toFixed(3),
  });
  const variants = opt17.flightUrl17
    ? [['自訂 ADS-B', opt17.flightUrl17]]
    : [
        ['ADSB.lol', `https://api.adsb.lol/v2/point/${latValue}/${lonValue}/${radius}`],
        ['Airplanes.live', `https://api.airplanes.live/v2/point/${latValue}/${lonValue}/${radius}`],
        ['OpenSky', 'https://opensky-network.org/api/states/all?' + box],
      ];
  const failures = [];
  for (const [source, url] of variants) {
    try {
      const raw = await getJson(url, { signal });
      const items = ingestAircraft(raw, p, range),
        t = Number(raw.time ?? raw.now);
      const observed = t > 0 ? (t < 1e12 ? t * 1000 : t) : null;
      return {
        source,
        items,
        observed,
        time: observed,
        fetched: Date.now(),
        state: items.length ? 'ok' : 'empty',
        coverage: 'unknown',
        upstream: failures.map(([name, error]) => ({ name, status: error.status || null })),
      };
    } catch (error) {
      if (signal.aborted) throw error;
      failures.push([source, error]);
    }
  }
  const [ignored, relevant] =
    failures.find(([, e]) => e.status === 429) || failures.find(([, e]) => e.status === 403) || failures[0];
  throw new StudioCore.ProviderError(
    failures
      .map(([name, error]) => name + ' ' + StudioCore.normalizeError(error, 'flight').message)
      .join(' · '),
    {
      status: relevant.status ?? null,
      retryAt: relevant.retryAt ?? null,
      code: relevant.code,
    },
  );
}

async function radarMetadata(signal) {
  const raw = await getJson('https://api.rainviewer.com/public/weather-maps.json', { signal });
  if (new URL(raw.host).origin !== 'https://tilecache.rainviewer.com' || !Array.isArray(raw.radar?.past))
    throw Error('RainViewer 影格清單格式錯誤');
  return raw.radar.past
    .filter((frame) => Number.isFinite(frame?.time) && /^\/v2\/radar\/\d+$/.test(frame.path))
    .map((frame) => ({ path: raw.host + frame.path, time: frame.time * 1000 }))
    .slice(-12)
    .sort((a, b) => a.time - b.time);
}

async function rainViewerFrame(frame, p, zoom, signal) {
  const [a, b] = p,
    size = 2 ** zoom,
    [x, y] = merc17(a, b, zoom);
  const canvas = cv20(376, 184),
    g = canvas.getContext('2d', { willReadFrequently: true });
  const x0 = Math.floor(x - canvas.width / 2),
    y0 = Math.floor(y - canvas.height / 2),
    jobs = [];
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + canvas.width - 1) / 256); tx++)
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + canvas.height - 1) / 256); ty++) {
      if (ty < 0 || ty >= size) continue;
      const wrap = ((tx % size) + size) % size;
      jobs.push(
        loadImage17(`${frame.path}/256/${zoom}/${wrap}/${ty}/2/0_0.png`, { signal }).then((image) =>
          g.drawImage(image, tx * 256 - x0, ty * 256 - y0),
        ),
      );
    }
  if (!jobs.length) throw StudioCore.errorWith('COVERAGE', '已超出可用影格範圍');
  await Promise.all(jobs);
  let coverage = '覆蓋未知';
  try {
    const mask = await loadImage17(
      `https://tilecache.rainviewer.com/v2/coverage/0/256/${zoom}/${a.toFixed(4)}/${b.toFixed(4)}/0/0_0.png`,
      { signal },
    );
    const layer = cv20(256, 256),
      m = layer.getContext('2d');
    m.drawImage(mask, 0, 0);
    coverage = m.getImageData(128, 128, 1, 1).data[3] > 128 ? '中心無覆蓋' : '中心有覆蓋';
  } catch (error) {
    if (signal.aborted) throw error;
  }
  if (coverage === '中心無覆蓋') throw StudioCore.errorWith('COVERAGE', '中心無雷達覆蓋');
  const classes = StudioCore.radarClasses(g.getImageData(0, 0, 376, 184), 'rainviewer');
  return {
    source: 'RainViewer',
    im: canvas,
    png: canvas.toDataURL(),
    coverage,
    observed: frame.time,
    time: frame.time,
    echoes: classes.totals.slice(1).some(Boolean),
    radar: classes,
    fetched: Date.now(),
  };
}

async function hkoProduct(p, signal) {
  const url = 'https://www.hko.gov.hk/wxinfo/radars/R4_GIS_rad_256/R4_GIS_server_Radar_256.kml';
  const xml = new DOMParser().parseFromString(await getText(url, { signal }), 'application/xml');
  const frames = Array.from(xml.getElementsByTagNameNS('*', 'GroundOverlay'))
    .map((element) => {
      const read = (tag) => element.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim();
      const href = read('href'),
        time = href?.match(/(\d{12})\d{0,2}_rad/)?.[1];
      return {
        href,
        time,
        n: Number(read('north')),
        s: Number(read('south')),
        w: Number(read('west')),
        e: Number(read('east')),
      };
    })
    .filter(
      (f) =>
        f.time &&
        f.href &&
        f.n > f.s &&
        f.e > f.w &&
        p[0] >= f.s &&
        p[0] <= f.n &&
        p[1] >= f.w &&
        p[1] <= f.e,
    )
    .sort((a, b) => b.time.localeCompare(a.time));
  if (!frames.length) throw StudioCore.errorWith('COVERAGE', 'HKO 未提供覆蓋中心的影格');
  const frame = frames[0],
    src = new URL(frame.href, url),
    t = frame.time;
  if (src.origin !== new URL(url).origin || !src.pathname.startsWith('/wxinfo/radars/'))
    throw Error('HKO 影像路徑不符');
  const im = await loadImage17(src, { signal }),
    canvas = cv20(im.width, im.height),
    g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(im, 0, 0);
  const observed = Date.parse(
    `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(8, 10)}:${t.slice(10, 12)}:00+08:00`,
  );
  return {
    source: 'HKO 256 km',
    im,
    png: canvas.toDataURL(),
    bounds: { n: frame.n, s: frame.s, w: frame.w, e: frame.e },
    radar: StudioCore.radarClasses(g.getImageData(0, 0, im.width, im.height), 'hko'),
    coverage: '中心在影格範圍',
    observed,
    time: observed,
    fetched: Date.now(),
  };
}

async function rainProduct({ p, signal }) {
  const preference = opt18.radarSource18,
    zoom = Number(opt17.radarZoom17) || 7;
  let hkoFailure;
  if (preference === 'hko' || (preference === 'auto' && distance17(...p, 22.3, 114.17) < 235)) {
    try {
      return await hkoProduct(p, signal);
    } catch (error) {
      if (preference === 'hko' || signal.aborted) throw error;
      hkoFailure = error;
    }
  }
  try {
    const frames = await radarMetadata(signal);
    if (!frames.length) throw Error('目前沒有可用雷達影格');
    return { ...(await rainViewerFrame(frames.at(-1), p, zoom, signal)), frames };
  } catch (error) {
    if (hkoFailure) error.message = 'HKO ' + hkoFailure.message + ' · RainViewer ' + error.message;
    throw error;
  }
}

let historicalJob = null,
  historicalFrame = null;
async function selectRadarFrame(index) {
  historicalJob?.abort();
  const source = rain17;
  if (!source || !frames17[index] || index === frames17.length - 1) {
    historicalFrame = null;
    if (source) $('radarPreview17').src = source.png;
    requestPreview('rain17');
    return;
  }
  const controller = new AbortController(),
    key = rainKey17();
  historicalJob = controller;
  try {
    const record = await rainViewerFrame(
      frames17[index],
      coords17(),
      Number(opt17.radarZoom17),
      controller.signal,
    );
    if (historicalJob !== controller || key !== rainKey17() || source !== rain17) return;
    historicalFrame = { ...record, key, historical: true };
    $('radarPreview17').src = record.png;
    requestPreview('rain17');
  } catch (error) {
    if (!controller.signal.aborted) liveMsg17(error.message);
  }
}

async function satelliteProduct({ p, signal }) {
  if (opt17.satUrl17) {
    const im = await loadImage17(opt17.satUrl17, { signal, directOnly: true }),
      c = cv20(376, 184);
    const context = c.getContext('2d'),
      scale = Math.min(376 / im.width, 184 / im.height);
    context.drawImage(
      im,
      (376 - im.width * scale) / 2,
      (184 - im.height * scale) / 2,
      im.width * scale,
      im.height * scale,
    );
    return { source: '自訂影像', im: c, png: c.toDataURL(), observed: null, time: null, fetched: Date.now() };
  }
  const [a, b] = p;
  if (b < 70 || b > 180 || Math.abs(a) > 55)
    throw StudioCore.errorWith('COVERAGE', '此地區請設定可用的自訂衛星來源');
  const bounds = satelliteBounds20(),
    errors = [];
  for (const lag of [40, 60, 90]) {
    const requested = Math.floor((Date.now() - lag * 60000) / 600000) * 600000;
    const url = new URL('https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi');
    url.search = new URLSearchParams({
      SERVICE: 'WMS',
      VERSION: '1.1.1',
      REQUEST: 'GetMap',
      LAYERS: 'Himawari_AHI_Band13_Clean_Infrared',
      STYLES: '',
      SRS: 'EPSG:4326',
      BBOX: [bounds.w, bounds.s, bounds.e, bounds.n].join(','),
      WIDTH: 376,
      HEIGHT: 184,
      FORMAT: 'image/png',
      TRANSPARENT: 'TRUE',
      TIME: new Date(requested).toISOString().replace('.000Z', 'Z'),
    });
    try {
      const im = await loadImage17(url, { signal }),
        c = cv20(376, 184),
        g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(im, 0, 0, 376, 184);
      const data = g.getImageData(0, 0, 376, 184).data;
      let pixels = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 0) pixels++;
      if (pixels < 100) throw Error('影格無有效像素');
      return {
        source: 'NASA GIBS / Himawari IR',
        im: c,
        png: c.toDataURL(),
        observed: null,
        time: requested,
        requested,
        bounds,
        fetched: Date.now(),
      };
    } catch (error) {
      if (signal.aborted || [403, 429].includes(error.status)) throw error;
      errors.push(error.message);
    }
  }
  throw Error('GIBS · ' + errors.join(' / '));
}

const loaders = {
  weather: weatherProduct,
  json: jsonProduct,
  flight: flightProduct,
  rain: rainProduct,
  satellite: satelliteProduct,
};

async function refreshSources() {
  const names = ['weather', 'json'].filter(enabledSource);
  if (!names.length) {
    showSource('本地內容');
    return true;
  }
  fetching = true;
  updateUI();
  try {
    const results = await Promise.all(names.map((id) => fetchProduct(id, { force: true })));
    sourceError = results.some((result) => !['ok', 'cached'].includes(result.state));
    const statusText = results
      .map(
        (result, i) =>
          sourceNames[names[i]] + ' ' + (result.error?.message || (result.record ? '已載入' : '無資料')),
      )
      .join(' · ');
    $('sourceStatus').textContent = statusText;
    showSource(statusText, sourceError ? 'err' : 'good');
    requestPreview();
    return !sourceError;
  } finally {
    fetching = false;
    updateUI();
  }
}

async function syncData17(page = cfg.template, { force = true, gps = false } = {}) {
  if (gps) await locate21();
  const result = await fetchPage21(page, { force });
  if (!result.usable && pageProviders[page]?.length) {
    const detail = result.results
      .map((entry) => entry.error?.message)
      .filter(Boolean)
      .join(' · ');
    liveMsg17(detail || '暫無目前位置的有效資料');
  }
  if (result.results.length) {
    const text = result.results
      .map((entry) => entry.error?.message || (entry.record ? '已載入' : '無資料'))
      .join(' · ');
    $('sourceStatus').textContent = text;
    if (page === cfg.template) showSource(text, result.usable ? '' : 'err');
  }
  requestPreview(page);
  return result.usable;
}
