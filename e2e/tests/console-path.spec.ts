import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { ADMIN, INSTRUCTOR, signIn, signUp } from './helpers';

/** What an instructor and an admin do in the console, and what it answers. */
async function newCourse(page: Page): Promise<void> {
  await signIn(page, INSTRUCTOR);
  await page.goto('/instructor');
  await page.getByTestId('create-course').click();
  await page.getByTestId('course-title').fill(`Console course ${Date.now()}`);
  await page.getByTestId('course-summary').fill('Never published.');
  await page.getByTestId('create-course-submit').click();
  await expect(page.getByTestId('course-modules')).toBeVisible({ timeout: 30_000 });
}

async function addModule(page: Page, title: string): Promise<void> {
  await page.getByTestId('module-title').fill(title);
  await page.getByTestId('add-module').click();
  await expect(page.getByRole('form', { name: `New lesson in ${title}` })).toBeVisible();
}

test('a form is empty after it worked, and complains only about itself', async ({ page }) => {
  await newCourse(page);
  await addModule(page, 'First part');
  await expect(page.getByTestId('module-title')).toHaveValue('');
  await addModule(page, 'Second part');

  const first = page.getByRole('form', { name: 'New lesson in First part' });
  const second = page.getByRole('form', { name: 'New lesson in Second part' });
  await second.getByLabel('New lesson').fill('   ');
  await second.getByRole('button', { name: 'Add lesson' }).click();
  await expect(second.getByRole('alert')).toHaveText('Give the lesson a title.');
  await expect(first.getByRole('alert')).toHaveCount(0);

  await first.getByLabel('New lesson').fill('Opening');
  await first.getByLabel(/^Free/).check();
  await first.getByRole('button', { name: 'Add lesson' }).click();
  await expect(page.getByText('No video yet.')).toBeVisible();
  await expect(first.getByLabel('New lesson')).toHaveValue('');
});

test('an uploaded video goes to ready without a reload, and a broken one says so', async ({
  page,
}, testInfo) => {
  const video = testInfo.outputPath('clip.mp4');
  execFileSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24:duration=4'],
    ...['-f', 'lavfi', '-i', 'sine=duration=4', '-pix_fmt', 'yuv420p', '-shortest', video],
  ]);
  await newCourse(page);
  await addModule(page, 'Videos');
  for (const title of ['Good clip', 'Broken clip']) {
    await page.getByLabel('New lesson', { exact: true }).fill(title);
    await page.getByRole('button', { name: 'Add lesson' }).click();
    await expect(page.getByLabel(`Upload a video of ${title}`)).toBeVisible();
  }

  const row = (title: string) => page.locator('.editor-lesson').filter({ hasText: title }).first();
  await page.getByLabel('Upload a video of Good clip').setInputFiles(video);
  await expect(row('Good clip').getByRole('status')).toContainText(/Step [12] of 2/);
  await expect(row('Good clip').getByText('Ready', { exact: true })).toBeVisible({
    timeout: 90_000,
  });

  await page.getByLabel('Upload a video of Broken clip').setInputFiles({
    name: 'broken.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('this is not a video'),
  });
  await expect(row('Broken clip').getByRole('status')).toContainText('of 3 did not work', {
    timeout: 60_000,
  });
  // The raw output of ffmpeg is there for whoever wants it, and closed for the rest.
  await expect(row('Broken clip').locator('.job-error')).toBeHidden();
  await row('Broken clip').getByText('What the server said').click();
  await expect(row('Broken clip').locator('.job-error')).toBeVisible();
});

test('a role changes when it is saved, not when it is chosen', async ({ page, browser }) => {
  const guest = await browser.newContext();
  const { email } = await signUp(await guest.newPage());
  await guest.close();

  await signIn(page, ADMIN);
  await page.goto('/admin');
  const role = page.getByLabel(`Role for ${email}`);
  await role.selectOption('INSTRUCTOR');
  await expect(page.getByRole('button', { name: `Save the role of ${email}` })).toBeVisible();
  await page.reload();
  await expect(role).toHaveValue('STUDENT');

  await role.selectOption('INSTRUCTOR');
  await page.getByRole('button', { name: `Save the role of ${email}` }).click();
  await expect(page.getByRole('button', { name: `Save the role of ${email}` })).toHaveCount(0);
  await page.reload();
  await expect(role).toHaveValue('INSTRUCTOR');
});

test('a course of somebody else is not found, in words', async ({ page }) => {
  await signIn(page, INSTRUCTOR);
  await page.goto('/instructor/courses/not-a-course');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This course is not here');
});
