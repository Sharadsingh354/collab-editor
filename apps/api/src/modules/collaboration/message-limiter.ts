/**
 * A token bucket: `burst` messages may be sent at once, refilled at `ratePerSecond`. One bucket per
 * connection caps how fast a single client can make the server work.
 */
export class TokenBucket {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private readonly ratePerSecond: number,
    private readonly burst: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = burst;
    this.lastRefill = now();
  }

  /** Spends one token. Returns false when the budget is exhausted. */
  tryTake(): boolean {
    const current = this.now();
    const elapsedSeconds = Math.max(0, current - this.lastRefill) / 1000;
    this.tokens = Math.min(this.burst, this.tokens + elapsedSeconds * this.ratePerSecond);
    this.lastRefill = current;

    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}
