import { expect, test, type Page } from '@playwright/test';
import { collectPageErrors, completeOnboarding, expectNoHorizontalOverflow, prepareIsolatedJienContext } from './helpers';

/** Issue #65: Train leads with content, exercise history leads with the key number, charts before explanations. */
test.use({ actionTimeout: 10_000 });

async function logGobletSquat(page: Page) {
  await page.getByRole('tab', { name: 'Train', exact: true }).click();
  await page.getByLabel('Log training', { exact: true }).getByRole('button', { name: 'Log workout', exact: true }).click();
  await page.getByRole('button', { name: 'Workout options', exact: true }).click();
  await page.getByLabel('Session name').fill('Content QA legs');
  await page.getByRole('button', { name: 'Hide workout options', exact: true }).click();
  await page.getByLabel('Find exercise for exercise 1').fill('Goblet Squat');
  await page.getByRole('button', { name: /^Goblet Squat .*(Choose|Selected)$/ }).click();
  const loads = page.getByRole('textbox', { name: 'Load (kg)', exact: true });
  const reps = page.getByRole('textbox', { name: 'Reps', exact: true });
  for (let index = 0; index < await loads.count(); index += 1) {
    await loads.nth(index).fill('20');
    await reps.nth(index).fill('10');
  }
  const marks = page.getByRole('button', { name: 'Mark set complete', exact: true });
  while (await marks.count()) {
    await marks.first().click();
    await page.waitForTimeout(25);
  }
  await page.getByRole('button', { name: 'Save completed workout', exact: true }).click();
}

const visible = (locator: ReturnType<Page['locator']>) => locator.filter({ visible: true });

test('Train leads with content before setup buttons; exercise history leads with the number, neutral 0%, chips with chart, rules behind a disclosure (#65)', async ({ context, page }) => {
  test.setTimeout(150_000);
  const errors = collectPageErrors(page);
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  await logGobletSquat(page);
  await page.getByRole('button', { name: 'View exercise history', exact: true }).click();
  await page.getByRole('button', { name: 'Back to training', exact: true }).click();

  // Train: Overview stays the default and the first content starts above y=320 (AC1).
  const next = visible(page.getByLabel('Next workout summary', { exact: true }));
  await expect(next).toBeVisible();
  expect((await next.boundingBox())!.y).toBeLessThan(320);
  const recent = visible(page.getByRole('link', { name: /Open Content QA legs from/ })).first();
  await expect(recent).toBeVisible();
  const logWorkout = visible(page.getByRole('button', { name: 'Log workout', exact: true })).last();
  const recentBox = (await recent.boundingBox())!;
  const logBox = (await logWorkout.boundingBox())!;
  // Recent sessions come before the logging controls; Log workout is the one primary button.
  expect(recentBox.y).toBeLessThan(logBox.y);
  for (const name of ['Plan workout', 'Exercise targets', 'Log cardio']) {
    const quiet = visible(page.getByRole('button', { name, exact: true })).first();
    await expect(quiet).toBeVisible();
    expect((await quiet.boundingBox())!.y).toBeGreaterThanOrEqual(logBox.y);
  }
  // AC2: card headlines are short enough for two lines at 360 px.
  await page.setViewportSize({ width: 360, height: 800 });
  const headline = visible(page.getByText(/^(Muscle focus|Review recovery|Coverage reached|Training week needed)$/)).first();
  if (await headline.count()) {
    const box = (await headline.boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(2 * 40);
  }
  await expectNoHorizontalOverflow(page);
  await page.setViewportSize({ width: 390, height: 844 });

  // Second identical session so the change is exactly 0%.
  await recent.click();
  await page.getByRole('button', { name: 'Log from these values', exact: true }).click();
  await page.getByRole('button', { name: /Complete sets for Goblet Squat/ }).click();
  await page.getByRole('button', { name: 'Save completed workout', exact: true }).click();
  await page.getByRole('button', { name: 'View exercise history', exact: true }).click();

  // AC3: key number and change are inside the first 200px of the hero card.
  const hero = visible(page.getByLabel('Latest exercise work', { exact: true }));
  await expect(hero).toBeVisible();
  const heroBox = (await hero.boundingBox())!;
  const change = hero.getByText(/^[+−-]?0(\.0)?%$/).first();
  await expect(change).toBeVisible();
  const changeBox = (await change.boundingBox())!;
  expect(changeBox.y + changeBox.height - heroBox.y).toBeLessThanOrEqual(200);
  // Comparison rules are behind a disclosure, not shown on every visit.
  await expect(visible(page.getByText('Load × reps is training work—not a strength or muscle-growth score.', { exact: true }))).toHaveCount(0);
  // AC4: an exact 0% is the muted text colour (#6E6056 light, #BDAEA1 dark), never the success green.
  const colourOf = () => change.evaluate((el) => getComputedStyle(el).color);
  expect(await colourOf()).toBe('rgb(110, 96, 86)');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(colourOf).toBe('rgb(189, 174, 161)');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(colourOf).toBe('rgb(110, 96, 86)');
  // AC5: range chips and the weekly chart are visible together without scrolling.
  const chip = visible(page.getByRole('button', { name: '12 weeks', exact: true })).first();
  const chart = visible(page.getByLabel('Goblet Squat weekly volume over 12 weeks', { exact: true }));
  await expect(chip).toBeInViewport();
  await expect(chart).toBeInViewport();
  // Disclosure opens and closes.
  await page.getByRole('button', { name: 'Comparison rules', exact: true }).click();
  await expect(visible(page.getByText('Load × reps is training work—not a strength or muscle-growth score.', { exact: true }))).toBeVisible();
  await page.getByRole('button', { name: 'Hide comparison rules', exact: true }).click();
  await expect(visible(page.getByText('Load × reps is training work—not a strength or muscle-growth score.', { exact: true }))).toHaveCount(0);
  // AC6: no 1RM wording.
  await expect(page.getByText(/1RM|one-rep max|estimated max/i)).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  expect(errors).toEqual([]);
});
