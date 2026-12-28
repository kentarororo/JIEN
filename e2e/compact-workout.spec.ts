import { expect, test } from '@playwright/test';
import { collectPageErrors, completeOnboarding, expectNoHorizontalOverflow, prepareIsolatedJienContext } from './helpers';

/** Issue #61: compact set rows, pinned Finish/timer bar, setup collapsed. */
test.use({ actionTimeout: 10_000 });

for (const size of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
  test(`compact workout logger at ${size.width}x${size.height}`, async ({ context, page }) => {
    const errors = collectPageErrors(page);
    await page.setViewportSize(size);
    await prepareIsolatedJienContext(context, page);
    await completeOnboarding(page);
    await page.getByRole('button', { name: /Log workout/ }).first().click();
    await page.getByLabel('Find exercise for exercise 1').fill('Goblet Squat');

    // AC4: setup is collapsed; Exercise 1 starts above y=400.
    await expect(page.getByLabel('Session name')).toHaveCount(0);
    const heading = await page.getByText('Choose exercise', { exact: true }).boundingBox();
    expect(heading!.y, 'Exercise 1 starts above y=400').toBeLessThan(400);
    await page.getByRole('button', { name: /^Goblet Squat .*Choose$/ }).click();

    // AC1/AC2: three set rows visible without scrolling, each <= 72px tall with >= 44pt controls.
    const done = page.getByRole('button', { name: 'Mark set complete', exact: true });
    await expect(done).toHaveCount(3);
    for (let i = 0; i < 3; i += 1) {
      await expect(done.nth(i)).toBeInViewport({ ratio: 1 });
      const d = await done.nth(i).boundingBox();
      const load = await page.getByRole('textbox', { name: 'Load (kg)', exact: true }).nth(i).boundingBox();
      const reps = await page.getByRole('textbox', { name: 'Reps', exact: true }).nth(i).boundingBox();
      const badge = await page.getByRole('button', { name: `Set ${i + 1} type and details`, exact: true }).boundingBox();
      for (const b of [d, load, reps, badge]) {
        expect(b!.width).toBeGreaterThanOrEqual(44);
        expect(b!.height).toBeGreaterThanOrEqual(44);
        expect(b!.height).toBeLessThanOrEqual(72);
      }
    }

    // AC3: no permanent set-type chips; one tap on the badge opens type + RPE.
    await expect(page.getByRole('radio', { name: 'Warm-up', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Set 1 type and details', exact: true }).click();
    await page.getByRole('radio', { name: 'Warm-up', exact: true }).click();
    await expect(page.getByRole('radio', { name: 'Warm-up', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('textbox', { name: 'RPE', exact: true })).toBeVisible();

    // AC5 (browser part): Finish stays pinned while the screen scrolls and a field is focused.
    const finish = page.getByRole('button', { name: 'Finish workout', exact: true });
    await expect(finish).toBeInViewport();
    await page.getByRole('textbox', { name: 'Load (kg)', exact: true }).nth(1).focus();
    await expect(finish).toBeInViewport();
    await page.mouse.wheel(0, 2_000).catch(() => undefined);
    await expect(finish).toBeInViewport();

    // AC6: completing a set shades the row immediately.
    await page.getByRole('textbox', { name: 'Load (kg)', exact: true }).nth(1).fill('20');
    await page.getByRole('textbox', { name: 'Reps', exact: true }).nth(1).fill('10');
    await done.nth(1).click();
    await expect(page.getByRole('button', { name: 'Undo completed set', exact: true })).toHaveCount(1, { timeout: 100 + 400 });
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
}
