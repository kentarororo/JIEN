import { expect, test } from '@playwright/test';

import { collectPageErrors, completeOnboarding, prepareIsolatedJienContext } from './helpers';

// An open signed-in tab must not depend on a controlling worker for first
// navigation. Cold reload and precache coverage live in offline-pwa.spec.ts.
test.use({ serviceWorkers: 'block', actionTimeout: 10_000 });

test('first food and meal navigation work without a worker or network', async ({ context, page }) => {
  const errors = collectPageErrors(page);
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  const requests: string[] = [];
  page.on('request', request => {
    if (request.resourceType() === 'script') requests.push(new URL(request.url()).pathname);
  });

  await context.setOffline(true);
  try {
    await page.getByRole('tab', { name: 'Food', exact: true }).click();
    await page.getByRole('button', { name: 'Add food', exact: true }).click();
    await page.getByLabel('Food search', { exact: true }).fill('chicken rice');
    await page.getByRole('button', { name: 'Meal details (optional)', exact: true }).click();
    await page.getByLabel('Meal name', { exact: true }).fill('Offline lunch');
    await expect(page.getByLabel('Meal name', { exact: true })).toHaveValue('Offline lunch');
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.setOffline(false);
  }
});
