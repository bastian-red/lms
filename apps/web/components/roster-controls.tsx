'use client';

import { useState, useTransition } from 'react';
import { setAccessAction } from '../app/(console)/instructor/actions';

/**
 * Revoke or reinstate one student.
 *
 * The consequence of revoking is immediate and worth knowing: because the key
 * endpoint re-reads the enrollment on every fetch, the student's playback stops
 * within one segment, even though the playback ticket in their browser stays
 * cryptographically valid for hours.
 */
export function RosterControls({
  enrollmentId,
  courseId,
  status,
  studentLabel,
}: {
  enrollmentId: string;
  courseId: string;
  status: string;
  /** Whose access this is. Every row has the same button. */
  studentLabel: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const revoked = status === 'REVOKED';

  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={pending}
        aria-label={`${revoked ? 'Reinstate' : 'Revoke'} access for ${studentLabel}`}
        data-testid={`${revoked ? 'reinstate' : 'revoke'}-${enrollmentId}`}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await setAccessAction(
              enrollmentId,
              courseId,
              revoked ? 'reinstate' : 'revoke',
            );
            if (result.error) setError(result.error);
          })
        }
      >
        {pending ? 'Working…' : revoked ? 'Reinstate' : 'Revoke'}
      </button>
      {error ? (
        <p className="notice" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
