/** At most one job waits. The active job owns the device until its final stage returns. */
export class RefreshQueue {
  pending = null;
  active = null;

  constructor({ ready, changed = () => {}, now = Date.now }) {
    this.ready = ready;
    this.changed = changed;
    this.now = now;
  }

  enqueue(job) {
    if (this.pending && job.auto && !this.pending.auto) return Promise.resolve(false);
    if (this.pending && this.pending.key === job.key && job.auto && this.pending.auto)
      return this.pending.result;
    if (this.pending) this.cancelPending();
    const waiting = { ...job };
    waiting.result = new Promise((resolve) => (waiting.resolve = resolve));
    this.pending = waiting;
    this.changed(this);
    this.drain();
    return waiting.result;
  }

  cancelPending(test = () => true) {
    if (!this.pending || !test(this.pending)) return;
    const canceled = this.pending;
    this.pending = null;
    canceled.resolve(false);
    this.changed(this);
  }

  drain() {
    if (!this.pending || this.active) return;
    const job = this.pending;
    if ((job.expires ?? Infinity) <= this.now() || job.valid?.() === false) {
      this.cancelPending();
      return;
    }
    if (!this.ready(job)) return;
    this.pending = null;
    this.active = job;
    this.changed(this);
    Promise.resolve()
      .then(() => (job.valid?.() === false ? false : job.run()))
      .then(
        (result) => job.resolve(result),
        (error) => {
          job.onError?.(error);
          job.resolve(false);
        },
      )
      .finally(() => {
        this.active = null;
        this.changed(this);
        this.drain();
      });
  }
}

export class LatencyEstimate {
  observed = 0;
  sample(milliseconds) {
    if (!(milliseconds > 0)) return;
    this.observed = this.observed ? this.observed * 0.75 + milliseconds * 0.25 : milliseconds;
  }
  lead() {
    return Math.min(120000, Math.max(12000, this.observed + 10000));
  }
}

export function protectionSeconds(preset, custom) {
  if (preset === 'conservative') return 90;
  if (preset === 'standard') return 60;
  if (preset === 'experimental') return 45;
  return Math.min(180, Math.max(45, Math.round(Number(custom) || 60)));
}
