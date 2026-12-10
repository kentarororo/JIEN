import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { requestWellnessGuidance, WellnessProviderError, type WellnessProviderConfiguration } from './wellness-provider.ts';

const input = { system: 'Use only the supplied context.', prompt: 'Question: pacing?' };

for (const provider of ['gemini', 'anthropic'] as const) {
  const configuration: WellnessProviderConfiguration = { provider, apiKey: 'test-key', model: provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'claude-model' };
  for (const status of [401, 403, 404, 429, 500, 503]) {
    test(`${provider} HTTP ${status} preserves the provider status without leaking the body (#117)`, async () => {
      await assert.rejects(
        requestWellnessGuidance(configuration, input, { fetchImpl: async () => new Response('secret-provider-body test-key', { status }) }),
        (error: unknown) => {
          assert.ok(error instanceof WellnessProviderError);
          assert.equal((error as WellnessProviderError & { providerStatus?: number }).providerStatus, status);
          assert.ok(!error.message.includes('secret-provider-body') && !error.message.includes('test-key'));
          const retryable = status === 429 || status >= 500;
          assert.equal(error.retryable, retryable);
          assert.equal(error.code, retryable ? 'AI_PROVIDER_UNAVAILABLE' : 'AI_PROVIDER_CONFIGURATION_INVALID');
          return true;
        },
      );
    });
  }
}

test('wellness-chat maps 401/403 by credential source and 429 to a quota code (#117)', () => {
  const source = readFileSync(new URL('../wellness-chat/index.ts', import.meta.url), 'utf8');
  assert.match(source, /providerStatus === 401 \|\| cause\.providerStatus === 403/);
  assert.match(source, /credentialSource === 'personal'[\s\S]*?'AI_KEY_INVALID'[\s\S]*?'AI_PROVIDER_CONFIGURATION_INVALID'/);
  assert.match(source, /providerStatus === 429[\s\S]*?'AI_KEY_QUOTA_EXCEEDED'/);
});
