import { describe, expect, it } from 'vitest';
import { TokenBucket } from './message-limiter';

describe('TokenBucket', () => {
  it('allows a burst and then refuses', () => {
    const clock = 0;
    const bucket = new TokenBucket(10, 5, () => clock);
    const results = Array.from({ length: 7 }, () => bucket.tryTake());
    expect(results).toEqual([true, true, true, true, true, false, false]);
  });

  it('refills at the configured rate', () => {
    let clock = 0;
    const bucket = new TokenBucket(10, 5, () => clock);
    for (let i = 0; i < 5; i++) bucket.tryTake();
    expect(bucket.tryTake()).toBe(false);

    clock += 100; // 0.1 s at 10/s is one token
    expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);
  });

  it('never holds more than the burst, however long it sits idle', () => {
    let clock = 0;
    const bucket = new TokenBucket(10, 3, () => clock);
    clock += 60_000;
    const results = Array.from({ length: 5 }, () => bucket.tryTake());
    expect(results).toEqual([true, true, true, false, false]);
  });

  it('allows a steady stream at or below the rate', () => {
    let clock = 0;
    const bucket = new TokenBucket(20, 2, () => clock);
    for (let i = 0; i < 200; i++) {
      clock += 50; // 20 per second exactly
      expect(bucket.tryTake()).toBe(true);
    }
  });

  it('copes with a clock that moves backwards', () => {
    let clock = 1_000;
    const bucket = new TokenBucket(10, 2, () => clock);
    bucket.tryTake();
    clock = 500;
    expect(bucket.tryTake()).toBe(true);
  });
});
