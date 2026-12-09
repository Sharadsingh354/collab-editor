import { describe, expect, it } from 'vitest';
import type { VersionSummary } from '@collab/shared';
import { describeVersion } from './version-labels';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const ada = { id: id(9), displayName: 'Ada' };
const make = (overrides: Partial<VersionSummary>): VersionSummary => ({
  id: id(1),
  createdAt: '2026-03-01T09:00:00.000Z',
  reason: 'auto',
  author: ada,
  restoredFromId: null,
  ...overrides,
});
const format = (iso: string) => `<${iso.slice(0, 16)}>`;
const none = () => undefined;

describe('describeVersion', () => {
  it('titles an automatic version by its time and credits the last editor', () => {
    expect(describeVersion(make({}), none, format)).toEqual({
      title: '<2026-03-01T09:00>',
      subtitle: 'Last edited by Ada',
    });
  });

  it('copes with an unknown author', () => {
    expect(describeVersion(make({ author: null }), none, format).subtitle).toBe(
      'Automatic version',
    );
  });

  it('explains a safety copy made before a restore', () => {
    const label = describeVersion(make({ reason: 'before_restore' }), none, format);
    expect(label.title).toBe('Before a restore');
    expect(label.subtitle).toBe('<2026-03-01T09:00> · Ada restored an older version');
  });

  it('says which version a restore brought back, when it is in the list', () => {
    const source = make({ id: id(2), createdAt: '2026-02-27T15:30:00.000Z' });
    const restored = make({ reason: 'restored', restoredFromId: id(2) });
    const label = describeVersion(
      restored,
      (wanted) => (wanted === source.id ? source : undefined),
      format,
    );
    expect(label.title).toBe('Restored from <2026-02-27T15:30>');
    expect(label.subtitle).toBe('<2026-03-01T09:00> · Ada');
  });

  it('falls back gracefully when the original version is gone', () => {
    const restored = make({ reason: 'restored', restoredFromId: id(2) });
    expect(describeVersion(restored, none, format).title).toBe('Restored an older version');
    expect(describeVersion(make({ reason: 'restored' }), none, format).title).toBe(
      'Restored an older version',
    );
  });
});
