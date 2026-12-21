import { expect, test } from '@playwright/test';
import { collectPageErrors, completeOnboarding, prepareIsolatedJienContext } from './helpers';

test.use({ actionTimeout: 10_000 });

/** Issue #76: a soft, non-blocking note for an extra-zero portion, with a one-tap fix. */
test('#76 an extra-zero portion gets a note and a one-tap fix, and never blocks Add to day', async ({ context, page }) => {
  const errors = collectPageErrors(page);
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  await page.getByRole('button', { name: /^Food log\./ }).click();
  await page.getByRole('button', { name: 'Add food', exact: true }).click();
  await page.getByLabel('Food search', { exact: true }).fill('brown rice');
  await page.getByRole('button', { name: /^Brown rice, cooked/ }).click();

  // The catalogue's usual portion is 100 g: a normal 150 g shows no note.
  await page.getByLabel('Quantity', { exact: true }).fill('150');
  await expect(page.getByText(/× the usual/)).toHaveCount(0);

  // 1500 g (extra zero): the note shows and Add to day stays enabled.
  await page.getByLabel('Quantity', { exact: true }).fill('1500');
  await expect(page.getByText('1,500 g: 1,845 kcal, 15× the usual 100 g.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to day', exact: true })).toBeEnabled();

  // One tap drops the zero and the note goes away.
  await page.getByRole('button', { name: 'Use 150 g', exact: true }).click();
  await expect(page.getByLabel('Quantity', { exact: true })).toHaveValue('150');
  await expect(page.getByText(/× the usual/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
