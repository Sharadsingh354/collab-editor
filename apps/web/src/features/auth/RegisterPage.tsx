import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { PASSWORD_MIN_LENGTH, registerSchema } from '@collab/shared';
import { AuthLayout } from '@/components/AuthLayout';
import { Button, Field, FormError } from '@/components/ui';
import { ApiRequestError } from '@/lib/api-client';
import { fieldErrorsFrom } from '@/lib/forms';
import { usePageTitle } from '@/lib/use-page-title';
import { useRegister } from './use-auth';

export function RegisterPage() {
  usePageTitle('Create account');
  const register = useRegister();
  const [form, setForm] = useState({ displayName: '', email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = registerSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrorsFrom(parsed.error.issues));
      return;
    }
    setErrors({});
    register.mutate(parsed.data);
  }

  const serverError = register.error instanceof ApiRequestError ? register.error : undefined;
  // Server-side field messages (for example a taken email) show beside the input they belong to.
  const shown = { ...serverError?.fields, ...errors };
  const hasFieldMessage = Object.keys(shown).length > 0;

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Write and edit together, in real time."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="underline underline-offset-4">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {register.isError && !hasFieldMessage && (
          <FormError>{serverError?.message ?? 'Something went wrong. Try again.'}</FormError>
        )}
        <Field
          label="Name"
          autoComplete="name"
          value={form.displayName}
          onChange={(event) => setForm({ ...form, displayName: event.target.value })}
          error={shown.displayName}
        />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={(event) => setForm({ ...form, email: event.target.value })}
          error={shown.email}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={(event) => setForm({ ...form, password: event.target.value })}
          error={shown.password}
          hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
        />
        <Button type="submit" disabled={register.isPending} className="w-full">
          {register.isPending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthLayout>
  );
}
