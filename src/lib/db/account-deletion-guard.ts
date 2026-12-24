import type { SQLiteDatabase } from 'expo-sqlite';

// Background reconciliation also writes photo payloads and notification state.
// Drain the entire pass before deletion and prevent a reconnect from starting another.
const backgroundWork = new WeakMap<SQLiteDatabase, Promise<void>>();
const paused = new WeakSet<SQLiteDatabase>();

export function accountDeletionPending(db: SQLiteDatabase) {
  return paused.has(db);
}

export async function runBackgroundReconciliation(db: SQLiteDatabase, work: () => Promise<void>) {
  if (paused.has(db)) return;
  const pass = work();
  backgroundWork.set(db, pass);
  try {
    await pass;
  } finally {
    if (backgroundWork.get(db) === pass) backgroundWork.delete(db);
  }
}

export async function pauseForAccountDeletion(db: SQLiteDatabase, sync?: Promise<unknown>) {
  paused.add(db);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled([backgroundWork.get(db), sync]),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Sync still running')), 8_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function resumeAfterDeletion(db: SQLiteDatabase) {
  paused.delete(db);
}
