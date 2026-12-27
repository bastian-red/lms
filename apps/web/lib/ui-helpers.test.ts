import { describe, expect, it } from 'vitest';
import { clock } from './clock';
import { authHref, safeNext } from './safe-next';
import { isInProgress, videoStep } from './video-status';

describe('clock', () => {
  it('reads as minutes and seconds, and as hours past one', () => {
    expect([0, 9.9, 95, 3700].map(clock)).toEqual(['0:00', '0:09', '1:35', '1:01:40']);
  });
});

describe('safeNext', () => {
  it('keeps a path on this site', () => {
    expect(safeNext('/learn/a/b?x=1')).toBe('/learn/a/b?x=1');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', '', null, undefined])(
    'refuses %s',
    (value) => expect(safeNext(value)).toBeNull(),
  );

  it('carries the path in the link to the login', () => {
    expect(authHref('/login', '/courses/a')).toBe('/login?next=%2Fcourses%2Fa');
    expect(authHref('/signup', null)).toBe('/signup');
  });
});

describe('videoStep', () => {
  const job = (attempts: number) => [{ status: 'QUEUED', attempts, maxAttempts: 3 }];

  it('names the step a new upload is on', () => {
    expect(videoStep({ status: 'PENDING', jobs: job(0) })).toContain('Step 1 of 2');
    expect(videoStep({ status: 'PROCESSING', jobs: job(1) })).toContain('Step 2 of 2');
  });

  it('says that a failed try will be repeated', () => {
    expect(videoStep({ status: 'PENDING', jobs: job(1) })).toContain('Try 1 of 3');
    expect(videoStep({ status: 'PROCESSING', jobs: job(2) })).toContain('try 2 of 3');
  });

  it('has nothing to add to a video that is ready', () => {
    expect(videoStep({ status: 'READY', jobs: job(1) })).toBeNull();
  });

  it('knows which videos still change by themselves', () => {
    expect(isInProgress({ status: 'PENDING' })).toBe(true);
    expect(isInProgress({ status: 'READY' })).toBe(false);
    expect(isInProgress(null)).toBe(false);
  });
});
