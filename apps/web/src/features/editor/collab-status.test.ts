import { describe, expect, it } from 'vitest';
import { backoffDelay, describeSync, SaveTracker } from './collab-status';

describe('describeSync', () => {
  it('shows "Saved" only when connected, synced and nothing is outstanding', () => {
    expect(describeSync({ connection: 'connected', synced: true, save: 'saved' })).toEqual({
      label: 'Saved',
      tone: 'ok',
    });
  });

  it('distinguishes saving, failing and still syncing', () => {
    expect(describeSync({ connection: 'connected', synced: true, save: 'saving' }).label).toBe(
      'Saving…',
    );
    expect(describeSync({ connection: 'connected', synced: true, save: 'failed' }).tone).toBe(
      'error',
    );
    expect(describeSync({ connection: 'connected', synced: false, save: 'saved' }).label).toBe(
      'Syncing…',
    );
  });

  it('warns that unsent changes are waiting when the connection is lost', () => {
    expect(describeSync({ connection: 'disconnected', synced: true, save: 'saving' }).label).toBe(
      'Offline. Changes will sync when you reconnect',
    );
    expect(describeSync({ connection: 'disconnected', synced: true, save: 'saved' }).label).toBe(
      'Reconnecting…',
    );
  });

  it('reports access and session problems as errors', () => {
    expect(describeSync({ connection: 'forbidden', synced: false, save: 'saved' }).tone).toBe(
      'error',
    );
    expect(describeSync({ connection: 'signed-out', synced: false, save: 'saved' }).tone).toBe(
      'error',
    );
    expect(describeSync({ connection: 'connecting', synced: false, save: 'saved' }).label).toBe(
      'Connecting…',
    );
  });
});

describe('SaveTracker', () => {
  it('starts saved, becomes saving on a change, and saved again once acknowledged', () => {
    const tracker = new SaveTracker();
    expect(tracker.state).toBe('saved');
    tracker.markLocalChange();
    expect(tracker.state).toBe('saving');
    tracker.acknowledge(tracker.localVersion);
    expect(tracker.state).toBe('saved');
  });

  it('stays saving when more changes were made after the acknowledged request', () => {
    const tracker = new SaveTracker();
    tracker.markLocalChange();
    const requested = tracker.localVersion;
    tracker.markLocalChange(); // typed more while the request was in flight
    tracker.acknowledge(requested);
    expect(tracker.state).toBe('saving');
    tracker.acknowledge(tracker.localVersion);
    expect(tracker.state).toBe('saved');
  });

  it('reports failure only while changes are outstanding, and clears it on success', () => {
    const tracker = new SaveTracker();
    tracker.markLocalChange();
    tracker.markFailed();
    expect(tracker.state).toBe('failed');
    tracker.acknowledge(tracker.localVersion);
    expect(tracker.state).toBe('saved');
    tracker.markLocalChange();
    expect(tracker.state).toBe('saving'); // the earlier failure does not linger
  });

  it('ignores a stale acknowledgement', () => {
    const tracker = new SaveTracker();
    tracker.markLocalChange();
    tracker.markLocalChange();
    tracker.acknowledge(2);
    tracker.acknowledge(1);
    expect(tracker.state).toBe('saved');
  });
});

describe('backoffDelay', () => {
  it('grows exponentially and is capped', () => {
    const middle = () => 0.5; // no jitter
    expect(backoffDelay(0, middle)).toBe(500);
    expect(backoffDelay(1, middle)).toBe(1000);
    expect(backoffDelay(3, middle)).toBe(4000);
    expect(backoffDelay(10, middle)).toBe(15000);
    expect(backoffDelay(50, middle)).toBe(15000);
  });

  it('stays within 25% of the base delay', () => {
    expect(backoffDelay(2, () => 0)).toBe(1500);
    expect(backoffDelay(2, () => 1)).toBe(2500);
  });
});
