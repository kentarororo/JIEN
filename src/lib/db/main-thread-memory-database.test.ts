import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

import type { SQLiteDatabase } from 'expo-sqlite';

// @ts-expect-error Expo bundles these JavaScript modules without public declarations.
import { MemoryVFS } from '../../../node_modules/expo-sqlite/web/wa-sqlite/MemoryVFS.js';
// @ts-expect-error Expo bundles these JavaScript modules without public declarations.
import * as SQLite from '../../../node_modules/expo-sqlite/web/wa-sqlite/sqlite-api.js';
// @ts-expect-error Expo bundles these JavaScript modules without public declarations.
import { SQLITE_DONE, SQLITE_OPEN_CREATE, SQLITE_OPEN_READWRITE, SQLITE_ROW } from '../../../node_modules/expo-sqlite/web/wa-sqlite/sqlite-constants.js';
import { migrateDatabase } from './migrate.ts';
import { SINGAPORE_FOOD_ESTIMATES } from '../../data/singapore-food-estimates.ts';
import { getTrainingProgrammeProgress, saveTrainingProgramme } from './training-programme.ts';
import { getUserProfile, saveUserProfile } from './profile.ts';
import { applyRemoteProfile, applyRemoteRows } from './cloud-sync.ts';
import { migratePrivateFoods } from './private-food-migration.ts';
import { acknowledgeQueuedUpsert } from './sync-queue.ts';
import { findUsualFoodServing, searchLocalFoodCatalog, lookupLocalFoodBarcode } from './food-catalog.ts';
import { acknowledgeMedicalDisclaimer } from './wellness.ts';
import { saveCardioSession, listCardioSessions, getCardioSession, deleteCardioSession } from './cardio.ts';
import { cardioBaseline, parseCardioMetadata, validateCardio } from '../training/cardio.ts';
import { getCompleteExportSnapshot } from './export.ts';
import type { SaveUserProfileInput } from './types.ts';
import type { TrainingProgramme } from '../planning/training-programme.ts';
import { exerciseTargetsNeedReview, updateExerciseTargetsAtomically } from './exercise-targets.ts';
import { resolveDatabaseJournalMode } from './database-journal-mode.ts';
import { withExclusiveTransaction } from './exclusive-transaction.ts';
import { saveNutritionTargetAtomically } from './nutrition-target-save.ts';
import { listPrivateFoods, removePrivateFood, savePrivateFood, stopSharingPrivateFood } from './private-food.ts';
import { clearRuntimeDiagnostics, getRuntimeDiagnostics, recordRuntimeDiagnostic } from './runtime-diagnostics.ts';
import { getAccountSyncHealth, recordAccountSyncHealth } from './sync-health.ts';
import {
  getRecentExerciseSessionSets,
  getExerciseSessionHistory,
  getWorkoutDetail,
  getWorkoutProgressComparison,
  listVolumeHistory,
  saveWorkout,
  updateWorkout,
} from './workouts.ts';
import { getDashboardSummary } from './dashboard.ts';
import { saveMeal, getDailyNutrition, getMealDetail, getMealLoggingPattern, setNutritionDayState } from './nutrition.ts';
import {
  addFoodCatalogItemsToDay,
  changeDailyFoodPortion,
  copyFoodHistoryToDay,
  getLatestFoodCopyMeal,
  listDailyFoodItems,
  listRecentFoodCopyDays,
  moveDailyFoodItem,
  removeDailyFoodItem,
  restoreDailyFoodItem,
  undoDailyFoodMove,
  undoFoodCopy,
} from './daily-food.ts';
import { getWellnessHubSummary } from './wellness.ts';
import { listCalendarActivity } from './calendar.ts';
import { toLocalDateKey } from '../time.ts';
import { resetLocalAccountData } from './account-data-reset.ts';
import { DEFAULT_TIME_BUDGET } from '../planning/session-time.ts';
import { buildPlannedWorkoutExercise } from '../planning/workout-plan.ts';
import { listExercises } from './exercises.ts';
import { savePlannedWorkout, reschedulePlannedWorkout } from './workouts.ts';
import { MainThreadMemoryDatabase, WebDatabaseDurabilityError, type MainThreadSQLiteApi } from './main-thread-memory-database.ts';

type WaSQLiteModule = Parameters<typeof SQLite.Factory>[0];

test('cardio validates observations and compares only matching recent activity durations', () => {
  const input = { activity: 'run' as const, minutes: 20, distanceKm: null, effort: null };
  assert.deepEqual(validateCardio(input), input);
  for (const minutes of [0, -1, NaN, Infinity, 1441]) assert.throws(() => validateCardio({ ...input, minutes }));
  for (const effort of [0, 11, NaN]) assert.throws(() => validateCardio({ ...input, effort }));
  for (const distanceKm of [0, -1, Infinity]) assert.throws(() => validateCardio({ ...input, distanceKm }));
  assert.equal(parseCardioMetadata({ version: 2, ...input }), null);
  assert.equal(parseCardioMetadata('not json'), null);
  const sessions = [10, 100, 20, 60].map((minutes, index) => ({ ...input, minutes, id: String(index),
    loggedAt: `2026-09-${10 + index}T10:00:00Z`, loggedOn: `2026-09-${10 + index}`, notes: '' }));
  assert.deepEqual(cardioBaseline(sessions, 'run', '2026-09-30'), { count: 3, medianMinutes: 60 });
  assert.deepEqual(cardioBaseline(sessions, 'run', '2026-09-12', '1'), { count: 2, medianMinutes: 15 });
  assert.deepEqual(cardioBaseline(sessions, 'cycle', '2026-09-30'), { count: 0, medianMinutes: null });
});

test('exclusive transaction retains repository results with the Expo native void-return contract', async () => {
  const scoped = {} as SQLiteDatabase;
  const native = { withExclusiveTransactionAsync: async (task: (tx: SQLiteDatabase) => Promise<void>) => { await task(scoped); } } as SQLiteDatabase;
  assert.equal(await withExclusiveTransaction(native, async (tx) => { assert.equal(tx, scoped); return 'saved'; }), 'saved');
  await assert.rejects(withExclusiveTransaction(native, async () => { throw new Error('rejected'); }), /rejected/);
});

test('exclusive transaction only returns after commit and propagates commit failures', async () => {
  let committed = false;
  const native = { withExclusiveTransactionAsync: async (task: (tx: SQLiteDatabase) => Promise<void>) => {
    await task({} as SQLiteDatabase);
    committed = true;
    throw new Error('commit failed');
  } } as unknown as SQLiteDatabase;
  await assert.rejects(withExclusiveTransaction(native, async () => 'not saved'), /commit failed/);
  assert.equal(committed, true);
});
type WaSQLiteFactoryType = (options: { wasmBinary: Uint8Array }) => Promise<WaSQLiteModule>;

// Expo generates this file as CommonJS but does not include public declarations
// or package metadata beside it. Explicit require keeps Node's Linux and Windows
// test runners from assigning different ESM interop shapes.
const requireFromTest = createRequire(import.meta.url);
const WaSQLiteFactory = requireFromTest(
  '../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.js',
) as WaSQLiteFactoryType;

test('daily food items preserve meal history, isolate edits and atomically sync removals', async () => {
  const module = await WaSQLiteFactory({ wasmBinary: readFileSync(new URL('../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm', import.meta.url)) });
  const sqlite = SQLite.Factory(module);
  const vfs = await MemoryVFS.create('daily-food-test', module);
  sqlite.vfs_register(vfs, false);
  const pointer = await sqlite.open_v2(':memory:', SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, 'daily-food-test');
  const db = new MainThreadMemoryDatabase(sqlite as MainThreadSQLiteApi, pointer, vfs, { done: SQLITE_DONE, row: SQLITE_ROW },
    { save: async () => undefined, close: async () => undefined }) as unknown as SQLiteDatabase;
  try {
    await migrateDatabase(db);
    const food = { name: 'Rice', quantity: 100, unit: 'g', caloriesKcal: 130, proteinG: 3, carbohydrateG: 28, fatG: 1, fibreG: null, source: 'ai_photo' as const, confidence: 0.6 };
    const id = await saveMeal(db, { name: 'Old lunch', type: 'lunch', eatenAt: new Date(2026, 0, 2, 12).toISOString(), items: [food, { ...food, name: 'Chicken', caloriesKcal: 200 }] });
    await saveMeal(db, { name: 'Other day', type: 'other', eatenAt: new Date(2026, 0, 1, 12).toISOString(), items: [food] });
    assert.equal((await getMealLoggingPattern(db, new Date(2026, 0, 3))).sampleDays, 1, 'individual day entries do not establish meal-frequency patterns');
    const [rice, chicken] = await listDailyFoodItems(db, '2026-01-02');
    const recentRice = (await searchLocalFoodCatalog(db, 'rize'))[0];
    assert.equal(recentRice?.name, 'Rice', 'fuzzy local search finds history without a provider request');
    assert.equal(recentRice?.isFromHistory, true);
    assert.equal(recentRice?.servingQuantity, 100, 'history suggestions retain the last logged portion');
    const copyDays = await listRecentFoodCopyDays(db, '2026-01-03');
    assert.deepEqual(copyDays.map((day) => day.date), ['2026-01-02', '2026-01-01']);
    assert.equal(copyDays[0]?.items.length, 2);
    assert.equal((await getLatestFoodCopyMeal(db, '2026-01-02'))?.id, id, 'previous meal includes the selected day');
    const preview = copyDays[0]!.items;
    await assert.rejects(copyFoodHistoryToDay(db, {
      targetDate: '2026-01-03', mealId: id, expectedItems: preview.slice(1),
    }), /meal changed/);
    assert.equal((await listDailyFoodItems(db, '2026-01-03')).length, 0);
    const mealCopy = await copyFoodHistoryToDay(db, { targetDate: '2026-01-03', mealId: id, expectedItems: preview });
    assert.equal(mealCopy.count, 2);
    assert.equal(mealCopy.mealIds.length, 1, 'a one-meal copy creates one meal');
    assert.equal((await listDailyFoodItems(db, '2026-01-03')).length, 2);
    // Undo removes exactly what one copy added (#129): a second copy and earlier food stay.
    await saveMeal(db, { name: 'Breakfast', type: 'breakfast', eatenAt: new Date(2026, 0, 4, 7).toISOString(), items: [{ ...food, name: 'Oats' }] });
    const dayCopy = await copyFoodHistoryToDay(db, { targetDate: '2026-01-04', sourceDate: '2026-01-02' });
    const keptCopy = await copyFoodHistoryToDay(db, { targetDate: '2026-01-04', sourceDate: '2026-01-01' });
    assert.equal((await listDailyFoodItems(db, '2026-01-04')).length, 4);
    const queuedBeforeUndo = (await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM sync_queue'))!.count;
    assert.equal(await undoFoodCopy(db, dayCopy.mealIds), 2);
    assert.deepEqual((await listDailyFoodItems(db, '2026-01-04')).map((item) => item.name).sort(), ['Oats', 'Rice']);
    assert.equal((await getDailyNutrition(db, '2026-01-04')).totals.caloriesKcal, 260, 'undone copy no longer counts');
    const undoneMeal = await db.getFirstAsync<{ deleted_at: string | null }>('SELECT deleted_at FROM meals WHERE id = ?', [dayCopy.mealIds[0]!]);
    assert.ok(undoneMeal?.deleted_at, 'undo tombstones the copied meal locally');
    const undoQueue = await db.getAllAsync<{ table_name: string; payload_json: string }>(
      'SELECT table_name, payload_json FROM sync_queue WHERE entity_id = ? OR entity_id IN (SELECT id FROM food_items WHERE meal_id = ?)',
      [dayCopy.mealIds[0]!, dayCopy.mealIds[0]!],
    );
    assert.ok(undoQueue.length >= 3 && undoQueue.every((row) => JSON.parse(row.payload_json).deleted_at), 'undo queues tombstones for the meal and its foods');
    assert.ok((await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM sync_queue'))!.count >= queuedBeforeUndo);
    assert.equal(await undoFoodCopy(db, dayCopy.mealIds), 0, 'a repeated undo is a safe no-op');
    assert.equal((await listDailyFoodItems(db, '2026-01-04')).length, 2);
    assert.equal(keptCopy.count, 1);
    await removeDailyFoodItem(db, (await listDailyFoodItems(db, '2026-01-04')).find((item) => item.name === 'Rice')!.id);
    await removeDailyFoodItem(db, (await listDailyFoodItems(db, '2026-01-04')).find((item) => item.name === 'Oats')!.id);
    await db.execAsync(`CREATE TEMP TRIGGER reject_copy_outbox BEFORE INSERT ON sync_queue
      BEGIN SELECT RAISE(ABORT, 'copy queue rejected'); END;`);
    await assert.rejects(copyFoodHistoryToDay(db, { targetDate: '2026-01-04', sourceDate: '2026-01-01' }), /copy queue rejected/);
    assert.equal((await listDailyFoodItems(db, '2026-01-04')).length, 0, 'copy and outbox roll back together');
    await db.execAsync('DROP TRIGGER reject_copy_outbox');
    const banana = (await searchLocalFoodCatalog(db, 'banana'))[0]!;
    await addFoodCatalogItemsToDay(db, '2026-01-05', [banana]);
    assert.equal((await listDailyFoodItems(db, '2026-01-05'))[0]?.name, 'Banana');
    // A double-tapped Quick add is one Undo away from right (issue 69).
    const duplicateIds = await addFoodCatalogItemsToDay(db, '2026-01-05', [banana]);
    assert.equal((await listDailyFoodItems(db, '2026-01-05')).length, 2);
    assert.equal(await undoFoodCopy(db, duplicateIds), 1);
    assert.deepEqual((await listDailyFoodItems(db, '2026-01-05')).map((item) => item.name), ['Banana']);
    assert.equal(rice?.mealId, id);
    assert.equal(chicken?.name, 'Chicken');
    assert.equal((await getDailyNutrition(db, '2026-01-02')).totals.caloriesKcal, 330);
    assert.equal((await getDailyNutrition(db, '2026-01-02')).dayState, 'partial');
    await setNutritionDayState(db, '2026-01-02', 'complete');
    assert.equal((await getDailyNutrition(db, '2026-01-02')).dayState, 'complete');
    const dayStateRow = await db.getFirstAsync<{ id: string }>(
      'SELECT id FROM nutrition_day_states WHERE logged_on = ?',
      ['2026-01-02'],
    );
    assert.ok(dayStateRow);
    const dayStateQueue = await db.getFirstAsync<{ table_name: string; payload_json: string }>(
      'SELECT table_name, payload_json FROM sync_queue WHERE entity_id = ?',
      [dayStateRow.id],
    );
    assert.equal(dayStateQueue?.table_name, 'nutrition_day_states');
    assert.equal(JSON.parse(dayStateQueue!.payload_json).state, 'complete');
    await setNutritionDayState(db, '2026-01-02', 'partial');
    assert.equal((await getDailyNutrition(db, '2026-01-02')).dayState, 'partial');
    const restoredDayStateId = '90000000-0000-4000-8000-000000000002';
    await applyRemoteRows(db, 'nutrition_day_states', [{
      id: restoredDayStateId,
      user_id: '90000000-0000-4000-8000-000000000001',
      logged_on: '2026-01-02',
      state: 'complete',
      created_at: '2026-01-02T00:00:00.000Z',
      updated_at: '2030-01-02T00:00:00.000Z',
      client_updated_at: '2030-01-02T00:00:00.000Z',
      deleted_at: null,
    }], { clientUpdatedAt: '2030-01-02T00:00:00.000Z', id: restoredDayStateId });
    assert.equal((await getDailyNutrition(db, '2026-01-02')).dayState, 'complete', 'remote restore preserves completion state');
    assert.equal((await db.getFirstAsync<{ id: string }>('SELECT id FROM nutrition_day_states WHERE logged_on = ?', ['2026-01-02']))?.id, restoredDayStateId);
    assert.equal((await getCompleteExportSnapshot(db)).nutritionDayStates[0]?.state, 'complete');
    await changeDailyFoodPortion(db, rice!.id, 50);
    assert.equal((await listDailyFoodItems(db, '2026-01-02'))[0]?.originalSource, 'ai_photo', 'portion corrections retain the photo estimate disclosure');
    assert.equal((await getDailyNutrition(db, '2026-01-02')).totals.caloriesKcal, 265);
    assert.equal((await getMealDetail(db, id))?.name, 'Old lunch');
    assert.equal((await getMealDetail(db, id))?.items[1]?.quantity, 100);
    const queue = async (entity: string) => JSON.parse((await db.getFirstAsync<{ payload_json: string }>('SELECT payload_json FROM sync_queue WHERE entity_id = ?', [entity]))!.payload_json);
    assert.equal((await queue(rice!.id)).original_source, 'ai_photo');
    assert.equal((await queue(rice!.id)).original_confidence, 0.6);
    assert.equal((await queue(rice!.id)).source, 'manual');
    assert.equal((await queue(rice!.id)).fibre_g, null);
    assert.equal((await queue(rice!.id)).calories_kcal, 65);
    for (const invalid of [0, -1, NaN, Infinity]) await assert.rejects(changeDailyFoodPortion(db, rice!.id, invalid));
    await db.execAsync(`CREATE TEMP TRIGGER reject_food_outbox BEFORE UPDATE ON sync_queue
      WHEN NEW.table_name = 'food_items' BEGIN SELECT RAISE(ABORT, 'food queue rejected'); END;`);
    await assert.rejects(changeDailyFoodPortion(db, rice!.id, 200), /food queue rejected/);
    await assert.rejects(removeDailyFoodItem(db, rice!.id), /food queue rejected/);
    assert.equal((await listDailyFoodItems(db, '2026-01-02'))[0]?.quantity, 50, 'failed outbox operations roll back local changes');
    await db.execAsync('DROP TRIGGER reject_food_outbox');
    await removeDailyFoodItem(db, rice!.id);
    assert.equal((await listDailyFoodItems(db, '2026-01-02')).length, 1);
    assert.equal((await getMealDetail(db, id))?.items[0]?.name, 'Chicken');
    assert.ok((await queue(rice!.id)).deleted_at);
    assert.equal((await queue(id)).deleted_at, null, 'parent remains while a sibling survives');
    await removeDailyFoodItem(db, chicken!.id);
    assert.equal((await getDailyNutrition(db, '2026-01-02')).meals.length, 0);
    assert.equal((await getDailyNutrition(db, '2026-01-02')).totals.caloriesKcal, 0);
    assert.equal((await getDailyNutrition(db, '2026-01-02')).dayState, 'not_logged', 'an empty day is unknown instead of zero intake');
    assert.ok((await queue(id)).deleted_at, 'last removal tombstones empty parent');
    await saveMeal(db, { name: 'Replacement meal', type: 'other', eatenAt: new Date(2026, 0, 2, 18).toISOString(), items: [food] });
    assert.equal((await getDailyNutrition(db, '2026-01-02')).dayState, 'complete', 'adding food back restores the retained Complete state');
    assert.equal((await listDailyFoodItems(db, '2026-01-01')).length, 1, 'other days remain intact');
    // #144: a title built from the foods drops the one removed; the outbox carries the new title.
    const autoNamed = await saveMeal(db, { name: 'Kaya toast, Kopi C', type: 'breakfast', eatenAt: new Date(2026, 0, 3, 8).toISOString(),
      items: [{ ...food, name: 'Kaya toast' }, { ...food, name: 'Kopi C' }] });
    const kopi = (await listDailyFoodItems(db, '2026-01-03')).find((item) => item.name === 'Kopi C')!;
    await removeDailyFoodItem(db, kopi.id);
    assert.equal((await getMealDetail(db, autoNamed))?.name, 'Kaya toast');
    assert.equal((await queue(autoNamed)).name, 'Kaya toast');
    assert.equal((await queue(autoNamed)).deleted_at, null);
    await assert.rejects(changeDailyFoodPortion(db, rice!.id, 100), /no longer/);
  } finally { await db.closeAsync(); }
});

test('a 2 g slip saved for a catalogue food keeps the usual 100 g beside it for portion checks (#139)', async () => {
  const module = await WaSQLiteFactory({ wasmBinary: readFileSync(new URL('../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm', import.meta.url)) });
  const sqlite = SQLite.Factory(module);
  const vfs = await MemoryVFS.create('usual-serving-test', module);
  sqlite.vfs_register(vfs, false);
  const pointer = await sqlite.open_v2(':memory:', SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, 'usual-serving-test');
  const db = new MainThreadMemoryDatabase(sqlite as MainThreadSQLiteApi, pointer, vfs, { done: SQLITE_DONE, row: SQLITE_ROW },
    { save: async () => undefined, close: async () => undefined }) as unknown as SQLiteDatabase;
  try {
    await migrateDatabase(db);
    const slip = { name: 'White rice, cooked', quantity: 2, unit: 'g', caloriesKcal: 2.6, proteinG: 0.1, carbohydrateG: 0.6, fatG: 0, fibreG: null, source: 'manual' as const, confidence: null };
    await saveMeal(db, { name: 'Dinner', type: 'other', eatenAt: new Date(2026, 0, 2, 19).toISOString(), items: [slip] });

    const recalled = (await searchLocalFoodCatalog(db, 'white rice')).find((item) => item.name === 'White rice, cooked');
    assert.equal(recalled?.isFromHistory, true);
    assert.equal(recalled?.servingQuantity, 2, 'the suggestion still offers the last logged portion');
    assert.equal(recalled?.usualServingQuantity, 100, 'and keeps the catalogue serving for the check');
    assert.equal(recalled?.usualServingUnit, 'g');

    assert.deepEqual(await findUsualFoodServing(db, 'white rice, cooked'), { quantity: 100, unit: 'g' }, 'a logged row finds its usual serving by name');
    assert.equal(await findUsualFoodServing(db, 'Auntie Mei\'s fried rice'), null, 'a food only in history has no catalogue serving');

    const historyOnly = { ...slip, name: 'Office pantry rice', quantity: 150 };
    await saveMeal(db, { name: 'Lunch', type: 'other', eatenAt: new Date(2026, 0, 3, 12).toISOString(), items: [historyOnly] });
    const pantry = (await searchLocalFoodCatalog(db, 'office pantry rice'))[0];
    assert.equal(pantry?.usualServingQuantity, undefined, 'no usual serving is invented for a history-only food');
  } finally { await db.closeAsync(); }
});

test('undo after removing a logged food puts back the same portion and meal, and only that removal (#85)', async () => {
  const module = await WaSQLiteFactory({ wasmBinary: readFileSync(new URL('../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm', import.meta.url)) });
  const sqlite = SQLite.Factory(module);
  const vfs = await MemoryVFS.create('undo-remove-test', module);
  sqlite.vfs_register(vfs, false);
  const pointer = await sqlite.open_v2(':memory:', SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, 'undo-remove-test');
  const db = new MainThreadMemoryDatabase(sqlite as MainThreadSQLiteApi, pointer, vfs, { done: SQLITE_DONE, row: SQLITE_ROW },
    { save: async () => undefined, close: async () => undefined }) as unknown as SQLiteDatabase;
  try {
    await migrateDatabase(db);
    const yogurt = { name: 'Greek yogurt', quantity: 250, unit: 'g', caloriesKcal: 147, proteinG: 25, carbohydrateG: 9, fatG: 1, fibreG: null, source: 'manual' as const, confidence: null };
    const queue = async (entity: string) => JSON.parse((await db.getFirstAsync<{ payload_json: string }>('SELECT payload_json FROM sync_queue WHERE entity_id = ?', [entity]))!.payload_json);

    // The issue's case: a lone yogurt entry, removed by mistake, comes back at 250 g, not the saved serving.
    const yogurtMeal = await saveMeal(db, { name: 'Greek yogurt', type: 'other', eatenAt: new Date(2026, 0, 6, 22).toISOString(), items: [yogurt] });
    const [logged] = await listDailyFoodItems(db, '2026-01-06');
    const removal = await removeDailyFoodItem(db, logged!.id);
    assert.equal(removal.mealRemoved, true, 'removing the only food empties its meal');
    assert.equal((await getDailyNutrition(db, '2026-01-06')).totals.caloriesKcal, 0);
    assert.equal(await restoreDailyFoodItem(db, removal), 'restored');
    const [back] = await listDailyFoodItems(db, '2026-01-06');
    assert.deepEqual([back?.id, back?.quantity, back?.unit, back?.caloriesKcal], [logged!.id, 250, 'g', 147], 'the same row, portion and calories come back');
    assert.equal((await getDailyNutrition(db, '2026-01-06')).totals.caloriesKcal, 147);
    assert.equal((await getMealDetail(db, yogurtMeal))?.name, 'Greek yogurt');
    assert.equal((await queue(logged!.id)).deleted_at, null, 'the food sync payload is no longer a tombstone');
    assert.equal((await queue(logged!.id)).quantity, 250);
    assert.equal((await queue(yogurtMeal)).deleted_at, null, 'the emptied meal is restored for sync too');
    assert.equal(await restoreDailyFoodItem(db, removal), 'already', 'a repeated Undo changes nothing');
    assert.equal((await listDailyFoodItems(db, '2026-01-06')).length, 1);

    // A food removed from a shared meal: the auto title (#144) goes back to naming it, siblings stay put.
    const breakfast = await saveMeal(db, { name: 'Kaya toast, Kopi C', type: 'breakfast', eatenAt: new Date(2026, 0, 7, 8).toISOString(),
      items: [{ ...yogurt, name: 'Kaya toast', quantity: 2, unit: 'slice', caloriesKcal: 300 }, { ...yogurt, name: 'Kopi C', quantity: 1, unit: 'cup', caloriesKcal: 90 }] });
    const kopi = (await listDailyFoodItems(db, '2026-01-07')).find((item) => item.name === 'Kopi C')!;
    const kopiRemoval = await removeDailyFoodItem(db, kopi.id);
    assert.equal((await getMealDetail(db, breakfast))?.name, 'Kaya toast');
    assert.equal(await restoreDailyFoodItem(db, kopiRemoval), 'restored');
    assert.equal((await getMealDetail(db, breakfast))?.name, 'Kaya toast, Kopi C');
    assert.equal((await queue(breakfast)).name, 'Kaya toast, Kopi C');
    assert.equal((await getDailyNutrition(db, '2026-01-07')).totals.caloriesKcal, 390);

    // A meal renamed by hand after the removal keeps its new name.
    const kopiAgain = await removeDailyFoodItem(db, kopi.id);
    await db.runAsync('UPDATE meals SET name = ? WHERE id = ?', ['Breakfast', breakfast]);
    assert.equal(await restoreDailyFoodItem(db, kopiAgain), 'restored');
    assert.equal((await getMealDetail(db, breakfast))?.name, 'Breakfast');

    // Undo only reverses its own removal: a row removed again since, or a meal emptied
    // by something else, is left alone.
    const stale = await removeDailyFoodItem(db, kopi.id);
    assert.equal(await restoreDailyFoodItem(db, stale), 'restored');
    await new Promise((resolve) => setTimeout(resolve, 5)); // distinct removal timestamps
    const latest = await removeDailyFoodItem(db, kopi.id);
    assert.equal(await restoreDailyFoodItem(db, stale), 'changed');
    assert.equal((await listDailyFoodItems(db, '2026-01-07')).length, 1, 'a stale Undo writes nothing');
    const toast = (await listDailyFoodItems(db, '2026-01-07'))[0]!;
    await removeDailyFoodItem(db, toast.id);
    assert.equal(await restoreDailyFoodItem(db, latest), 'changed', 'a meal emptied by a later removal is not revived by an earlier Undo');
    assert.equal((await listDailyFoodItems(db, '2026-01-07')).length, 0);

    // The restore and its outbox commit together.
    const lone = await saveMeal(db, { name: 'Banana', type: 'other', eatenAt: new Date(2026, 0, 8, 10).toISOString(), items: [{ ...yogurt, name: 'Banana', quantity: 1, unit: 'medium', caloriesKcal: 105 }] });
    const banana = (await listDailyFoodItems(db, '2026-01-08'))[0]!;
    const bananaRemoval = await removeDailyFoodItem(db, banana.id);
    await db.execAsync(`CREATE TEMP TRIGGER reject_restore_outbox BEFORE UPDATE ON sync_queue
      WHEN NEW.table_name = 'food_items' BEGIN SELECT RAISE(ABORT, 'restore queue rejected'); END;`);
    await assert.rejects(restoreDailyFoodItem(db, bananaRemoval), /restore queue rejected/);
    assert.equal((await listDailyFoodItems(db, '2026-01-08')).length, 0, 'a failed outbox write leaves the food removed');
    assert.ok((await db.getFirstAsync<{ deleted_at: string | null }>('SELECT deleted_at FROM meals WHERE id = ?', [lone]))?.deleted_at, 'and its meal too');
    await db.execAsync('DROP TRIGGER reject_restore_outbox');
    assert.equal(await restoreDailyFoodItem(db, bananaRemoval), 'restored', 'Undo again then works');
    assert.equal((await listDailyFoodItems(db, '2026-01-08'))[0]?.caloriesKcal, 105);
  } finally { await db.closeAsync(); }
});

test('a logged food moves to another day with its portion, and Undo puts it back (#87)', async () => {
  const module = await WaSQLiteFactory({ wasmBinary: readFileSync(new URL('../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm', import.meta.url)) });
  const sqlite = SQLite.Factory(module);
  const vfs = await MemoryVFS.create('move-food-test', module);
  sqlite.vfs_register(vfs, false);
  const pointer = await sqlite.open_v2(':memory:', SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, 'move-food-test');
  const db = new MainThreadMemoryDatabase(sqlite as MainThreadSQLiteApi, pointer, vfs, { done: SQLITE_DONE, row: SQLITE_ROW },
    { save: async () => undefined, close: async () => undefined }) as unknown as SQLiteDatabase;
  try {
    await migrateDatabase(db);
    const noodles = { name: 'Instant noodles', quantity: 1.5, unit: 'packet', caloriesKcal: 570, proteinG: 12, carbohydrateG: 78, fatG: 22, fibreG: null, source: 'manual' as const, confidence: null };
    const queue = async (entity: string) => JSON.parse((await db.getFirstAsync<{ payload_json: string }>('SELECT payload_json FROM sync_queue WHERE entity_id = ?', [entity]))!.payload_json);

    // The issue's case: supper logged at 00:08 on Thursday belongs to Wednesday. The lone entry
    // moves with it, same row, same 1.5 packets, same time of day.
    const supper = await saveMeal(db, { name: 'Instant noodles', type: 'other', eatenAt: new Date(2026, 0, 8, 0, 8).toISOString(), items: [noodles] });
    const [logged] = await listDailyFoodItems(db, '2026-01-08');
    const move = await moveDailyFoodItem(db, logged!.id, '2026-01-07');
    assert.equal(move.wholeMeal, true);
    assert.equal((await listDailyFoodItems(db, '2026-01-08')).length, 0, 'gone from the wrong day');
    const [moved] = await listDailyFoodItems(db, '2026-01-07');
    assert.deepEqual([moved?.id, moved?.quantity, moved?.unit, moved?.caloriesKcal], [logged!.id, 1.5, 'packet', 570]);
    assert.equal(new Date(moved!.eatenAt).getHours(), 0);
    assert.equal(new Date(moved!.eatenAt).getMinutes(), 8);
    assert.equal((await getDailyNutrition(db, '2026-01-07')).totals.caloriesKcal, 570);
    assert.equal((await getDailyNutrition(db, '2026-01-08')).totals.caloriesKcal, 0);
    assert.equal((await queue(supper)).eaten_on, '2026-01-07', 'the move syncs');
    assert.equal(await undoDailyFoodMove(db, move), 'restored');
    assert.equal((await listDailyFoodItems(db, '2026-01-08'))[0]?.id, logged!.id, 'Undo puts it back on Thursday');
    assert.equal((await queue(supper)).eaten_on, '2026-01-08');
    assert.equal(await undoDailyFoodMove(db, move), 'already', 'a repeated Undo changes nothing');
    await assert.rejects(moveDailyFoodItem(db, logged!.id, '2026-01-08'), /already on that day/);
    await assert.rejects(moveDailyFoodItem(db, logged!.id, '2999-01-01'), /today or an earlier day/);

    // A food that shares an entry gets its own entry on the new day; the rest stay, and the
    // auto title stops naming it (#144). Undo rejoins it and drops the new entry.
    const breakfast = await saveMeal(db, { name: 'Kaya toast, Kopi C', type: 'breakfast', eatenAt: new Date(2026, 0, 9, 8).toISOString(),
      items: [{ ...noodles, name: 'Kaya toast', quantity: 2, unit: 'slice', caloriesKcal: 300 }, { ...noodles, name: 'Kopi C', quantity: 1, unit: 'cup', caloriesKcal: 90 }] });
    const kopi = (await listDailyFoodItems(db, '2026-01-09')).find((item) => item.name === 'Kopi C')!;
    const kopiMove = await moveDailyFoodItem(db, kopi.id, '2026-01-10');
    assert.equal(kopiMove.wholeMeal, false);
    assert.deepEqual((await listDailyFoodItems(db, '2026-01-09')).map((item) => item.name), ['Kaya toast']);
    const [kopiMoved] = await listDailyFoodItems(db, '2026-01-10');
    assert.deepEqual([kopiMoved?.id, kopiMoved?.mealId, kopiMoved?.caloriesKcal], [kopi.id, kopiMove.toMealId, 90]);
    assert.equal((await getMealDetail(db, breakfast))?.name, 'Kaya toast');
    assert.equal((await getMealDetail(db, kopiMove.toMealId))?.name, 'Kopi C');
    assert.equal((await queue(kopi.id)).meal_id, kopiMove.toMealId, 'the food syncs into its new entry');
    assert.equal((await queue(kopiMove.toMealId)).eaten_on, '2026-01-10');
    assert.equal(await undoDailyFoodMove(db, kopiMove), 'restored');
    assert.deepEqual((await listDailyFoodItems(db, '2026-01-09')).map((item) => item.name), ['Kaya toast', 'Kopi C']);
    assert.equal((await listDailyFoodItems(db, '2026-01-10')).length, 0);
    assert.equal((await getMealDetail(db, breakfast))?.name, 'Kaya toast, Kopi C');
    assert.equal((await queue(kopi.id)).meal_id, breakfast);
    assert.ok((await queue(kopiMove.toMealId)).deleted_at, 'the emptied new entry syncs as removed');

    // Undo only reverses its own move: a food moved again since stays where it is.
    const again = await moveDailyFoodItem(db, kopi.id, '2026-01-10');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const onward = await moveDailyFoodItem(db, kopi.id, '2026-01-11');
    assert.equal(await undoDailyFoodMove(db, again), 'changed');
    assert.equal((await listDailyFoodItems(db, '2026-01-11'))[0]?.id, kopi.id, 'a stale Undo writes nothing');
    assert.equal(await undoDailyFoodMove(db, onward), 'restored');
    assert.equal((await listDailyFoodItems(db, '2026-01-10'))[0]?.id, kopi.id);

    // The move and its outbox commit together.
    const banana = await saveMeal(db, { name: 'Banana', type: 'other', eatenAt: new Date(2026, 0, 12, 10).toISOString(), items: [{ ...noodles, name: 'Banana', quantity: 1, unit: 'medium', caloriesKcal: 105 }] });
    const bananaItem = (await listDailyFoodItems(db, '2026-01-12'))[0]!;
    await db.execAsync(`CREATE TEMP TRIGGER reject_move_outbox BEFORE UPDATE ON sync_queue
      WHEN NEW.table_name = 'meals' BEGIN SELECT RAISE(ABORT, 'move queue rejected'); END;`);
    await assert.rejects(moveDailyFoodItem(db, bananaItem.id, '2026-01-11'), /move queue rejected/);
    assert.equal((await listDailyFoodItems(db, '2026-01-12'))[0]?.id, bananaItem.id, 'a failed outbox write leaves the food where it was');
    assert.equal((await getMealDetail(db, banana))?.eatenOn, '2026-01-12');
    await db.execAsync('DROP TRIGGER reject_move_outbox');
  } finally { await db.closeAsync(); }
});

test('main-thread database persists committed work and isolates delayed transactions from standalone operations', async () => {
  const wasmBinary = readFileSync(new URL(
    '../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm',
    import.meta.url,
  ));
  const module = await WaSQLiteFactory({ wasmBinary });
  const sqlite = SQLite.Factory(module);
  const vfsName = 'jien-node-migration-memory';
  const vfs = await MemoryVFS.create(vfsName, module);
  sqlite.vfs_register(vfs, false);
  const pointer = await sqlite.open_v2(
    ':memory:',
    SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE,
    vfsName,
  );
  const persistedImages: Uint8Array[] = [];
  let failNextSave = false;
  const database = new MainThreadMemoryDatabase(
    sqlite as MainThreadSQLiteApi,
    pointer,
    vfs,
    { done: SQLITE_DONE, row: SQLITE_ROW },
    {
      save: async (bytes) => {
        if (failNextSave) {
          failNextSave = false;
          throw new Error('quota');
        }
        persistedImages.push(bytes.slice());
      },
      close: async () => undefined,
    },
  ) as unknown as SQLiteDatabase;

  try {
    assert.equal(resolveDatabaseJournalMode(database), 'DELETE');
    assert.equal(resolveDatabaseJournalMode({}), 'WAL');
    await migrateDatabase(database);
    const version = await database.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    const exercises = await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM exercises');
    const foodColumns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(food_items)');
    const targetColumns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(nutrition_targets)');
    const setColumns = await database.getAllAsync<{ name: string }>('PRAGMA table_info(workout_sets)');
    assert.equal(version?.user_version, 21);
    const cardioInput = { activity: 'run' as const, minutes: 20, distanceKm: 3, effort: null };
    const cardioNow = new Date().toISOString();
    const cardioId = await saveCardioSession(database, cardioInput, cardioNow);
    assert.equal((await getCardioSession(database, cardioId))?.minutes, 20);
    const cardioQueue = async () => JSON.parse((await database.getFirstAsync<{ payload_json: string }>(
      `SELECT payload_json FROM sync_queue WHERE table_name = 'wellness_logs' AND entity_id = ?`, [cardioId]))!.payload_json);
    assert.deepEqual((await cardioQueue()).metadata, { version: 1, ...cardioInput });
    assert.equal((await cardioQueue()).sleep_duration_minutes, null);
    assert.equal((await listVolumeHistory(database)).length, 0, 'cardio creates no lifting sets');
    const exportedCardio = (await getCompleteExportSnapshot(database)).wellnessLogs.find((row) => row.id === cardioId);
    assert.ok(exportedCardio, 'cardio is included in the existing complete export');
    await saveCardioSession(database, { ...cardioInput, minutes: 25, effort: 6 }, cardioNow, cardioId);
    assert.equal((await listCardioSessions(database, '2000-01-01', '2099-12-31')).length, 1, 'editing preserves the session UUID');
    assert.equal((await cardioQueue()).metadata.minutes, 25);
    await database.runAsync("UPDATE wellness_logs SET metadata = ? WHERE id = ?", [JSON.stringify({ version: 2, ...cardioInput }), cardioId]);
    assert.equal(await getCardioSession(database, cardioId), null, 'unknown versions are not interpreted');
    await assert.rejects(saveCardioSession(database, cardioInput, cardioNow, cardioId), /cannot be edited/);
    await assert.rejects(deleteCardioSession(database, cardioId), /cannot be removed/);
    await database.runAsync("UPDATE wellness_logs SET metadata = ? WHERE id = ?", [JSON.stringify({ version: 1, ...cardioInput, minutes: 25, effort: 6 }), cardioId]);
    await database.execAsync(`CREATE TEMP TRIGGER reject_cardio_queue BEFORE UPDATE ON sync_queue
      WHEN NEW.entity_id = '${cardioId}' BEGIN SELECT RAISE(ABORT, 'cardio queue rejected'); END;`);
    await assert.rejects(saveCardioSession(database, { ...cardioInput, minutes: 50 }, cardioNow, cardioId), /cardio queue rejected/);
    assert.equal((await getCardioSession(database, cardioId))?.minutes, 25, 'queue failure rolls back the record');
    await database.execAsync('DROP TRIGGER reject_cardio_queue;');
    await deleteCardioSession(database, cardioId);
    assert.equal(await getCardioSession(database, cardioId), null);
    assert.ok((await cardioQueue()).deleted_at, 'deletion queues a tombstone');
    await assert.rejects(saveCardioSession(database, cardioInput, cardioNow, cardioId), /no longer available/);
    const timeExercise = (await listExercises(database))[0]!;
    const timePlanInput = { id: 'time-plan-qa', title: 'Time plan QA', performedOn: toLocalDateKey(), scheduledAt: null,
      exercises: [buildPlannedWorkoutExercise({ exercise: timeExercise, history: [], preferredLoadUnit: 'kg' })],
      timeBudget: { ...DEFAULT_TIME_BUDGET, restSeconds: 180 } };
    await savePlannedWorkout(database, timePlanInput);
    assert.deepEqual((await getWorkoutDetail(database, timePlanInput.id))?.plan?.timeBudget, timePlanInput.timeBudget);
    const timeQueued = async () => JSON.parse((await database.getFirstAsync<{ payload_json: string }>(
      `SELECT payload_json FROM sync_queue WHERE entity_id = ? AND table_name = 'workouts'`, [timePlanInput.id]))!.payload_json);
    assert.deepEqual((await timeQueued()).plan_json.timeBudget, timePlanInput.timeBudget);
    assert.equal((await getWorkoutDetail(database, timePlanInput.id))?.sets.length, 0, 'estimates never create observed work');
    const exportedTimePlan = (await getCompleteExportSnapshot(database)).workouts.find((row) => row.id === timePlanInput.id)!;
    assert.deepEqual(JSON.parse(String(exportedTimePlan.plan_json)).timeBudget, timePlanInput.timeBudget);
    await reschedulePlannedWorkout(database, timePlanInput.id, new Date(Date.now() + 86400000).toISOString());
    assert.deepEqual((await timeQueued()).plan_json.timeBudget, timePlanInput.timeBudget, 'rescheduling preserves estimate settings');
    await assert.rejects(savePlannedWorkout(database, { ...timePlanInput, timeBudget: { ...DEFAULT_TIME_BUDGET, restSeconds: -1 } }), /time estimate/);
    assert.deepEqual((await timeQueued()).plan_json.timeBudget, timePlanInput.timeBudget, 'invalid edits do not replace queued plans');
    await database.execAsync(`CREATE TEMP TRIGGER reject_time_plan_queue BEFORE UPDATE ON sync_queue
      WHEN NEW.entity_id = 'time-plan-qa' BEGIN SELECT RAISE(ABORT, 'time queue rejected'); END;`);
    await assert.rejects(savePlannedWorkout(database, { ...timePlanInput, timeBudget: DEFAULT_TIME_BUDGET }), /time queue rejected/);
    assert.deepEqual((await getWorkoutDetail(database, timePlanInput.id))?.plan?.timeBudget, timePlanInput.timeBudget);
    await database.execAsync('DROP TRIGGER reject_time_plan_queue;');
    await database.runAsync('DELETE FROM workouts WHERE id = ?', [timePlanInput.id]);
    await database.runAsync('DELETE FROM sync_queue WHERE entity_id = ?', [timePlanInput.id]);
    await assert.rejects(saveTrainingProgramme(database, null), /Complete your profile/);
    const profileInput: SaveUserProfileInput = { trainingExperience: 'intermediate', availableEquipment: ['machines'], injuryFlags: [],
      goals: ['strength'], typicalDietPattern: 'Varied', preferredLoadUnit: 'kg', aiDataConsent: false };
    const programme: TrainingProgramme = { version: 1, goal: 'strength', sessionsPerWeek: 3, targets: [{ muscleGroup: 'chest', weeklySetCredits: 8 }] };
    await saveUserProfile(database, profileInput);
    await saveTrainingProgramme(database, programme);
    await saveUserProfile(database, { ...profileInput, preferredLoadUnit: 'lb' });
    await acknowledgeMedicalDisclaimer(database);
    assert.deepEqual((await getUserProfile(database))?.trainingProgramme, programme);
    const queuedProfile = async () => JSON.parse((await database.getFirstAsync<{ payload_json: string }>(
      `SELECT payload_json FROM sync_queue WHERE table_name = 'users' AND entity_id = 'current-profile'`))!.payload_json);
    const savedProfilePayload = await queuedProfile();
    assert.deepEqual(savedProfilePayload.training_programme, programme, 'settings and consent writes must preserve queued targets');
    assert.equal(savedProfilePayload.preferred_load_unit, 'lb');
    assert.equal(savedProfilePayload.ai_data_consent, false);
    assert.ok(savedProfilePayload.medical_disclaimer_acknowledged_at);
    assert.deepEqual(JSON.parse(String((await getCompleteExportSnapshot(database)).profile?.training_programme)), programme);
    assert.equal((await getTrainingProgrammeProgress(database))?.completedSessions, 0);
    assert.equal((await getTrainingProgrammeProgress(database))?.rows[0]?.usual, null);
    assert.ok((await getTrainingProgrammeProgress(database))?.focus.length);
    await database.execAsync(`CREATE TEMP TRIGGER reject_programme_queue BEFORE UPDATE ON sync_queue
      WHEN NEW.table_name = 'users' BEGIN SELECT RAISE(ABORT, 'programme queue rejected'); END;`);
    await assert.rejects(saveTrainingProgramme(database, null), /programme queue rejected/);
    assert.deepEqual((await getUserProfile(database))?.trainingProgramme, programme, 'failed outbox write rolls back preferences');
    assert.deepEqual((await queuedProfile()).training_programme, programme, 'failed outbox write preserves queued targets');
    await database.execAsync('DROP TRIGGER reject_programme_queue;');
    await saveTrainingProgramme(database, null);
    await saveUserProfile(database, profileInput);
    assert.equal((await queuedProfile()).training_programme, null, 'clear must survive a later queued profile write');
    assert.equal(await getTrainingProgrammeProgress(database), null);
    const remoteProfile = { ...savedProfilePayload, created_at: '2026-01-01T00:00:00Z', updated_at: '2030-01-01T00:00:00Z', client_updated_at: '2030-01-01T00:00:00Z' };
    await applyRemoteProfile(database, remoteProfile);
    assert.deepEqual((await getUserProfile(database))?.trainingProgramme, programme, 'cloud restore uses the real profile mapper');
    await applyRemoteProfile(database, { ...remoteProfile, training_programme: null, client_updated_at: '2025-01-01T00:00:00Z' });
    assert.deepEqual((await getUserProfile(database))?.trainingProgramme, programme, 'older remote profile cannot erase local targets');
    await saveTrainingProgramme(database, null);
    assert.ok(Date.parse((await queuedProfile()).client_updated_at) > Date.parse(remoteProfile.client_updated_at), 'a fresh local edit advances the profile clock');
    await database.runAsync(`DELETE FROM user_profile WHERE id = 'current'`);
    await database.runAsync(`DELETE FROM sync_queue WHERE table_name = 'users'`);
    assert.equal(exercises?.count, 132);
    assert.equal(foodColumns.some((column) => column.name === 'desired_weekly_weight_change_percent'), false);
    assert.equal(targetColumns.some((column) => column.name === 'desired_weekly_weight_change_percent'), true);
    assert.equal(targetColumns.some((column) => column.name === 'weekly_check_in_day'), true, 'migration 19 adds the weekly check-in weekday');
    assert.equal(setColumns.some((column) => column.name === 'primary_muscle_group'), true);
    assert.equal(setColumns.some((column) => column.name === 'secondary_muscle_groups'), true);
    await recordAccountSyncHealth(database, {
      state: 'synced',
      pushed: 2,
      pulled: 4,
      profileRestored: true,
    }, '2026-09-02T02:00:00.000Z');
    await recordAccountSyncHealth(database, { state: 'offline' }, '2026-09-02T03:00:00.000Z');
    assert.deepEqual(await getAccountSyncHealth(database), {
      schemaVersion: 1,
      state: 'offline',
      lastAttemptAt: '2026-09-02T03:00:00.000Z',
      lastSuccessAt: '2026-09-02T02:00:00.000Z',
      pushed: 0,
      pulled: 0,
      profileRestored: false,
      code: null,
      safeMessage: null,
    });
    await recordRuntimeDiagnostic(database, new Error('private route /wellness/secret failed'), '2026-09-02T04:00:00.000Z');
    await recordRuntimeDiagnostic(database, new Error('IndexedDB quota for account secret@example.com'), '2026-09-02T05:00:00.000Z');
    assert.deepEqual(await getRuntimeDiagnostics(database), {
      schemaVersion: 1,
      totalCount: 2,
      firstOccurredAt: '2026-09-02T04:00:00.000Z',
      lastOccurredAt: '2026-09-02T05:00:00.000Z',
      lastCode: 'LOCAL_STORAGE_ERROR',
    });
    assert.equal((await database.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', ['runtime_diagnostics_v1']))?.value.includes('secret'), false);
    await clearRuntimeDiagnostics(database);
    assert.equal(await getRuntimeDiagnostics(database), null);
    await recordRuntimeDiagnostic(database, new Error('component render stopped'), '2026-09-02T06:00:00.000Z');
    assert.deepEqual(
      await database.getFirstAsync(
        `SELECT name, source, source_ref AS sourceRef, calories_kcal AS caloriesKcal
         FROM food_catalog_cache WHERE id = 'usda-2708418'`,
      ),
      { name: 'Congee', source: 'usda_fdc', sourceRef: '2708418', caloriesKcal: 39 },
    );
    await database.runAsync(`DELETE FROM food_catalog_cache WHERE id = 'usda-2708418'`);
    await database.runAsync(`DELETE FROM exercises WHERE id = '10000000-0000-4000-8000-000000000132'`);
    await database.execAsync('PRAGMA user_version = 12;');
    await migrateDatabase(database);
    assert.equal(
      (await database.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM food_catalog_cache
         WHERE id = 'usda-2708418' AND source = 'usda_fdc' AND source_ref = '2708418'`,
      ))?.count,
      1,
      'the v13 upgrade should add regional starter foods to an existing database',
    );
    assert.deepEqual(
      await database.getFirstAsync(
        `SELECT name, primary_muscle_group AS primaryMuscleGroup
         FROM exercises WHERE id = '10000000-0000-4000-8000-000000000132'`,
      ),
      { name: 'Belt Squat', primaryMuscleGroup: 'quads' },
      'the v15 upgrade should add the expanded catalog to an existing database',
    );
    const sgCount = async () => (await database.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM food_catalog_cache WHERE source = 'sg_estimate'`,
    ))?.count;
    assert.equal(await sgCount(), SINGAPORE_FOOD_ESTIMATES.length, 'v21 seeds every Singapore estimate');
    await database.runAsync(`DELETE FROM food_catalog_cache WHERE source = 'sg_estimate'`);
    await database.execAsync('PRAGMA user_version = 19;');
    await migrateDatabase(database);
    assert.equal(await sgCount(), SINGAPORE_FOOD_ESTIMATES.length, 'the v21 upgrade should add the SG starter set to an existing database');
    // Catalogue releases reach existing v21 devices without a schema bump (#121).
    const sgRows = () => database.getAllAsync<{ id: string; calories_kcal: number; updated_at: string; last_used_at: string | null }>(
      `SELECT id, calories_kcal, updated_at, last_used_at FROM food_catalog_cache WHERE source = 'sg_estimate' ORDER BY id`,
    );
    const lastSgIds = SINGAPORE_FOOD_ESTIMATES.slice(-3).map((food) => food.id);
    const editedId = SINGAPORE_FOOD_ESTIMATES[0]!.id;
    await database.runAsync(`UPDATE food_catalog_cache SET calories_kcal = 777, last_used_at = '2026-01-02T03:04:05.000Z' WHERE id = ?`, [editedId]);
    const beforeRefresh = await sgRows();
    const foodItemsBefore = (await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM food_items'))?.count;
    const privateFoodsBefore = (await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM private_foods'))?.count;
    await database.runAsync(`DELETE FROM food_catalog_cache WHERE id IN (${lastSgIds.map(() => '?').join(',')})`, lastSgIds);
    assert.equal(await sgCount(), SINGAPORE_FOOD_ESTIMATES.length - 3);
    // A failed insert rolls every addition back, then the next startup retries.
    await database.execAsync(`CREATE TEMP TRIGGER reject_sg_refresh BEFORE INSERT ON food_catalog_cache
      WHEN NEW.id = '${lastSgIds[2]}' BEGIN SELECT RAISE(ABORT, 'forced SG refresh failure'); END;`);
    await assert.rejects(() => migrateDatabase(database), /forced SG refresh failure/);
    assert.equal(await sgCount(), SINGAPORE_FOOD_ESTIMATES.length - 3, 'a failed refresh leaves no partial additions');
    await database.execAsync('DROP TRIGGER reject_sg_refresh;');
    await migrateDatabase(database);
    assert.equal(await sgCount(), SINGAPORE_FOOD_ESTIMATES.length, 'the next startup restores the missing foods');
    assert.deepEqual(
      (await sgRows()).filter((row) => !lastSgIds.includes(row.id)),
      beforeRefresh.filter((row) => !lastSgIds.includes(row.id)),
      'existing rows keep their nutrition edits, usage timestamps and updated_at',
    );
    const editedRow = (await sgRows()).find((row) => row.id === editedId);
    assert.equal(editedRow?.calories_kcal, 777, 'a refresh never overwrites an edited estimate');
    const afterRefresh = await sgRows();
    await migrateDatabase(database);
    assert.deepEqual(await sgRows(), afterRefresh, 'repeated startup changes nothing');
    assert.equal((await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM food_items'))?.count, foodItemsBefore, 'logged meal snapshots are untouched');
    assert.equal((await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM private_foods'))?.count, privateFoodsBefore, 'private foods are untouched');
    await database.runAsync(`UPDATE food_catalog_cache SET calories_kcal = ?, last_used_at = NULL WHERE id = ?`,
      [SINGAPORE_FOOD_ESTIMATES[0]!.caloriesKcal, editedId]);
    const chickenRiceMeta = await database.getFirstAsync<{ metadata_json: string; brand: string }>(
      `SELECT metadata_json, brand FROM food_catalog_cache WHERE id = 'sg-estimate-chicken-rice-steamed'`,
    );
    assert.equal(chickenRiceMeta?.brand, 'SG');
    const metadata = JSON.parse(chickenRiceMeta!.metadata_json) as { source: string; ingredients: { grams: number; fdcId: string | null }[] };
    assert.match(metadata.source, /FoodData Central/);
    assert.ok(metadata.ingredients.length > 0 && metadata.ingredients.every((item) => item.grams > 0 && item.fdcId));
    // A generic provider row with the same name, even recently used, must rank below the SG estimate.
    await database.runAsync(
      `INSERT INTO food_catalog_cache (id, name, serving_quantity, serving_unit, calories_kcal,
        protein_g, carbohydrate_g, fat_g, fibre_g, source, source_ref, updated_at, last_used_at)
       VALUES ('off-chicken-rice', 'Chicken rice', 100, 'g', 160, 7, 22, 4, NULL, 'open_food_facts', 'off-1', ?, ?)`,
      [new Date().toISOString(), new Date().toISOString()],
    );
    const chickenRiceResults = await searchLocalFoodCatalog(database, 'chicken rice', 12);
    assert.equal(chickenRiceResults[0]?.source, 'sg_estimate');
    assert.ok(chickenRiceResults.some((item) => item.id === 'off-chicken-rice'));
    assert.ok(chickenRiceResults.findIndex((item) => item.id === 'off-chicken-rice')
      > chickenRiceResults.findIndex((item) => item.source === 'sg_estimate'));
    for (const query of ['kopi c', 'roti prata', 'KOPI O kosong']) {
      const results = await searchLocalFoodCatalog(database, query);
      assert.equal(results[0]?.source, 'sg_estimate', `${query} should find an SG estimate offline`);
      assert.equal(results[0]?.brand, 'SG');
    }
    await database.runAsync(`DELETE FROM food_catalog_cache WHERE id = 'off-chicken-rice'`);
    // The SG set must not crowd out the starter staples people search for by name.
    const quickAddDefaults = await searchLocalFoodCatalog(database, '', 6);
    assert.ok(quickAddDefaults.every((item) => item.source === 'starter'), 'a new account\'s Quick add list shows starter staples, not SG dishes');
    assert.ok(quickAddDefaults.some((item) => item.name === 'Banana'));
    const eggResults = await searchLocalFoodCatalog(database, 'egg', 8);
    assert.equal(eggResults[0]?.name, 'Whole egg', 'egg finds Whole egg first');
    assert.ok(eggResults.slice(1).some((item) => item.source === 'sg_estimate'), 'SG egg dishes still follow');
    const chickenResults = await searchLocalFoodCatalog(database, 'chicken', 12);
    assert.equal(chickenResults[0]?.name, 'Chicken breast, cooked', 'chicken finds the plain staple first');
    // Provider-cache growth must not push catalogue or private foods past an SQL row limit (#121).
    const fillerStamp = new Date().toISOString();
    for (let index = 0; index < 1100; index += 1) {
      await database.runAsync(
        `INSERT INTO food_catalog_cache (id, name, serving_quantity, serving_unit, calories_kcal,
          protein_g, carbohydrate_g, fat_g, fibre_g, source, source_ref, updated_at)
         VALUES (?, ?, 100, 'g', 100, 5, 10, 3, NULL, 'open_food_facts', ?, ?)`,
        [`filler-${index}`, `Filler cache food ${index}`, `filler-${index}`, fillerStamp],
      );
    }
    await database.runAsync(
      `INSERT INTO food_catalog_cache (id, name, serving_quantity, serving_unit, calories_kcal,
        protein_g, carbohydrate_g, fat_g, fibre_g, source, source_ref, updated_at)
       VALUES ('late-cache-target', 'Zanzibar lateglow stew', 100, 'g', 120, 6, 12, 4, NULL, 'open_food_facts', 'late-1', ?)`,
      [fillerStamp],
    );
    const latePrivate = await savePrivateFood(database, {
      id: 'late-private-target', name: 'Quillfeather private bowl', brand: null, barcode: null,
      servingQuantity: 1, servingUnit: 'bowl', caloriesKcal: 300, proteinG: 20, carbohydrateG: 30, fatG: 9, fibreG: 3,
    });
    assert.equal((await searchLocalFoodCatalog(database, 'zanzibar lateglow'))[0]?.id, 'late-cache-target', 'a cache row beyond 500 is still searchable');
    assert.equal((await searchLocalFoodCatalog(database, 'quillfeather'))[0]?.id, latePrivate.id, 'a private food beyond 500 catalogue rows is still searchable');
    const lateChickenRice = await searchLocalFoodCatalog(database, 'chicken rice', 12);
    assert.equal(lateChickenRice[0]?.source, 'sg_estimate', 'SG estimates still rank first with a large cache');
    assert.deepEqual(await searchLocalFoodCatalog(database, 'qzxvjk no such food'), [], 'no-match still returns nothing');
    assert.deepEqual(await searchLocalFoodCatalog(database, 'z'), [], 'one character still returns nothing');
    await database.runAsync(`DELETE FROM food_catalog_cache WHERE id LIKE 'filler-%' OR id = 'late-cache-target'`);
    await database.runAsync(`DELETE FROM private_foods WHERE catalog_id = ?`, [latePrivate.id]);
    await database.runAsync(`DELETE FROM sync_queue WHERE table_name = 'private_foods' AND payload_json LIKE '%Quillfeather%'`);
    assert.equal(exerciseTargetsNeedReview({ primaryMuscleGroup: 'arms', secondaryMuscleGroups: [] }), true);
    assert.equal(exerciseTargetsNeedReview({ primaryMuscleGroup: 'biceps', secondaryMuscleGroups: ['forearms'] }), false);

    const privateFood = await savePrivateFood(database, {
      id: 'custom-protein-cereal',
      name: '  Protein cereal  ',
      brand: 'SG Test Brand',
      barcode: '0012345678905',
      servingQuantity: 55,
      servingUnit: 'g',
      caloriesKcal: 210,
      proteinG: 20,
      carbohydrateG: 24,
      fatG: 4,
      fibreG: 7,
    });
    assert.equal(privateFood.source, 'custom');
    assert.equal(privateFood.name, 'Protein cereal');
    assert.deepEqual(
      await database.getAllAsync(
        `SELECT catalog_id AS id, name, 'custom' AS source, calories_kcal AS caloriesKcal
         FROM private_foods WHERE name LIKE ? COLLATE NOCASE`,
        ['%protein cereal%'],
      ),
      [{ id: 'custom-protein-cereal', name: 'Protein cereal', source: 'custom', caloriesKcal: 210 }],
    );
    assert.equal((await searchLocalFoodCatalog(database, 'SG Test Brand'))[0]?.id, privateFood.id);
    assert.equal((await lookupLocalFoodBarcode(database, '0012345678905'))[0]?.id, privateFood.id);
    assert.equal((await listPrivateFoods(database, 'protein cereal'))[0]?.id, privateFood.id);
    assert.equal((await listPrivateFoods(database, 'SG Test Brand'))[0]?.id, privateFood.id);
    assert.equal((await listPrivateFoods(database, '00 12345678905'))[0]?.id, privateFood.id);
    assert.deepEqual(await listPrivateFoods(database, '001234567890'), [], 'barcode search requires an exact match');
    const snapshotMealId = await saveMeal(database, {
      name: 'Saved food snapshot',
      type: 'snack',
      eatenAt: new Date(2026, 0, 2, 12).toISOString(),
      items: [{
        name: privateFood.name,
        quantity: privateFood.servingQuantity,
        unit: privateFood.servingUnit,
        caloriesKcal: privateFood.caloriesKcal,
        proteinG: privateFood.proteinG,
        carbohydrateG: privateFood.carbohydrateG,
        fatG: privateFood.fatG,
        fibreG: privateFood.fibreG,
        source: 'manual',
      }],
    });
    const foodQueue = async () => JSON.parse((await database.getFirstAsync<{ payload_json: string }>(
      "SELECT payload_json FROM sync_queue WHERE table_name = 'private_foods' AND payload_json LIKE ?", ['%custom-protein-cereal%']))!.payload_json);
    const firstFoodPayload = await foodQueue();
    assert.equal(firstFoodPayload.barcode, '0012345678905');
    assert.equal(firstFoodPayload.brand, 'SG Test Brand');
    assert.equal(firstFoodPayload.user_id, undefined, 'owner is bound by authenticated sync, not input');
    assert.ok((await getCompleteExportSnapshot(database)).privateFoods?.some((row) => row.catalog_id === privateFood.id));
    await savePrivateFood(database, {
      id: privateFood.id,
      name: privateFood.name,
      brand: privateFood.brand,
      barcode: privateFood.barcode,
      servingQuantity: 55,
      servingUnit: 'g',
      caloriesKcal: 215,
      proteinG: 21,
      carbohydrateG: 24,
      fatG: 4,
      fibreG: 7,
    });
    assert.deepEqual(
      await database.getFirstAsync(
        `SELECT COUNT(*) AS count, MAX(calories_kcal) AS calories_kcal
         FROM private_foods WHERE catalog_id = ?`,
        [privateFood.id],
      ),
      { count: 1, calories_kcal: 215 },
      'updating a private food must replace its reusable serving instead of creating a duplicate',
    );
    assert.equal((await foodQueue()).id, firstFoodPayload.id, 'edits retain cloud UUID');
    assert.ok((await foodQueue()).client_updated_at > firstFoodPayload.client_updated_at);
    assert.equal((await getMealDetail(database, snapshotMealId))?.items[0]?.caloriesKcal, 210,
      'editing a reusable food must not rewrite a logged meal snapshot');
    await database.execAsync(`CREATE TEMP TRIGGER reject_private_food_queue BEFORE UPDATE ON sync_queue
      WHEN NEW.table_name = 'private_foods' BEGIN SELECT RAISE(ABORT, 'food queue rejected'); END;`);
    await assert.rejects(savePrivateFood(database, { ...privateFood, caloriesKcal: 999 }), /food queue rejected/);
    assert.equal((await lookupLocalFoodBarcode(database, '0012345678905'))[0]?.caloriesKcal, 215, 'outbox failure rolls back the food');
    await database.execAsync('DROP TRIGGER reject_private_food_queue;');
    assert.equal(firstFoodPayload.is_shared, false, 'food saves are private until explicitly shared');
    const sharedFood = await savePrivateFood(database, { ...privateFood, caloriesKcal: 215, proteinG: 21, isShared: true });
    assert.equal(sharedFood.isShared, true);
    assert.equal((await foodQueue()).is_shared, true, 'publication is queued atomically');
    assert.equal((await searchLocalFoodCatalog(database, 'SG Test Brand'))[0]?.isShared, true);
    const { isShared: ignoredVisibility, ...foodWithoutVisibility } = sharedFood;
    await savePrivateFood(database, foodWithoutVisibility);
    assert.equal((await foodQueue()).is_shared, true, 'ordinary edits preserve visibility');
    await database.execAsync(`CREATE TEMP TRIGGER reject_food_withdrawal BEFORE UPDATE ON sync_queue
      WHEN NEW.table_name = 'private_foods' BEGIN SELECT RAISE(ABORT, 'withdrawal queue rejected'); END;`);
    await assert.rejects(stopSharingPrivateFood(database, sharedFood.id), /withdrawal queue rejected/);
    assert.equal((await searchLocalFoodCatalog(database, 'SG Test Brand'))[0]?.isShared, true, 'failed withdrawal rolls back visibility');
    await database.execAsync('DROP TRIGGER reject_food_withdrawal;');
    const inFlightPublication = (await database.getFirstAsync<{ id: string; payload_json: string }>(
      "SELECT id, payload_json FROM sync_queue WHERE table_name = 'private_foods'"))!;
    await stopSharingPrivateFood(database, sharedFood.id);
    assert.equal(await acknowledgeQueuedUpsert(database, inFlightPublication.id, inFlightPublication.payload_json), false,
      'an in-flight publication acknowledgement must not delete a newer withdrawal');
    assert.equal((await foodQueue()).is_shared, false, 'withdrawal supersedes pending publication');
    assert.equal((await foodQueue()).calories_kcal, 215, 'withdrawal preserves saved nutrition');
    assert.equal((await foodQueue()).id, firstFoodPayload.id, 'publication never forks identity');
    assert.equal((await database.getFirstAsync<{ count: number }>("SELECT COUNT(*) AS count FROM sync_queue WHERE table_name = 'private_foods'"))?.count, 1);
    await savePrivateFood(database, { ...sharedFood, isShared: true });
    await database.execAsync(`CREATE TEMP TRIGGER reject_shared_food_removal BEFORE UPDATE ON sync_queue
      WHEN NEW.table_name = 'private_foods' BEGIN SELECT RAISE(ABORT, 'removal queue rejected'); END;`);
    await assert.rejects(removePrivateFood(database, sharedFood.id), /removal queue rejected/);
    assert.equal((await listPrivateFoods(database, 'SG Test Brand'))[0]?.isShared, true,
      'failed removal rolls back both the tombstone and community withdrawal');
    await database.execAsync('DROP TRIGGER reject_shared_food_removal;');
    await removePrivateFood(database, sharedFood.id);
    assert.deepEqual(await listPrivateFoods(database, 'SG Test Brand'), [], 'removed foods leave My foods');
    assert.deepEqual(await searchLocalFoodCatalog(database, 'SG Test Brand'), [], 'removed foods leave Add food search');
    assert.ok((await foodQueue()).deleted_at, 'removal queues a tombstone');
    assert.equal((await foodQueue()).is_shared, false, 'removing a shared food also queues community withdrawal');
    assert.equal((await getMealDetail(database, snapshotMealId))?.items[0]?.caloriesKcal, 210,
      'removing a reusable food must not delete or rewrite its logged meal snapshot');
    const remoteFood = { ...firstFoodPayload, id: '90000000-0000-4000-8000-000000000111',
      catalog_id: 'custom-cloud-restored', name: 'Cloud tofu', barcode: '88888888', client_updated_at: '2030-01-01T00:00:00Z' };
    const foodCursor = { clientUpdatedAt: remoteFood.client_updated_at, id: remoteFood.id };
    await applyRemoteRows(database, 'private_foods', [remoteFood], foodCursor);
    assert.equal((await lookupLocalFoodBarcode(database, '88888888'))[0]?.name, 'Cloud tofu');
    await applyRemoteRows(database, 'private_foods', [{ ...remoteFood, name: 'Old tofu', client_updated_at: '2020-01-01T00:00:00Z' }], foodCursor);
    assert.equal((await lookupLocalFoodBarcode(database, '88888888'))[0]?.name, 'Cloud tofu', 'stale cloud writes do not replace newer foods');
    await applyRemoteRows(database, 'private_foods', [{ ...remoteFood, deleted_at: '2031-01-01T00:00:00Z', client_updated_at: '2031-01-01T00:00:00Z' }], foodCursor);
    assert.deepEqual(await lookupLocalFoodBarcode(database, '88888888'), [], 'cloud tombstones leave discovery');
    await database.runAsync(`INSERT INTO food_catalog_cache
      (id,name,serving_quantity,serving_unit,calories_kcal,protein_g,carbohydrate_g,fat_g,source,updated_at)
      VALUES ('custom-legacy-food','Legacy tofu',100,'g',90,10,3,4,'custom',?)`, [new Date().toISOString()]);
    await withExclusiveTransaction(database, migratePrivateFoods);
    await withExclusiveTransaction(database, migratePrivateFoods);
    assert.equal((await searchLocalFoodCatalog(database, 'Legacy tofu')).length, 1, 'legacy shortcuts backfill once');
    assert.ok(await database.getFirstAsync("SELECT id FROM food_catalog_cache WHERE id = 'custom-legacy-food'"), 'legacy recovery copy remains');
    assert.equal((await searchLocalFoodCatalog(database, 'Legacy tofu'))[0]?.isShared, false, 'legacy foods never publish automatically');

    await updateExerciseTargetsAtomically(database, '10000000-0000-4000-8000-000000000004', {
      primaryMuscleGroup: 'front delts',
      secondaryMuscleGroups: ['triceps', 'front_delts', 'triceps'],
    }, {
      now: () => '2026-08-24T08:00:00.000Z',
      enqueue: async (transactionDb, exercise, changedAt) => {
        await transactionDb.runAsync(
          `INSERT INTO sync_queue (id, table_name, entity_id, operation, payload_json, created_at)
           VALUES (?, 'exercises', ?, 'upsert', ?, ?)`,
          ['exercise-target-test', exercise.id, JSON.stringify({
            id: exercise.id,
            name: exercise.name,
            movement_pattern: exercise.movementPattern,
            primary_muscle_group: exercise.primaryMuscleGroup,
            secondary_muscle_groups: exercise.secondaryMuscleGroups,
            equipment: exercise.equipment,
            target_rep_min: exercise.targetRepMin,
            target_rep_max: exercise.targetRepMax,
            load_increment: exercise.loadIncrement,
            notes: exercise.notes,
            is_archived: exercise.isArchived,
            client_updated_at: changedAt,
            deleted_at: null,
          }), changedAt],
        );
      },
    });
    assert.deepEqual(
      await database.getFirstAsync(
        'SELECT primary_muscle_group, secondary_muscle_groups FROM exercises WHERE id = ?',
        ['10000000-0000-4000-8000-000000000004'],
      ),
      { primary_muscle_group: 'front_delts', secondary_muscle_groups: '["triceps"]' },
    );
    const exerciseQueue = await database.getFirstAsync<{ payload_json: string }>(
      `SELECT payload_json FROM sync_queue
       WHERE table_name = 'exercises' AND entity_id = ?`,
      ['10000000-0000-4000-8000-000000000004'],
    );
    assert.deepEqual(JSON.parse(exerciseQueue?.payload_json ?? '{}'), {
      id: '10000000-0000-4000-8000-000000000004',
      name: 'Machine Shoulder Press',
      movement_pattern: 'vertical_push',
      primary_muscle_group: 'front_delts',
      secondary_muscle_groups: ['triceps'],
      equipment: 'machine',
      target_rep_min: 8,
      target_rep_max: 12,
      load_increment: 2.5,
      notes: null,
      is_archived: false,
      client_updated_at: JSON.parse(exerciseQueue!.payload_json).client_updated_at,
      deleted_at: null,
    });

    const workoutTimestamp = new Date().toISOString();
    await saveWorkout(database, {
      id: '33333333-3333-4333-8333-333333333333',
      title: 'Snapshot test',
      startedAt: workoutTimestamp,
      exercises: [{
        exercise: {
          id: '10000000-0000-4000-8000-000000000001',
          name: 'Machine Chest Press',
          movementPattern: 'horizontal_push',
          primaryMuscleGroup: 'chest',
          secondaryMuscleGroups: ['triceps', 'front_delts'],
          equipment: 'machine',
          targetRepMin: 8,
          targetRepMax: 12,
          loadIncrement: 2.5,
          notes: null,
          isArchived: false,
        },
        sets: [{ reps: 10, loadValue: 40, loadUnit: 'kg', rpe: 8 }],
      }],
    });
    await updateExerciseTargetsAtomically(database, '10000000-0000-4000-8000-000000000001', {
      primaryMuscleGroup: 'front_delts',
      secondaryMuscleGroups: ['triceps'],
    }, { now: () => new Date().toISOString(), enqueue: async () => undefined });
    const snapshotHistory = await listVolumeHistory(database, new Date(Date.now() - 86_400_000));
    const snapshotSet = snapshotHistory.find((set) => set.movementPattern === 'horizontal_push');
    assert.equal(snapshotSet?.primaryMuscleGroup, 'chest', 'exercise edits must not reclassify saved sets');
    assert.deepEqual(snapshotSet?.secondaryMuscleGroups, ['triceps', 'front_delts']);
    await saveUserProfile(database, profileInput);
    await saveTrainingProgramme(database, programme);
    const progressBeforeEdit = await getTrainingProgrammeProgress(database);
    assert.equal(progressBeforeEdit?.rows[0]?.completed, 1, 'completed sets use their recorded muscle snapshot');
    assert.equal(progressBeforeEdit?.completedSessions, 1);
    await database.runAsync(`UPDATE workouts SET status = 'in_progress' WHERE id = '33333333-3333-4333-8333-333333333333'`);
    assert.equal((await getTrainingProgrammeProgress(database))?.rows[0]?.completed, 0, 'draft or active work is not completed weekly credit');
    assert.equal((await getTrainingProgrammeProgress(database))?.completedSessions, 0);
    await database.runAsync(`UPDATE workouts SET status = 'completed' WHERE id = '33333333-3333-4333-8333-333333333333'`);
    await database.runAsync(`UPDATE workout_sets SET deleted_at = ? WHERE workout_id = '33333333-3333-4333-8333-333333333333'`, [workoutTimestamp]);
    assert.equal((await getTrainingProgrammeProgress(database))?.rows[0]?.completed, 0, 'deleted sets no longer contribute');
    await database.runAsync(`UPDATE workout_sets SET deleted_at = NULL WHERE workout_id = '33333333-3333-4333-8333-333333333333'`);
    await database.runAsync(`DELETE FROM user_profile WHERE id = 'current'`);
    await database.runAsync(`DELETE FROM sync_queue WHERE table_name = 'users'`);
    const savedSet = await database.getFirstAsync<{ id: string }>(
      'SELECT id FROM workout_sets WHERE workout_id = ?',
      ['33333333-3333-4333-8333-333333333333'],
    );
    await updateWorkout(database, '33333333-3333-4333-8333-333333333333', {
      title: 'Snapshot test edited',
      startedAt: workoutTimestamp,
      exercises: [{
        exercise: {
          id: '10000000-0000-4000-8000-000000000001',
          name: 'Machine Chest Press',
          movementPattern: 'horizontal_push',
          primaryMuscleGroup: 'front_delts',
          secondaryMuscleGroups: ['triceps'],
          equipment: 'machine',
          targetRepMin: 8,
          targetRepMax: 12,
          loadIncrement: 2.5,
          notes: null,
          isArchived: false,
        },
        sets: [{ id: savedSet!.id, reps: 11, loadValue: 40, loadUnit: 'kg', rpe: 8 }],
      }],
    });
    const editedHistory = await listVolumeHistory(database, new Date(Date.now() - 86_400_000));
    const editedSet = editedHistory.find((set) => set.movementPattern === 'horizontal_push');
    assert.equal(editedSet?.primaryMuscleGroup, 'chest', 'editing reps must retain the recorded target snapshot');
    assert.deepEqual(editedSet?.secondaryMuscleGroups, ['triceps', 'front_delts']);
    const queuedSet = await database.getFirstAsync<{ payload_json: string }>(
      `SELECT payload_json FROM sync_queue WHERE table_name = 'sets' AND entity_id IN (
        SELECT id FROM workout_sets WHERE workout_id = ?
      )`,
      ['33333333-3333-4333-8333-333333333333'],
    );
    assert.equal(JSON.parse(queuedSet?.payload_json ?? '{}').primary_muscle_group, 'chest');

    const baselineExercise = {
      id: '10000000-0000-4000-8000-000000000001',
      name: 'Machine Chest Press',
      movementPattern: 'horizontal_push',
      primaryMuscleGroup: 'front_delts',
      secondaryMuscleGroups: ['triceps'],
      equipment: 'machine',
      targetRepMin: 8,
      targetRepMax: 12,
      loadIncrement: 2.5,
      notes: null,
      isArchived: false,
    };
    for (const [index, loadValue] of [30, 40, 100].entries()) {
      await saveWorkout(database, {
        id: `44444444-4444-4444-8444-44444444444${index}`,
        title: `Baseline session ${index + 1}`,
        startedAt: new Date(Date.now() - (3 - index) * 86_400_000).toISOString(),
        exercises: [{
          exercise: baselineExercise,
          sets: [{ reps: 10, loadValue, loadUnit: 'kg', rpe: 8 }],
        }],
      });
    }
    const recentSessions = await getRecentExerciseSessionSets(
      database,
      baselineExercise.id,
      { excludeWorkoutId: '33333333-3333-4333-8333-333333333333' },
    );
    assert.deepEqual(recentSessions.map((sets) => sets[0]?.loadValue), [100, 40, 30]);
    const recentComparison = await getWorkoutProgressComparison(
      database,
      '33333333-3333-4333-8333-333333333333',
    );
    assert.equal(recentComparison?.exercises[0]?.baselineSessionCount, 3);
    assert.equal(recentComparison?.exercises[0]?.baselineVolumeKg, 400);
    assert.equal(recentComparison?.exercises[0]?.changePercent, 10);

    // Exercise real save/outbox/read paths, not mocked SQL or just shared helpers.
    const mixedId = '55555555-5555-4555-8555-555555555555';
    const mixedStart = new Date().toISOString();
    const beforeMixed = await getDashboardSummary(database);
    const wellnessBeforeMixed = await getWellnessHubSummary(database);
    await saveWorkout(database, { id: mixedId, title: 'Mixed accounting', startedAt: mixedStart,
      exercises: [{ exercise: baselineExercise,
        sets: (['working', 'failure', 'drop', 'warmup'] as const).map((kind) => ({
          kind, reps: 10, loadValue: 20, loadUnit: 'kg' as const, rpe: null,
        })),
      }],
    });
    const mixedDetail = await getWorkoutDetail(database, mixedId);
    assert.equal(mixedDetail?.totalVolumeKg, 600);
    assert.deepEqual(mixedDetail?.sets.map((set) => set.kind), ['working', 'failure', 'drop', 'warmup']);
    const dashboard = await getDashboardSummary(database);
    assert.equal(dashboard.latestWorkout?.id, mixedId);
    assert.equal(dashboard.latestWorkout?.totalVolumeKg, 600);
    assert.equal(dashboard.weeklyVolumeKg - beforeMixed.weeklyVolumeKg, 600);
    assert.equal((await getWellnessHubSummary(database)).trainingVolume7DaysKg - wellnessBeforeMixed.trainingVolume7DaysKg, 600);
    const date = toLocalDateKey(new Date(mixedStart));
    const day = (await listCalendarActivity(database, date, date))[0]!;
    assert.equal(day.trainingWorkKg, 1040); // earlier edited workout 440 + mixed 600
    assert.equal(day.workingSetCount, 4); // one earlier + three training rows
    const exerciseHistory = await getExerciseSessionHistory(database, baselineExercise.id);
    const mixedSession = exerciseHistory?.sessions.find((session) => session.workoutId === mixedId);
    assert.equal(mixedSession?.volumeKg, 400);
    assert.deepEqual(mixedSession?.sets.map((set) => set.kind), ['working', 'failure']);
    const mixedRecent = await getRecentExerciseSessionSets(database, baselineExercise.id);
    assert.deepEqual(mixedRecent[0]?.map((set) => set.kind), ['working', 'failure']);
    const failurePayload = await database.getFirstAsync<{ payload_json: string }>(
      `SELECT q.payload_json FROM sync_queue q JOIN workout_sets s ON s.id = q.entity_id
       WHERE q.table_name = 'sets' AND s.workout_id = ? AND s.kind = 'failure'`, [mixedId],
    );
    assert.equal(JSON.parse(failurePayload!.payload_json).kind, 'failure');
    assert.equal(JSON.parse(failurePayload!.payload_json).rpe, null);

    await database.runAsync(
      'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
      ['main_thread_smoke', 'ready'],
    );
    assert.deepEqual(
      await database.getFirstAsync('SELECT value FROM app_settings WHERE key = ?', ['main_thread_smoke']),
      { value: 'ready' },
    );

    const beforeCommittedTransaction = persistedImages.length;
    await withExclusiveTransaction(database, async (database) => {
      await database.runAsync(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        ['committed_a', 'yes'],
      );
      await database.runAsync(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        ['committed_b', 'yes'],
      );
    });
    assert.equal(persistedImages.length, beforeCommittedTransaction + 1);

    const beforeRollback = persistedImages.length;
    await assert.rejects(withExclusiveTransaction(database, async (database) => {
      await database.runAsync(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        ['rolled_back', 'yes'],
      );
      throw new Error('rollback');
    }));
    assert.equal(
      await database.getFirstAsync('SELECT value FROM app_settings WHERE key = ?', ['rolled_back']),
      null,
    );
    assert.equal(persistedImages.length, beforeRollback);
    assert.ok(persistedImages.at(-1)?.byteLength);

    let releaseFirst!: () => void;
    const firstMayFinish = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const transactionOrder: string[] = [];
    const first = withExclusiveTransaction(database, async (database) => {
      transactionOrder.push('first:start');
      await firstMayFinish;
      await database.runAsync(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        ['concurrent_first', 'yes'],
      );
      transactionOrder.push('first:end');
    });
    const second = withExclusiveTransaction(database, async (database) => {
      transactionOrder.push('second:start');
      await database.runAsync(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        ['concurrent_second', 'yes'],
      );
      await database.runAsync(
        `INSERT INTO meal_photo_jobs (
          id, image_base64, media_type, source_label, description, status,
          attempt_count, retryable, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', 0, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        ['11111111-1111-4111-8111-111111111111', 'Zm9v', 'image/jpeg', 'library', 'restore me'],
      );
      transactionOrder.push('second:end');
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(transactionOrder, ['first:start']);
    releaseFirst();
    await Promise.all([first, second]);
    assert.deepEqual(transactionOrder, ['first:start', 'first:end', 'second:start', 'second:end']);

    let releaseNutritionSaves!: () => void;
    let markNutritionBlockerStarted!: () => void;
    const nutritionSavesMayStart = new Promise<void>((resolve) => { releaseNutritionSaves = resolve; });
    const nutritionBlockerStarted = new Promise<void>((resolve) => { markNutritionBlockerStarted = resolve; });
    const nutritionBlocker = withExclusiveTransaction(database, async () => {
      markNutritionBlockerStarted();
      await nutritionSavesMayStart;
    });
    await nutritionBlockerStarted;

    const queuedPayloads: Array<{ entityId: string; payload: Record<string, unknown> }> = [];
    let createdIdCount = 0;
    const nutritionDependencies = {
      createId: () => {
        createdIdCount += 1;
        return '22222222-2222-4222-8222-222222222222';
      },
      now: () => new Date('2099-01-10T08:00:00.000Z'),
      toLocalDateKey: (date = new Date('2099-01-10T08:00:00.000Z')) => date.toISOString().slice(0, 10),
      enqueueUpsert: async (_database: SQLiteDatabase, entityId: string, payload: Record<string, unknown>) => {
        queuedPayloads.push({ entityId, payload });
      },
    };
    const firstTargetSave = saveNutritionTargetAtomically(database, {
      caloriesKcal: 2_200,
      proteinG: 150,
      carbohydrateG: 250,
      fatG: 70,
      fibreG: 30,
      desiredWeeklyWeightChangePercent: 0,
    }, { source: 'manual' }, nutritionDependencies);
    const secondTargetSave = saveNutritionTargetAtomically(database, {
      caloriesKcal: 2_300,
      proteinG: 155,
      carbohydrateG: 260,
      fatG: 72,
      fibreG: 32,
      desiredWeeklyWeightChangePercent: 0.1,
    }, { source: 'adaptive', rationale: '  deterministic retry  ' }, nutritionDependencies);
    await new Promise((resolve) => setTimeout(resolve, 0));
    releaseNutritionSaves();
    const [, firstTarget, secondTarget] = await Promise.all([
      nutritionBlocker,
      firstTargetSave,
      secondTargetSave,
    ]);
    assert.equal(createdIdCount, 1);
    assert.equal(firstTarget.id, secondTarget.id);
    assert.equal(firstTarget.id, '22222222-2222-4222-8222-222222222222');
    assert.deepEqual(
      await database.getAllAsync(
        `SELECT id, effective_from, effective_to, calories_kcal, source, rationale
         FROM nutrition_targets WHERE effective_to IS NULL AND deleted_at IS NULL`,
      ),
      [{
        id: '22222222-2222-4222-8222-222222222222',
        effective_from: '2099-01-10',
        effective_to: null,
        calories_kcal: 2_300,
        source: 'adaptive',
        rationale: 'deterministic retry',
      }],
    );
    assert.equal(queuedPayloads.length, 2);
    assert.deepEqual(queuedPayloads.map(({ entityId }) => entityId), [firstTarget.id, firstTarget.id]);
    assert.equal(queuedPayloads.at(-1)?.payload.calories_kcal, 2_300);
    assert.equal(queuedPayloads.at(-1)?.payload.effective_to, null);

    let releaseDelayed!: () => void;
    let markDelayedStarted!: () => void;
    const delayedMayFinish = new Promise<void>((resolve) => { releaseDelayed = resolve; });
    const delayedStarted = new Promise<void>((resolve) => { markDelayedStarted = resolve; });
    const delayed = withExclusiveTransaction(database, async (transactionDatabase) => {
      await transactionDatabase.runAsync(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        ['exclusive_transaction', 'committing'],
      );
      markDelayedStarted();
      await delayedMayFinish;
    });
    await delayedStarted;

    let standaloneMutationFinished = false;
    let standaloneReadFinished = false;
    const standaloneMutation = database.runAsync(
      'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
      ['standalone_after_transaction', 'yes'],
    ).then((result) => {
      standaloneMutationFinished = true;
      return result;
    });
    const standaloneRead = database.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      ['standalone_after_transaction'],
    ).then((result) => {
      standaloneReadFinished = true;
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(standaloneMutationFinished, false);
    assert.equal(standaloneReadFinished, false);

    releaseDelayed();
    const [, , standaloneValue] = await Promise.all([delayed, standaloneMutation, standaloneRead]);
    assert.deepEqual(standaloneValue, { value: 'yes' });

    const restoredPointer = await sqlite.open_v2(
      ':memory:',
      SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE,
      vfsName,
    );
    const restoredImage = persistedImages.at(-1);
    assert.ok(restoredImage);
    assert.equal(sqlite.deserialize(restoredPointer, 'main', restoredImage), 0);
    const restored = new MainThreadMemoryDatabase(
      sqlite as MainThreadSQLiteApi,
      restoredPointer,
      { close: () => undefined },
      { done: SQLITE_DONE, row: SQLITE_ROW },
    ) as unknown as SQLiteDatabase;
    assert.deepEqual(
      await restored.getFirstAsync(
        'SELECT description, status FROM meal_photo_jobs WHERE id = ?',
        ['11111111-1111-4111-8111-111111111111'],
      ),
      { description: 'restore me', status: 'pending' },
    );
    assert.deepEqual(
      await restored.getFirstAsync(
        "SELECT name, calories_kcal, protein_g, 'custom' AS source FROM private_foods WHERE catalog_id = ?",
        ['custom-protein-cereal'],
      ),
      { name: 'Protein cereal', calories_kcal: 215, protein_g: 21, source: 'custom' },
      'private foods must survive a durable database close and fresh SQLite lifecycle',
    );
    assert.deepEqual(await getRuntimeDiagnostics(restored), {
      schemaVersion: 1,
      totalCount: 1,
      firstOccurredAt: '2026-09-02T06:00:00.000Z',
      lastOccurredAt: '2026-09-02T06:00:00.000Z',
      lastCode: 'UI_RENDER_ERROR',
    }, 'privacy-safe recovery history must survive a fresh SQLite lifecycle');
    assert.deepEqual(await restored.getFirstAsync('PRAGMA integrity_check'), { integrity_check: 'ok' });
    assert.deepEqual(await restored.getAllAsync('PRAGMA foreign_key_check'), []);
    await restored.closeAsync();

    assert.ok((await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM workouts'))!.count > 0);
    assert.ok((await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM meal_photo_jobs'))!.count > 0);
    assert.ok((await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM app_settings'))!.count > 0);
    await resetLocalAccountData(database, new Date('2026-09-02T09:00:00.000Z'));
    assert.deepEqual(await listRecentFoodCopyDays(database, '2099-01-01'), [], 'no repeat history survives account reset');
    for (const table of [
      'workouts',
      'workout_sets',
      'meals',
      'food_items',
      'nutrition_day_states',
      'private_foods',
      'nutrition_targets',
      'wellness_logs',
      'ai_conversations',
      'ai_messages',
      'notification_preferences',
      'sync_queue',
      'app_settings',
      'user_profile',
      'meal_photo_jobs',
    ]) {
      assert.deepEqual(
        await database.getFirstAsync(`SELECT COUNT(*) AS count FROM "${table}"`),
        { count: 0 },
        `${table} must be empty after account deletion`,
      );
    }
    assert.deepEqual(
      await database.getFirstAsync('SELECT COUNT(*) AS count FROM exercises'),
      { count: 132 },
      'the built-in exercise catalog must be restored',
    );
    assert.deepEqual(
      await database.getFirstAsync('SELECT COUNT(*) AS count FROM food_catalog_cache'),
      { count: 18 + SINGAPORE_FOOD_ESTIMATES.length },
      'the built-in global, regional and Singapore food catalogs must be restored',
    );
    assert.deepEqual(
      await database.getFirstAsync(`SELECT COUNT(*) AS count FROM food_catalog_cache WHERE source = 'usda'`),
      { count: 0 },
      'restored regional foods must keep the usda_fdc source',
    );
    assert.equal(
      await database.getFirstAsync('SELECT id FROM food_catalog_cache WHERE id = ?', ['custom-protein-cereal']),
      null,
      'private foods must be removed with the account',
    );
    assert.deepEqual(await database.getFirstAsync('PRAGMA user_version'), { user_version: 21 });
    assert.deepEqual(await database.getFirstAsync('PRAGMA integrity_check'), { integrity_check: 'ok' });
    assert.deepEqual(await database.getAllAsync('PRAGMA foreign_key_check'), []);

    failNextSave = true;
    await assert.rejects(
      database.runAsync(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        ['committed_not_durable', 'yes'],
      ),
      (error) => error instanceof WebDatabaseDurabilityError && error.committed,
    );
    assert.deepEqual(
      await database.getFirstAsync('SELECT value FROM app_settings WHERE key = ?', ['committed_not_durable']),
      { value: 'yes' },
    );
    await assert.rejects(
      database.runAsync(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
        ['must_not_retry', 'no'],
      ),
      /Do not retry/i,
    );
    assert.equal(
      await database.getFirstAsync('SELECT value FROM app_settings WHERE key = ?', ['must_not_retry']),
      null,
    );
  } finally {
    database.closeSync();
  }
});

test('classifies a synchronous WASM serialize trap as committed but not durable', async () => {
  const database = new MainThreadMemoryDatabase({
    serialize: () => { throw new WebAssembly.RuntimeError('out of bounds memory access'); },
  } as unknown as MainThreadSQLiteApi, 1, { close: () => undefined }, { done: 101, row: 100 }, {
    save: async () => undefined,
    close: async () => undefined,
  });
  await assert.rejects(
    database.persistAsync(),
    (cause: unknown) => cause instanceof WebDatabaseDurabilityError
      && cause.committed
      && cause.code === 'WEB_DATABASE_NOT_DURABLE'
      && cause.cause instanceof WebAssembly.RuntimeError,
  );
  await assert.rejects(database.persistAsync(), /Do not retry/i);
});

test('persists a MemoryVFS file snapshot without calling the fragile WASM serialize bridge', async () => {
  let saved: Uint8Array | null = null;
  const database = new MainThreadMemoryDatabase({
    serialize: () => { throw new WebAssembly.RuntimeError('serialize must not run'); },
  } as unknown as MainThreadSQLiteApi, 1, {
    close: () => undefined,
    snapshotDatabase: () => new Uint8Array([83, 81, 76, 105, 116, 101]),
  }, { done: 101, row: 100 }, {
    save: async (bytes) => { saved = bytes; },
    close: async () => undefined,
  });

  await database.persistAsync();
  assert.deepEqual(saved, new Uint8Array([83, 81, 76, 105, 116, 101]));
});

test('restores a durable database from raw MemoryVFS bytes in a fresh WASM lifecycle', async () => {
  const wasmBinary = readFileSync(new URL(
    '../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm',
    import.meta.url,
  ));
  const createFileDatabase = async (
    vfsName: string,
    savedImage: Uint8Array | null,
    save: (bytes: Uint8Array) => Promise<void>,
  ) => {
    const module = await WaSQLiteFactory({ wasmBinary });
    const sqlite = SQLite.Factory(module);
    const vfs = await MemoryVFS.create(vfsName, module) as MemoryVFS & {
      mapNameToFile: Map<string, { pathname: string; flags: number; size: number; data: ArrayBuffer }>;
      snapshotDatabase: () => Uint8Array | null;
    };
    if (savedImage) {
      vfs.mapNameToFile.set('/jien.db', {
        pathname: '/jien.db',
        flags: 0,
        size: savedImage.byteLength,
        data: savedImage.slice().buffer,
      });
    }
    vfs.snapshotDatabase = () => {
      const file = vfs.mapNameToFile.get('/jien.db');
      return file ? new Uint8Array(file.data, 0, file.size) : null;
    };
    sqlite.vfs_register(vfs, false);
    const pointer = await sqlite.open_v2(
      'jien.db',
      SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE,
      vfsName,
    );
    return new MainThreadMemoryDatabase(
      sqlite as MainThreadSQLiteApi,
      pointer,
      vfs,
      { done: SQLITE_DONE, row: SQLITE_ROW },
      { save, close: async () => undefined },
    ) as unknown as SQLiteDatabase;
  };

  let durableImage: Uint8Array | null = null;
  const first = await createFileDatabase(
    'jien-raw-file-first',
    null,
    async (bytes) => { durableImage = bytes.slice(); },
  );
  await migrateDatabase(first);
  await first.runAsync(
    'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
    ['raw_vfs_restore', 'ready'],
  );
  const capturedImage = durableImage as Uint8Array | null;
  assert.ok(capturedImage);
  assert.equal(new TextDecoder().decode(capturedImage.slice(0, 16)), 'SQLite format 3\0');
  await first.closeAsync();

  const restored = await createFileDatabase(
    'jien-raw-file-restored',
    capturedImage,
    async () => undefined,
  );
  assert.deepEqual(
    await restored.getFirstAsync('SELECT value FROM app_settings WHERE key = ?', ['raw_vfs_restore']),
    { value: 'ready' },
  );
  assert.deepEqual(await restored.getFirstAsync('PRAGMA integrity_check'), { integrity_check: 'ok' });
  await restored.closeAsync();
});

test('workout import ids follow the signed-in account across devices, so a second device never duplicates (#20 AC4, PR #46 re-test)', async () => {
  const { importWorkoutHistory } = await import('./workout-import.ts');
  const { parseWorkoutCsv } = await import('../import/workout-csv.ts');
  const module = await WaSQLiteFactory({ wasmBinary: readFileSync(new URL('../../../node_modules/expo-sqlite/web/wa-sqlite/wa-sqlite.wasm', import.meta.url)) });
  const sqlite = SQLite.Factory(module);
  let deviceCount = 0;
  const openDevice = async (owner: string | null) => {
    const name = `workout-import-device-${deviceCount += 1}`;
    const vfs = await MemoryVFS.create(name, module);
    sqlite.vfs_register(vfs, false);
    const pointer = await sqlite.open_v2(':memory:', SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, name);
    const db = new MainThreadMemoryDatabase(sqlite as MainThreadSQLiteApi, pointer, vfs, { done: SQLITE_DONE, row: SQLITE_ROW },
      { save: async () => undefined, close: async () => undefined }) as unknown as SQLiteDatabase;
    await migrateDatabase(db);
    if (owner) {
      await db.runAsync(
        'INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)',
        ['cloud_owner_user_id', owner, new Date().toISOString()],
      );
    }
    return db;
  };
  const csv = readFileSync(new URL('../../../e2e/fixtures/hevy-workouts-synthetic.csv', import.meta.url), 'utf8');
  const preview = parseWorkoutCsv(csv);
  const choices = Object.fromEntries(preview.exerciseNames.map((name) => [name, { kind: 'create' as const, name }]));
  const importAndRead = async (db: SQLiteDatabase) => {
    const result = await importWorkoutHistory(db, preview, choices);
    const rows = async (sql: string) => (await db.getAllAsync<{ id: string }>(sql)).map((row) => row.id).sort();
    return {
      result,
      workouts: await rows('SELECT id FROM workouts'),
      sets: await rows('SELECT id FROM workout_sets'),
      queued: await rows("SELECT entity_id AS id FROM sync_queue WHERE table_name IN ('workouts', 'sets', 'exercises')"),
    };
  };

  const owner = '90000000-0000-4000-8000-0000000000a1';
  const web = await importAndRead(await openDevice(owner));
  const phone = await importAndRead(await openDevice(owner));
  assert.deepEqual(web.result, { importedWorkouts: 2, importedSets: 7, skippedWorkouts: 0 });
  assert.equal(web.workouts.length, 2);
  assert.equal(web.sets.length, 7);
  assert.deepEqual(phone.workouts, web.workouts, 'same account, same file: identical workout ids on both devices');
  assert.deepEqual(phone.sets, web.sets, 'same account, same file: identical set ids on both devices');
  assert.deepEqual(phone.queued, web.queued, 'both devices queue the same ids, so cloud upserts collapse instead of duplicating');

  const otherAccount = await importAndRead(await openDevice('90000000-0000-4000-8000-0000000000b2'));
  assert.equal(otherAccount.workouts.some((id) => web.workouts.includes(id)), false, 'a different account never collides');

  const signedOutA = await importAndRead(await openDevice(null));
  const signedOutB = await importAndRead(await openDevice(null));
  assert.notDeepEqual(signedOutA.workouts, signedOutB.workouts, 'signed-out devices keep a per-device namespace');
  assert.equal(signedOutA.workouts.some((id) => web.workouts.includes(id)), false);
});

test('tab handoff rejects queued work and waits for the active SQLite statement before closing', async () => {
  const events: string[] = [];
  let finish!: () => void;
  const active = new Promise<void>(resolve => { finish = resolve; });
  let closed!: () => void;
  const done = new Promise<void>(resolve => { closed = resolve; });
  const database = new MainThreadMemoryDatabase({
    exec: async () => {
      events.push('start');
      await active;
      events.push('finalize');
    },
    close: async () => { events.push('close'); },
  } as unknown as MainThreadSQLiteApi, 1, {
    close: () => { events.push('release'); closed(); },
  }, { done: 101, row: 100 });

  const first = database.execAsync('SELECT 1');
  const queued = database.execAsync('SELECT 2');
  await Promise.resolve();
  assert.deepEqual(events, ['start']);
  database.closeSync();
  database.closeSync();
  finish();
  await first;
  await assert.rejects(queued, /closed/);
  await done;
  assert.deepEqual(events, ['start', 'finalize', 'close', 'release']);
});
