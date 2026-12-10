import assert from 'node:assert/strict';
import test from 'node:test';

import { aiGuidanceErrorMessage } from './ai-guidance-errors.ts';
import { getAiGuidanceHealth, recordAiGuidanceHealth } from './ai-guidance-health.ts';

test('every guidance failure code maps to a plain next step (#117)', () => {
  const expected: Record<string, RegExp> = {
    NETWORK_REQUIRED: /AI needs a connection/,
    AI_NOT_CONFIGURED: /Connect an AI key in Settings → AI connection/,
    AI_KEY_INVALID: /Your AI key was rejected: reconnect it/,
    AI_KEY_QUOTA_EXCEEDED: /quota/i,
    AUTH_REQUIRED: /Sign in again/,
    HTTP_401: /Sign in again/,
    AI_PROVIDER_CONFIGURATION_INVALID: /configuration needs attention/,
    HTTP_404: /unavailable in this deployment/,
    REQUEST_TIMEOUT: /AI is unavailable right now: try again/,
    AI_PROVIDER_TIMEOUT: /AI is unavailable right now: try again/,
    AI_PROVIDER_UNAVAILABLE: /AI is unavailable right now: try again/,
    AI_EMPTY_RESPONSE: /AI is unavailable right now: try again/,
    INVALID_RESPONSE: /AI is unavailable right now: try again/,
    HTTP_500: /AI is unavailable right now: try again/,
    HTTP_502: /AI is unavailable right now: try again/,
    HTTP_503: /AI is unavailable right now: try again/,
  };
  for (const [code, pattern] of Object.entries(expected)) {
    assert.match(aiGuidanceErrorMessage(code, 'fallback'), pattern, code);
  }
});

test('unknown codes keep the server message and never become blank', () => {
  assert.equal(aiGuidanceErrorMessage('SOMETHING_NEW', 'Server said so'), 'Server said so');
  assert.equal(aiGuidanceErrorMessage('SOMETHING_NEW', ''), '');
});

type Row = { key: string; value: string; updated_at: string };
function fakeDb() {
  const rows = new Map<string, Row>();
  return {
    rows,
    db: {
      async getAllAsync() { return [...rows.values()]; },
      async runAsync(_sql: string, [key, value, updated_at]: string[]) { rows.set(key!, { key: key!, value: value!, updated_at: updated_at! }); },
    } as never,
  };
}

test('guidance health stores only a code and timestamp and reads back last success and error', async () => {
  const { db, rows } = fakeDb();
  assert.deepEqual(await getAiGuidanceHealth(db), { lastSuccess: null, lastError: null });
  await recordAiGuidanceHealth(db, 'AI_KEY_INVALID');
  await recordAiGuidanceHealth(db);
  const health = await getAiGuidanceHealth(db);
  assert.ok(health.lastSuccess);
  assert.match(health.lastError?.message ?? '', /AI key was rejected/);
  assert.deepEqual([...rows.values()].map((row) => row.value).sort(), ['AI_KEY_INVALID', 'OK']);
  await recordAiGuidanceHealth(db, 'HTTP_404');
  assert.match((await getAiGuidanceHealth(db)).lastError?.message ?? '', /unavailable in this deployment/);
});
