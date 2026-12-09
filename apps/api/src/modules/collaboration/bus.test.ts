import { describe, expect, it } from 'vitest';
import { createInProcessBus, decodeBusMessage, encodeBusMessage } from './bus';

describe('bus messages', () => {
  it('round-trips each kind', () => {
    const messages = [
      { kind: 'update', from: 'a', update: 'AAEC' },
      { kind: 'awareness', from: 'a', update: 'AAEC' },
      { kind: 'sync1', from: 'a', stateVector: 'AAA=' },
      { kind: 'revoke', from: 'a' },
      { kind: 'revoke', from: 'a', userId: 'user-1' },
      { kind: 'revoke', from: 'a', userId: 'user-1', code: 4410 },
    ] as const;
    for (const message of messages) {
      expect(decodeBusMessage(encodeBusMessage(message))).toEqual(message);
    }
  });

  it('rejects anything malformed instead of throwing', () => {
    expect(decodeBusMessage('not json')).toBeUndefined();
    expect(decodeBusMessage('null')).toBeUndefined();
    expect(decodeBusMessage('{"kind":"update"}')).toBeUndefined();
    expect(decodeBusMessage('{"kind":"update","from":"a"}')).toBeUndefined();
    expect(decodeBusMessage('{"kind":"mystery","from":"a"}')).toBeUndefined();
    expect(decodeBusMessage('{"kind":"revoke","from":"a","userId":5}')).toBeUndefined();
    expect(decodeBusMessage('{"kind":"revoke","from":"a","code":1000}')).toBeUndefined();
    expect(decodeBusMessage('{"kind":"revoke","from":"a","code":"4403"}')).toBeUndefined();
  });
});

describe('in-process bus', () => {
  it('delivers to every subscriber on the channel, and only that channel', async () => {
    const bus = createInProcessBus();
    const got: string[] = [];
    await bus.subscribe('c1', (m) => got.push(`one:${m}`));
    await bus.subscribe('c1', (m) => got.push(`two:${m}`));
    await bus.subscribe('c2', (m) => got.push(`other:${m}`));

    await bus.publish('c1', 'hello');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(got.sort()).toEqual(['one:hello', 'two:hello']);
  });

  it('stops delivering after unsubscribe', async () => {
    const bus = createInProcessBus();
    const got: string[] = [];
    const unsubscribe = await bus.subscribe('c', (m) => got.push(m));
    await unsubscribe();
    await bus.publish('c', 'late');
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(got).toEqual([]);
  });
});
