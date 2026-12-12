import { expect, test } from '@playwright/test';
import path from 'node:path';
import { collectPageErrors, completeOnboarding, prepareIsolatedJienContext } from './helpers';

test.use({ actionTimeout: 10_000 });

test('empty food search offers Photo estimate beside Create private food and keeps the search text (#121)', async ({ context, page }) => {
  const errors = collectPageErrors(page);
  await prepareIsolatedJienContext(context, page);
  await context.route('https://world.openfoodfacts.org/**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ count: 0, products: [] }),
    headers: { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' },
  }));
  await completeOnboarding(page);
  await page.goto('/meals/new');
  const search = page.getByLabel('Food search', { exact: true });
  await search.fill('zz hawker nonsense');
  await search.press('Enter');
  await expect(page.getByText('Create private food for “zz hawker nonsense”', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create private food', exact: true })).toBeVisible();
  await expect(page.getByText('Photo estimate', { exact: true })).toBeVisible();

  await page.getByLabel('Photo estimate', { exact: true }).setInputFiles(path.resolve('e2e/fixtures/nutrition-label.png'));
  await expect(page.getByRole('img', { name: 'Selected meal photo preview', exact: true })).toBeVisible();
  // The search text is carried into the editable photo context; nothing is analysed without consent.
  await expect(page.getByLabel('What is in this meal? (optional)', { exact: true })).toHaveValue('zz hawker nonsense');
  expect(errors).toEqual([]);
});

test('a search that matches local SG foods does not show the empty-search actions (#121)', async ({ context, page }) => {
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  await page.goto('/meals/new');
  const search = page.getByLabel('Food search', { exact: true });
  await search.fill('chai tow kway');
  await expect(page.getByText('Carrot cake, black', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Photo estimate', { exact: true })).toHaveCount(0);
});
