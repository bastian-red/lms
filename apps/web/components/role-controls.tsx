'use client';

import { useState, useTransition } from 'react';
import { setRoleAction } from '../app/(console)/admin/actions';

const ROLES = ['STUDENT', 'INSTRUCTOR', 'ADMIN'] as const;
type Role = (typeof ROLES)[number];

const ROLE_LABEL: Record<Role, string> = {
  STUDENT: 'Student',
  INSTRUCTOR: 'Instructor',
  ADMIN: 'Admin',
};

/**
 * Change one person's role, in two steps.
 *
 * A select that saves on change makes somebody an admin when an arrow key or a scroll wheel
 * passes over it, so the choice waits for a Save button.
 */
export function RoleControls({
  userId,
  role,
  isSelf,
  userLabel,
}: {
  userId: string;
  role: Role;
  isSelf: boolean;
  /** Whose role this is. Without it the select has no accessible name. */
  userLabel: string;
}) {
  const [pending, start] = useTransition();
  const [choice, setChoice] = useState<Role>(role);
  const [error, setError] = useState<string | null>(null);

  // An admin cannot change their own role. Not paranoia about malice: a
  // single-admin install that demotes itself needs a database console to
  // recover, and the API refuses it anyway.
  if (isSelf) {
    return (
      <span className="badge" data-testid={`role-${userId}`}>
        {ROLE_LABEL[role]} (you)
      </span>
    );
  }

  return (
    <div className="role-control">
      <select
        value={choice}
        disabled={pending}
        aria-label={`Role for ${userLabel}`}
        data-testid={`role-select-${userId}`}
        onChange={(event) => setChoice(event.target.value as Role)}
      >
        {ROLES.map((option) => (
          <option key={option} value={option}>
            {ROLE_LABEL[option]}
          </option>
        ))}
      </select>
      {choice !== role ? (
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending}
          aria-label={`Save the role of ${userLabel}`}
          data-testid={`role-save-${userId}`}
          onClick={() =>
            start(async () => {
              setError(null);
              const result = await setRoleAction(userId, choice);
              if (result.error) setError(result.error);
            })
          }
        >
          {pending ? 'Saving…' : 'Save'}
        </button>
      ) : null}
      {error ? (
        <p className="notice" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
