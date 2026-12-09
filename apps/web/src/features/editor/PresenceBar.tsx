import { useEffect, useState } from 'react';
import type { AwarenessUser } from '@collab/shared';
import type { CollabProvider } from './collab-provider';
import { collectPresence, initialsOf } from './presence';

const MAX_SHOWN = 5;

const sameUsers = (a: AwarenessUser[], b: AwarenessUser[]) =>
  a.length === b.length && a.every((user, i) => user.id === b[i]?.id && user.name === b[i]?.name);

function Avatar({ user }: { user: AwarenessUser }) {
  return (
    <li
      title={user.name}
      className="-ml-2 first:ml-0 flex size-8 items-center justify-center overflow-hidden rounded-full border-2 border-white text-xs font-semibold text-white"
      style={{ backgroundColor: user.color }}
    >
      {user.avatarUrl ? (
        <img
          src={user.avatarUrl}
          alt=""
          className="size-full object-cover"
          referrerPolicy="no-referrer"
        />
      ) : (
        initialsOf(user.name)
      )}
      <span className="sr-only">{user.name}</span>
    </li>
  );
}

/** The other people in the document right now. */
export function PresenceBar({
  provider,
  selfUserId,
}: {
  provider: CollabProvider;
  selfUserId: string;
}) {
  const [users, setUsers] = useState<AwarenessUser[]>([]);

  useEffect(() => {
    const refresh = () => {
      const next = collectPresence(provider.awareness.getStates(), selfUserId);
      setUsers((previous) => (sameUsers(previous, next) ? previous : next));
    };
    refresh();
    provider.awareness.on('change', refresh);
    return () => provider.awareness.off('change', refresh);
  }, [provider, selfUserId]);

  if (users.length === 0) return null;

  const shown = users.slice(0, MAX_SHOWN);
  const hidden = users.length - shown.length;

  return (
    <ul aria-label="People in this document" className="flex items-center">
      {shown.map((user) => (
        <Avatar key={user.id} user={user} />
      ))}
      {hidden > 0 && (
        <li className="-ml-2 flex size-8 items-center justify-center rounded-full border-2 border-white bg-paper text-xs font-semibold text-ink-soft">
          +{hidden}
        </li>
      )}
    </ul>
  );
}
