import { expect, test } from '@playwright/test';
import { completeOnboarding, fixJienClock, prepareIsolatedJienContext, reloadFoodRoute } from './helpers';

test('empty Food day survives direct reload', async ({ context, page }) => {
  await fixJienClock(page);
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  await page.getByRole('tab', { name: 'Food', exact: true }).click();
  const empty = page.getByLabel('Food day status: Not logged', { exact: true });
  await expect(empty).toBeVisible();
  await reloadFoodRoute(page);
  await expect(empty).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add food', exact: true })).toBeEnabled();
});
