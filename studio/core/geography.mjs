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
  // HKO overlay RGB is visual artwork. Its hue is reported only as a relative display class.
  const max = Math.max(r, g, b),
    sat = max - Math.min(r, g, b);
  if (sat < 48 || max < 55) return 0;
  const hue = 60 * (max === r ? ((g - b) / sat + 6) % 6 : max === g ? (b - r) / sat + 2 : (r - g) / sat + 4);
  return hue < 15 || hue >= 290 ? 6 : hue < 38 ? 5 : hue < 68 ? 4 : hue < 155 ? 3 : hue < 240 ? 2 : 1;
}

export function radarClasses(image, profile) {
  const classes = new Uint8Array(image.width * image.height);
  const totals = new Uint32Array(7);
  for (let index = 0; index < classes.length; index++) {
    const i = index * 4,
      c = radarClass(image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3], profile);
    classes[index] = c;
    totals[c]++;
  }
  return { width: image.width, height: image.height, classes, totals };
}

export function radarInk(strength, x, y, red) {
  const threshold = bayer[(y & 3) * 4 + (x & 3)];
  if (!strength) return null;
  if (strength <= 3) return threshold < strength * 4 ? 1 : 0;
  return threshold < [0, 0, 0, 0, 6, 11, 16][strength] ? (red ? 2 : 1) : 0;
}
