import assert from 'node:assert/strict';
import test from 'node:test';

import type { SQLiteDatabase } from 'expo-sqlite';
import { deletionAction, deletionFailure } from '../account-deletion-state.ts';
import { accountDeletionPending, pauseForAccountDeletion, resumeAfterDeletion, runBackgroundReconciliation } from './account-deletion-guard.ts';
import { EdgeFunctionError, getSupabaseClient } from './supabase.ts';
import { deleteCloudAccount, parseAccountDeletionResponse } from './account-deletion-api.ts';

test('accepts only an explicit successful account-deletion result', () => {
  assert.deepEqual(parseAccountDeletionResponse({ deleted: true }), { deleted: true });
  for (const value of [null, {}, { deleted: false }, { deleted: 'true' }, []]) {
    assert.throws(
      () => parseAccountDeletionResponse(value),
      (cause: unknown) => cause instanceof EdgeFunctionError
        && cause.code === 'INVALID_RESPONSE'
        && cause.retryable === false,
    );
  }
});

test('only typed confirmation enables online deletion and failure requires an explicit retry', () => {
  for (const text of ['', 'delete', 'DELET', 'DELETE ME']) {
    assert.equal(deletionAction(text, false, false, false).disabled, true);
  }
  assert.deepEqual(deletionAction('DELETE', false, false, false), { disabled: false, retry: false });
  assert.deepEqual(deletionAction('DELETE', true, false, false), { disabled: true, retry: false });
  assert.deepEqual(deletionAction('DELETE', true, true, false), { disabled: true, retry: true });
  assert.deepEqual(deletionAction('DELETE', false, true, false), { disabled: false, retry: true });
  assert.deepEqual(deletionAction('', true, true, true), { disabled: false, retry: false });
  assert.match(deletionFailure('REQUEST_TIMEOUT'), /unconfirmed/);
  assert.match(deletionFailure('AUTH_REQUIRED'), /signed in/);
  assert.match(deletionFailure('ACCOUNT_DELETE_FAILED'), /Local records are unchanged/);
});

test('deletion drains active reconciliation, blocks reconnect work and can resume after failure', async () => {
  const db = {} as SQLiteDatabase;
  const events: string[] = [];
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const pass = runBackgroundReconciliation(db, async () => {
    await pending;
    events.push('drained');
  });
  const paused = pauseForAccountDeletion(db).then(() => events.push('paused'));
  await runBackgroundReconciliation(db, async () => { events.push('unexpected'); });
  assert.equal(events.length, 0);
  release();
  await Promise.all([pass, paused]);
  assert.equal(accountDeletionPending(db), true);
  resumeAfterDeletion(db);
  await runBackgroundReconciliation(db, async () => { events.push('resumed'); });
  assert.deepEqual(events, ['drained', 'paused', 'resumed']);
});

test('a changed session cannot delete the account that replaced the one in the sheet', async (t) => {
  const previousUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://jien-e2e.supabase.co';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_jien_e2e';
  try {
    const request = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No network expected'); });
    t.mock.method(getSupabaseClient().auth, 'getSession', async () => ({
      data: { session: { user: { id: 'different-user' }, access_token: 'synthetic' } }, error: null,
    }));
    await assert.rejects(deleteCloudAccount('original-user'), { code: 'AUTH_REQUIRED' });
    assert.equal(request.mock.callCount(), 0);
  } finally {
    if (previousUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    else process.env.EXPO_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    else process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = previousKey;
  }
});
