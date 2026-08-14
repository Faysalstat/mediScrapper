import { config } from '../config/index.js';
import { randomJitterMs, sleep } from '../utils/jitter.js';

/**
 * Single shared throttle gate (NFR2). Every navigation must `await throttle()` first.
 * Requests are serialized through a promise chain so concurrent callers still respect the
 * minimum interval + jitter rather than racing each other.
 */
class RateLimiter {
  private queue: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;

  async throttle(): Promise<void> {
    const runNext = this.queue.then(async () => {
      const now = Date.now();
      const elapsed = now - this.lastRequestAt;
      const wait = Math.max(0, config.RATE_LIMIT_MIN_INTERVAL_MS - elapsed) + randomJitterMs(config.RATE_LIMIT_JITTER_MS);
      if (wait > 0) {
        await sleep(wait);
      }
      this.lastRequestAt = Date.now();
    });
    this.queue = runNext.catch(() => undefined);
    return runNext;
  }
}

export const rateLimiter = new RateLimiter();
