import { expect, test } from '@playwright/test';
import { collectPageErrors, completeOnboarding, expectNoHorizontalOverflow, prepareIsolatedJienContext } from './helpers';

/** Issue #62: Add food leads with search; compact inputs; barcode entry on request. */
test.use({ actionTimeout: 10_000 });

for (const size of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
  test(`Add food search results sit above the tab bar and barcode entry is on request at ${size.width}x${size.height}`, async ({ context, page }) => {
    const errors = collectPageErrors(page);
    await page.setViewportSize(size);
    await prepareIsolatedJienContext(context, page);
    await completeOnboarding(page);
    await page.goto('/meals/new');

    const search = page.getByLabel('Food search', { exact: true });
    await expect(search).toBeVisible();
    // AC2: scan/photo/library reachable in one tap from the search area; manual stays one tap.
    await expect(page.getByRole('button', { name: 'Scan barcode', exact: true })).toBeVisible();
    await expect(page.getByLabel('Take a meal photo', { exact: true })).toHaveCount(1);
    await expect(page.getByLabel('Choose a meal photo from this device', { exact: true })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Enter food manually', exact: true })).toBeVisible();

    // AC3: barcode digits stay hidden until asked for.
    await expect(page.getByLabel('Barcode number', { exact: true })).toHaveCount(0);

    // AC5: typo tolerance still works.
    await search.fill('banan');
    const first = page.getByRole('button', { name: /Banana/i }).first();
    await expect(first).toBeVisible();

    // AC1: the first result is fully above the tab bar without scrolling.
    const tab = page.getByRole('tab', { name: 'Today', exact: true });
    const tabBox = await tab.boundingBox();
    const box = await first.boundingBox();
    expect(box, 'first result has a box').not.toBeNull();
    expect(tabBox, 'tab bar has a box').not.toBeNull();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height, 'first result bottom is above the tab bar').toBeLessThanOrEqual(tabBox!.y);

    // AC3: Type barcode reveals a full-width field with an untruncated placeholder; Hide barcode collapses it.
    await page.getByRole('button', { name: 'Type barcode', exact: true }).click();
    const barcode = page.getByLabel('Barcode number', { exact: true });
    await expect(barcode).toBeVisible();
    await expect(barcode).toHaveAttribute('placeholder', 'Barcode digits');
    const field = await barcode.boundingBox();
    expect(field!.width).toBeGreaterThan(size.width * 0.6);
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Hide barcode', exact: true }).click();
    await expect(page.getByLabel('Barcode number', { exact: true })).toHaveCount(0);

    // AC4: manual entry focuses the first Food row.
    await page.getByRole('button', { name: 'Enter food manually', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Food', exact: true })).toBeFocused();
    expect(errors).toEqual([]);
  });
}
