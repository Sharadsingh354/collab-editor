import type { VersionSummary } from '@collab/shared';

export interface VersionLabel {
  title: string;
  subtitle: string;
}

export function formatVersionDate(iso: string): string {
  return new Date(iso).toLocaleString('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * The wording for one entry in the history list. `findVersion` looks up another version in the
 * same list, so a restore can say which version it brought back.
 */
export function describeVersion(
  version: VersionSummary,
  findVersion: (id: string) => VersionSummary | undefined,
  formatDate: (iso: string) => string = formatVersionDate,
): VersionLabel {
  const when = formatDate(version.createdAt);
  const who = version.author?.displayName;

  switch (version.reason) {
    case 'auto':
      return { title: when, subtitle: who ? `Last edited by ${who}` : 'Automatic version' };

    case 'before_restore':
      return {
        title: 'Before a restore',
        subtitle: who ? `${when} · ${who} restored an older version` : when,
      };

    case 'restored': {
      const source = version.restoredFromId ? findVersion(version.restoredFromId) : undefined;
      return {
        title: source
          ? `Restored from ${formatDate(source.createdAt)}`
          : 'Restored an older version',
        subtitle: who ? `${when} · ${who}` : when,
      };
    }
  }
}
