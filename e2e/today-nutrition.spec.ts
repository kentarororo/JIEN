import { expect, test } from '@playwright/test';
import { collectPageErrors, completeOnboarding, expectNoHorizontalOverflow, prepareIsolatedJienContext } from './helpers';

test.use({ actionTimeout: 10_000 });

// #63: Today leads with calories and protein against target; empty sections stay hidden.
test('Today shows Not logged, then calories and protein vs target matching the Food day (#63)', async ({ context, page, browserName }) => {
  const errors = collectPageErrors(page);
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  await page.getByRole('tab', { name: 'Today', exact: true }).click();

  const calories = page.locator('[aria-label="Today calories"]:visible');
  const protein = page.locator('[aria-label="Today protein"]:visible');
  // AC3: a day with no food says Not logged, never 0 kcal.
  await expect(calories.getByText('Not logged', { exact: true })).toBeVisible();
  await expect(protein.getByText('Not logged', { exact: true })).toBeVisible();
  await expect(page.getByText(/^0 kcal/)).toHaveCount(0);
  // AC4: no empty Missed session section; AC5: old count tiles are gone.
  await expect(page.getByText('No missed sessions', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Missed session', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Food items', { exact: false })).toHaveCount(0);
  await expect(page.getByText('Sleep entries', { exact: false })).toHaveCount(0);
  // AC1: both numbers sit above the fold on a phone.
  await expect(calories).toBeInViewport();
  await expect(protein).toBeInViewport();
  // AC6: Next workout row, Food log and Weigh in are one tap away.
  await expect(page.getByLabel('Next workout', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Next workout', { exact: true }).getByRole('button', { name: 'Log workout', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Food log\./ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Weigh in/ })).toBeVisible();

  // Onboarding sets default targets, so Today shows them next to the Not logged state.
  await expect(calories.getByText('/ 2,020 kcal', { exact: true })).toBeVisible();
  await expect(protein.getByText('/ 130 g', { exact: true })).toBeVisible();

  // Log 600 kcal / 30 g protein in the Food log.
  await page.getByRole('button', { name: /^Food log\./ }).click();
  await page.getByRole('button', { name: 'Add food', exact: true }).click();
  await page.getByRole('textbox', { name: 'Food', exact: true }).fill('Today QA meal');
  for (const [name, value] of [['Calories', '600'], ['Protein (g)', '30'], ['Carbs (g)', '60'], ['Fat (g)', '20']]) {
    await page.getByLabel(name!, { exact: true }).fill(value!);
  }
  await page.getByRole('button', { name: 'Add to day', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit Today QA meal, 600 calories', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Today', exact: true }).click();

  // AC1/AC2: Today shows the same totals against the targets, with remaining amounts.
  await expect(calories.getByText('600', { exact: true })).toBeVisible();
  await expect(calories.getByText(/ 2,020 kcal/)).toBeVisible();
  await expect(calories.getByText('1,420 kcal left', { exact: true })).toBeVisible();
  await expect(protein.getByText('30', { exact: true })).toBeVisible();
  await expect(protein.getByText(/ 130 g/)).toBeVisible();
  await expect(protein.getByText('100 g left', { exact: true })).toBeVisible();
  const size = await calories.getByText('600', { exact: true }).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(28);
  await expect(calories.getByText('Not logged', { exact: true })).toHaveCount(0);
  await expect(protein.getByText('Not logged', { exact: true })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  // Offline-first: values persist across an offline reload.
  if (browserName === 'webkit') {
    // WebKit blocks service workers in this project so it can intercept Supabase.
    // Load only the local static shell. No cloud data can supply the saved totals.
    const origin = new URL(page.url()).origin;
    await page.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === 'GET' && url.origin === origin && !/^\/(api|auth|rest|functions)\//.test(url.pathname)) {
        return route.continue();
      }
      return route.abort('internetdisconnected');
    });
    await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  } else {
    await context.setOffline(true);
  }
  await page.reload();
  await expect(calories.getByText('600', { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
  if (browserName !== 'webkit') await context.setOffline(false);
  expect(errors).toEqual([]);
});
