import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, describe, expect, it } from 'vitest';
import { TEST_REDIS_URL } from '../../../test/test-config';
import { createRedisBus } from './bus';
import { createRedisTicketStore } from './ticket-store';

const redis = new Redis(TEST_REDIS_URL);
const subscriber = redis.duplicate();
const prefix = `test:${randomUUID()}:`;

afterAll(async () => {
  const keys = await redis.keys(`${prefix}*`);
  if (keys.length > 0) await redis.del(...keys);
  redis.disconnect();
  subscriber.disconnect();
});

describe('Redis ticket store', () => {
  const claim = { userId: 'user-1', documentId: 'doc-1' };

  it('returns the claim exactly once', async () => {
    const store = createRedisTicketStore(redis, { prefix });
    const { ticket } = await store.issue(claim);
    expect(await store.consume(ticket)).toEqual(claim);
    expect(await store.consume(ticket)).toBeUndefined();
  });

  it('lets only one of two simultaneous attempts use a ticket', async () => {
    const store = createRedisTicketStore(redis, { prefix });
    const { ticket } = await store.issue(claim);
    const results = await Promise.all([store.consume(ticket), store.consume(ticket)]);
    expect(results.filter((result) => result !== undefined)).toHaveLength(1);
  });

  it('stores a hash rather than the ticket, with an expiry', async () => {
    const store = createRedisTicketStore(redis, { prefix, ttlSeconds: 30 });
    const { ticket } = await store.issue(claim);
    const keys = await redis.keys(`${prefix}*`);
    expect(keys.some((key) => key.includes(ticket))).toBe(false);

    const key = keys.find((candidate) => candidate.startsWith(prefix));
    const ttl = await redis.ttl(key ?? '');
    expect(ttl > 0 && ttl <= 30).toBe(true);
  });

  it('rejects tickets it never issued', async () => {
    const store = createRedisTicketStore(redis, { prefix });
    expect(await store.consume('made-up')).toBeUndefined();
  });
});

describe('Redis bus', () => {
  it('delivers a published message to a subscriber, and stops after unsubscribe', async () => {
    const bus = createRedisBus(redis, subscriber);
    const channel = `${prefix}channel`;
    const received: string[] = [];
    const unsubscribe = await bus.subscribe(channel, (message) => received.push(message));

    await redis.publish(channel, 'first');
    for (let i = 0; i < 100 && received.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(received).toEqual(['first']);

    await unsubscribe();
    await redis.publish(channel, 'second');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(received).toEqual(['first']);
  });
});
