import { expect, test, type Page } from '@playwright/test';
import {
  COURSE_SLUG,
  ENROLLED_ONLY_LESSON,
  PREVIEW_LESSON,
  signIn,
  signUp,
  STUDENT,
  waitForPlayback,
} from './helpers';

const API_URL = process.env.API_BASE_URL ?? 'http://localhost:4000';

/**
 * The questions a student arrives with: where was I, and did that count?
 *
 * Every test signs up its own student, because the answers depend on what was watched before.
 */
async function enrolledStudent(page: Page): Promise<void> {
  await signUp(page);
  await page.goto(`/courses/${COURSE_SLUG}`);
  await page.getByTestId('enroll').click();
  await expect(page.getByTestId('continue')).toBeVisible({ timeout: 30_000 });
}

async function lessonPath(page: Page, name: string): Promise<string> {
  await page.goto(`/courses/${COURSE_SLUG}`);
  return (await page.getByRole('link', { name }).getAttribute('href'))!;
}

/** Report watched seconds the way the player does. One report may cover fifteen seconds. */
async function watched(page: Page, path: string, ranges: [number, number][]): Promise<void> {
  const { token } = (await (await page.request.get('/api/token')).json()) as { token: string };
  for (const [start, end] of ranges) {
    const response = await page.request.post(
      `${API_URL}/lessons/${path.split('/').pop()}/progress`,
      { data: { intervals: [{ start, end }] }, headers: { authorization: `Bearer ${token}` } },
    );
    expect(response.status()).toBe(201);
  }
}

test('Continue goes to the first lesson that is not finished', async ({ page }) => {
  await enrolledStudent(page);
  const button = page.getByTestId('continue');
  await expect(button).toHaveText('Start');
  await expect(page.getByTestId('next-up')).toContainText(PREVIEW_LESSON);

  await watched(page, await lessonPath(page, PREVIEW_LESSON), [
    [0, 14],
    [14, 20],
  ]);
  const second = await lessonPath(page, ENROLLED_ONLY_LESSON);
  await expect(button).toHaveText('Continue');
  await expect(button).toHaveAttribute('href', second);

  await page.goto('/my/courses');
  await expect(page.getByTestId(`continue-${COURSE_SLUG}`)).toHaveAttribute('href', second);
  await expect(page.getByTestId(`continue-${COURSE_SLUG}`)).toContainText(ENROLLED_ONLY_LESSON);
});

test('a lesson opens at the second where it was left', async ({ page }) => {
  await enrolledStudent(page);
  const path = await lessonPath(page, ENROLLED_ONLY_LESSON);
  await watched(page, path, [[0, 12]]);

  await page.goto(path);
  await expect(page.getByTestId('resumed')).toContainText('Resumed at 0:12');
  const video = page.getByTestId('lesson-video');
  const position = () => video.evaluate((element) => (element as HTMLVideoElement).currentTime);
  await expect.poll(position, { timeout: 30_000 }).toBeGreaterThanOrEqual(11.5);

  await page.getByRole('button', { name: 'Start over' }).click();
  await expect.poll(position).toBeLessThan(2);
});

test('a report that fails is sent again, and the student is told meanwhile', async ({ page }) => {
  await enrolledStudent(page);
  const path = await lessonPath(page, ENROLLED_ONLY_LESSON);

  const sent: { intervals: { start: number; end: number }[] }[] = [];
  await page.route('**/progress', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    sent.push(route.request().postDataJSON());
    return sent.length === 1 ? route.abort() : route.continue();
  });

  await page.goto(path);
  await waitForPlayback(page, 1);
  await expect(page.getByTestId('progress-unsaved')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('progress-unsaved')).toHaveCount(0, { timeout: 30_000 });

  // The second report starts where the lost one did, so the lost seconds count.
  expect(sent[1]!.intervals[0]!.start).toBeCloseTo(sent[0]!.intervals[0]!.start, 1);
  expect(
    Number(await page.getByTestId('seconds-watched').getAttribute('data-seconds')),
  ).toBeGreaterThan(Math.floor(sent[0]!.intervals[0]!.end));
});

test('a lesson longer than its token keeps counting', async ({ page }) => {
  await enrolledStudent(page);
  const path = await lessonPath(page, ENROLLED_ONLY_LESSON);

  // The API refuses the first report the way it refuses a token that has expired.
  const tokens: string[] = [];
  await page.route('**/progress', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    tokens.push((await route.request().headerValue('authorization'))!);
    return tokens.length === 1
      ? route.fulfill({
          status: 401,
          headers: { 'access-control-allow-origin': '*' },
          json: { message: 'Invalid token' },
        })
      : route.continue();
  });
  const renewed = page.waitForResponse('**/api/token', { timeout: 45_000 });

  await page.goto(path);
  await waitForPlayback(page, 1);
  expect((await renewed).status()).toBe(200);
  await expect
    .poll(async () =>
      Number(await page.getByTestId('seconds-watched').getAttribute('data-seconds')),
    )
    .toBeGreaterThan(0);
  await expect(page.getByTestId('progress-unsaved')).toHaveCount(0);
});

test('a refused video says so instead of asking for ever', async ({ page }) => {
  await enrolledStudent(page);
  const path = await lessonPath(page, ENROLLED_ONLY_LESSON);
  let asked = 0;
  await page.route('**/manifest.m3u8*', (route) => {
    asked += 1;
    return route.fulfill({
      status: 403,
      headers: { 'access-control-allow-origin': '*' },
      json: { message: 'Not enrolled in this course' },
    });
  });
  await page.goto(path);
  await expect(page.getByTestId('player-error')).toContainText('no longer have access');
  await page.waitForTimeout(2_000);
  expect(asked).toBeLessThanOrEqual(3);
});

test('a quiz asks about blank answers, and keeps them when it cannot be sent', async ({ page }) => {
  await enrolledStudent(page);
  await page.goto(await lessonPath(page, 'Access control check'));
  // The question is the name of its field.
  const text = page.getByRole('textbox', { name: /sync byte/ });
  await text.fill('0x47');

  await page.getByTestId('submit-quiz').click();
  await expect(page.getByTestId('quiz-blank')).toContainText('1 of 2 questions has no answer');
  await expect(page.getByTestId('quiz-result')).toHaveCount(0);

  await page.getByLabel('On the next key fetch').check();
  await page.route('**/quiz', (route) => route.abort());
  await page.getByTestId('submit-quiz').click();
  await expect(page.getByTestId('quiz-error')).toContainText('Your answers are still here');
  await expect(text).toHaveValue('0x47');

  await page.unroute('**/quiz');
  await page.getByTestId('submit-quiz').click();
  await expect(page.getByTestId('quiz-result')).toContainText('Passed');
  // The last lesson: what follows is the course, where the certificate is.
  await expect(page.getByTestId('back-to-course')).toBeVisible();
});

test('signing in goes back to the page that asked for it', async ({ page }) => {
  await page.goto(`/courses/${COURSE_SLUG}`);
  await page.getByRole('link', { name: 'Sign in to enroll' }).click();
  await page.getByTestId('email').fill(STUDENT.email);
  await page.getByTestId('password').fill(STUDENT.password);
  await page.getByTestId('auth-submit').click();
  await expect(page).toHaveURL(new RegExp(`/courses/${COURSE_SLUG}$`));

  await page.context().clearCookies();
  await page.goto('/login?next=//example.com');
  await expect(page.locator('input[name="next"]')).toHaveCount(0);
});

test('a sign-up with a name made only of spaces is refused', async ({ page }) => {
  await page.goto('/signup');
  await page.getByTestId('name').fill('   ');
  await page.getByTestId('email').fill(`blank-${Date.now()}@lms.local`);
  await page.getByTestId('password').fill(STUDENT.password);
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toHaveText('Tell us your name.');
});

test('an address that leads nowhere offers the way back', async ({ page }) => {
  for (const path of ['/nothing-here', '/courses/no-such-course']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'There is nothing at this address',
    );
    await expect(page.getByRole('link', { name: 'See the courses' })).toBeVisible();
  }
  await signIn(page, STUDENT);
  await page.goto(`/learn/${COURSE_SLUG}/no-such-lesson`);
  await expect(page.getByRole('link', { name: 'See the courses' })).toBeVisible();
});
