import { expect, test } from '@playwright/test';
import { completeOnboarding, expectNoHorizontalOverflow, fillOnboardingForm, fixJienClock, prepareIsolatedJienContext } from './helpers';

test('privacy before sync, local setup, retry and withdrawal', async ({ context, page }, info) => {
  await fixJienClock(page);
  await page.route('**/sw.js', route => route.abort());
  const evidence = async (name: string) => {
    await expectNoHorizontalOverflow(page);
    if (process.env.CAPTURE_PRIVACY) await page.screenshot({ path: `docs/qa/privacy-314/${info.project.name}-${name}.png` });
  };
  // Read the public notice before injecting the session. Otherwise startup can
  // see the session first and open the signed-in choices screen instead.
  await prepareIsolatedJienContext(context, page, async () => {
    await page.getByRole('button', { name: 'Privacy notice' }).click();
    await expect(page.getByText('What stays on this device')).toBeVisible();
    await evidence('notice');
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  });
  let remote: Record<string, unknown> | null = null;
  let fail = false;
  const calls: string[] = [];
  const receipts: Record<string, unknown>[] = [];
  await context.route('https://jien-e2e.supabase.co/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (request.method() === 'OPTIONS') return route.fallback();
    if (path === '/rest/v1/privacy_choices') return route.fulfill({ headers, json: remote ? [remote] : [] });
    if (path === '/rest/v1/rpc/save_privacy_choices') {
      const body = request.postDataJSON();
      receipts.push(body);
      if (fail) return route.fulfill({ headers, status: 403, json: { message: 'Unavailable' } });
      remote = { revision: body.p_revision, notice_version: body.p_version, sync_allowed: body.p_sync, ai_allowed: body.p_ai, decided_at: body.p_decided_at };
      return route.fulfill({ headers, json: body.p_revision });
    }
    if (request.method() === 'POST') calls.push(path);
    return route.fallback();
  });
  await page.goto('/');
  const sync = page.getByRole('checkbox', { name: 'Sync health records' });
  const ai = page.getByRole('checkbox', { name: 'Allow AI guidance' });
  await expect(sync).not.toBeChecked();
  await expect(ai).not.toBeChecked();
  await expect(ai).toBeDisabled();
  await evidence('choices');
  expect(calls).toEqual([]);
  await page.getByRole('button', { name: 'Keep logs on this device' }).click();
  await expect(page.getByRole('heading', { name: 'What are you working toward?', exact: true })).toBeVisible();
  expect(receipts[0]).toMatchObject({ p_sync: false, p_ai: false, p_version: 1 });
  // A second boot here used to replace the setup screen we had just reached.
  let reloads = 0;
  const countReload = () => { reloads += 1; };
  page.on('domcontentloaded', countReload);
  await fillOnboardingForm(page);
  page.off('domcontentloaded', countReload);
  expect(reloads).toBe(0);
  expect(receipts).toHaveLength(1);
  expect(calls).toEqual([]);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /Privacy choices/ }).click();
  await sync.click();
  await expect(ai).not.toBeChecked();
  await ai.click();
  fail = true;
  await page.getByRole('button', { name: 'Save choices' }).click();
  await expect(page.getByRole('button', { name: 'Retry update' })).toBeVisible();
  await evidence('retry');
  expect(calls).toEqual([]);
  fail = false;
  await page.getByRole('button', { name: 'Retry update' }).click();
  await expect.poll(() => calls).toContain('/rest/v1/users');
  await expect.poll(() => calls).toContain('/rest/v1/wellness_logs');
  await context.setOffline(true);
  await sync.click();
  await expect(ai).not.toBeChecked();
  await page.getByRole('button', { name: 'Keep logs on this device' }).click();
  await expect(page.getByText(/Saved here/)).toBeVisible();
  await evidence('withdrawal');
  await context.setOffline(false);
  await expect.poll(() => receipts.at(-1)?.p_sync).toBe(false);
  expect(receipts.at(-1)?.p_ai).toBe(false);
  await page.reload();
  await expect(sync).not.toBeChecked();
  await expect(ai).not.toBeChecked();
});

test('storage alone never sends a meal photo or unlocks chat', async ({ context, page }) => {
  await prepareIsolatedJienContext(context, page);
  const providerCalls: string[] = [];
  await context.route('https://jien-e2e.supabase.co/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/rest/v1/privacy_choices') {
      return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: [{
        notice_version: 1, sync_allowed: true, ai_allowed: false,
        revision: '90000000-0000-4000-8000-000000000314', decided_at: '2026-08-31T04:00:00Z',
      }] });
    }
    if (/\/(analyze-food-photo|wellness-chat)$/.test(path)) providerCalls.push(path);
    return route.fallback();
  });
  await completeOnboarding(page);
  await page.getByRole('tab', { name: 'Wellness', exact: true }).click();
  await page.getByRole('button', { name: 'Open guidance' }).click();
  await expect(page.getByText('AI guidance is off')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
  await page.goto('/meals/new');
  await page.getByRole('button', { name: 'Choose a meal photo from this device' }).setInputFiles('e2e/fixtures/nutrition-label.png');
  await expect(page.getByRole('button', { name: 'AI consent required' })).toBeDisabled();
  await page.getByRole('button', { name: 'Review AI consent' }).click();
  await expect(page.getByRole('checkbox', { name: 'Sync health records' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Allow AI guidance' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Review AI consent' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Go back' }).click();
  await expect(page.getByRole('button', { name: 'Review AI consent' })).toBeVisible();
  expect(providerCalls).toEqual([]);
});
