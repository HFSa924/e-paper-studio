import { errorWith, normalizeError } from './state.mjs';

export function retryAfter(header, now = Date.now()) {
  if (!header?.trim()) return null;
  const deadline = /^\d+$/.test(header.trim()) ? now + Number(header) * 1000 : Date.parse(header);
  return Number.isFinite(deadline) ? Math.max(now, deadline) : null;
}

export class ProviderError extends Error {
  constructor(
    message,
    { status = null, code = status === null ? 'NETWORK' : 'HTTP_' + status, retryAt = null } = {},
  ) {
    super(message);
    Object.assign(this, { status, code, retryAt });
  }
}

export class DataSources {
  #records = new Map();
  #jobs = new Map();
  #health = new Map();

  constructor({ now = Date.now, publish = () => {} } = {}) {
    Object.assign(this, { now, publish });
  }

  status(id) {
    return this.#health.get(id);
  }
  record(id, key) {
    return this.#records.get(id)?.get(key) || null;
  }

  seed(id, key, record) {
    let records = this.#records.get(id);
    if (!records) this.#records.set(id, (records = new Map()));
    records.delete(key);
    records.set(key, record);
    while (records.size > 5) records.delete(records.keys().next().value);
  }

  publishStatus(id, key, status) {
    const next = { id, key, ...status };
    this.#health.set(id, next);
    this.publish(next);
  }

  load(id, key, { ttl, force = false, load }) {
    const current = this.#jobs.get(id),
      now = this.now();
    if (current?.key === key) return current.promise;
    const cached = this.record(id, key),
      health = this.status(id);
    if (!force && cached && cached.fetched + ttl > now)
      return Promise.resolve({ state: 'cached', record: cached });
    if (health?.retryAt > now && (!force || ['limited', 'denied'].includes(health.state)))
      return Promise.resolve({
        state: cached ? 'stale' : 'backoff',
        record: cached,
        error: health.error,
      });
    current?.controller.abort();
    const controller = new AbortController();
    const job = { key, controller, promise: null };
    const failures = force ? 0 : health?.failures || 0;
    this.publishStatus(id, key, {
      state: cached ? 'refreshing' : 'loading',
      fetched: cached?.fetched || null,
      failures,
    });
    job.promise = Promise.resolve()
      .then(() =>
        load({
          signal: controller.signal,
          isCurrent: () => this.#jobs.get(id) === job && !controller.signal.aborted,
        }),
      )
      .then(
        (result) => {
          if (this.#jobs.get(id) !== job || controller.signal.aborted || !result)
            return { state: 'canceled', record: null };
          const record = { ...result, fetched: result.fetched ?? this.now() };
          this.seed(id, key, record);
          const state = record.state || 'ok';
          this.publishStatus(id, key, {
            state,
            fetched: record.fetched,
            observed: record.observed ?? null,
            failures: 0,
          });
          return { state, record };
        },
        (error) => {
          if (controller.signal.aborted || this.#jobs.get(id) !== job)
            return { state: 'canceled', record: null };
          const failure = normalizeError(error, id);
          const state =
            failure.status === 429
              ? 'limited'
              : failure.status === 403
                ? 'denied'
                : failure.code === 'COVERAGE'
                  ? 'coverage'
                  : 'error';
          const fallback =
            this.now() +
            (state === 'denied' ? 1800000 : Math.min(600000, 15000 * 2 ** Math.min(6, failures)));
          const retryAt = Number.isFinite(error?.retryAt)
            ? Math.max(this.now() + 5000, error.retryAt)
            : fallback;
          this.publishStatus(id, key, {
            state,
            fetched: cached?.fetched ?? null,
            error: failure,
            retryAt,
            failures: failures + 1,
          });
          return { state: cached ? 'stale' : state, record: cached, error: failure, retryAt };
        },
      )
      .finally(() => {
        if (this.#jobs.get(id) === job) this.#jobs.delete(id);
      });
    this.#jobs.set(id, job);
    return job.promise;
  }

  cancel(predicate = () => true) {
    for (const [id, job] of this.#jobs)
      if (predicate(id, job.key)) {
        job.controller.abort();
        this.#jobs.delete(id);
        if (['loading', 'refreshing'].includes(this.status(id)?.state))
          this.publishStatus(id, job.key, { state: 'idle' });
      }
  }

  clear() {
    this.cancel();
    this.#records.clear();
    this.#health.clear();
  }
}

export class PublicHttp {
  #limits = new Map();
  #inFlight = new Map();

  constructor({
    gateway,
    allowGateway,
    fetch = (...args) => globalThis.fetch(...args),
    now = Date.now,
    report = () => {},
  } = {}) {
    Object.assign(this, { gateway, allowGateway, fetch, now, report });
  }

  request(url, { signal, kind = 'json', timeout = 12000, directOnly = false } = {}) {
    const target = new URL(url);
    if (target.protocol !== 'https:' || target.username || target.password || target.hash)
      return Promise.reject(errorWith('UNSUPPORTED', '資料源須使用無內嵌密碼的 HTTPS URL'));
    const key = kind + ':' + directOnly + ':' + target.href;
    if (!signal && this.#inFlight.has(key)) return this.#inFlight.get(key);
    const pending = this.#request(target, { signal, kind, timeout, directOnly });
    if (signal) return pending;
    const shared = pending.finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, shared);
    return shared;
  }

  async #request(target, { signal, kind, timeout, directOnly }) {
    const cutoff = this.#limits.get(target.hostname);
    if (cutoff?.retryAt > this.now()) throw cutoff;
    const gateway = this.gateway?.();
    let proxy = null;
    if (!directOnly && gateway && this.allowGateway?.(target))
      try {
        proxy = new URL(gateway);
        if (proxy.protocol !== 'https:' || proxy.username || proxy.password) proxy = null;
        else proxy.search = new URLSearchParams({ url: target.href });
      } catch {}
    const started = this.now();
    for (const endpoint of [target, ...(proxy ? [proxy] : [])]) {
      const controller = new AbortController();
      const abort = () => controller.abort();
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, timeout);
      try {
        const response = await this.fetch(endpoint.href, {
          credentials: 'omit',
          signal: controller.signal,
        });
        if (!response.ok) {
          const status = response.status;
          const retryAt =
            retryAfter(response.headers.get('Retry-After'), this.now()) ??
            ([403, 429].includes(status) ? this.now() + (status === 403 ? 1800000 : 120000) : null);
          const failure = new ProviderError('HTTP ' + status, { status, retryAt });
          if ([403, 429].includes(status)) this.#limits.set(target.hostname, failure);
          throw failure;
        }
        const length = Number(response.headers.get('Content-Length'));
        const maximum = kind === 'image' ? 8 * 1024 * 1024 : 2 * 1024 * 1024;
        if (length > maximum) throw errorWith('RESPONSE_SIZE', '資料超過大小上限');
        const limit = await readLimited(response, maximum);
        let value;
        if (kind === 'image') {
          const type = response.headers.get('Content-Type')?.split(';')[0];
          if (!/^image\/(png|jpeg|gif|webp|bmp|avif)$/.test(type || ''))
            throw errorWith('SCHEMA', '資料源未回傳支援的影像');
          value = new Blob(limit, { type });
        } else {
          const text = await new Blob(limit).text();
          value = kind === 'text' ? text : JSON.parse(text);
        }
        this.report({
          provider: target.hostname,
          kind,
          status: 200,
          ms: this.now() - started,
          via: endpoint === target ? 'direct' : 'gateway',
        });
        return value;
      } catch (error) {
        // CORS/network failures may use the configured transport. Explicit HTTP failures stay with the provider.
        if (endpoint === target && proxy && error instanceof TypeError && !controller.signal.aborted)
          continue;
        const failure =
          controller.signal.aborted && !signal?.aborted ? errorWith('TIMEOUT', '請求逾時') : error;
        this.report({
          provider: target.hostname,
          kind,
          status: failure?.status ?? failure?.code ?? 'ERROR',
          ms: this.now() - started,
        });
        throw failure;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
      }
    }
    throw new ProviderError('無法讀取資料源');
  }
}

export async function readLimited(response, maximum) {
  const reader = response.body?.getReader();
  if (!reader) throw errorWith('SCHEMA', '資料源回應為空');
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        await reader.cancel();
        throw errorWith('RESPONSE_SIZE', '資料超過大小上限');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw errorWith('SCHEMA', '資料源回應為空');
  return chunks;
}
