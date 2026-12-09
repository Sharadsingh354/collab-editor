import { useEffect, useState, type FormEvent } from 'react';
import {
  shareDocumentSchema,
  SHAREABLE_ROLES,
  type DocumentSummary,
  type ShareableRole,
} from '@collab/shared';
import { Modal } from '@/components/Modal';
import { Button, Field, FormError } from '@/components/ui';
import { ApiRequestError } from '@/lib/api-client';
import { fieldErrorsFrom } from '@/lib/forms';
import {
  useChangeRole,
  useDisableLink,
  usePermissions,
  useRemovePerson,
  useSetLink,
  useShareDocument,
} from './use-sharing';

const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner',
  editor: 'Can edit',
  viewer: 'Can view',
};

const messageOf = (err: unknown, fallback: string) =>
  err instanceof ApiRequestError ? err.message : fallback;

function RoleSelect({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: ShareableRole;
  onChange: (role: ShareableRole) => void;
  disabled?: boolean;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as ShareableRole)}
      className="rounded-md border border-rule bg-white px-2 py-2 text-sm"
    >
      {SHAREABLE_ROLES.map((role) => (
        <option key={role} value={role}>
          {ROLE_LABELS[role]}
        </option>
      ))}
    </select>
  );
}

export function ShareDialog({
  document,
  open,
  onClose,
}: {
  document: DocumentSummary;
  open: boolean;
  onClose: () => void;
}) {
  const documentId = document.id;
  const permissions = usePermissions(documentId, open);
  const share = useShareDocument(documentId);
  const changeRole = useChangeRole(documentId);
  const remove = useRemovePerson(documentId);
  const setLink = useSetLink(documentId);
  const disableLink = useDisableLink(documentId);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ShareableRole>('viewer');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [linkRole, setLinkRole] = useState<ShareableRole>('viewer');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setEmail('');
      setErrors({});
      share.reset();
    }
    // Reset only when the dialog opens; the mutation object changes identity on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const link = permissions.data?.link ?? null;

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = shareDocumentSchema.safeParse({ email, role });
    if (!parsed.success) {
      setErrors(fieldErrorsFrom(parsed.error.issues));
      return;
    }
    setErrors({});
    share.mutate(parsed.data, { onSuccess: () => setEmail('') });
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      // Clipboard access can be refused; the field is selectable, so people can copy by hand.
    }
  }

  const shareFieldErrors = share.error instanceof ApiRequestError ? share.error.fields : {};
  const emailError = errors.email ?? shareFieldErrors.email;
  const listError = changeRole.error ?? remove.error ?? setLink.error ?? disableLink.error;

  return (
    <Modal open={open} title={`Share “${document.title}”`} size="lg" onClose={onClose}>
      <div className="space-y-8">
        <form onSubmit={submit} noValidate className="space-y-3">
          <h3 className="font-medium">Add people</h3>
          {share.isError && !emailError && (
            <FormError>{messageOf(share.error, 'Could not share. Try again.')}</FormError>
          )}
          <div className="flex items-start gap-2">
            <div className="flex-1">
              <Field
                label="Email address"
                type="email"
                autoComplete="off"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                error={emailError}
                hint="They need an account already."
              />
            </div>
            <div className="mt-6">
              <RoleSelect label="Access level" value={role} onChange={setRole} />
            </div>
            <Button type="submit" disabled={share.isPending} className="mt-6">
              {share.isPending ? 'Sharing…' : 'Share'}
            </Button>
          </div>
          {share.isSuccess && (
            <p role="status" className="text-sm text-ok">
              Shared with {share.data.user.displayName}.
            </p>
          )}
        </form>

        <section aria-labelledby="people-heading">
          <h3 id="people-heading" className="font-medium">
            People with access
          </h3>
          {listError && (
            <div className="mt-2">
              <FormError>{messageOf(listError, 'That did not work. Try again.')}</FormError>
            </div>
          )}
          {permissions.isPending && <p className="mt-2 text-sm text-ink-soft">Loading…</p>}
          {permissions.isError && (
            <div className="mt-2">
              <FormError>
                {messageOf(permissions.error, 'Could not load who has access.')}
              </FormError>
            </div>
          )}
          <ul className="mt-2 divide-y divide-rule border-y border-rule">
            {permissions.data?.permissions.map(({ user, role: personRole }) => (
              <li key={user.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{user.displayName}</p>
                  <p className="truncate text-sm text-ink-soft">{user.email}</p>
                </div>
                {personRole === 'owner' ? (
                  <span className="text-sm text-ink-soft">{ROLE_LABELS.owner}</span>
                ) : (
                  <div className="flex items-center gap-2">
                    <RoleSelect
                      label={`Access level for ${user.displayName}`}
                      value={personRole as ShareableRole}
                      disabled={changeRole.isPending}
                      onChange={(next) => changeRole.mutate({ userId: user.id, role: next })}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      className="px-3 py-1 text-sm"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(user.id)}
                      aria-label={`Remove ${user.displayName}`}
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="link-heading">
          <h3 id="link-heading" className="font-medium">
            Invite link
          </h3>
          {link ? (
            <div className="mt-2 space-y-3">
              <p className="text-sm text-ink-soft">
                Anyone with this link who is signed in can join. Turning it off stops new people
                joining; people who already joined keep their access until you remove them.
              </p>
              <div className="flex gap-2">
                <input
                  readOnly
                  aria-label="Invite link"
                  value={link.url}
                  onFocus={(event) => event.currentTarget.select()}
                  className="min-w-0 flex-1 rounded-md border border-rule bg-white px-3 py-2 text-sm"
                />
                <Button type="button" variant="secondary" onClick={() => copyLink(link.url)}>
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <RoleSelect
                  label="Access level for the link"
                  value={link.role}
                  disabled={setLink.isPending}
                  onChange={(next) => setLink.mutate(next)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={disableLink.isPending}
                  onClick={() => disableLink.mutate()}
                >
                  Turn off link
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-3">
              <RoleSelect
                label="Access level for the link"
                value={linkRole}
                onChange={setLinkRole}
              />
              <Button
                type="button"
                disabled={setLink.isPending}
                onClick={() => setLink.mutate(linkRole)}
              >
                {setLink.isPending ? 'Creating…' : 'Create link'}
              </Button>
            </div>
          )}
        </section>

        <div className="flex justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}
