import { expect, test } from '@playwright/test';
import { completeOnboarding, expectNoHorizontalOverflow, prepareIsolatedJienContext, qaSession, QA_USER_ID } from './helpers';

test('Delete account keeps local data until confirmation and retries device cleanup separately', async ({ context, page }, info) => {
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const session = () => page.evaluate(() => localStorage.getItem('sb-jien-e2e-auth-token'));
  const before = await session();
  expect(before).toBeTruthy();
  const photoCount = (seed = false) => page.evaluate(({ id, seed }) => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('jien-web-photo-payload-v1:' + id, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('payloads', { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction('payloads', 'readwrite');
      const store = transaction.objectStore('payloads');
      if (seed) store.put({ id: 'synthetic-photo', ownerUserId: id, base64: 'dGVzdA==' });
      const count = store.count();
      transaction.oncomplete = () => { db.close(); resolve(count.result); };
      transaction.onabort = () => reject(transaction.error);
    };
  }), { id: QA_USER_ID, seed });
  expect(await photoCount(true)).toBe(1);
  let attempts = 0;
  await page.route('https://jien-e2e.supabase.co/functions/v1/delete-account', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fallback();
    expect(request.method()).toBe('POST');
    expect(request.headers().authorization).toBe(`Bearer ${qaSession().access_token}`);
    expect(request.postDataJSON()).toEqual({ version: 1, data: { confirmation: 'DELETE' } });
    attempts++;
    if (attempts === 1) return route.abort('failed');
    if (attempts === 2) return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { data: { deleted: false }, requestId: 'invalid-receipt' },
    });
    return route.fallback();
  });

  await page.getByRole('tab', { name: 'Settings' }).click();
  await button('Data').click();
  await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
  const open = button('Delete account');
  await open.click();
  const field = page.getByLabel('Type DELETE to continue');
  const confirm = button('Permanently delete account');
  await field.fill('delete');
  await expect(confirm).toBeDisabled();
  await button('Cancel').click();
  await open.click();
  await expect(field).toHaveValue('');
  await field.fill('DELETE');
  await expect(confirm).toBeEnabled();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: info.outputPath('confirmation.png') });

  await context.setOffline(true);
  await expect(page.getByRole('dialog').getByText('Needs a connection to delete your synced data')).toBeVisible();
  await expect(confirm).toBeDisabled();
  await page.screenshot({ path: info.outputPath('offline.png') });
  expect(attempts).toBe(0);
  await context.setOffline(false);
  await confirm.click();
  const failure = page.getByText(/Deletion wasn’t confirmed/);
  await expect(failure).toBeVisible();
  expect(await session()).toBe(before);
  await page.screenshot({ path: info.outputPath('retry.png') });
  await button('Retry').click();
  await expect.poll(() => attempts).toBe(2);
  await expect(failure).toBeVisible();
  expect(await session()).toBe(before);

  expect(await photoCount()).toBe(1);

  // Simulate a single interrupted IndexedDB cleanup after the verified receipt.
  await page.evaluate((userId) => {
    const original = indexedDB.open;
    indexedDB.open = function (name, version) {
      if (name === 'jien-web-photo-payload-v1:' + userId) {
        indexedDB.open = original;
        throw new Error('Interrupted test photo cleanup');
      }
      return original.call(indexedDB, name, version);
    };
  }, QA_USER_ID);
  await button('Retry').click();
  await expect(page.getByText(/Your account was deleted/)).toBeVisible();
  expect(await session()).toBe(before);
  await expect(button('Cancel')).toHaveCount(0);
  await button('Finish clearing this device').click();
  await expect(page.getByText('Continue with Google', { exact: true }).first()).toBeVisible();
  expect(await session()).toBeNull();
  expect(attempts).toBe(3);
  expect(await photoCount()).toBe(0);

  // Reopen the same synthetic owner's SQLite store with an empty cloud.
  await page.evaluate((value) => localStorage.setItem('sb-jien-e2e-auth-token', JSON.stringify(value)), qaSession());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'What are you working toward?' })).toBeVisible();
});
