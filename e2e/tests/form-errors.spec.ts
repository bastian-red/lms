import { expect, test } from '@playwright/test';
import { INSTRUCTOR, signIn } from './helpers';

/**
 * A form that comes back with an error keeps what was typed. React 19 clears a form's
 * fields after its action runs, error or not; `lib/submit-form.ts` prevents it.
 */
test('a failed login keeps the email', async ({ page }) => {
  await page.goto('/login');
  await page.getByTestId('email').fill(INSTRUCTOR.email);
  await page.getByTestId('password').fill('not-the-password');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toBeVisible();
  await expect(page.getByTestId('email')).toHaveValue(INSTRUCTOR.email);
});

test('a refused course keeps every field', async ({ page }) => {
  await signIn(page, INSTRUCTOR);
  await page.goto('/instructor');
  const form = page.getByTestId('create-course');
  await form.click();
  await page.getByTestId('course-title').fill('Typed once');
  // Long enough for the browser. The API trims it and finds nothing.
  await page.getByTestId('course-summary').fill('     ');
  await page.getByLabel('Description').fill('A long description');
  await page.getByTestId('create-course-submit').click();
  await expect(form.locator('.notice')).toBeVisible();
  await expect(page.getByTestId('course-title')).toHaveValue('Typed once');
  await expect(page.getByLabel('Description')).toHaveValue('A long description');
});
