import { expect, test } from '@playwright/test';
import { completeOnboarding, fixJienClock, prepareIsolatedJienContext } from './helpers';

for (const width of [390, 1366]) {
  test(`Train before the first workout has one logger and keeps the plan action at ${width}px (#331)`, async ({ context, page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    // Noon in Singapore keeps today's default 18:00 plan in the future on every CI run.
    await fixJienClock(page);
    await prepareIsolatedJienContext(context, page);
    await completeOnboarding(page);
    const train = page.getByRole('tab', { name: 'Train', exact: true });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await train.click();
    await expect(button('Plan next workout')).toBeVisible();
    // The old duplicate had a longer accessible name than its visible label.
    const logActions = page.getByRole('button', { name: /^Log workout\b/ });
    await expect(logActions).toHaveCount(1);
    await expect(button('Log workout')).toBeEnabled();
    await testInfo.attach('Train before first workout', { body: await page.screenshot({ path: testInfo.outputPath('train.png') }), contentType: 'image/png' });

    await button('Plan workout').click();
    await button('Use Push routine starter').click();
    await page.getByRole('radio', { name: 'Set date and time', exact: true }).click();
    await button('Today').click();
    await button('Save workout plan').click();
    await expect(button('Start workout')).toBeVisible();
    await train.click();
    const start = page.getByRole('button', { name: /Start today's workout · Push session$/ });
    await expect(start).toBeVisible();
    await expect(logActions).toHaveCount(1);
    await start.click();
    await expect(page.getByText('Planned workout loaded', { exact: true })).toBeVisible();
  });
}

test('a past time today is rejected and a future time can still be saved (#326)', async ({ context, page }) => {
  // The former real-clock fixture failed after 18:00 Singapore time.
  await fixJienClock(page, 7 * 60 * 60 * 1000);
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByRole('tab', { name: 'Train', exact: true }).click();
  await button('Plan workout').click();
  await button('Use Push routine starter').click();
  await page.getByRole('radio', { name: 'Set date and time', exact: true }).click();
  await button('Today').click();
  await expect(page.getByLabel('Exact time', { exact: true }).filter({ visible: true })).toHaveValue('18:00');
  await button('Save workout plan').click();
  await expect(page.getByRole('alert')).toContainText('Choose a planned time in the future.');
  await expect(button('Start workout')).toHaveCount(0);

  await button('Late · 20:00').click();
  await button('Save workout plan').click();
  await expect(button('Start workout')).toBeVisible();
});
