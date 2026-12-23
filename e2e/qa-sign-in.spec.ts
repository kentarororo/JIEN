import { expect, test } from '@playwright/test';

import { collectPageErrors, expectNoHorizontalOverflow, fixJienClock, qaSession } from './helpers';

// Tester sign-in (issue 120). Supabase is mocked: one tester email/password pair
// is accepted, anything else gets Supabase's real "Invalid login credentials" error.
const SUPABASE_ORIGIN = 'https://jien-e2e.supabase.co';
const TESTER_EMAIL = 'browser-qa@jien.test';
const TESTER_PASSWORD = 'e2e-only-password';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version, accept-profile, content-profile, prefer, range',
  'Access-Control-Allow-Methods': 'DELETE, GET, HEAD, OPTIONS, PATCH, POST',
};

test.beforeEach(async ({ context, page }) => {
  await fixJienClock(page);
  await page.route('**/sw.js', (route) => route.abort()).catch(() => undefined);
  await context.route(`${SUPABASE_ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 200, headers: CORS, body: 'ok' });
      return;
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const body = request.postDataJSON() as { email?: string; password?: string } | null;
      const ok = body?.email === TESTER_EMAIL && body?.password === TESTER_PASSWORD;
      await route.fulfill({
        status: ok ? 200 : 400,
        headers: CORS,
        contentType: 'application/json',
        body: JSON.stringify(ok
          ? qaSession()
          : { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }),
      });
      return;
    }
    if (url.pathname === '/rest/v1/rpc/save_privacy_choices') {
      const receipt = request.postDataJSON();
      expect(receipt).toMatchObject({ p_version: 1, p_sync: false, p_ai: false });
      await route.fulfill({ headers: CORS, json: receipt.p_revision });
      return;
    }
    if (url.pathname.startsWith('/rest/v1/')) {
      await route.fulfill({ status: 200, headers: { ...CORS, 'Content-Range': '0-0/0' }, contentType: 'application/json', body: '[]' });
      return;
    }
    await route.fulfill({ status: 404, headers: CORS, contentType: 'application/json', body: JSON.stringify({ message: 'E2E route not mocked' }) });
  });
});

test('normal visitors see Google sign-in only', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.getByLabel('Password')).toHaveCount(0);
});

test('a tester signs in with email and password on the unlisted path', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto('/qa-sign-in');
  await expect(page.getByText('Tester sign-in. Use the account Ken set up for you.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter the tester email.');

  await page.getByLabel('Email').fill(TESTER_EMAIL);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Email or password is wrong.');

  await page.getByLabel('Password').fill(TESTER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Password')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Privacy choices' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Sync health records' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Allow AI guidance' })).not.toBeChecked();
  await page.getByRole('button', { name: 'Keep logs on this device' }).click();
  await expect(page).not.toHaveURL(/qa-sign-in/);
  await expect(page.getByRole('heading', { name: 'What are you working toward?' })).toBeVisible();
  expect(errors).toEqual([]);
});
