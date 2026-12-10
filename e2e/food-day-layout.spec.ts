import { expect, test, type Page } from '@playwright/test';
import { collectPageErrors, completeOnboarding, expectNoHorizontalOverflow, prepareIsolatedJienContext } from './helpers';

/** Issue #64: Food day view keeps one primary action in thumb reach, human dates and large day controls. */
test.use({ actionTimeout: 10_000 });

const fontSize = (page: Page, text: string | RegExp) =>
  page.getByText(text, { exact: typeof text === 'string' }).first().evaluate((node) => parseFloat(getComputedStyle(node).fontSize));

for (const size of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
  test(`Food day view layout at ${size.width}x${size.height} (#64)`, async ({ context, page }) => {
    const errors = collectPageErrors(page);
    await page.setViewportSize(size);
    await prepareIsolatedJienContext(context, page);
    await completeOnboarding(page);
    await page.getByRole('button', { name: /^Food log\./ }).click();
    await expect(page.getByRole('heading', { name: 'Daily food log', exact: true })).toBeVisible();

    // AC2: empty state already has Add food in the bottom 40% without scrolling.
    const add = page.getByRole('button', { name: 'Add food', exact: true });
    await expect(add).toBeVisible();
    const box = (await add.boundingBox())!;
    expect(box.y, 'Add food sits in the bottom 40% of the screen').toBeGreaterThan(size.height * 0.6);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);

    // AC3/4: today has no ISO date and no next-day control; previous is >= 44x44.
    await expect(page.getByText(/\d{4}-\d{2}-\d{2}/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Next day', exact: true })).toHaveCount(0);
    const prev = page.getByRole('button', { name: 'Previous day', exact: true });
    const prevBox = (await prev.boundingBox())!;
    expect(prevBox.width).toBeGreaterThanOrEqual(44);
    expect(prevBox.height).toBeGreaterThanOrEqual(44);

    // Log 600 kcal.
    await add.click();
    await page.getByRole('textbox', { name: 'Food', exact: true }).fill('Layout QA');
    for (const [name, value] of [['Calories', '600'], ['Protein (g)', '30'], ['Carbs (g)', '60'], ['Fat (g)', '20']]) {
      await page.getByLabel(name!, { exact: true }).fill(value!);
    }
    await page.getByRole('button', { name: 'Add to day', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Edit Layout QA, 600 calories', exact: true })).toBeVisible();

    // AC1: Add food stays primary; Mark day complete is not styled like it.
    const addAfter = (await page.getByRole('button', { name: 'Add food', exact: true }).boundingBox())!;
    expect(addAfter.y).toBeGreaterThan(size.height * 0.6);
    const bg = (name: string, exact = true) => page.getByRole('button', { name, exact }).first().evaluate((n) => getComputedStyle(n).backgroundColor);
    expect(await bg('Mark day complete')).not.toBe(await bg('Add food'));

    // AC5: remaining value is at least as large as the logged value.
    const logged = await fontSize(page, '600');
    const remainingText = page.getByText(/kcal (below|above) target/);
    const remaining = await remainingText.evaluate((n) => parseFloat(getComputedStyle(n.previousElementSibling as Element).fontSize));
    expect(remaining).toBeGreaterThanOrEqual(logged);

    // Portion editor: footer steps aside.
    await page.getByRole('button', { name: 'Edit Layout QA, 600 calories', exact: true }).click();
    await expect(page.getByLabel('Portion', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add food', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add food', exact: true })).toBeVisible();

    // AC3/4 on a past day: Yesterday label + locale date, next-day control >= 44x44.
    await page.getByRole('button', { name: 'Previous day', exact: true }).click();
    await expect(page.getByText('Yesterday', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/\d{4}-\d{2}-\d{2}/)).toHaveCount(0);
    const nextBox = (await page.getByRole('button', { name: 'Next day', exact: true }).boundingBox())!;
    expect(nextBox.width).toBeGreaterThanOrEqual(44);
    expect(nextBox.height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: 'Previous day', exact: true }).click();
    await expect(page.getByText(/\d{4}-\d{2}-\d{2}/)).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
}
