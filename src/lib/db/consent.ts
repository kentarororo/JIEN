import type { SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { NOTICE_VERSION, parseDecision, permitsSync, type Decision } from '../consent';
import { withExclusiveTransaction } from './exclusive-transaction';
import { getSetting, setSetting } from './app-settings';

const KEY = 'privacy_choices';
const OWNER = 'cloud_owner_user_id';

export async function readDecision(db: SQLiteDatabase, userId: string) {
  if (!userId || await getSetting(db, OWNER) !== userId) return null;
  return parseDecision(await getSetting(db, KEY), userId);
}

async function store(db: SQLiteDatabase, choice: Decision) {
  await setSetting(db, KEY, JSON.stringify(choice));
  const ai = permitsSync(choice) && choice.ai;
  await db.runAsync(
    "UPDATE user_profile SET ai_data_consent = ?, ai_data_consented_at = ? WHERE id = 'current'",
    [ai ? 1 : 0, ai ? choice.time : null],
  );
}

export async function saveDecision(db: SQLiteDatabase, owner: string, sync: boolean, ai: boolean) {
  return withExclusiveTransaction(db, async tx => {
    const bound = await getSetting(tx, OWNER);
    if (!owner || (bound && bound !== owner)) throw new Error('Account mismatch');
    if (!bound) await setSetting(tx, OWNER, owner);
    const old = await readDecision(tx, owner);
    const choice: Decision = {
      owner, version: NOTICE_VERSION, sync, ai: sync && ai,
      time: new Date().toISOString(), revision: randomUUID(),
      previous: old?.pending || old?.conflict ? old.previous : old?.revision ?? null,
      pending: true, conflict: false,
    };
    await store(tx, choice);
    return choice;
  });
}

async function replaceIfCurrent(db: SQLiteDatabase, choice: Decision) {
  return withExclusiveTransaction(db, async tx => {
    const current = await readDecision(tx, choice.owner);
    if (current?.revision !== choice.revision) return null;
    await store(tx, choice);
    return choice;
  });
}

// Never send health data while the decision is pending. Only the control
// record can travel after withdrawal. A stale device cannot re-grant by retrying.
export async function reconcileDecision(db: SQLiteDatabase, client: SupabaseClient, owner: string) {
  const choice = await readDecision(db, owner);
  if (!choice || choice.conflict) return choice;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const submit = async (previous: string | null) => {
      const { data, error } = await client.rpc('save_privacy_choices', {
        p_user: owner, p_previous: previous, p_revision: choice.revision,
        p_version: choice.version, p_sync: choice.sync, p_ai: choice.ai, p_decided_at: choice.time,
      }).abortSignal(controller.signal);
      if (error) throw error;
      if (data !== null && data !== choice.revision) throw new Error('Invalid privacy receipt');
      return data === choice.revision;
    };
    if (choice.pending) {
      if (await submit(choice.previous)) return replaceIfCurrent(db, { ...choice, pending: false });
    } else if (!choice.sync) return choice;

    const { data, error } = await client.from('privacy_choices')
      .select('revision,notice_version,sync_allowed,ai_allowed')
      .eq('user_id', owner).abortSignal(controller.signal).maybeSingle();
    if (error) throw error;
    if (data?.revision === choice.revision && data.notice_version === NOTICE_VERSION
      && data.sync_allowed === choice.sync && data.ai_allowed === choice.ai) {
      return choice.pending ? replaceIfCurrent(db, { ...choice, pending: false }) : readDecision(db, owner);
    }
    // A grant may have reached the account even if its response was lost.
    // Retry a withdrawal once only when it cannot expand either permission.
    if (choice.pending && !choice.ai && data?.notice_version === NOTICE_VERSION
      && (!choice.sync || data.sync_allowed === true)
      && (await readDecision(db, owner))?.revision === choice.revision
      && await submit(data.revision)) {
      return replaceIfCurrent(db, { ...choice, pending: false });
    }
    return replaceIfCurrent(db, {
      ...choice, previous: data?.revision ?? null, conflict: true, pending: false, sync: false, ai: false,
    });
  } finally {
    clearTimeout(timeout);
  }
}

// Restore only the account decision before hydration. Never import a legacy
// profile flag, or replace a local withdrawal waiting for its receipt.
export async function restoreDecision(db: SQLiteDatabase, client: SupabaseClient, owner: string) {
  const bound = await getSetting(db, OWNER);
  if (bound && bound !== owner) return null;
  if (await getSetting(db, KEY)) return readDecision(db, owner);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const { data, error } = await client.from('privacy_choices')
      .select('revision,notice_version,sync_allowed,ai_allowed,decided_at')
      .eq('user_id', owner).abortSignal(controller.signal).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const decision = parseDecision(JSON.stringify({
      owner, version: data.notice_version, sync: data.sync_allowed, ai: data.ai_allowed,
      time: new Date(data.decided_at).toISOString(), revision: data.revision,
      previous: null, pending: false, conflict: false,
    }), owner);
    if (!decision) return null;
    return withExclusiveTransaction(db, async tx => {
      const currentOwner = await getSetting(tx, OWNER);
      if (currentOwner && currentOwner !== owner) return null;
      if (await getSetting(tx, KEY)) return readDecision(tx, owner);
      await setSetting(tx, OWNER, owner);
      await store(tx, decision);
      return decision;
    });
  } finally {
    clearTimeout(timeout);
  }
}

export async function localAiAllowed(db: SQLiteDatabase) {
  const choice = await readDecision(db, await getSetting(db, OWNER) ?? '');
  return permitsSync(choice) && choice.ai;
}
