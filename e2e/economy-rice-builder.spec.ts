import { expect, test } from '@playwright/test';
import { collectPageErrors, completeOnboarding, expectNoHorizontalOverflow, prepareIsolatedJienContext } from './helpers';

test.use({ actionTimeout: 10_000 });

test('economy rice builder: limits, preview, one editable plate, offline save and reload (#121)', async ({ context, page }) => {
  const errors = collectPageErrors(page);
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  await page.goto('/meals/new');
  await page.getByRole('button', { name: 'Build economy rice', exact: true }).click();
  const add = page.getByRole('button', { name: 'Add economy rice to meal', exact: true });
  await expect(add).toBeDisabled();
  await expect(page.getByText('Choose one to three different dishes.', { exact: true })).toBeVisible();

  const dish = (name: string) => page.getByRole('button', { name: name, exact: true });
  await dish('Curry chicken').click();
  await dish('Steamed fish').click();
  await dish('Tomato egg').click();
  await expect(page.getByText('Choose 1–3 dishes (3/3)', { exact: true })).toBeVisible();
  await dish('Fried egg').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Three dishes selected' })).toBeVisible();
  await expect(page.getByText('Choose 1–3 dishes (3/3)', { exact: true })).toBeVisible();
  await dish('Tomato egg').click();
  await expect(page.getByText('Choose 1–3 dishes (2/3)', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Half portion white rice', exact: true }).click();
  await expectNoHorizontalOverflow(page);

  await context.setOffline(true);
  await expect(add).toBeEnabled();
  await add.click();
  const name = page.getByRole('textbox', { name: 'Food', exact: true });
  await expect(name).toHaveCount(1);
  await expect(name).toHaveValue('Economy rice: Half portion white rice + Curry chicken + Steamed fish');
  const calories = page.getByLabel('Calories', { exact: true });
  await expect(calories).not.toHaveValue('');
  await calories.fill('555');
  await page.getByRole('button', { name: 'Add to day', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Daily food log', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit Economy rice: Half portion white rice + Curry chicken + Steamed fish, 555 calories', exact: true })).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Edit Economy rice: Half portion white rice \+ Curry chicken \+ Steamed fish, 555 calories$/ })).toBeVisible();
  expect(errors).toEqual([]);
});
