import { expect, test } from '@playwright/test';
import { completeOnboarding, prepareIsolatedJienContext } from './helpers';

// #67: Settings polish. Touch taps leave no tab focus border; keyboard focus keeps one.
for (const width of [360, 390]) {
  test(`Settings drops the eyebrow, tab focus is keyboard-only, and the view switcher fits at ${width}px`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 800 });
    await prepareIsolatedJienContext(context, page);
    await completeOnboarding(page);
    const tabBorder = (label: string) =>
      page.locator(`[id="jien-tab-${label}"]`).evaluate((element) => getComputedStyle(element).borderTopColor);

    await page.getByRole('tab', { name: 'Settings' }).click();
    await expect(page.getByText('Account, preferences and data', { exact: false })).toHaveCount(0);
    expect(await tabBorder('Settings')).toBe('rgba(0, 0, 0, 0)');
    await page.getByRole('tab', { name: 'Today' }).click();
    expect(await tabBorder('Today')).toBe('rgba(0, 0, 0, 0)');

    await page.getByRole('tab', { name: 'Settings' }).click();
    for (const section of ['General', 'Reminders', 'Data']) {
      await page.getByText(section, { exact: true }).first().click();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    await page.locator('[id="jien-tab-Today"]').focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('jien-tab-Today');
    expect(await tabBorder('Today')).not.toBe('rgba(0, 0, 0, 0)');
  });
}
