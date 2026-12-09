import { useState, type FormEvent } from 'react';
import { updateProfileSchema } from '@collab/shared';
import { Button, Field, FormError } from '@/components/ui';
import { useCurrentUser, useUpdateProfile } from '@/features/auth/use-auth';
import { StatusPanel } from '@/features/status/StatusPanel';
import { ApiRequestError } from '@/lib/api-client';
import { fieldErrorsFrom } from '@/lib/forms';
import { usePageTitle } from '@/lib/use-page-title';

export function ProfilePage() {
  usePageTitle('Profile');
  const { data: user } = useCurrentUser();
  const update = useUpdateProfile();
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = updateProfileSchema.safeParse({
      displayName,
      avatarUrl: avatarUrl.trim() === '' ? null : avatarUrl,
    });
    if (!parsed.success) {
      setErrors(fieldErrorsFrom(parsed.error.issues));
      return;
    }
    setErrors({});
    update.mutate(parsed.data);
  }

  const serverError = update.error instanceof ApiRequestError ? update.error : undefined;
  const shown = { ...serverError?.fields, ...errors };

  return (
    <section className="max-w-md">
      <h1 className="font-display text-3xl">Profile</h1>
      <p className="mt-2 text-ink-soft">
        Your name and picture are what collaborators see next to your cursor.
      </p>

      <form onSubmit={onSubmit} noValidate className="mt-8 space-y-4">
        {update.isError && Object.keys(shown).length === 0 && (
          <FormError>{serverError?.message ?? 'Something went wrong. Try again.'}</FormError>
        )}
        <Field label="Email" value={user?.email ?? ''} readOnly hint="Email cannot be changed." />
        <Field
          label="Name"
          autoComplete="name"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          error={shown.displayName}
        />
        <Field
          label="Picture link"
          type="url"
          placeholder="https://"
          value={avatarUrl}
          onChange={(event) => setAvatarUrl(event.target.value)}
          error={shown.avatarUrl}
          hint="Optional. Link to an image on the web."
        />
        <div className="flex items-center gap-4">
          <Button type="submit" disabled={update.isPending}>
            {update.isPending ? 'Saving…' : 'Save changes'}
          </Button>
          {update.isSuccess && (
            <p role="status" className="text-sm text-ok">
              Changes saved.
            </p>
          )}
        </div>
      </form>

      <StatusPanel />
    </section>
  );
}
