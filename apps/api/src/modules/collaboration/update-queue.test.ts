import { describe, expect, it } from 'vitest';
import { UpdateQueue } from './update-queue';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const bytes = (...values: number[]) => Uint8Array.from(values);
const merge = (updates: Uint8Array[]) => Uint8Array.from(updates.flatMap((u) => [...u]));
const options = { debounceMs: 5, retryBaseMs: 10, retryMaxMs: 40 };

function recorder() {
  const log: string[] = [];
  const writes: number[][] = [];
  return { log, writes };
}

describe('UpdateQueue', () => {
  it('writes updates that arrive close together as one merged row', async () => {
    const { writes } = recorder();
    const queue = new UpdateQueue(options, {
      append: async (u) => void writes.push([...u]),
      merge,
      onFailure: () => {},
    });
    queue.enqueue(bytes(1));
    queue.enqueue(bytes(2));
    queue.enqueue(bytes(3));
    await wait(30);
    expect(writes).toEqual([[1, 2, 3]]);
    queue.stop();
  });

  it('passes a lone update through without merging', async () => {
    const { writes } = recorder();
    const queue = new UpdateQueue(options, {
      append: async (u) => void writes.push([...u]),
      merge: () => bytes(99),
      onFailure: () => {},
    });
    queue.enqueue(bytes(7));
    await wait(30);
    expect(writes).toEqual([[7]]);
    queue.stop();
  });

  it('confirms immediately when nothing is waiting to be written', () => {
    const queue = new UpdateQueue(options, {
      append: async () => {},
      merge,
      onFailure: () => {},
    });
    let confirmed = false;
    queue.whenPersisted(() => (confirmed = true));
    expect(confirmed).toBe(true);
    queue.stop();
  });

  it('confirms only after the database accepted the update', async () => {
    const { log } = recorder();
    let release: () => void = () => {};
    const queue = new UpdateQueue(options, {
      append: () =>
        new Promise<void>((resolve) => {
          log.push('write-started');
          release = () => {
            log.push('write-finished');
            resolve();
          };
        }),
      merge,
      onFailure: () => {},
    });

    queue.enqueue(bytes(1));
    queue.whenPersisted(() => log.push('confirmed'));
    await wait(10);
    expect(log).toEqual(['write-started']);
    release();
    await wait(10);
    expect(log).toEqual(['write-started', 'write-finished', 'confirmed']);
    queue.stop();
  });

  it('does not let a write already in flight confirm a later request', async () => {
    const { log } = recorder();
    const releases: Array<() => void> = [];
    const queue = new UpdateQueue(options, {
      append: (u) =>
        new Promise<void>((resolve) => {
          log.push(`write:${[...u].join(',')}`);
          releases.push(resolve);
        }),
      merge,
      onFailure: () => {},
    });

    queue.enqueue(bytes(1));
    await wait(15); // first write is now in flight
    queue.enqueue(bytes(2));
    queue.whenPersisted(() => log.push('confirmed'));

    releases[0]?.();
    await wait(15);
    // The first write finished, but it did not contain update 2, so no confirmation yet.
    expect(log).toEqual(['write:1', 'write:2']);

    releases[1]?.();
    await wait(15);
    expect(log).toEqual(['write:1', 'write:2', 'confirmed']);
    queue.stop();
  });

  it('keeps updates when a write fails, reports it, retries, then confirms', async () => {
    const { writes } = recorder();
    const failures: number[] = [];
    let calls = 0;
    const queue = new UpdateQueue(options, {
      append: async (u) => {
        calls++;
        if (calls <= 2) throw new Error('database down');
        writes.push([...u]);
      },
      merge,
      onFailure: (_error, attempt) => failures.push(attempt),
    });

    let confirmed = false;
    queue.enqueue(bytes(1));
    queue.enqueue(bytes(2));
    queue.whenPersisted(() => (confirmed = true));

    await wait(15);
    expect(confirmed).toBe(false);
    expect(queue.hasUnsaved).toBe(true);

    await wait(120);
    expect(failures).toEqual([1, 2]);
    expect(writes).toEqual([[1, 2]]);
    expect(confirmed).toBe(true);
    expect(queue.hasUnsaved).toBe(false);
    queue.stop();
  });

  it('does not write after it has been stopped', async () => {
    const { writes } = recorder();
    const queue = new UpdateQueue(options, {
      append: async (u) => void writes.push([...u]),
      merge,
      onFailure: () => {},
    });
    queue.enqueue(bytes(1));
    queue.stop();
    queue.enqueue(bytes(2));
    await wait(30);
    expect(writes).toEqual([]);
  });
});
