import { expect, test } from '@playwright/test';
import { INSTRUCTOR, signIn, signUp } from './helpers';

/**
 * An instructor writes a quiz and a student passes it. Before this screen existed a quiz
 * lesson could be added and never filled, and nobody could finish its course.
 */
test('a quiz written here can be passed, and changed while a student has it open', async ({
  page,
  browser,
}) => {
  test.slow();
  await signIn(page, INSTRUCTOR);
  await page.goto('/instructor');
  const title = `Quiz course ${Date.now()}`;
  await page.getByTestId('create-course').click();
  await page.getByTestId('course-title').fill(title);
  await page.getByTestId('course-summary').fill('Written by a test.');
  await page.getByTestId('create-course-submit').click();
  await page.getByTestId('module-title').fill('Only module');
  await page.getByTestId('add-module').click();
  const lesson = page.getByRole('form', { name: 'New lesson in Only module' });
  await lesson.getByLabel('New lesson').fill('Final check');
  await lesson.getByLabel('Kind').selectOption('QUIZ');
  await lesson.getByRole('button', { name: 'Add lesson' }).click();
  await page.getByRole('link', { name: 'Write the questions of Final check' }).click();

  await expect(page.getByRole('button', { name: 'Save quiz' })).toBeDisabled();
  await page.getByRole('button', { name: 'Add question' }).click();
  const first = page.getByRole('group', { name: 'Question 1' });
  await expect(first.getByLabel('Question', { exact: true })).toBeFocused();
  await first.getByLabel('Question', { exact: true }).fill('Two plus two?');
  await first.getByLabel('Choice 1', { exact: true }).fill('Three');
  await first.getByLabel('Choice 2', { exact: true }).fill('Four');
  await first.getByLabel('Kind').selectOption('MULTI');

  // No right answer marked: refused, and the question is named.
  await page.getByRole('button', { name: 'Save quiz' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Two plus two?');
  await first.getByLabel('Kind').selectOption('SINGLE');
  await first.getByLabel('Choice 2 is right').check();

  await page.getByRole('button', { name: 'Add question' }).click();
  const second = page.getByRole('group', { name: 'Question 2' });
  await second.getByLabel('Question', { exact: true }).fill('Capital of France?');
  await second.getByLabel('Kind').selectOption('SHORT_TEXT');
  await second.getByLabel('Accepted answers').fill('Paris\nParís');
  await page.getByRole('button', { name: 'Move question 2 up' }).click();
  await page.getByRole('button', { name: 'Save quiz' }).click();
  await expect(page.getByText('Saved. Students see these questions now.')).toBeVisible();

  await page.reload();
  await expect(first.getByLabel('Accepted answers')).toHaveValue('Paris\nParís');
  await expect(second.getByLabel('Choice 2 is right')).toBeChecked();
  const editor = page.url();
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByText('2 questions')).toBeVisible();
  await page.getByTestId('publish-course').click();
  await expect(page.getByTestId('unpublish-course')).toBeVisible();

  const context = await browser.newContext();
  const student = await context.newPage();
  await signUp(student);
  await student.goto('/');
  await student.getByRole('link', { name: title }).click();
  await student.getByRole('button', { name: /enroll/i }).click();
  await student.getByRole('link', { name: 'Final check' }).first().click();
  const quiz = student.getByTestId('quiz');
  await expect(quiz).toBeVisible();
  await quiz.getByRole('textbox').fill('paris');
  await quiz.getByLabel('Four').check();

  // The instructor saves again while those answers are on the screen.
  await page.goto(editor);
  await page.getByLabel('Pass mark, %').fill('100');
  await page.getByRole('button', { name: 'Save quiz' }).click();
  await expect(page.getByText('Saved. Students see these questions now.')).toBeVisible();
  await student.getByTestId('submit-quiz').click();
  await expect(quiz).toContainText('The instructor changed this quiz while you had it open.');

  await student.reload();
  await quiz.getByRole('textbox').fill('paris');
  await quiz.getByLabel('Four').check();
  await student.getByTestId('submit-quiz').click();
  await expect(student.getByTestId('quiz-result')).toContainText('100');
  await context.close();
});
