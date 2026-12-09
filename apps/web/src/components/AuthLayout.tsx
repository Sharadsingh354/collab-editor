import type { ReactNode } from 'react';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  return (
    <main className="mx-auto max-w-sm px-6 py-16">
      <p className="font-display text-lg">Collab Editor</p>
      <h1 className="mt-8 font-display text-3xl leading-tight">{title}</h1>
      <p className="mt-2 text-ink-soft">{subtitle}</p>
      <div className="mt-8">{children}</div>
      <p className="mt-8 text-sm text-ink-soft">{footer}</p>
    </main>
  );
}
