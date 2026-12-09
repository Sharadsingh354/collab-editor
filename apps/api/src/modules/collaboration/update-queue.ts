export interface UpdateQueueOptions {
  /** How long to gather updates before writing them as one row. */
  debounceMs: number;
  retryBaseMs: number;
  retryMaxMs: number;
}

export interface UpdateQueueDeps {
  /** Durably stores one (possibly merged) update. Rejects if the write fails. */
  append: (update: Uint8Array) => Promise<void>;
  /** Combines several updates into one equivalent update. */
  merge: (updates: Uint8Array[]) => Uint8Array;
  onFailure: (error: unknown, attempt: number) => void;
  /** Called after each successful write. */
  onFlushed?: () => void;
}

/**
 * Batches a document's updates into few database writes and tells callers when their updates are
 * durable. A failed write keeps the updates in memory and retries with backoff: an update is only
 * ever dropped from the queue after the database accepted it.
 */
export class UpdateQueue {
  private pending: Uint8Array[] = [];
  private waiters: Array<() => void> = [];
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private rerun = false;
  private failures = 0;
  private stopped = false;

  constructor(
    private readonly options: UpdateQueueOptions,
    private readonly deps: UpdateQueueDeps,
  ) {}

  /** True while any update has not yet been confirmed written. */
  get hasUnsaved(): boolean {
    return this.pending.length > 0 || this.running !== undefined;
  }

  enqueue(update: Uint8Array): void {
    if (this.stopped) return;
    this.pending.push(update);
    // While the database is failing, the retry timer decides when to try again.
    if (this.failures === 0) this.schedule(this.options.debounceMs);
  }

  /**
   * Runs `callback` once every update enqueued before this call has been written. Runs right away
   * if nothing is waiting to be written.
   */
  whenPersisted(callback: () => void): void {
    if (!this.hasUnsaved && this.waiters.length === 0) {
      callback();
      return;
    }
    this.waiters.push(callback);
    if (this.failures === 0) void this.flush();
  }

  /** Writes everything pending now. Resolves when the queue has drained or a write has failed. */
  flush(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running;
    }
    this.clearTimer();
    this.running = this.run().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  stop(): void {
    this.stopped = true;
    this.clearTimer();
  }

  private async run(): Promise<void> {
    do {
      this.rerun = false;
      // Everything enqueued before this point is in `batch`; waiters registered so far are covered
      // by it. Anything arriving during the write is handled by the next pass.
      const batch = this.pending;
      const waiters = this.waiters;
      this.pending = [];
      this.waiters = [];

      if (batch.length > 0) {
        try {
          const [only] = batch;
          await this.deps.append(batch.length === 1 && only ? only : this.deps.merge(batch));
        } catch (error) {
          this.pending = [...batch, ...this.pending];
          this.waiters = [...waiters, ...this.waiters];
          this.failures += 1;
          this.deps.onFailure(error, this.failures);
          this.scheduleRetry();
          return;
        }
        this.failures = 0;
        this.deps.onFlushed?.();
      }

      for (const waiter of waiters) waiter();
    } while (this.rerun);
  }

  private schedule(delayMs: number): void {
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, delayMs);
    this.timer.unref?.();
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    this.clearTimer();
    const delay = Math.min(
      this.options.retryBaseMs * 2 ** (this.failures - 1),
      this.options.retryMaxMs,
    );
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, delay);
    this.timer.unref?.();
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
