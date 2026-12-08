import type { Clock } from '@innboard/application';

/** A sliding-window limiter, in memory (API §28). Keys are things like a remote address. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly options: { max: number; windowMs: number; clock: Clock }) {}

  /** Records an attempt and says whether it is allowed. */
  allow(key: string): boolean {
    const now = this.options.clock.now().getTime();
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < this.options.windowMs);
    if (recent.length >= this.options.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    this.sweep(now);
    return true;
  }

  /** Forgets keys whose attempts are all old, so the map does not grow without bound. */
  private sweep(now: number): void {
    if (this.hits.size < 500) return;
    for (const [key, times] of this.hits) {
      if (times.every((at) => now - at >= this.options.windowMs)) this.hits.delete(key);
    }
  }
}
