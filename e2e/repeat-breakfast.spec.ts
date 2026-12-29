import { expect, test } from '@playwright/test';
import { collectPageErrors, completeOnboarding, expectNoHorizontalOverflow, prepareIsolatedJienContext } from './helpers';

for (const width of [390, 1366]) {
  test(`repeat breakfast after lunch offline from Today at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const errors = collectPageErrors(page);
    const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
    const food = page.getByRole('tab', { name: 'Food', exact: true });
    const breakfast = [['kaya toast', 'Kaya toast with two eggs'], ['kopi c', 'Kopi C']] as const;
    const lunch = [['chicken rice', 'Chicken rice, steamed chicken'], ['roti prata', 'Roti prata, plain'], ['kopi o', 'Kopi O']] as const;
    const openToday = async (time: string) => {
      await page.clock.setFixedTime(new Date(time));
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
    };
    const log = async (items: typeof breakfast | typeof lunch) => {
      await food.click();
      await button('Add food').click();
      const search = page.getByLabel('Food search', { exact: true });
      for (const [query, name] of items) {
        await search.fill(query);
        await page.getByText(name, { exact: true }).filter({ visible: true }).first().click();
        await expect(search).toHaveValue('');
      }
      await button('Add to day').click();
      for (const [, name] of items) await expect(button(new RegExp('^Edit ' + name + ', '))).toBeVisible();
    };

    await page.clock.setFixedTime(new Date('2026-08-31T08:00:00+08:00'));
    await prepareIsolatedJienContext(context, page);
    await completeOnboarding(page);
    await log(breakfast);
    await openToday('2026-09-01T08:00:00+08:00');
    await food.click();
    await button(/^Repeat Kaya toast/).click();
    await expect(button(/^Edit Kopi C,/)).toBeVisible();
    await openToday('2026-09-01T12:00:00+08:00');
    await log(lunch);

    await openToday('2026-09-02T08:00:00+08:00');
    await context.setOffline(true);
    await food.click();
    const repeat = button(/^Repeat last breakfast, Kaya toast with two eggs, Kopi C.*2 foods/);
    await expect(repeat).toBeInViewport({ ratio: 1 });
    await expect(button(/^Repeat Chicken rice.*3 foods/)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath(`${width}-choices.png`) });
    await repeat.click();
    for (const [, name] of breakfast) await expect(button(new RegExp('^Edit ' + name + ', '))).toBeVisible();
    for (const [, name] of lunch) await expect(button(new RegExp('^Edit ' + name + ', '))).toHaveCount(0);
    await expect(page.getByText('2 items', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${width}-copied.png`) });
    await button('Undo copy').click();
    await expect(page.getByText('No food logged', { exact: true }).first()).toBeVisible();
    await button('Choose past food').click();
    const picker = page.getByRole('dialog');
    await picker.getByRole('checkbox', { name: 'Select Kopi O', exact: true }).click();
    await picker.getByRole('button', { name: 'Copy selected · 1', exact: true }).click();
    await expect(button(/^Edit Kopi O,/)).toBeVisible();
    await expect(page.getByText('1 item', { exact: true })).toBeVisible();
    await button('Undo copy').click();
    await expect(page.getByText('No food logged', { exact: true }).first()).toBeVisible();
    await button('Previous day').click();
    await expect(page.getByText('5 items', { exact: true })).toBeVisible();
    await expect(button(/^Repeat last breakfast/)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
