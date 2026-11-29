const MINUTE = 60000;
export const clamp = (value, a, b, fallback) =>
  value !== '' && value != null && Number.isFinite(Number(value))
    ? Math.min(b, Math.max(a, Math.round(Number(value))))
    : fallback;

export function nextBoundary(now, minutes) {
  const interval = Math.max(1, minutes) * MINUTE;
  return Math.floor(now / interval) * interval + interval;
}

export function nextClockSlot(now, times) {
  const date = new Date(now);
  const slots = String(times)
    .split(/[,\s]+/)
    .flatMap((part) => {
      const match = /^(\d\d?):([0-5]\d)$/.exec(part);
      return match && Number(match[1]) < 24 ? [[Number(match[1]), Number(match[2])]] : [];
    });
  if (!slots.length) return nextBoundary(now, 30);
  const candidates = [];
  for (const offset of [0, 1])
    for (const [hour, minute] of slots) {
      const due = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate() + offset,
        hour,
        minute,
      ).getTime();
      if (due > now) candidates.push(due);
    }
  return Math.min(...candidates);
}

export function eligibleAt(entry, time, { rain = 'unknown' } = {}) {
  if (!entry.enabled) return false;
  const local = new Date(time),
    hour = local.getHours(),
    day = local.getDay();
  const night = hour >= 23 || hour < 7,
    weekend = day === 0 || day === 6;
  return entry.when === 'night'
    ? night
    : entry.when === 'day'
      ? !night
      : entry.when === 'weekday'
        ? !weekend
        : entry.when === 'weekend'
          ? weekend
          : entry.when === 'rain'
            ? rain === 'echoes'
            : true;
}

export class Playlist {
  constructor(random = Math.random) {
    this.random = random;
    this.current = null;
    this.due = 0;
    this.step = 0;
    this.shuffleKey = '';
    this.shuffleOrder = [];
  }

  jump(direction) {
    this.step = direction < 0 ? -1 : 1;
  }
  reset() {
    this.current = null;
    this.due = 0;
    this.step = 0;
    this.shuffleKey = '';
  }

  order(entries, now, context) {
    return entries.filter((entry) => eligibleAt(entry, now, context));
  }

  plan(entries, now, { available = () => true, shuffle = false, loop = true, ...context } = {}) {
    const ordered = this.order(entries, now, context);
    const index = ordered.findIndex((entry) => entry.id === this.current);
    const current = ordered[index];
    const direction = this.step || 1;
    let candidates = [];
    if (ordered.length) {
      const start = index < 0 ? (direction > 0 ? 0 : ordered.length - 1) : index + direction;
      for (let i = 0; i < ordered.length; i++) {
        const n = start + i * direction;
        if ((n < 0 || n >= ordered.length) && !loop && !this.step) break;
        candidates.push(ordered[(n + ordered.length) % ordered.length]);
      }
      if (shuffle && !this.step && candidates.length > 1) {
        candidates = this.shuffled(candidates.filter((entry) => entry !== current));
      }
    }
    const next = candidates.find(available);
    if (!this.step && current && available(current) && now < this.due)
      return { entry: current, next, changed: false, prefetch: candidates.slice(0, 2) };
    if (!next && !(current && available(current)))
      return { entry: null, next: null, changed: false, prefetch: candidates.slice(0, 3) };
    if (!next) {
      this.step = 0;
      return { entry: current, next: null, changed: false, ended: !loop, prefetch: [] };
    }
    return { entry: next, next: undefined, changed: true, prefetch: candidates.slice(0, 3) };
  }

  shuffled(candidates) {
    const key = JSON.stringify([this.current, candidates.map((entry) => entry.id)]);
    if (key !== this.shuffleKey) {
      this.shuffleKey = key;
      this.shuffleOrder = candidates.map((entry) => entry.id);
      for (let i = this.shuffleOrder.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.shuffleOrder[i], this.shuffleOrder[j]] = [this.shuffleOrder[j], this.shuffleOrder[i]];
      }
    }
    const byId = new Map(candidates.map((entry) => [entry.id, entry]));
    return this.shuffleOrder.map((id) => byId.get(id));
  }

  activate(entry, now) {
    this.step = 0;
    this.current = entry.id;
    this.due = now + entry.dwell * MINUTE;
  }
}

export class ForegroundLoop {
  #timer = null;
  #started = false;

  constructor(tick, visible = () => !document.hidden) {
    this.tick = tick;
    this.visible = visible;
  }
  start() {
    if (!this.#started) {
      this.#started = true;
      this.wake();
    }
  }
  stop() {
    this.#started = false;
    clearTimeout(this.#timer);
    this.#timer = null;
  }
  wake() {
    clearTimeout(this.#timer);
    this.#timer = null;
    if (!this.#started || !this.visible()) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      if (!this.#started || !this.visible()) return;
      try {
        this.tick(Date.now());
      } finally {
        if (this.#timer === null && this.#started && this.visible())
          this.#timer = setTimeout(() => this.wake(), 1000);
      }
    }, 0);
  }
}
