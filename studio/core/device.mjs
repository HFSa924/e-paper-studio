import { errorWith, normalizeError } from './state.mjs';

const BASE = '627500';
const suffix = '-d828-918d-fb46-b6c11c675aec';
const SERVICE = BASE + '01' + suffix;
const WRITE = BASE + '02' + suffix;
const VERSION = BASE + '03' + suffix;
const CAPABILITIES = BASE + '04' + suffix;
export const SECURE_DFU_SERVICE = '0000fe59-0000-1000-8000-00805f9b34fb';
const BUTTONLESS = '8ec90003-f315-4f60-9fb8-838830daea50';
const BUTTONLESS_BONDED = '8ec90004-f315-4f60-9fb8-838830daea50';

function summarizeDfu(service, characteristics) {
  const found = characteristics.map(({ uuid, properties }) => ({
    uuid: uuid.toLowerCase(),
    properties: ['write', 'writeWithoutResponse', 'indicate', 'notify'].filter((name) => properties?.[name]),
  }));
  const entry = found.find(({ uuid }) => uuid === BUTTONLESS || uuid === BUTTONLESS_BONDED);
  const state =
    !entry ? 'service-only'
      : !entry.properties.includes('write') || !entry.properties.includes('indicate') ? 'unexpected-properties'
      : entry.uuid === BUTTONLESS ? 'without-bonds'
      : 'with-bonds';
  return { state, uuid: service.uuid, characteristics: found };
}

function bounded(task, ms, stage) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(errorWith('TIMEOUT', stage + '逾時')), ms);
  });
  return Promise.race([task, limit]).finally(() => clearTimeout(timer));
}

export function decodeNotification(view, allowConfig) {
  if (!(view instanceof DataView)) return null;
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const text = new TextDecoder().decode(bytes);
  const payload = /^mtu=(\d+)(?:\s|$)/.exec(text);
  if (payload && Number(payload[1]) >= 20 && Number(payload[1]) <= 512)
    return { mtu: Number(payload[1]), rle: text.includes('rle=1'), text };
  const time = /^t=(\d+)$/.exec(text.trim());
  if (time) return { time: Number(time[1]), text };
  if (allowConfig && bytes.length >= 11 && bytes.length <= 32)
    return {
      config: Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join(''),
      driver: bytes[7],
    };
  return null;
}

export class DeviceSession {
  job = null;
  target = null;
  channel = null;
  epoch = 0;
  metadata = null;
  phase = 'DISCONNECTED';
  #handles = null;

  constructor({ bluetooth = () => navigator.bluetooth, publish, onNotification, onDisconnect }) {
    Object.assign(this, { bluetooth, publish, onNotification, onDisconnect });
  }

  state(phase, info = {}) {
    this.phase = phase;
    this.publish({ phase, epoch: this.epoch, name: this.target?.name || null, error: null, ...info });
  }

  #detach() {
    if (this.#handles) {
      const { target, disconnect, channel, notify } = this.#handles;
      target.removeEventListener('gattserverdisconnected', disconnect);
      channel?.removeEventListener('characteristicvaluechanged', notify);
      this.#handles = null;
    }
    this.channel = null;
    this.metadata = null;
  }

  invalidate(manual = false) {
    const target = this.target;
    this.epoch++;
    this.#detach();
    this.onDisconnect?.(manual);
    this.state('DISCONNECTED');
    return target;
  }

  disconnect() {
    const target = this.invalidate(true);
    if (target?.gatt?.connected) target.gatt.disconnect();
  }

  connect({ reuse = false, reconnect = false, target = null } = {}) {
    if (this.job) return this.job;
    if (this.channel && this.target?.gatt?.connected) return Promise.resolve(this.metadata);
    if (target) this.target = target;
    const epoch = ++this.epoch;
    const check = () => {
      if (this.epoch !== epoch) throw errorWith('CANCELED', '連線已取消');
    };
    let pendingTarget;
    this.job = (async () => {
      try {
        const bluetooth = this.bluetooth();
        if (!bluetooth) throw errorWith('UNSUPPORTED', '此瀏覽器未提供 Web Bluetooth');
        if (!reuse) {
          this.state('SCANNING');
          // Call from the button handler to keep user activation on mobile browsers.
          pendingTarget = await bluetooth.requestDevice({
            filters: [{ namePrefix: 'NRF_EPD' }],
            optionalServices: [SERVICE, SECURE_DFU_SERVICE],
          });
          check();
          this.target = pendingTarget;
        }
        if (!this.target?.gatt) throw errorWith('NotFoundError', '請先選取設備');
        const device = this.target;
        this.state(reconnect ? 'RECONNECTING' : 'CONNECTING');
        const disconnect = () => {
          if (this.epoch === epoch) this.invalidate(false);
        };
        this.#handles = { target: device, disconnect, channel: null, notify: null };
        device.addEventListener('gattserverdisconnected', disconnect);
        const connection = Promise.resolve(device.gatt.connect()).then((server) => {
          // A previously canceled Web Bluetooth connect can resolve after cancellation.
          if (this.epoch !== epoch) {
            if (this.target === device && device.gatt.connected) device.gatt.disconnect();
            check();
          }
          return server;
        });
        const server = await bounded(connection, 12000, '連接設備');
        check();
        this.state('DISCOVERING');
        const service = await bounded(server.getPrimaryService(SERVICE), 8000, '探索 GATT 服務');
        check();
        const channel = await bounded(service.getCharacteristic(WRITE), 8000, '探索寫入通道');
        check();
        this.channel = channel;
        const versionCharacteristic = await bounded(service.getCharacteristic(VERSION), 5000, '探索韌體版本');
        const firmware = (await bounded(versionCharacteristic.readValue(), 5000, '讀取韌體版本')).getUint8(0);
        check();
        let capabilities = null;
        try {
          const descriptor = await bounded(service.getCharacteristic(CAPABILITIES), 1500, '探索 AFE 能力');
          capabilities = await bounded(descriptor.readValue(), 2000, '讀取 AFE 能力');
        } catch {}
        check();
        this.metadata = {
          firmware,
          capabilities,
          mtu: 20,
          rle: false,
          config: '',
          driver: null,
          time: null,
        };
        let finish;
        const initial = new Promise((resolve) => {
          finish = resolve;
        });
        const notify = (event) => {
          if (this.epoch !== epoch || event.target !== channel) return;
          const value = event.target.value;
          const claimed = this.onNotification?.(value, this.metadata) === true;
          const update = claimed ? null : decodeNotification(value, !this.metadata.config);
          if (!update) return;
          Object.assign(this.metadata, update);
          if ('mtu' in update) this.metadata.payloadReported = true;
          if (this.metadata.config && this.metadata.payloadReported) finish();
        };
        this.#handles.channel = channel;
        this.#handles.notify = notify;
        channel.addEventListener('characteristicvaluechanged', notify);
        await bounded(channel.startNotifications(), 6500, '訂閱設備通知');
        check();
        await this.write([1], { channel });
        await bounded(initial, 2300, '等待設備配置').catch(() => {});
        check();
        if (this.metadata.driver !== 2 || firmware < 0x16)
          throw errorWith('UNSUPPORTED', '設備配置超出 400×300 BWR 支援範圍');
        this.state('READY', { firmware, driver: this.metadata.driver, payload: this.metadata.mtu });
        return this.metadata;
      } catch (error) {
        if (this.epoch !== epoch) return null;
        const failure = normalizeError(error, this.phase);
        const device = this.target;
        this.invalidate(false);
        if (device?.gatt?.connected) device.gatt.disconnect();
        this.state('ERROR', { error: failure });
        return null;
      }
    })().finally(() => {
      this.job = null;
    });
    return this.job;
  }

  async inspectDfu() {
    const epoch = this.epoch;
    const server = this.target?.gatt;
    if (this.phase !== 'READY' || !server?.connected) return { state: 'disconnected' };
    try {
      const service = await bounded(server.getPrimaryService(SECURE_DFU_SERVICE), 5000, '探索 Secure DFU');
      if (this.epoch !== epoch || !server.connected) return { state: 'disconnected' };
      if (service.uuid.toLowerCase() !== SECURE_DFU_SERVICE) return { state: 'not-visible' };
      // Discover ATT metadata only. No indication subscription, DFU writes or operating mode changes.
      const characteristics = await bounded(service.getCharacteristics(), 5000, '探索 Buttonless DFU');
      if (this.epoch !== epoch || !server.connected) return { state: 'disconnected' };
      return summarizeDfu(service, characteristics);
    } catch (error) {
      if (this.epoch !== epoch || !server.connected) return { state: 'disconnected' };
      if (error?.name === 'SecurityError') return { state: 'permission' };
      if (error?.name === 'NotFoundError') return { state: 'not-visible' };
      return { state: 'error' };
    }
  }

  async write(data, { channel = this.channel, response = true } = {}) {
    const epoch = this.epoch;
    if (!channel || channel !== this.channel || !this.target?.gatt?.connected)
      throw errorWith('DISCONNECTED', 'BLE 已斷線');
    const bytes = data instanceof Uint8Array ? data : Uint8Array.from(data);
    let write;
    if (!response && channel.properties?.writeWithoutResponse && channel.writeValueWithoutResponse)
      write = channel.writeValueWithoutResponse(bytes);
    else if (channel.properties?.write && channel.writeValueWithResponse)
      write = channel.writeValueWithResponse(bytes);
    else if (channel.properties?.write && channel.writeValue) write = channel.writeValue(bytes);
    else throw errorWith('UNSUPPORTED', '設備未提供有回應的寫入模式');
    await bounded(write, 12000, 'BLE 寫入');
    if (this.epoch !== epoch) throw errorWith('DISCONNECTED', 'BLE 連線已變更');
  }
}
