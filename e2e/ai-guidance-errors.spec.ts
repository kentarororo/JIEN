import { expect, test, type Page } from '@playwright/test';
import { collectPageErrors, completeOnboarding, prepareIsolatedJienContext } from './helpers';

/** Issue #117: every AI guidance failure shows a plain next step and Settings records the last success/error. */
test.use({ actionTimeout: 10_000 });

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
type Mode = { status: number; error?: { code: string; message: string; retryable: boolean } } | 'success' | 'raw404' | 'abort';

const retry = async (page: Page) => { const b = page.getByRole('button', { name: 'Retry', exact: true }).locator('visible=true').first(); await b.scrollIntoViewIfNeeded(); await b.click(); };

async function openGuidance(page: Page) {
  await page.getByRole('tab', { name: 'Wellness', exact: true }).click();
  await page.getByRole('button', { name: /Open guidance$/ }).first().click();
  const review = page.getByRole('button', { name: 'Review profile', exact: true });
  if (await review.count()) {
    await review.first().click();
    for (let i = 0; i < 10 && !(await page.getByRole('radio', { name: /Allow contextual AI/ }).count()); i++) {
      await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
    }
    await page.getByRole('radio', { name: /Allow contextual AI/ }).first().click();
    await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
    await page.getByRole('button', { name: /Finish setup|Save/ }).first().click();
    await page.waitForTimeout(1000);
    await page.getByRole('tab', { name: 'Wellness', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Wellness', exact: true }).first()).toBeVisible();
    const open = page.getByRole('button', { name: /Open guidance$/ });
    if (await open.count()) await open.first().click();
  }
  const understand = page.getByRole('button', { name: 'I understand', exact: true });
  if (await understand.count()) await understand.first().click();
}

test('AI guidance failures give a plain next step and Settings shows last success and error (#117)', async ({ context, page }) => {
  const errors = collectPageErrors(page);
  await prepareIsolatedJienContext(context, page);
  await completeOnboarding(page);
  let mode: Mode = { status: 502, error: { code: 'AI_KEY_INVALID', message: 'server wording', retryable: false } };
  await context.route('https://jien-e2e.supabase.co/functions/v1/ai-settings', async (route) => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ headers: CORS, body: 'ok' }); return; }
    await route.fulfill({ headers: CORS, json: { data: { configured: true, credentialMode: 'personal', credentialSource: 'personal',
      provider: 'gemini', model: 'gemini-3.5-flash-lite', usagePolicy: 'user_billed' }, requestId: 'qa-ai-settings' } });
  });
  await context.route('https://jien-e2e.supabase.co/functions/v1/wellness-chat', async (route) => {
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ headers: CORS, body: 'ok' }); return; }
    const data = route.request().postDataJSON().data as { conversationId: string; assistantMessageId: string; assistantSequence: number };
    if (mode === 'success') {
      await route.fulfill({ headers: CORS, json: { data: { message: { id: data.assistantMessageId, conversationId: data.conversationId,
        sequence: data.assistantSequence, content: 'Keep today easy and eat a protein-led dinner.', createdAt: new Date().toISOString(), model: 'qa' } }, requestId: 'qa-ok' } });
    } else if (mode === 'raw404') {
      await route.fulfill({ status: 404, headers: CORS, contentType: 'text/plain', body: 'Function not found' });
    } else if (mode === 'abort') {
      await route.abort();
    } else {
      await route.fulfill({ status: mode.status, headers: CORS, json: { error: mode.error, requestId: 'qa-fail' } });
    }
  });

  await openGuidance(page);
  const message = page.getByLabel('Message', { exact: true }).locator('visible=true').last();
  await message.scrollIntoViewIfNeeded();
  await message.fill('Is a light session OK after a late hawker dinner?');
  await page.getByRole('button', { name: 'Send', exact: true }).locator('visible=true').first().click();
  await expect(page.getByText('Your AI key was rejected: reconnect it in Settings → AI connection.').first()).toBeVisible();

  const cases: Array<[Mode, string]> = [
    [{ status: 429, error: { code: 'AI_KEY_QUOTA_EXCEEDED', message: 'x', retryable: true } }, 'AI quota is exhausted.'],
    [{ status: 503, error: { code: 'AI_PROVIDER_CONFIGURATION_INVALID', message: 'x', retryable: false } }, 'The AI model or server configuration needs attention.'],
    ['raw404', 'AI guidance is unavailable in this deployment.'],
    [{ status: 503, error: { code: 'AI_PROVIDER_UNAVAILABLE', message: 'x', retryable: true } }, 'AI is unavailable right now: try again.'],
  ];
  for (const [next, text] of cases) {
    mode = next;
    await retry(page);
    await expect(page.getByText(text).first()).toBeVisible();
  }

  // Offline: plain "AI needs a connection", nothing blank or spinning.
  mode = 'success';
  await context.setOffline(true);
  await retry(page);
  await expect(page.getByText(/AI needs a (working )?connection/).first()).toBeVisible();
  await context.setOffline(false);

  // Retry to success.
  await retry(page);
  await expect(page.getByText('Keep today easy and eat a protein-led dinner.')).toBeVisible();
  await expect(page.getByText(/not medical advice/i).locator('visible=true').first()).toBeVisible();

  // Settings shows last success and last error without keys or prompts.
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /^AI connection, Meal photos and wellness replies/ }).click();
  await expect(page).toHaveURL(/\/settings\/ai$/);
  await expect(page.getByText('Guidance health on this device', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Last successful reply: (?!No successful)/)).toBeVisible();
  await expect(page.getByText(/^Last error: .+\(.+\)$/)).toBeVisible();
  await expect(page.getByText(/Last error: None recorded/)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/^Last successful reply: (?!No successful)/)).toBeVisible();
  await expect(page.getByText(/^Last error: AI needs a connection/)).toBeVisible();
  await expect(page.getByText(/hawker dinner|server wording|qa-fail/)).toHaveCount(0);
  expect(errors).toEqual([]);
});
