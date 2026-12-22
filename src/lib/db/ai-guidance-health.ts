import type { SQLiteDatabase } from 'expo-sqlite';

import { aiGuidanceErrorMessage } from './ai-guidance-errors';

export type AiGuidanceHealth = {
  lastSuccess: string | null;
  lastError: { at: string; message: string } | null;
};

export async function getAiGuidanceHealth(db: SQLiteDatabase): Promise<AiGuidanceHealth> {
  const rows = await db.getAllAsync<{ key: string; value: string; updated_at: string }>(
    "SELECT key, value, updated_at FROM app_settings WHERE key IN ('ai_guidance_success', 'ai_guidance_error')",
  );
  const success = rows.find(row => row.key === 'ai_guidance_success');
  const error = rows.find(row => row.key === 'ai_guidance_error');
  return {
    lastSuccess: success?.updated_at ?? null,
    lastError: error ? { at: error.updated_at, message: aiGuidanceErrorMessage(error.value, 'AI guidance failed. Retry the question.') } : null,
  };
}

export async function recordAiGuidanceHealth(db: SQLiteDatabase, errorCode?: string): Promise<void> {
  // Store only a machine code and timestamp, never a prompt, key or provider response.
  await db.runAsync(
    'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
    [errorCode ? 'ai_guidance_error' : 'ai_guidance_success', errorCode ?? 'OK', new Date().toISOString()],
  );
}
