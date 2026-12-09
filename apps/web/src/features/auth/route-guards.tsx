import { Navigate, Outlet, useLocation } from 'react-router';
import { useCurrentUser } from './use-auth';

function PageMessage({ children }: { children: string }) {
  return (
    <p role="status" className="px-6 py-16 text-center text-ink-soft">
      {children}
    </p>
  );
}

/** Renders child routes only for a signed-in user; others go to /login and come back afterwards. */
export function RequireAuth() {
  const { data: user, isPending, isError } = useCurrentUser();
  const location = useLocation();

  if (isPending) return <PageMessage>Loading…</PageMessage>;
  if (isError) return <PageMessage>Cannot reach the server. Reload to try again.</PageMessage>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Sign-in and sign-up pages: a signed-in user is sent on to where they were headed. */
export function GuestOnly() {
  const { data: user, isPending } = useCurrentUser();
  const location = useLocation();

  if (isPending) return <PageMessage>Loading…</PageMessage>;
  if (user) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from ?? '/'} replace />;
  }
  return <Outlet />;
}
