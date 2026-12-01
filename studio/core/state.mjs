export class AppStore {
  #state;
  #listeners = new Set();
  #scheduled = false;

  constructor(initial = {}) {
    this.#state = {
      edit: { page: 'info18', revision: 0 },
      preview: null,
      playback: { enabled: false, current: null, segment: null, next: null, due: 0, note: '' },
      device: { phase: 'DISCONNECTED', error: null },
      refresh: { phase: 'IDLE', pending: null, until: 0 },
      screen: { requested: null, reported: null },
      location: null,
      sources: {},
      ...initial,
    };
  }

  get state() {
    return this.#state;
  }

  update(key, patch) {
    const previous = this.#state[key];
    const value = patch === null ? null : { ...previous, ...patch };
    if (previous && value && Object.keys(value).every((k) => Object.is(previous[k], value[k]))) return;
    this.#state = { ...this.#state, [key]: value };
    if (this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      for (const listener of this.#listeners) listener(this.#state);
    });
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

export function normalizeError(error, phase, options = {}) {
  const message =
    typeof error === 'string'
      ? error
      : error?.message || error?.errMsg || error?.name || '瀏覽器未提供錯誤資訊';
  const code = error?.code || error?.name || 'UNKNOWN';
  const retryable =
    options.retryable ??
    !['NotFoundError', 'NotAllowedError', 'SecurityError', 'UNSUPPORTED', 'HTTP_403'].includes(code);
  return Object.freeze({
    phase,
    code,
    message,
    retryable,
    status: error?.status ?? null,
    action:
      options.action ??
      (code === 'NotFoundError'
        ? '重新選取裝置'
        : code === 'SecurityError' || code === 'NotAllowedError'
          ? '檢查瀏覽器授權'
          : retryable
            ? '稍候重試'
            : '檢查設定'),
  });
}

export function errorWith(code, message) {
  return Object.assign(new Error(message), { code });
}
