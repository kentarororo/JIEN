import { expect, test } from '@playwright/test';

import { WEB_SQLITE_LOCK_NAME } from '../src/lib/web-sqlite-lifecycle';
import { prepareIsolatedJienContext } from './helpers';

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
