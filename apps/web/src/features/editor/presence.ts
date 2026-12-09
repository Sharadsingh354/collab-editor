import { awarenessUserSchema, type AwarenessUser } from '@collab/shared';

/**
 * Turns the awareness states (client id -> state) into the list of people shown at the top of the
 * document. One person with several tabs appears once, and you never see yourself in the list.
 */
export function collectPresence(
  states: ReadonlyMap<number, unknown>,
  selfUserId: string,
): AwarenessUser[] {
  const people = new Map<string, AwarenessUser>();

  for (const state of states.values()) {
    if (typeof state !== 'object' || state === null || !('user' in state)) continue;
    const parsed = awarenessUserSchema.safeParse((state as { user: unknown }).user);
    if (!parsed.success || parsed.data.id === selfUserId) continue;
    people.set(parsed.data.id, parsed.data);
  }

  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}
