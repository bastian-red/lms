import { expect, test, type Page } from '@playwright/test';
import { ADMIN, INSTRUCTOR, signIn } from './helpers';

/**
 * No page may be wider than a phone. The console's tables are wide on purpose, so
 * each one scrolls inside its own box instead of widening the page.
 */
test.use({ viewport: { width: 390, height: 844 } });

async function expectNoSidewaysScroll(page: Page) {
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width, `${page.url()} is wider than the screen`).toBeLessThanOrEqual(390);
}

test('the instructor pages fit a phone', async ({ page }) => {
  await signIn(page, INSTRUCTOR);
  await page.goto('/instructor');
  await expect(page.getByTestId('instructor-courses')).toBeVisible();
  await expectNoSidewaysScroll(page);

  // The seeded course by name: other specs create courses with nobody enrolled, and an
  // empty roster renders no table.
  await page
    .getByTestId('instructor-courses')
    .getByRole('link', { name: 'Adaptive Video Streaming' })
    .click();
  await expect(page.getByTestId('roster')).toBeVisible();
  await expectNoSidewaysScroll(page);

  // The last column of the roster holds its only action, and it used to be off the screen.
  const access = page.getByTestId('roster').getByRole('button').first();
  const box = await access.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
});

test('the quiz editor fits a phone', async ({ page }) => {
  await signIn(page, INSTRUCTOR);
  await page.goto('/instructor');
  await page.getByRole('link', { name: 'Adaptive Video Streaming' }).click();
  await page
    .getByRole('link', { name: /^Edit the questions/ })
    .first()
    .click();
  await expect(page.getByLabel('Choice 1', { exact: true }).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test('the admin page fits a phone', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/admin');
  await expect(page.getByTestId('admin-users')).toBeVisible();
  await expectNoSidewaysScroll(page);
});
