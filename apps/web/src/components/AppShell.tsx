import { Link, Outlet, useNavigate } from 'react-router';
import { Button } from '@/components/ui';
import { useCurrentUser, useLogout } from '@/features/auth/use-auth';

export function AppShell() {
  const { data: user } = useCurrentUser();
  const logout = useLogout();

  return (
    <div>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-ink focus:px-3 focus:py-2 focus:text-paper"
      >
        Skip to content
      </a>
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-3">
          <Link to="/" className="font-display text-lg">
            Collab Editor
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link to="/profile" className="underline underline-offset-4">
              {user?.displayName ?? 'Profile'}
            </Link>
            <Button
              type="button"
              variant="secondary"
              className="px-3 py-1"
              onClick={() => {logout.mutate()}}
              disabled={logout.isPending}
            >
              Sign out
            </Button>
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto max-w-4xl px-6 py-10 outline-none">
        <Outlet />
      </main>
    </div>
  );
}
