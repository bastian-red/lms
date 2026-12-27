'use client';

import { useState, useTransition } from 'react';
import { enrollAction } from '../app/actions';

export function EnrollButton({ courseId, slug }: { courseId: string; slug: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="btn btn-primary"
        disabled={pending}
        data-testid="enroll"
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await enrollAction(courseId, slug);
            // A success redirects, so there is only a result to read when it failed.
            if (result?.error) setError(result.error);
          })
        }
      >
        {pending ? 'Enrolling…' : 'Enroll'}
      </button>
      {error ? (
        <span className="notice mt-4" role="alert" style={{ display: 'block' }}>
          {error}
        </span>
      ) : null}
    </>
  );
}
