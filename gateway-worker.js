const VERSION = '0.3.0';
const DEFAULT_ORIGIN = 'https://hfsa924.github.io';
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_DOCUMENT = 2 * 1024 * 1024;
const HKO_HOSTS = new Set(['www.hko.gov.hk', 'www.weather.gov.hk', 'my.weather.gov.hk']);
const UPSTREAMS = {
  adsblol: 'https://api.adsb.lol/v2/point/',
  airplanes: 'https://api.airplanes.live/v2/point/',
  route: 'https://api.adsbdb.com/v0/callsign/',
  opensky: 'https://opensky-network.org/api/states/all',
  rainviewer: 'https://api.rainviewer.com/public/weather-maps.json',
  rain_tile: 'https://tilecache.rainviewer.com/',
  hko: 'https://www.hko.gov.hk/',
  gibs: 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi',
};

const decimal = /^-?\d{1,10}(?:\.\d{1,16})?$/;
const integer = /^\d{1,10}$/;
const number = (value, min, max, syntax = decimal) =>
  syntax.test(value ?? '') && Number(value) >= min && Number(value) <= max;
const only = (params, keys) =>
  [...params.keys()].every((key) => keys.includes(key) && params.getAll(key).length === 1);
const noQuery = (url) => !url.search && !url.hash;
const bounds = (values, lowA, highA, lowB, highB) =>
  values.length === 4 &&
  number(values[0], lowA, highA) &&
  number(values[2], lowA, highA) &&
  number(values[1], lowB, highB) &&
  number(values[3], lowB, highB) &&
  +values[0] < +values[2] &&
  +values[1] < +values[3];

function isGibs(query) {
  const get = (key) => query.get(key);
  const ver = get('VERSION');
  if (
    !only(query, [
      'SERVICE',
      'VERSION',
      'REQUEST',
      'LAYERS',
      'STYLES',
      'SRS',
      'CRS',
      'BBOX',
      'WIDTH',
      'HEIGHT',
      'FORMAT',
      'TRANSPARENT',
      'TIME',
    ])
  )
    return false;
  if (
    get('SERVICE') !== 'WMS' ||
    get('REQUEST') !== 'GetMap' ||
    get('LAYERS') !== 'Himawari_AHI_Band13_Clean_Infrared' ||
    (get('STYLES') ?? '') !== '' ||
    get('FORMAT') !== 'image/png' ||
    ![null, 'TRUE', 'FALSE'].includes(get('TRANSPARENT')) ||
    !number(get('WIDTH'), 1, 512, integer) ||
    !number(get('HEIGHT'), 1, 512, integer)
  )
    return false;
  const time = get('TIME') || '';
  if (!/^20\d{2}-\d\d-\d\d(?:T\d\d:\d\d:\d\dZ)?$/.test(time) || !Number.isFinite(Date.parse(time)))
    return false;
  const values = (get('BBOX') || '').split(',');
  if (ver === '1.1.1' && get('SRS') === 'EPSG:4326' && !query.has('CRS'))
    return (
      bounds(values, -180, 180, -90, 90) && +values[2] - +values[0] <= 70 && +values[3] - +values[1] <= 70
    );
  if (ver === '1.3.0' && get('CRS') === 'EPSG:4326' && !query.has('SRS'))
    return (
      bounds(values, -90, 90, -180, 180) && +values[2] - +values[0] <= 70 && +values[3] - +values[1] <= 70
    );
  return false;
}

function isRainTile(path) {
  const m =
    /^\/v2\/(radar|coverage)\/(\d{1,10})\/(256|512)\/(\d{1,2})\/(-?[\d.]+)\/(-?[\d.]+)\/(\d{1,2})\/([01])_([01])\.png$/.exec(
      path,
    );
  if (!m || !number(m[4], 0, 12, integer) || !number(m[7], 0, 10, integer)) return false;
  const [, kind, frame, , zoom, first, second] = m;
  if (kind === 'coverage') return frame === '0' && number(first, -90, 90) && number(second, -180, 180);
  const max = 2 ** Number(zoom) - 1;
  return (
    frame !== '0' &&
    ((number(first, 0, max, integer) && number(second, 0, max, integer)) ||
      (number(first, -90, 90) && number(second, -180, 180)))
  );
}

export function upstreamPolicy(url) {
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    url.href.length > 1400
  )
    return null;
  const { hostname: host, pathname: path, searchParams: q } = url;
  if (host === 'api.adsb.lol' || host === 'api.airplanes.live') {
    const m = /^\/v2\/point\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(path);
    if (
      m &&
      noQuery(url) &&
      number(m[1], -90, 90) &&
      number(m[2], -180, 180) &&
      number(m[3], 1, 270, integer)
    )
      return { id: host === 'api.adsb.lol' ? 'adsblol' : 'airplanes', kind: 'json', ttl: 90 };
  }
  if (host === 'api.adsbdb.com' && noQuery(url) && /^\/v0\/callsign\/[A-Z0-9]{2,8}$/.test(path))
    return { id: 'route', kind: 'json', ttl: 1800 };
  if (
    host === 'opensky-network.org' &&
    path === '/api/states/all' &&
    only(q, ['lamin', 'lomin', 'lamax', 'lomax'])
  ) {
    const coords = ['lamin', 'lomin', 'lamax', 'lomax'].map((key) => q.get(key));
    if (bounds(coords, -90, 90, -180, 180) && +coords[2] - +coords[0] <= 12 && +coords[3] - +coords[1] <= 35)
      return { id: 'opensky', kind: 'json', ttl: 90 };
  }
  if (host === 'api.rainviewer.com' && noQuery(url) && path === '/public/weather-maps.json')
    return { id: 'rainviewer', kind: 'json', ttl: 90 };
  if (host === 'tilecache.rainviewer.com' && noQuery(url) && isRainTile(path))
    return { id: 'rain_tile', kind: 'image', ttl: 900 };
  if (
    HKO_HOSTS.has(host) &&
    noQuery(url) &&
    /^\/wxinfo\/radars\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(kml|png|gif|jpg|jpeg)$/i.test(path)
  ) {
    const document = path.toLowerCase().endsWith('.kml');
    return { id: 'hko', kind: document ? 'kml' : 'image', ttl: document ? 120 : 600 };
  }
  if (host === 'gibs.earthdata.nasa.gov' && path === '/wms/epsg4326/best/wms.cgi' && isGibs(q))
    return { id: 'gibs', kind: 'image', ttl: 600 };
  return null;
}

function upstreamRequest(url) {
  if (url.pathname === '/' && only(url.searchParams, ['url']) && url.searchParams.has('url'))
    return { url: new URL(url.searchParams.get('url')), id: null };
  const match = /^\/v1\/([a-z_]+)(?:\/(.+))?$/.exec(url.pathname);
  if (!match || !Object.hasOwn(UPSTREAMS, match[1])) return null;
  const [, id, suffix = ''] = match;
  const pathParam = ['adsblol', 'airplanes', 'route', 'rain_tile', 'hko'].includes(id);
  if (pathParam !== Boolean(suffix)) return null;
  // Construct from the registered host and verify the complete URL again below.
  return { url: new URL(UPSTREAMS[id] + suffix + url.search), id };
}

function secondsFor(value, status) {
  const seconds = integer.test(value ?? '')
    ? Number(value)
    : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.max(1, Math.min(86400, seconds));
  return status === 403 ? 300 : 120;
}

function structured(headers, status, code, extras = {}) {
  const { retryAfter, ...details } = extras;
  const h = new Headers(headers);
  h.set('Content-Type', 'application/json; charset=utf-8');
  if (retryAfter) h.set('Retry-After', String(retryAfter));
  return new Response(JSON.stringify({ ok: false, error: code, ...details }), { status, headers: h });
}

async function bodyBytes(response, limit) {
  if (!response.body || Number(response.headers.get('Content-Length')) > limit) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return data;
}

function validateBody(bytes, kind) {
  if (kind === 'json') {
    try {
      const value = JSON.parse(new TextDecoder().decode(bytes));
      return value !== null && typeof value === 'object' ? 'application/json; charset=utf-8' : null;
    } catch {
      return null;
    }
  }
  if (kind === 'kml')
    return /<kml[\s>]/i.test(new TextDecoder().decode(bytes.slice(0, 4096)))
      ? 'application/vnd.google-earth.kml+xml'
      : null;
  if (
    bytes.length >= 8 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71 &&
    bytes[4] === 13 &&
    bytes[5] === 10 &&
    bytes[6] === 26 &&
    bytes[7] === 10
  )
    return 'image/png';
  if (bytes.length >= 6 && [71, 73, 70, 56].every((n, i) => bytes[i] === n)) return 'image/gif';
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  return null;
}

let openskyToken;
async function authorization(env, signal, fetchUpstream) {
  if (!env.OPENSKY_CLIENT_ID || !env.OPENSKY_CLIENT_SECRET) return null;
  if (openskyToken?.expires > Date.now()) return openskyToken.value;
  const response = await fetchUpstream(
    'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
    {
      method: 'POST',
      redirect: 'manual',
      signal,
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: env.OPENSKY_CLIENT_ID,
        client_secret: env.OPENSKY_CLIENT_SECRET,
      }),
    },
  );
  const raw = response.ok && (await bodyBytes(response, 16 * 1024));
  if (!raw) throw Error('OPENSKY_AUTH');
  const token = JSON.parse(new TextDecoder().decode(raw));
  if (!/^[A-Za-z0-9._~-]{20,12000}$/.test(token.access_token || '') || !Number.isFinite(token.expires_in))
    throw Error('OPENSKY_AUTH');
  openskyToken = {
    value: 'Bearer ' + token.access_token,
    expires: Date.now() + Math.max(0, token.expires_in - 45) * 1000,
  };
  return openskyToken.value;
}

function cachedResponse(response, cors, cache, status = response.status) {
  const headers = new Headers(cors);
  for (const key of ['Content-Type', 'X-Upstream-Ms', 'Retry-After']) {
    const value = response.headers.get(key);
    if (value) headers.set(key, value);
  }
  headers.set('X-Gateway-Cache', cache);
  return new Response(response.body, { status, headers });
}

const REDIRECTS = [301, 302, 303, 307, 308];
export async function handleGateway(
  req,
  env = {},
  ctx = {},
  fetchUpstream = fetch,
  cache = globalThis.caches?.default,
) {
  const origin = env.STUDIO_ORIGIN || DEFAULT_ORIGIN;
  const headers = new Headers({
    Vary: 'Origin',
    'Cache-Control': 'no-store',
    'Access-Control-Expose-Headers': 'Retry-After, X-Gateway-Cache, X-Upstream-Ms',
  });
  if (req.headers.get('Origin') !== origin) return structured(headers, 403, 'ORIGIN_DENIED');
  headers.set('Access-Control-Allow-Origin', origin);
  const url = new URL(req.url);
  if (req.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
    return new Response(null, { status: 204, headers });
  }
  if (req.method !== 'GET') return structured(headers, 405, 'METHOD_NOT_ALLOWED');
  if (url.pathname === '/health' || url.pathname === '/v1/health') {
    headers.set('Content-Type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify({ version: VERSION, ok: true, providers: Object.keys(UPSTREAMS) }), {
      headers,
    });
  }
  if (req.url.length > 2000) return structured(headers, 414, 'URL_TOO_LONG');
  let target;
  try {
    target = upstreamRequest(url);
  } catch {
    return structured(headers, 400, 'INVALID_URL');
  }
  if (!target) return structured(headers, 404, 'UNKNOWN_ROUTE');
  const rule = upstreamPolicy(target.url);
  if (!rule || (target.id && rule.id !== target.id)) return structured(headers, 403, 'UPSTREAM_DENIED');
  if (
    env.RATE_LIMITER &&
    !(await env.RATE_LIMITER.limit({ key: req.headers.get('CF-Connecting-IP') || 'unknown' })).success
  )
    return structured(headers, 429, 'GATEWAY_RATE_LIMIT', { retryAfter: 60 });

  const canonical = new URL(target.url);
  canonical.searchParams.sort();
  const usesSecret = rule.id === 'opensky' && Boolean(env.OPENSKY_CLIENT_ID && env.OPENSKY_CLIENT_SECRET);
  const key = new Request(new URL('/_cache/v030?' + new URLSearchParams({ url: canonical.href }), url));
  const pause = new Request(new URL('/_backoff/v030/' + rule.id + (usesSecret ? '-auth' : ''), url));
  const match = (candidate) => cache?.match(candidate).catch(() => undefined);
  const cachePut = (candidate, response, ttl, backoffStatus) => {
    if (!cache) return;
    const h = new Headers(response.headers);
    h.delete('Access-Control-Allow-Origin');
    h.delete('Vary');
    h.set('Cache-Control', 'public, max-age=' + ttl);
    if (backoffStatus) h.set('X-Backoff-Status', String(backoffStatus));
    const job = cache.put(candidate, new Response(response.body, { headers: h })).catch(() => {});
    if (ctx.waitUntil) ctx.waitUntil(job);
  };
  const hit = !usesSecret && (await match(key));
  if (hit) return cachedResponse(hit, headers, 'HIT');
  const paused = await match(pause);
  if (paused)
    return cachedResponse(paused, headers, 'BACKOFF', Number(paused.headers.get('X-Backoff-Status')) || 429);
  const start = Date.now(),
    signal = AbortSignal.timeout(12000);

  try {
    const token = usesSecret ? await authorization(env, signal, fetchUpstream) : null;
    const upstreamHeaders = token ? { Authorization: token } : {};
    let uri = target.url,
      response;
    for (let i = 0; i <= 2; i++) {
      response = await fetchUpstream(uri.href, { redirect: 'manual', signal, headers: upstreamHeaders });
      if (!REDIRECTS.includes(response.status)) break;
      const location = response.headers.get('Location');
      await response.body?.cancel();
      const redirect = location && new URL(location, uri);
      const policy = redirect && upstreamPolicy(redirect);
      if (
        i === 2 ||
        policy?.id !== rule.id ||
        policy.kind !== rule.kind ||
        (token && redirect.origin !== target.url.origin)
      )
        return structured(headers, 502, 'REDIRECT_DENIED');
      uri = redirect;
    }
    headers.set('X-Upstream-Ms', String(Date.now() - start));
    if (!response.ok) {
      const status = response.status >= 400 && response.status <= 599 ? response.status : 502;
      const retryAfter = [403, 429].includes(status)
        ? secondsFor(response.headers.get('Retry-After'), status)
        : null;
      await response.body?.cancel();
      if (token && status === 401) openskyToken = undefined;
      const error = structured(headers, status, 'UPSTREAM_HTTP', {
        provider: rule.id,
        upstreamStatus: status,
        retryAfter,
      });
      if (retryAfter) cachePut(pause, error.clone(), retryAfter, status);
      return error;
    }
    const bytes = await bodyBytes(response, rule.kind === 'image' ? MAX_IMAGE : MAX_DOCUMENT);
    if (!bytes) return structured(headers, 502, 'INVALID_SIZE');
    const type = validateBody(bytes, rule.kind);
    if (!type) return structured(headers, 502, 'UNEXPECTED_RESPONSE');
    headers.set('X-Upstream-Ms', String(Date.now() - start));
    headers.set('Content-Type', type);
    headers.set('X-Gateway-Cache', 'MISS');
    const result = new Response(bytes, { headers });
    if (!usesSecret) cachePut(key, result.clone(), rule.ttl);
    return result;
  } catch (error) {
    const timeout = signal.aborted;
    return structured(
      headers,
      timeout ? 504 : 502,
      timeout ? 'UPSTREAM_TIMEOUT' : error?.message === 'OPENSKY_AUTH' ? 'OPENSKY_AUTH' : 'UPSTREAM_FAILED',
    );
  }
}

export default { fetch: (req, env, ctx) => handleGateway(req, env, ctx) };
