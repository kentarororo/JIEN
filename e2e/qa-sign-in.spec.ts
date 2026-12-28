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
  await expect(page.locator('a[href*="qa-sign-in" i], meta[name="robots"]')).toHaveCount(0);
  await expect(page.getByLabel('Password')).toHaveCount(0);
  await expect(page).toHaveTitle('JIEN');
  await expect(page.getByLabel(/Example Food log/)).toBeVisible();
  for (const name of ['Privacy', 'Terms', 'Not medical advice']) {
    const link = page.getByRole('link', { name });
    await link.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(link).toBeFocused();
  }
});

test('a tester signs in with email and password on the unlisted path', async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto('/qa-sign-in');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page).toHaveTitle('JIEN');
  await expect(page.getByText('Use your email and password.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter your email.');

  await page.getByLabel('Email').fill(TESTER_EMAIL);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Email or password is wrong.');

  await page.getByLabel('Password').fill(TESTER_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByLabel('Password')).toHaveCount(0);
  await expect(page).not.toHaveURL(/qa-sign-in/);
  await expect(page).toHaveTitle('JIEN');
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('both entry routes have a branded first frame before JavaScript', async ({ page }) => {
  await page.route('**/*.js', (route) => route.abort());
  for (const path of ['/', '/qa-sign-in']) {
    await page.goto(path);
    await expect(page.locator('title')).toHaveCount(1);
    await expect(page).toHaveTitle('JIEN');
    const launch = page.getByRole('progressbar', { name: 'Opening JIEN' });
    await expect(launch).toHaveText('JIEN');
    await expect(launch.locator('img')).toHaveJSProperty('complete', true);
    await expect(page.locator('body')).not.toContainText(/Web tester startup|Preparing JIEN|Opening local storage/i);
  }
});

test('a storage failure offers one non-destructive retry and recovers', async ({ page }) => {
  // Simulate a failed storage open both before and after the #322 auth gate.
  const failure = await page.addInitScript((session) => {
    localStorage.setItem('sb-jien-e2e-auth-token', JSON.stringify(session));
    const request = navigator.locks.request.bind(navigator.locks);
    Object.defineProperty(navigator, 'locks', {
      value: {
        request(name: string, ...args: unknown[]) {
          if (name === 'jien:sqlite:jien.db') throw new Error('Quota exceeded');
          return Reflect.apply(request, navigator.locks, [name, ...args]);
        },
      },
    });
  }, qaSession());
  await page.goto('/');
  await expect(page.getByText(/No records were deleted/)).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(1);
  await failure.dispose();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'What are you working toward?' })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveTitle('JIEN');
});

test('the route directory cannot expose a public password link', async ({ page }) => {
  await page.goto('/_sitemap');
  await expect(page).toHaveTitle('JIEN');
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
  await expect(page.locator('a[href*="qa-sign-in" i]')).toHaveCount(0);
});
