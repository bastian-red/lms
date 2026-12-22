import { expect, test } from '@playwright/test';

/**
 * The smoke test. If this fails nothing else in the lane is worth reading.
 *
 * It reads the health endpoint's contents, not just its status: a check that
 * answers 200 with a dead worker behind it hides the failure where uploads
 * succeed, jobs queue, and no lesson ever transcodes. The probes are named one
 * by one, so dropping one from the API fails here instead of passing quietly.
 *
 * `request` rather than a browser: there is no page to render.
 */
const API = process.env.API_BASE_URL ?? `http://localhost:${process.env.API_PORT ?? '4000'}`;

test.describe('health', () => {
  test('the API reports every dependency it probes as up', async ({ request }) => {
    const response = await request.get(`${API}/health`);
    expect(response.status()).toBe(200);

    const body = (await response.json()) as {
      status: string;
      uptimeSeconds: number;
      checks: Record<string, boolean>;
      version: string;
    };
    expect(body.checks).toEqual({
      database: true,
      redis: true,
      ffmpeg: true,
      mediaStorage: true,
      worker: true,
    });
    expect(body.status).toBe('ok');
    expect(body.version).not.toBe('');
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  test("refuses an unauthenticated read of somebody's courses", async ({ request }) => {
    // 401 and not an empty list, which is the difference between "you may not"
    // and "you are not enrolled in anything".
    const response = await request.get(`${API}/me/courses`);
    expect(response.status()).toBe(401);
  });
});
