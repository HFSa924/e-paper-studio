import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppStore, normalizeError } from '../studio/core/state.mjs';
import { DeviceSession, decodeNotification, SECURE_DFU_SERVICE } from '../studio/core/device.mjs';
import { approvedFirmwareCatalog, matchFirmwareFile, firmwareGattMatch } from '../studio/core/firmware.mjs';
import { DataSources, PublicHttp, retryAfter } from '../studio/core/providers.mjs';
import { eligibleAt, nextBoundary, nextClockSlot, Playlist, timelineLayout } from '../studio/core/automation.mjs';
import { RefreshQueue, LatencyEstimate, protectionSeconds } from '../studio/core/refresh.mjs';
import { exportSettings, importSettings, loadSettings, SETTINGS_KEY } from '../studio/core/settings.mjs';
import { destination, distance, mercator, offsetMercator, kmPerMercatorPixel, scaleBar,
  radarClass, radarClasses, radarInk, flightPage, flightRows, placeMapLabel, radarViewport, radarPeak, satelliteTimes, shortLocation } from '../studio/core/geography.mjs';
import { parseCsv, parseIcs, summarizePersonal } from '../studio/core/personal.mjs';
import { hasMacaoHolidays, macaoHoliday, macaoHolidaysInMonth } from '../studio/core/macao-holidays.mjs';

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

test('legacy migration preserves order, disabled entries and sub-kilometre location threshold', () => {
  const values = new Map(Object.entries({
    epaper19: '{"run":true}',
    epaper18: '{"rotate18":true,"pages":[{"id":"flight17","on":true,"min":3},{"id":"weather","on":false}]}',
    epaper21: '{"order":["flight17","info18"],"flight":2,"send":false}',
    [SETTINGS_KEY]: '{"distance":0.5}'
  }));
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, val) => values.set(key, val),
    removeItem: key => values.delete(key),
  };
  const settings = loadSettings(storage);
  assert.equal(settings.auto, true);
  assert.equal(settings.rotation, true);
  assert.equal(settings.sendOnConnect, false);
  assert.equal(settings.distance, .5);
  assert.deepEqual(settings.entries.slice(0, 2).map(({ template }) => template), ['flight17', 'info18']);
  assert.equal(settings.entries[0].source, 2);
  assert.equal(settings.entries[0].dwell, 3);
  assert.equal(settings.entries.find(item => item.template === 'weather').enabled, false);
  const backup = exportSettings(storage);
  backup.settings['another-app'] = { private: true };
  importSettings(storage, backup);
  assert.equal(storage.getItem('another-app'), null);
  assert.throws(() => importSettings(storage, { schema: 8 }), /備份/);
});

test('date boundaries recover directly after a missed interval and use local clock slots', () => {
  const last = Date.UTC(2024, 1, 29, 23, 55, 3);
  assert.equal(nextBoundary(last, 5), Date.UTC(2024, 2, 1));
  assert.equal(nextBoundary(last + 2 * 86400000, 5), Date.UTC(2024, 2, 3));
  const monday = new Date(2026, 10, 30, 23, 57, 0);
  assert.equal(nextClockSlot(+monday, 'invalid, 07:30, 15:12'), +new Date(2026, 11, 1, 7, 30));
  assert.equal(eligibleAt({ enabled: true, when: 'rain' }, +monday), false);
  assert.equal(eligibleAt({ enabled: true, when: 'rain' }, +monday, { rain: 'echoes' }), true);
  assert.equal(eligibleAt({ enabled: true, when: 'weekday' }, +monday), true);
});

test('playlist skips unavailable data, keeps the pending jump and does not alter edit settings', () => {
  const entries = ['clock', 'calendar', 'radar'].map(id => Object.freeze({
    id, when: 'always', enabled: true, dwell: 5, refresh: 1
  }));
  const store = new AppStore();
  store.update('edit', { page: 'weather' });
  const playlist = new Playlist();
  playlist.activate(entries[1], 500);
  assert.equal(playlist.due, 300500);
  assert.equal(playlist.plan(entries, 3000).entry.id, 'calendar');
  playlist.jump(-1);
  for (const now of [3001, 3002]) assert.equal(playlist.plan(entries, now).entry.id, 'clock');
  playlist.activate(entries[0], 3003);
  assert.equal(playlist.plan(entries, 4000).entry.id, 'clock');
  const ctx = { available: ({ id }) => id !== 'radar' };
  assert.equal(playlist.plan(entries, 400000, ctx).entry.id, 'calendar');
  assert.equal(store.state.edit.page, 'weather');
});

test('a timed playlist preserves duplicate pages, unused time and absolute boundaries after delays', () => {
  const entries = [
    { id: 'clock', template: 'info18', enabled: true, dwell: 5 },
    { id: 'rain-first', template: 'rain17', enabled: true, dwell: 1 },
    { id: 'flight', template: 'flight17', enabled: true, dwell: 1 },
    { id: 'rain-later', template: 'rain17', enabled: true, dwell: 1 },
    { id: 'disabled', template: 'calendar', enabled: false, dwell: 8 },
  ];
  const layout = timelineLayout(entries, 15);
  assert.deepEqual(layout.slots.map(({ start, end }) => [start, end]), [[0,5],[5,6],[6,7],[7,8]]);
  assert.equal(layout.remaining, 7);
  const minute = 60000, origin = 50000;
  const timeline = new Playlist();
  const at = (offset, context) => timeline.planTimeline(entries, 15, origin + offset * minute, context);
  assert.equal(at(-1, { ready: false }).entry.id, 'clock');
  assert.equal(timeline.timelineStart, null);
  assert.equal(at(0).entry.id, 'clock');
  assert.equal(at(5 + 1/4).entry.id, 'rain-first');
  assert.equal(at(5.99).until, origin + 6 * minute);
  timeline.current = 'rain-first';
  assert.equal(at(6, { available: () => false }).hold, true);
  assert.equal(at(7.8).entry.id, 'rain-later');
  assert.equal(at(8).hold, true);
  assert.equal(at(15).entry.id, 'clock');
  assert.equal(at(20).entry.id, 'rain-first');
  assert.equal(at(20, { loop: false }).ended, true);
  assert.equal(timeline.planTimeline(entries, 6, origin).invalid, true);
});

test('manually pausing a timeline freezes its position and jumping starts the chosen segment', () => {
  const entries = [{ id: 'a', enabled: true, dwell: 5 }, { id: 'b', enabled: true, dwell: 3 }];
  const timeline = new Playlist();
  timeline.planTimeline(entries, 8, 0);
  timeline.setTimelineRunning(false, 120000);
  timeline.setTimelineRunning(true, 600000);
  assert.equal(timeline.planTimeline(entries, 8, 600000).until, 780000);
  timeline.jump(1);
  assert.equal(timeline.planTimeline(entries, 8, 610000).entry.id, 'b');
  assert.equal(timeline.due, 790000);
});

test('Macao public holidays use published civil dates and exclude public-administration days off', () => {
  for (const year of [2025, 2026, 2027]) {
    assert.equal(hasMacaoHolidays(year), true);
    const dates = Array.from({ length: 12 }, (_, month) => macaoHolidaysInMonth(year, month + 1)).flat();
    assert.equal(dates.length, 20);
  }
  assert.deepEqual(macaoHolidaysInMonth(2026, 12).map(({ day }) => day), [8,20,22,24,25]);
  assert.equal(macaoHoliday(2026, 12, 21), null);
  assert.equal(macaoHoliday(2026, 12, 31), null);
  assert.equal(macaoHoliday(2027, 2, 6)[0], '農曆正月初一');
  assert.equal(macaoHoliday(2027, 2, 9), null);
  assert.equal(macaoHoliday(2028, 1, 1), null);
});

test('refresh queue serializes newest work, enforces cooldown, and expires stale jobs', async () => {
  let now = 0, ready = false;
  const running = deferred(), trace = [];
  const queue = new RefreshQueue({ ready: () => ready, now: () => now });
  const a = queue.enqueue({ key: 'a', auto: true, run: () => trace.push('a') });
  const b = queue.enqueue({ key: 'b', auto: false, run: () => { trace.push('b'); return running.promise; } });
  assert.equal(await a, false);
  assert.equal(await queue.enqueue({ key: 'c', auto: true, run: () => trace.push('c') }), false);
  assert.deepEqual(trace, []);
  ready = true;
  queue.drain();
  const d = queue.enqueue({ key: 'd', auto: true, expires: 10, run: () => trace.push('d') });
  assert.ok(queue.active);
  now = 20;
  running.resolve(true);
  assert.equal(await b, true);
  assert.equal(await d, false);
  assert.deepEqual(trace, ['b']);
  const latency = new LatencyEstimate();
  latency.sample(22000);
  assert.equal(latency.lead(), 32000);
  assert.equal(protectionSeconds('experimental', 180), 45);
});

test('DFU discovery uses GATT metadata and discards a result from a previous connection', async () => {
  const pending = deferred();
  let connectionError;
  const server = {
    connected: true,
    getPrimaryService: async (uuid) => {
      assert.equal(uuid, SECURE_DFU_SERVICE);
      if (connectionError) throw new DOMException('', connectionError);
      return { uuid, getCharacteristics: () => pending.promise };
    },
  };
  const session = new DeviceSession({ publish: () => {} });
  session.target = { gatt: server };
  session.phase = 'READY';
  const scan = session.inspectDfu();
  pending.resolve([{
    uuid: '8ec90003-f315-4f60-9fb8-838830daea50', properties: { write: true, indicate: true },
    writeValue() { assert.fail('metadata discovery cannot trigger DFU'); },
  }]);
  assert.equal((await scan).state, 'without-bonds');
  const obsolete = session.inspectDfu();
  session.epoch++;
  assert.equal((await obsolete).state, 'disconnected');
  for (const [error, expected] of [['SecurityError', 'permission'], ['NotFoundError', 'not-visible']]) {
    connectionError = error;
    assert.equal((await session.inspectDfu()).state, expected);
  }
});

test('Firmware Manager requires a qualified release, exact ZIP checksum/size and matching live GATT', () => {
  const profileId = 'target';
  const download = { role: 'application', name: 'update.zip', bytes: 765, sha256: 'a'.repeat(64) };
  const recovery = { role: 'recovery', name: 'recovery.zip', bytes: 832, sha256: 'b'.repeat(64) };
  const release = {
    schema: 1, profileId, version: '0.1.1', status: 'Deployment-ready', boardRevision: 'ref',
    configurationPrefix: '1413060504030202FF1207', tested: true, packages: [download, recovery],
    bootloaderSha256: 'c'.repeat(64), signerSha256: 'd'.repeat(64), stockGattVersion: 25, afeGattVersion: 27,
    softDeviceFwid: 0x126, hardwareVersion: 52, applicationVersion: 27, recoveryVersion: 28,
  };
  const releases = approvedFirmwareCatalog({ schema: 1, profileId, releases: [
    { ...release, status: 'Blocked' }, { ...release, tested: false }, { ...release, packages: [download] }, release,
  ] }, profileId);
  assert.deepEqual(releases, [release]);
  assert.equal(matchFirmwareFile(releases, download.sha256, 1), null);
  assert.equal(matchFirmwareFile(releases, download.sha256, download.bytes).file, download);
  const live = { configuration: '1413060504030202FF12070000', firmware: 25, afe: false, dfu: 'without-bonds' };
  assert.equal(firmwareGattMatch(release, download, live), true);
  assert.equal(firmwareGattMatch(release, download, { ...live, dfu: 'permission' }), false);
  assert.equal(firmwareGattMatch(release, recovery, live), false);
  assert.equal(firmwareGattMatch(release, recovery, { ...live, firmware: 27, afe: true }), true);
});

test('providers run independently, deduplicate, discard superseded work, and honor 429 and 403', async () => {
  let now = 1000;
  const pending = deferred();
  const registry = new DataSources({ now: () => now });
  const options = { ttl: 500, load: () => pending.promise };
  const old = registry.load('flight', 'old place', options);
  assert.strictEqual(registry.load('flight', 'old place', options), old);
  assert.equal((await registry.load('rain', 'same place', { ttl: 500, load: () => ({ source: 'rain' }) })).state, 'ok');
  const replacement = registry.load('flight', 'new place', { ttl: 100, load: () => ({ source: 'new' }) });
  assert.equal((await replacement).record.source, 'new');
  pending.resolve({ source: 'old' });
  assert.equal((await old).state, 'canceled');
  assert.equal(registry.record('flight', 'old place'), null);
  now = 2000;
  const failure = target => { throw Object.assign(Error('upstream'), { status: target, retryAt: 5500 }); };
  assert.equal((await registry.load('flight', 'new place', { ttl: 100, load: () => failure(429) })).state, 'stale');
  assert.equal(registry.status('flight').state, 'limited');
  assert.equal((await registry.load('flight', 'new place', { ttl: 100, force: true, load: () => assert.fail() })).state, 'stale');
  assert.equal((await registry.load('satellite', 'new place', { ttl: 100, load: () => failure(403) })).state, 'denied');
  assert.equal(retryAfter('15', now), 17000);
});

test('gateway is used for network/CORS transport failures; received HTTP statuses stay intact', async () => {
  const network = [];
  const http = new PublicHttp({
    gateway: () => 'https://gateway.example',
    allowGateway: () => true,
    fetch: async url => {
      network.push(new URL(url).hostname);
      if (network.length === 1) throw new TypeError('Failed to fetch');
      return Response.json({ reading: 1 });
    },
  });
  assert.deepEqual(await http.request('https://provider.example/weather'), { reading: 1 });
  assert.deepEqual(network, ['provider.example', 'gateway.example']);
  const denied = new PublicHttp({
    gateway: () => 'https://gateway.example', allowGateway: () => true,
    fetch: async url => {
      assert.ok(url.startsWith('https://provider.example/'));
      return new Response(null, { status: 403 });
    },
  });
  await assert.rejects(denied.request('https://provider.example/weather'), { status: 403 });
  const timeout = new PublicHttp({ fetch: async (url, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))) });
  await assert.rejects(timeout.request('https://provider.example/weather', { timeout: 5 }), { code: 'TIMEOUT' });
});

test('BLE discovery coalesces connect attempts and releases stale listeners on manual disconnect', async () => {
  const target = new EventTarget(), channel = new EventTarget();
  const value = bytes => new DataView(Uint8Array.from(bytes).buffer);
  let discoveries = 0, disconnects = [], notified = 0;
  const emit = bytes => { channel.value = value(bytes); channel.dispatchEvent(new Event('characteristicvaluechanged')); };
  channel.properties = { write: true, notify: true };
  channel.startNotifications = async () => emit([20,19,6,5,4,3,2,2,255,18,7,1,0]);
  const mtu = new TextEncoder().encode('mtu=244');
  channel.writeValueWithResponse = async () => emit(mtu);
  target.gatt = {
    connected: false,
    connect: async () => { target.gatt.connected = true; return target.gatt; },
    disconnect: () => { target.gatt.connected = false; target.dispatchEvent(new Event('gattserverdisconnected')); },
    getPrimaryService: async () => ({
      getCharacteristic: async id => {
        if (id.startsWith('62750002')) return channel;
        if (id.startsWith('62750003')) return { readValue: async () => value([25]) };
        throw Object.assign(Error('missing'), { name: 'NotFoundError' });
      }
    }),
  };
  const session = new DeviceSession({
    bluetooth: () => ({ requestDevice: async () => { discoveries++; return target; } }),
    publish: () => {}, onDisconnect: manual => disconnects.push(manual),
    onNotification: () => { notified++; },
  });
  const job = session.connect();
  assert.strictEqual(session.connect(), job);
  const metadata = await job;
  assert.equal(discoveries, 1);
  assert.equal(metadata.driver, 2);
  assert.equal(metadata.capabilities, null);
  assert.equal(metadata.mtu, 244);
  session.disconnect();
  emit(mtu);
  assert.equal(notified, 2);
  assert.deepEqual(disconnects, [true]);
  assert.equal(session.channel, null);
  await assert.rejects(session.write([1]), { code: 'DISCONNECTED' });
  assert.equal(decodeNotification(value(new TextEncoder().encode('mtu=9999')), false), null);
  assert.equal(normalizeError(undefined, 'CONNECTING').phase, 'CONNECTING');
});

test('distances use WGS84 coordinates across the dateline, and radar classes do not imply rainfall rates', () => {
  const start = [22.199, 179.9], target = destination(...start, 50, 90);
  assert.ok(target[1] < -179);
  assert.ok(Math.abs(distance(...start, ...target) - 50) < .001);
  const [x, y] = mercator(...start, 7);
  assert.deepEqual(offsetMercator(...start, 7, x, y, 400, 300), [200, 150]);
  const units = kmPerMercatorPixel(start[0], 7);
  const bar = scaleBar(units, 75);
  assert.ok(bar.pixels <= 75 && Math.abs(bar.km - units * bar.pixels) < 1e-9);
  assert.equal(radarClass(255, 0, 0, 0, 'hko'), 0);
  assert.equal(radarClass(255, 0, 0, 255, 'hko'), 6);
  assert.equal(radarClass(255, 68, 0, 255, 'rainviewer'), 5);
  const raster = radarClasses({ width: 2, height: 1, data: Uint8Array.of(255,0,0,255,0,0,0,0) }, 'hko');
  assert.deepEqual([...raster.classes], [6, 0]);
  assert.equal(radarInk(6, 1, 1, true), 2);
});

test('local personal data imports valid dates and does not execute markup', () => {
  const csv = parseCsv('date,title,type\n2026-11-29,"Meeting, room A",agenda\n2026-11-29,Vacuum,task\n');
  const ics = parseIcs('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20261129\nSUMMARY:Test\nEND:VEVENT\nEND:VCALENDAR');
  const summary = summarizePersonal([...csv, ...ics], '2026-11-29');
  assert.ok(summary.agenda.some(line => line.includes('Meeting, room A')));
  assert.ok(summary.agenda.some(line => line.includes('Test')));
});


test('crowded aircraft callouts and list rows remain separate in every group', () => {
  const fleet = Array.from({length: 10}, (_, i) => ({id:i + 1}));
  assert.deepEqual(flightPage(fleet, 0).flights.map((q) => q.id), [1, 2, 3, 4]);
  assert.deepEqual(flightPage(fleet, 1).flights.map((q) => q.id), [5, 6, 7, 8]);
  assert.deepEqual(flightPage(fleet, 2).flights.map((q) => q.id), [9, 10]);
  const rows = flightRows(10);
  const tops = rows.map((r) => r.y);
  assert.deepEqual(tops, [62, 114, 166, 218]);
  for (const [i, row] of rows.entries()) {
    assert.ok(row.y + row.h <= 274);
    assert.ok(row.baselines[2] <= row.y + row.h - 3);
    if (i) assert.ok(row.baselines[0] - rows[i - 1].baselines[2] >= 20);
  }
  const occupied = [[2, 178, 84, 205], [193, 2, 214, 24], [101, 96, 115, 110]];
  const viewport = { w:216, h:206 };
  for (let i = 0; i < 4; i++) {
    const box = placeMapLabel([108,103], [26,20], viewport, occupied, true);
    assert.ok(box, 'all four co-located aircraft get a badge');
    const [l,t,r,b] = box;
    assert.ok(l >= 2 && t >= 2 && r <= 214 && b <= 204);
    assert.ok(occupied.every(([ol,ot,or,ob]) => r + 2 <= ol || l >= or + 2 || b + 2 <= ot || t >= ob + 2));
    occupied.push(box);
  }
  assert.equal(shortLocation('珠海市 · 香洲區 · 橫琴粵澳深度合作區 · 橫琴鎮'), '珠海 · 橫琴');
});

test('HKO resampling retains tiny echoes and keeps the display inside the source bounds', () => {
  const pixels = new Uint8Array(32 * 32 * 4);
  pixels.set([0,200,250,255], (31 * 32 + 30) * 4);
  const raster = radarClasses({width:32, height:32, data:pixels}, 'hko', 8);
  assert.deepEqual([raster.width, raster.height, raster.totals[1]], [8, 8, 1]);
  const source = { n:23.45, s:21.14, w:112.92, e:115.42 };
  const view = radarViewport(source, [22.19,113.54], 252, 184);
  for (const key of ['n','e']) assert.ok(view[key] <= source[key] + 0.000001);
  for (const key of ['s','w']) assert.ok(view[key] >= source[key] - 0.000001);
  assert.equal(radarPeak(raster, source, source, 7, 7, 8, 8), 1);
  const now = Date.UTC(2026, 11, 1, 16, 51);
  const times = satelliteTimes(now);
  assert.equal(times.length, 5);
  assert.ok(times.every((time, index) => time % 600000 === 0 && (!index || time < times[index - 1])));
  assert.ok(times.at(-1) < now - 3 * 3600000 && times.at(-1) > now - 6 * 3600000);
});
