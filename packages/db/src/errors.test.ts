import { describe, expect, it } from 'vitest';
import {
  isCheckViolation,
  isDuplicateCertificate,
  isDuplicateLiveJob,
  isSecondsWatchedViolation,
  isUniqueViolation,
} from './index';

/**
 * These guards decide whether a failure is a race to absorb or a bug to
 * surface, and they get it wrong silently: one that never fires turns ten
 * concurrent certificate requests into nine 500s.
 *
 * The shapes below were copied from errors a real Postgres raised. The
 * integration suite covers the same races end to end.
 */
const driverError = (originalCode: string, originalMessage: string) => ({
  originalCode,
  originalMessage,
});
const unique = (index: string) =>
  driverError('23505', `duplicate key value violates unique constraint "${index}"`);

/** What the typed client throws when Prisma has a code for the error. */
const known = (code: string, cause: object) => ({
  code,
  message: 'Invalid `prisma.model.create()` invocation',
  meta: { driverAdapterError: { cause } },
});

describe('isUniqueViolation', () => {
  it('recognises it from the typed client and from raw SQL', () => {
    expect(isUniqueViolation(known('P2002', unique('any')))).toBe(true);
    expect(isUniqueViolation(known('P2010', unique('any')))).toBe(true);
  });

  it('is false for an unrelated error', () => {
    expect(isUniqueViolation({ code: 'P2025' })).toBe(false);
    expect(isUniqueViolation(new Error('boom'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
  });

  it('can require a specific constraint', () => {
    const error = known('P2002', unique('certificates_serial_key'));
    expect(isUniqueViolation(error, 'certificates_serial_key')).toBe(true);
    expect(isUniqueViolation(error, 'certificates_enrollment_id_key')).toBe(false);
  });
});

describe('isDuplicateCertificate', () => {
  it('matches the one-per-enrollment constraint', () => {
    expect(isDuplicateCertificate(known('P2002', unique('certificates_enrollment_id_key')))).toBe(
      true,
    );
  });

  it('does not match a different unique constraint on the same table', () => {
    // A duplicate serial is a generator collision, not a lost race, and must
    // not be swallowed as "already issued".
    expect(isDuplicateCertificate(known('P2002', unique('certificates_serial_key')))).toBe(false);
  });
});

describe('isDuplicateLiveJob', () => {
  it('matches the raw-SQL partial index by name', () => {
    expect(isDuplicateLiveJob(known('P2002', unique('transcode_jobs_one_live_per_asset')))).toBe(
      true,
    );
  });

  it('does not match an unrelated unique violation', () => {
    expect(isDuplicateLiveJob(known('P2002', unique('transcode_jobs_pkey')))).toBe(false);
  });
});

describe('isCheckViolation', () => {
  it('recognises a CHECK constraint and nothing else', () => {
    const check = driverError('23514', 'new row violates check constraint "x"');
    expect(isCheckViolation(known('P2010', check))).toBe(true);
    expect(isCheckViolation(known('P2002', unique('x')))).toBe(false);
  });
});

describe('isSecondsWatchedViolation', () => {
  it('matches what the progress trigger raises, and no other check', () => {
    const raised = driverError('23514', 'seconds_watched must not be negative (got -5)');
    const other = driverError(
      '23514',
      'violates check constraint "video_assets_ready_is_complete"',
    );
    expect(isSecondsWatchedViolation(known('P2039', raised))).toBe(true);
    expect(isSecondsWatchedViolation(known('P2039', other))).toBe(false);
  });
});
