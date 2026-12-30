import { expect, test } from '@playwright/test';

import { WEB_SQLITE_LOCK_NAME } from '../src/lib/web-sqlite-lifecycle';
import { completeOnboarding, prepareIsolatedJienContext, qaSession } from './helpers';

test('a signed-out visitor can start Google sign-in while another page owns SQLite', async ({ context, page }) => {
  // Keep the actual browser lock until the tab closes. An auth-only visit
  // should neither block behind it nor try to evict the current owner.
  const owner = await context.newPage();
  await owner.goto('/manifest.webmanifest');
  await owner.evaluate(name => new Promise<void>((resolve, reject) => {
    void navigator.locks.request(name, () => {
      resolve();
      return new Promise<void>(() => {});
    }).catch(reject);
  }), WEB_SQLITE_LOCK_NAME);

  const authorize = 'https://jien-e2e.supabase.co/auth/v1/authorize*';
  await context.route('https://**/*', route => route.abort());
  await page.goto('/');
  const origin = new URL(page.url()).origin;
  const [request] = await Promise.all([
    page.waitForRequest(authorize),
    page.getByRole('button', { name: 'Continue with Google', exact: true }).click(),
  ]);
  const params = new URL(request.url()).searchParams;
  expect(params.get('provider')).toBe('google');
  expect(params.get('redirect_to')).toBe(origin + '/?auth_callback=1');
  expect(params.get('code_challenge')).toBeTruthy();
  expect((await owner.evaluate(() => navigator.locks.query())).held?.some(lock => lock.name === WEB_SQLITE_LOCK_NAME)).toBe(true);
});

test('a restored session still hands the database to a newer signed-in tab', async ({ context, page }) => {
  await prepareIsolatedJienContext(context, page);
  const setup = { name: 'What are you working toward?', exact: true };
  await page.reload();
  await expect(page.getByRole('heading', setup)).toBeVisible({ timeout: 30_000 });

  const newer = await context.newPage();
  await newer.goto('/');
  await expect(page.getByText('Startup code: LOCAL_STORAGE_HANDED_OFF')).toBeVisible();
  await expect(newer.getByRole('heading', setup)).toBeVisible({ timeout: 30_000 });
});

test('a displaced tab cannot reclaim storage across sign-out and session restore', async ({ context, page }) => {
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  const active = await context.newPage();
  await active.goto('/today');
  const retired = page.getByText('Startup code: LOCAL_STORAGE_HANDED_OFF');
  await expect(retired).toBeVisible();
  await active.getByRole('tab', { name: 'Settings' }).click();
  await active.getByRole('button', { name: 'Data', exact: true }).click();
  await active.route('https://jien-e2e.supabase.co/auth/v1/logout**', route => route.fulfill({
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  }));
  await active.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(active.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(retired).toBeVisible();

  await active.evaluate(session => {
    localStorage.setItem('sb-jien-e2e-auth-token', JSON.stringify(session));
  }, qaSession());
  await active.goto('/today');
  await expect(active.getByRole('heading', { name: 'Today', exact: true })).toBeVisible();
  await expect(retired).toBeVisible();
});
