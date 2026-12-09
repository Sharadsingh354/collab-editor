import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { loginSchema } from '@collab/shared';
import { AuthLayout } from '@/components/AuthLayout';
import { Button, Field, FormError } from '@/components/ui';
import { ApiRequestError } from '@/lib/api-client';
import { fieldErrorsFrom } from '@/lib/forms';
import { usePageTitle } from '@/lib/use-page-title';
import { useLogin } from './use-auth';

export function LoginPage() {
  usePageTitle('Sign in');
  const login = useLogin();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = loginSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrorsFrom(parsed.error.issues));
      return;
    }
    setErrors({});
    login.mutate(parsed.data);
  }

  const serverError = login.error instanceof ApiRequestError ? login.error : undefined;

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Pick up where you left off."
      footer={
        <>
          New here?{' '}
          <Link to="/register" className="underline underline-offset-4">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {login.isError && (
          <FormError>{serverError?.message ?? 'Something went wrong. Try again.'}</FormError>
        )}
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          value={form.email}
          onChange={(event) => setForm({ ...form, email: event.target.value })}
          error={errors.email}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={(event) => setForm({ ...form, password: event.target.value })}
          error={errors.password}
        />
        <Button type="submit" disabled={login.isPending} className="w-full">
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthLayout>
  );
}
