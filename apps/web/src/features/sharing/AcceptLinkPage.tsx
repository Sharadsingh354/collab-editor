import { useEffect, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { usePageTitle } from '@/lib/use-page-title';
import { useAcceptLink } from './use-sharing';

/** The page an invite link opens: joins the document, then goes to it. */
export function AcceptLinkPage() {
  usePageTitle('Joining document');
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const accept = useAcceptLink();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // joining is safe to repeat, but there is no reason to
    started.current = true;
    accept.mutate(token, {
      onSuccess: (document) => navigate(`/documents/${document.id}`, { replace: true }),
    });
  }, [accept, navigate, token]);

  if (accept.isError) {
    return (
      <section>
        <h1 className="font-display text-3xl">This link does not work</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          It may have been turned off or replaced. Ask the owner of the document for a new link.
        </p>
        <p className="mt-6">
          <Link to="/" className="underline underline-offset-4">
            Go to your documents
          </Link>
        </p>
      </section>
    );
  }

  return (
    <p role="status" className="text-ink-soft">
      Joining the document…
    </p>
  );
}
