const radians = Math.PI / 180;
const radius = 6371.0088;
const earthCircumference = 40075.0167;
export const longitudeDelta = (a, b) => ((a - b + 540) % 360) - 180;

export function distance(lat, lon, otherLat, otherLon) {
  const a =
    Math.sin(((otherLat - lat) * radians) / 2) ** 2 +
    Math.cos(lat * radians) *
      Math.cos(otherLat * radians) *
      Math.sin((longitudeDelta(otherLon, lon) * radians) / 2) ** 2;
  return radius * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a))));
}

export function destination(lat, lon, km, bearing) {
  const [a, b, d] = [lat * radians, bearing * radians, km / radius];
  const y = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(b));
  const x =
    lon * radians +
    Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(y));
  return [y / radians, longitudeDelta(x / radians, 0)];
}

export function mercator(lat, lon, zoom) {
  const size = 256 * 2 ** zoom;
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat)) * radians;
  return [((lon + 180) / 360) * size, ((1 - Math.asinh(Math.tan(clamped)) / Math.PI) / 2) * size];
}

export function offsetMercator(lat, lon, zoom, cx, cy, width, height) {
  const [x, y] = mercator(lat, lon, zoom),
    size = 256 * 2 ** zoom;
  const dx = ((x - cx + size * 1.5) % size) - size / 2;
  return [dx + width / 2, y - cy + height / 2];
}

export function kmPerMercatorPixel(lat, zoom) {
  return (earthCircumference * Math.cos(lat * radians)) / (256 * 2 ** zoom);
}

export function scaleBar(kmPerPixel, maxPixels) {
  if (!(kmPerPixel > 0) || !(maxPixels > 0)) return null;
  const limit = kmPerPixel * maxPixels;
  const power = 10 ** Math.floor(Math.log10(limit));
  const km = [5, 2.5, 2, 1, 0.5].map((value) => value * power).find((value) => value <= limit);
  return km ? { km, pixels: km / kmPerPixel, label: Number(km.toPrecision(4)) + ' km' } : null;
}

const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// RainViewer color scheme 2 sample anchors. Classes express relative visual intensity.
const rainViewerColors = [
  [1, '827b69', 73],
  [1, '928871', 100],
  [2, 'cec087', 150],
  [2, 'ded097', 190],
  [2, '88ddee', 255],
  [3, '00a3e0', 255],
  [3, '0077aa', 255],
  [3, '005588', 255],
  [3, '004768', 255],
  [4, 'ffee00', 255],
  [4, 'ffaa00', 255],
  [4, 'ff8100', 255],
  [5, 'ff4400', 255],
  [6, 'e62800', 255],
  [6, 'c10000', 255],
  [6, '5d0000', 255],
  [6, 'ffaaff', 255],
  [6, 'ff77ff', 255],
  [6, 'ff4eff', 255],
  [6, 'ffffff', 255],
  [6, '00ff00', 255],
].map(([strength, hex, alpha]) => [
  strength,
  ...[0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16)),
  alpha,
]);

export function radarClass(r, g, b, a, profile) {
  if (a < 15) return 0;
  if (profile === 'rainviewer') {
    let nearest = Infinity,
      strength = 0;
    for (const [index, rr, gg, bb, alpha] of rainViewerColors) {
      const score = (r - rr) ** 2 + (g - gg) ** 2 + (b - bb) ** 2 + 0.25 * (a - alpha) ** 2;
      if (score < nearest) {
        nearest = score;
        strength = index;
      }
    }
    return nearest <= 11500 ? strength : 0;
  }
  // Relative colors for the HKO rainfall-rate composite, with transparent and neutral pixels excluded.
  const max = Math.max(r, g, b),
    sat = max - Math.min(r, g, b);
  if (sat < 48 || max < 55) return 0;
  const hue = 60 * (max === r ? ((g - b) / sat + 6) % 6 : max === g ? (b - r) / sat + 2 : (r - g) / sat + 4);
  if (hue >= 168 && hue < 248) return g >= 170 ? 1 : 2;
  return hue < 15 || hue >= 248 ? 6 : hue < 39 ? 5 : hue < 74 ? 4 : 3;
}

export function radarClasses(image, profile, limit = Infinity) {
  const scale = Math.min(1, limit / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const classes = new Uint8Array(width * height);
  for (let y = 0; y < image.height; y++) {
    const row = Math.floor((y * height) / image.height) * width;
    for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if (image.data[i + 3] < 15) continue;
      const level = radarClass(
        image.data[i],
        image.data[i + 1],
        image.data[i + 2],
        image.data[i + 3],
        profile,
      );
      const index = row + Math.floor((x * width) / image.width);
      if (level > classes[index]) classes[index] = level;
    }
  }
  const totals = new Uint32Array(7);
  for (const level of classes) totals[level]++;
  return { width, height, classes, totals };
}

export function radarInk(strength, x, y, red) {
  const threshold = bayer[(y & 3) * 4 + (x & 3)];
  if (!strength) return null;
  if (strength <= 3) return threshold < strength * 4 ? 1 : 0;
  return threshold < [0, 0, 0, 0, 6, 11, 16][strength] ? (red ? 2 : 1) : 0;
}

export function flightPage(items, page = 0) {
  const pages = Math.max(1, Math.ceil(items.length / 4));
  const index = Math.min(pages - 1, Math.max(0, Math.trunc(page) || 0));
  const start = 4 * index;
  const flights = items.slice(start, start + 4);
  return { index, pages, start, flights, total: items.length };
}

export function flightRows(count) {
  return Array.from({ length: Math.min(4, count) }, (_, i) => {
    const y = 62 + 52 * i;
    return { x: 238, y, w: 146, h: 51, baselines: [y + 17, y + 33, y + 48] };
  });
}

export function placeMapLabel(anchor, [width, height], viewport, occupied, mandatory = false) {
  const gap = 2;
  const { w, h } = viewport;
  const [x, y] = anchor;
  const fits = ([l, t, r, b]) =>
    l >= gap &&
    t >= gap &&
    r <= w - gap &&
    b <= h - gap &&
    occupied.every(([ol, ot, or, ob]) => r + gap <= ol || l >= or + gap || b + gap <= ot || t >= ob + gap);
  const candidates = [];
  for (const distance of [4, 10, 18, 28]) {
    candidates.push(
      [x + distance, y - height / 2],
      [x - width - distance, y - height / 2],
      [x - width / 2, y - height - distance],
      [x - width / 2, y + distance],
      [x + distance, y - height - distance],
      [x - width - distance, y + distance],
      [x - width - distance, y - height - distance],
      [x + distance, y + distance],
    );
  }
  if (mandatory) {
    const grid = [];
    for (let t = 4; t + height < h - gap; t += 9)
      for (let l = 4; l + width < w - gap; l += 9) grid.push([l, t]);
    grid.sort(
      (a, b) =>
        Math.hypot(a[0] + width / 2 - x, a[1] + height / 2 - y) -
        Math.hypot(b[0] + width / 2 - x, b[1] + height / 2 - y),
    );
    candidates.push(...grid);
  }
  for (const [left, top] of candidates) {
    const l = Math.round(left),
      t = Math.round(top),
      box = [l, t, l + width, t + height];
    if (fits(box)) return box;
  }
  return null;
}

export function shortLocation(value) {
  const parts = String(value || '')
    .split(/[·・]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return parts[0] || '';
  const trimRegion = (part) => part.replace(/[市鎮區]$/, '');
  const first = trimRegion(parts[0]),
    last = trimRegion(parts.at(-1));
  return first === last ? first : [first, last].join(' · ');
}

export function radarViewport(bounds, [lat, lon], width, height) {
  const midLat = (bounds.n + bounds.s) / 2;
  const cosine = Math.cos(midLat * radians);
  const vertical = Math.min((bounds.n - bounds.s) * 0.82, ((bounds.e - bounds.w) * cosine * height) / width);
  const horizontal = (vertical * width) / (height * cosine);
  const centerLat = Math.min(bounds.n - vertical / 2, Math.max(bounds.s + vertical / 2, lat));
  const centerLon = Math.min(bounds.e - horizontal / 2, Math.max(bounds.w + horizontal / 2, lon));
  return {
    n: centerLat + vertical / 2,
    s: centerLat - vertical / 2,
    e: centerLon + horizontal / 2,
    w: centerLon - horizontal / 2,
  };
}

export function radarPeak(raster, bounds, view, x, y, width, height) {
  const { classes, width: rw, height: rh } = raster;
  const dx = (view.e - view.w) / width,
    dy = (view.n - view.s) / height;
  const left = ((view.w + x * dx - bounds.w) * rw) / (bounds.e - bounds.w);
  const right = left + (dx * rw) / (bounds.e - bounds.w);
  const top = ((bounds.n - view.n + y * dy) * rh) / (bounds.n - bounds.s);
  const bottom = top + (dy * rh) / (bounds.n - bounds.s);
  let max = 0;
  for (let row = Math.max(0, Math.floor(top)); row < Math.min(rh, Math.ceil(bottom)); row++)
    for (let col = Math.max(0, Math.floor(left)); col < Math.min(rw, Math.ceil(right)); col++)
      max = Math.max(max, classes[row * rw + col]);
  return max;
}

export function satelliteTimes(time) {
  const frame = 10 * 60000;
  return [40, 90, 150, 210, 330].map((minutes) => Math.floor((time - minutes * 60000) / frame) * frame);
}
