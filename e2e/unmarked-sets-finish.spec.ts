import { expect, test, type Page } from '@playwright/test';

import { collectPageErrors, completeOnboarding, fixJienClock, prepareIsolatedJienContext } from './helpers';

// #78 [S1]: filled but unmarked sets must never dead-end Finish/Save.
// Expected behaviour (#303, replacing the 10 Nov sheet): finishing never asks the user
// to tick every set. Entered sets count; blank rows are skipped.

// 16 kg × 12, 10, 10, as in the #78 repro.
const SETS = [
  { load: '16', reps: '12' },
  { load: '16', reps: '10' },
  { load: '16', reps: '10' },
] as const;

async function logGobletSquatWithoutMarking(page: Page) {
  await page.getByRole('button', { name: /Log workout/ }).first().click();
  await page.getByLabel('Find exercise for exercise 1').fill('Goblet Squat');
  await page.getByRole('button', { name: /^Goblet Squat .*Choose$/ }).click();
  const loads = page.getByRole('textbox', { name: 'Load (kg)', exact: true });
  const reps = page.getByRole('textbox', { name: 'Reps', exact: true });
  for (const [index, set] of SETS.entries()) {
    await loads.nth(index).fill(set.load);
    await reps.nth(index).fill(set.reps);
  }
  return { loads, reps };
}

test.beforeEach(async ({ context, page }, testInfo) => {
  test.skip(testInfo.project.name === 'edge-desktop', 'Real-user logging journey runs at phone size only.');
  await prepareIsolatedJienContext(context, page);
  if (testInfo.project.name !== 'ios-webkit') await fixJienClock(page);
  await completeOnboarding(page);
});

test('#303 saving with filled but unmarked sets saves every entered set without asking', async ({ page }) => {
  const errors = collectPageErrors(page);
  await logGobletSquatWithoutMarking(page);

  // Valid rows must not be described as invalid (soft, so the run still reaches the save check).
  await expect.soft(page.getByText(/needs a valid load and whole-number reps/)).toHaveCount(0);

  await page.getByRole('button', { name: 'Save completed workout', exact: true }).click();

  // Saved straight away with all three sets: 16×12 + 16×10 + 16×10 = 512.
  await expect(page.getByRole('heading', { name: 'Log workout', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mark all as done', exact: true })).toHaveCount(0);
  await expect(page.getByText('512', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('#303 ticking one set does not drop the other entered sets, and blank rows are skipped', async ({ page }) => {
  const { loads, reps } = await logGobletSquatWithoutMarking(page);
  await loads.nth(2).fill('');
  await reps.nth(2).fill('');
  await page.getByRole('button', { name: 'Mark set complete', exact: true }).first().click();

  await page.getByRole('button', { name: 'Save completed workout', exact: true }).click();

  // The ticked set and the entered one are saved: 16×12 + 16×10 = 352.
  await expect(page.getByRole('heading', { name: 'Log workout', exact: true })).toHaveCount(0);
  await expect(page.getByText('352', { exact: true })).toBeVisible();
});
