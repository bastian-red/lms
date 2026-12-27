import type { ReactNode } from 'react';

/** A page with one thing to say: an address that leads nowhere, or a failure. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="container message">
      <h1>{title}</h1>
      {children}
    </main>
  );
}
