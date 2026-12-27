'use client';

import { MessagePage } from './message-page';

/** What an error boundary shows. The details are in the server log, by its digest. */
export function FailurePage({ retry, digest }: { retry: () => void; digest?: string }) {
  return (
    <MessagePage title="This page did not load">
      <p className="muted">Nothing you did was lost. Wait a moment and try again.</p>
      <button type="button" className="btn btn-primary" onClick={retry}>
        Try again
      </button>
      {digest ? <p className="mono muted mt-4">Error {digest}</p> : null}
    </MessagePage>
  );
}
