import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  failed: boolean;
}

/** Last line of defence: a bug in one screen shows a clear message instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Unhandled error in the interface', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;

    return (
      <main role="alert" className="mx-auto max-w-sm px-6 py-16">
        <h1 className="font-display text-3xl">Something went wrong</h1>
        <p className="mt-2 text-ink-soft">
          The page hit an unexpected problem. Your changes in shared documents are saved on the
          server. Reloading usually fixes it.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 rounded-md bg-ink px-4 py-2 font-medium text-paper hover:opacity-90"
        >
          Reload the page
        </button>
      </main>
    );
  }
}
