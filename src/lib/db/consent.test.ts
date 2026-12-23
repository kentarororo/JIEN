import assert from 'node:assert/strict';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';

import { parseDecision, permitsSync } from '../consent/index.ts';
import { allowsAi } from '../../../supabase/functions/_shared/privacy.ts';
import { localAiAllowed, readDecision, reconcileDecision, restoreDecision, saveDecision } from './consent.ts';
import { getSupabaseClient, invokeEdgeFunctionEnvelope } from './supabase.ts';
import { syncPendingChanges } from './sync-queue.ts';

const owner = '00000000-0000-4000-8000-000000000314';

function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    create table app_settings (key text primary key, value text, updated_at text);
    create table user_profile(id text primary key, ai_data_consent integer, ai_data_consented_at text);
    insert into user_profile values ('current', 1, 'legacy');
  `);
  return {
    runAsync: async (sql: string, args: SQLInputValue[] = []) => sqlite.prepare(sql).run(...args),
    getFirstAsync: async (sql: string, args: SQLInputValue[] = []) => sqlite.prepare(sql).get(...args),
    withTransactionAsync: async (task: () => Promise<void>) => {
      sqlite.exec('begin');
      try { await task(); sqlite.exec('commit'); }
      catch (error) { sqlite.exec('rollback'); throw error; }
    },
  } as unknown as SQLiteDatabase;
}

function server() {
  let receipt: Record<string, unknown> | null = null;
  const client = {
    from: () => client,
    select: () => client,
    eq: () => client,
    abortSignal: () => client,
    maybeSingle: async () => ({ data: receipt }),
    rpc: (_name: string, args: Record<string, unknown>) => ({
      abortSignal: async () => {
        if ((receipt?.revision ?? null) !== args.p_previous) return { data: null };
        receipt = { revision: args.p_revision, sync_allowed: args.p_sync, ai_allowed: args.p_ai,
          notice_version: args.p_version, decided_at: args.p_decided_at };
        return { data: args.p_revision };
      },
    }),
  };
  return client as unknown as SupabaseClient;
}

test('legacy, foreign, malformed, expired and pending choices never grant access', async () => {
  const db = database();
  assert.equal(await localAiAllowed(db), false);
  const choice = await saveDecision(db, owner, true, true);
  assert.equal(permitsSync(choice), false);
  assert.equal(await readDecision(db, 'other'), null);
  await assert.rejects(saveDecision(db, 'other', true, true));
  for (const patch of [{ version: 0 }, { sync: false }, { ai: 'true' }, { time: 'bad' }, { owner: 'other' }]) {
    assert.equal(parseDecision(JSON.stringify({ ...choice, ...patch }), owner), null);
  }
  assert.equal(parseDecision('{', owner), null);
});

test('receipt precedes sync, withdrawal beats a stale grant and a second device cannot replay it', async () => {
  const db = database();
  const other = database();
  const remote = server();
  assert.equal(await allowsAi(remote, owner), false);
  await saveDecision(db, owner, true, false);
  assert.equal(permitsSync(await reconcileDecision(db, remote, owner)), true);
  assert.equal(await allowsAi(remote, owner), false);
  await saveDecision(db, owner, true, true);
  await reconcileDecision(db, remote, owner);
  assert.equal(await localAiAllowed(db), true);
  assert.equal(await allowsAi(remote, owner), true);
  assert.deepEqual((await restoreDecision(other, remote, owner))?.revision, (await readDecision(db, owner))?.revision);
  await saveDecision(other, owner, true, true);
  await saveDecision(db, owner, false, true);
  assert.equal(await localAiAllowed(db), false);
  await reconcileDecision(db, remote, owner);
  assert.equal(await allowsAi(remote, owner), false);
  assert.equal((await reconcileDecision(other, remote, owner))?.conflict, true);
  assert.equal(await localAiAllowed(other), false);
  assert.equal(await allowsAi(remote, owner), false);
});

test('direct queue and AI entry points fail closed before any fetch, even with a legacy AI profile', async t => {
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://synthetic.invalid';
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'synthetic';
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected request'); });
  const db = database();
  const client = getSupabaseClient();
  t.mock.method(client.auth, 'getSession', async () => ({ data: { session: { user: { id: owner } } } }));
  for (const permission of ['missing', 'declined', 'sync-only']) {
    if (permission !== 'missing') {
      const c = await saveDecision(db, owner, permission === 'sync-only', false);
      await db.runAsync("UPDATE app_settings SET value=? WHERE key='privacy_choices'", [JSON.stringify({ ...c, pending: false })]);
    }
    if (permission !== 'sync-only') assert.equal((await syncPendingChanges(db)).state, 'action_required');
    for (const name of ['wellness-chat', 'analyze-food-photo', 'ai-settings']) {
      await assert.rejects(invokeEdgeFunctionEnvelope(name, { action: 'save' }, { db, timeoutMs: 100 }),
        { code: 'AI_CONSENT_REQUIRED' });
    }
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('a delayed success cannot replace a newer offline withdrawal', async () => {
  const db = database();
  const grant = await saveDecision(db, owner, true, true);
  let resolve!: () => void;
  const started = new Promise<void>(ready => { resolve = ready; });
  let finish!: () => void;
  const delayed = new Promise<void>(ready => { finish = ready; });
  const client = { rpc: () => ({ abortSignal: async () => {
    resolve();
    await delayed;
    return { data: grant.revision };
  } }) } as unknown as SupabaseClient;
  const request = reconcileDecision(db, client, owner);
  await started;
  const withdrawal = await saveDecision(db, owner, false, false);
  finish();
  assert.equal(await request, null);
  assert.deepEqual(await readDecision(db, owner), withdrawal);
  assert.equal(await localAiAllowed(db), false);
});

test('withdrawal reconciles even if a previous grant reached the account but its receipt was lost', async () => {
  const db = database();
  const remote = server();
  const grant = await saveDecision(db, owner, true, true);
  await remote.rpc('save_privacy_choices', {
    p_previous: null, p_revision: grant.revision, p_version: grant.version, p_sync: true, p_ai: true, p_decided_at: grant.time,
  }).abortSignal(new AbortController().signal);
  assert.equal(await allowsAi(remote, owner), true);
  await saveDecision(db, owner, false, false);
  const result = await reconcileDecision(db, remote, owner);
  assert.equal(result?.pending, false);
  assert.equal(result?.conflict, false);
  assert.equal(await allowsAi(remote, owner), false);
  assert.equal(permitsSync(result), false);
});
