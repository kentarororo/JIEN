import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { localTimestampForDate, toLocalDateKey } from '../time';
import { buildFoodCopyMeals, type FoodCopyRow } from '../nutrition/food-copy';
import { mealDateQueryKey, mealNameAfterItemChange } from '../nutrition/meal-record';
import { servingScale } from '../nutrition/serving';
import { withExclusiveTransaction } from './exclusive-transaction';
import { enqueueUpsert } from './sync-queue';
import { saveMeals } from './nutrition';
import type { FoodCatalogItem, MealSource, MealType } from './types';

type FoodRow = {
  id: string; meal_id: string; sort_order: number; name: string; quantity: number; unit: string;
  calories_kcal: number; protein_g: number; carbohydrate_g: number; fat_g: number; fibre_g: number | null;
  source: MealSource; confidence: number | null; original_source: MealSource | null;
  original_confidence: number | null; is_user_edited: number; created_at: string;
};

export type DailyFoodItem = {
  id: string; mealId: string; name: string; quantity: number; unit: string; eatenAt: string;
  caloriesKcal: number; proteinG: number; carbohydrateG: number; fatG: number; fibreG: number | null;
  source: MealSource; originalSource: MealSource;
};

export type FoodCopyDay = {
  date: string;
  meals: FoodCopyMeal[];
  items: Array<{ id: string; mealId: string; name: string; quantity: number; unit: string; caloriesKcal: number }>;
};

export type FoodCopyMeal = { id: string; name: string; type: MealType | null; eatenAt: string; itemCount: number };

/** The meal Copy previous meal will copy, with what the card needs to name it before the tap (#97). */
export type PreviousFoodCopyMeal = FoodCopyMeal & { eatenOn: string; caloriesKcal: number };

export async function addFoodCatalogItemsToDay(
  db: SQLiteDatabase,
  date: string,
  foods: FoodCatalogItem[],
): Promise<string[]> {
  if (!foods.length) throw new Error('Select at least one food.');
  // Returns the new meal ids so Quick add can offer a one-tap Undo (issue 69).
  return saveMeals(db, [{
    name: foods.length === 1 ? foods[0]!.name : 'Quick add',
    type: 'other',
    eatenAt: localTimestampForDate(mealDateQueryKey(date)),
    items: foods.map((food) => ({
      name: food.name,
      quantity: food.servingQuantity,
      unit: food.servingUnit,
      caloriesKcal: food.caloriesKcal,
      proteinG: food.proteinG,
      carbohydrateG: food.carbohydrateG,
      fatG: food.fatG,
      fibreG: food.fibreG,
      source: food.source === 'starter' || food.source === 'custom' ? 'manual' : 'imported',
      confidence: null,
    })),
  }]);
}

export async function listRecentFoodCopyDays(
  db: SQLiteDatabase,
  beforeDate: string,
  limit = 7,
): Promise<FoodCopyDay[]> {
  const dates = await db.getAllAsync<{ eaten_on: string }>(
    `SELECT DISTINCT m.eaten_on FROM meals m
     JOIN food_items f ON f.meal_id = m.id AND f.deleted_at IS NULL
     WHERE m.eaten_on < ? AND m.deleted_at IS NULL
     ORDER BY m.eaten_on DESC LIMIT ?`,
    [mealDateQueryKey(beforeDate), limit],
  );
  if (!dates.length) return [];
  const placeholders = dates.map(() => '?').join(', ');
  const rows = await db.getAllAsync<Omit<FoodCopyRow, 'mealType'> & { meal_type: MealType | null; targetDate: string }>(
    `SELECT m.id AS mealId, m.name AS mealName, m.type AS meal_type, m.eaten_at AS eatenAt,
      f.id AS itemId, f.sort_order AS sortOrder, f.name, f.quantity, f.unit,
      f.calories_kcal AS caloriesKcal, f.protein_g AS proteinG,
      f.carbohydrate_g AS carbohydrateG, f.fat_g AS fatG, f.fibre_g AS fibreG,
      m.eaten_on AS targetDate
     FROM meals m JOIN food_items f ON f.meal_id = m.id
     WHERE m.eaten_on IN (${placeholders}) AND m.deleted_at IS NULL AND f.deleted_at IS NULL
     ORDER BY m.eaten_on DESC, m.eaten_at, m.id, f.sort_order`,
    dates.map((row) => row.eaten_on),
  );
  return dates.map(({ eaten_on }) => {
    const dayRows = rows.filter((row) => row.targetDate === eaten_on);
    const meals = new Map<string, FoodCopyDay['meals'][number]>();
    for (const row of dayRows) {
      const meal = meals.get(row.mealId);
      meals.set(row.mealId, {
        id: row.mealId, name: row.mealName, type: row.meal_type, eatenAt: row.eatenAt,
        itemCount: (meal?.itemCount ?? 0) + 1,
      });
    }
    return {
      date: eaten_on,
      meals: [...meals.values()],
      items: dayRows.map((row) => ({
        id: row.itemId, mealId: row.mealId, name: row.name, quantity: row.quantity,
        unit: row.unit, caloriesKcal: row.caloriesKcal,
      })),
    };
  });
}

export async function getLatestFoodCopyMeal(
  db: SQLiteDatabase,
  throughDate: string,
): Promise<PreviousFoodCopyMeal | null> {
  const row = await db.getFirstAsync<PreviousFoodCopyMeal>(
    `SELECT m.id, m.name, m.type, m.eaten_at AS eatenAt, m.eaten_on AS eatenOn,
       COUNT(f.id) AS itemCount, COALESCE(SUM(f.calories_kcal), 0) AS caloriesKcal
     FROM meals m JOIN food_items f ON f.meal_id = m.id AND f.deleted_at IS NULL
     WHERE m.eaten_on <= ? AND m.deleted_at IS NULL
     GROUP BY m.id, m.name, m.type, m.eaten_at, m.eaten_on
     ORDER BY m.eaten_at DESC, m.id DESC LIMIT 1`,
    [mealDateQueryKey(throughDate)],
  );
  return row ?? null;
}

export async function copyFoodHistoryToDay(db: SQLiteDatabase, input: {
  targetDate: string;
  sourceDate?: string;
  mealId?: string;
  itemIds?: string[];
  expectedItems?: FoodCopyDay['items'];
}): Promise<{ count: number; mealIds: string[] }> {
  const targetDate = mealDateQueryKey(input.targetDate);
  if (targetDate > toLocalDateKey()) throw new Error('Copied food must use today or an earlier date.');
  const clauses = ['m.deleted_at IS NULL', 'f.deleted_at IS NULL'];
  const values: Array<string> = [];
  if (input.itemIds?.length) {
    clauses.push(`f.id IN (${input.itemIds.map(() => '?').join(', ')})`);
    values.push(...input.itemIds);
  } else if (input.mealId) {
    clauses.push('m.id = ?');
    values.push(input.mealId);
  } else if (input.sourceDate) {
    clauses.push('m.eaten_on = ?');
    values.push(mealDateQueryKey(input.sourceDate));
  } else {
    throw new Error('Choose a past meal or day to copy.');
  }
  const rows = await db.getAllAsync<FoodCopyRow>(
    `SELECT m.id AS mealId, m.name AS mealName, m.type AS mealType, m.eaten_at AS eatenAt,
      f.id AS itemId, f.sort_order AS sortOrder, f.name, f.quantity, f.unit,
      f.calories_kcal AS caloriesKcal, f.protein_g AS proteinG,
      f.carbohydrate_g AS carbohydrateG, f.fat_g AS fatG, f.fibre_g AS fibreG
     FROM meals m JOIN food_items f ON f.meal_id = m.id
     WHERE ${clauses.join(' AND ')} ORDER BY m.eaten_at, m.id, f.sort_order`,
    values,
  );
  if (!rows.length) throw new Error('That past food is no longer available.');
  const expected = input.expectedItems;
  if (expected && (rows.length !== expected.length || rows.some((row, index) => {
    const item = expected[index]!;
    return row.itemId !== item.id || row.mealId !== item.mealId || row.name !== item.name
      || row.quantity !== item.quantity || row.unit !== item.unit || row.caloriesKcal !== item.caloriesKcal;
  }))) throw new Error('The meal changed. Review the food log before repeating it.');
  const meals = buildFoodCopyMeals(rows, targetDate);
  const mealIds = await saveMeals(db, meals);
  return { count: rows.length, mealIds };
}

/**
 * Undo one copy: tombstone exactly the meals that copy created, in one transaction.
 * Meals already removed are skipped, so a retry after a failure is safe.
 */
export async function undoFoodCopy(db: SQLiteDatabase, mealIds: string[]): Promise<number> {
  let removed = 0;
  await withExclusiveTransaction(db, async (tx) => {
    const now = new Date().toISOString();
    for (const mealId of mealIds) {
      const meal = await tx.getFirstAsync<Record<string, unknown>>(
        `SELECT id, name, type, eaten_on, eaten_at, source, notes, is_user_edited, created_at
         FROM meals WHERE id = ? AND deleted_at IS NULL`, [mealId],
      );
      if (!meal) continue;
      const items = await tx.getAllAsync<FoodRow>('SELECT * FROM food_items WHERE meal_id = ? AND deleted_at IS NULL', [mealId]);
      for (const row of items) {
        await tx.runAsync('UPDATE food_items SET deleted_at = ?, updated_at = ?, client_updated_at = ? WHERE id = ?', [now, now, now, row.id]);
        await enqueueUpsert(tx, 'food_items', row.id, { ...foodPayload(row), client_updated_at: now, deleted_at: now });
      }
      await tx.runAsync('UPDATE meals SET deleted_at = ?, updated_at = ?, client_updated_at = ? WHERE id = ?', [now, now, now, mealId]);
      await enqueueUpsert(tx, 'meals', mealId, { ...meal, is_user_edited: Boolean(meal.is_user_edited), client_updated_at: now, deleted_at: now });
      removed += items.length;
    }
  });
  return removed;
}

/** One query across both old multi-item meals and new individual entries. */
export async function listDailyFoodItems(db: SQLiteDatabase, date: string): Promise<DailyFoodItem[]> {
  const rows = await db.getAllAsync<FoodRow & { eaten_at: string }>(
    `SELECT f.*, m.eaten_at FROM food_items f JOIN meals m ON m.id = f.meal_id
     WHERE m.eaten_on = ? AND m.deleted_at IS NULL AND f.deleted_at IS NULL
     ORDER BY m.eaten_at DESC, m.id, f.sort_order, f.id`, [mealDateQueryKey(date)],
  );
  return rows.map((row) => ({
    id: row.id, mealId: row.meal_id, name: row.name, quantity: row.quantity, unit: row.unit,
    eatenAt: row.eaten_at, caloriesKcal: row.calories_kcal, proteinG: row.protein_g,
    carbohydrateG: row.carbohydrate_g, fatG: row.fat_g, fibreG: row.fibre_g, source: row.source,
    originalSource: row.original_source ?? row.source,
  }));
}

/** Read, scale and enqueue in one transaction; never rewrite sibling foods. */
export async function changeDailyFoodPortion(db: SQLiteDatabase, itemId: string, quantity: number, unit?: string): Promise<void> {
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Enter a portion greater than zero.');
  await withExclusiveTransaction(db, async (tx) => {
    const row = await activeFood(tx, itemId);
    if (!Number.isFinite(row.quantity) || row.quantity <= 0) throw new Error('Open the saved entry to correct its original portion.');
    const nextUnit = unit?.trim() || row.unit;
    if (row.quantity === quantity && row.unit === nextUnit) return;
    const scale = servingScale(quantity, nextUnit, row.quantity, row.unit);
    if (scale == null) throw new Error('Choose a compatible portion unit.');
    const now = new Date().toISOString();
    const values = [row.calories_kcal, row.protein_g, row.carbohydrate_g, row.fat_g].map((n) => n * scale);
    const fibre = row.fibre_g == null ? null : row.fibre_g * scale;
    if ([...values, fibre ?? 0].some((n) => !Number.isFinite(n) || n < 0)) throw new Error('That portion is too large. Enter a smaller amount.');
    await tx.runAsync(
      `UPDATE food_items SET quantity = ?, unit = ?, calories_kcal = ?, protein_g = ?, carbohydrate_g = ?,
       fat_g = ?, fibre_g = ?, source = 'manual', confidence = NULL, original_source = ?,
       original_confidence = ?, is_user_edited = 1, updated_at = ?, client_updated_at = ? WHERE id = ?`,
      [quantity, nextUnit, ...values, fibre, row.original_source ?? row.source, row.original_confidence ?? row.confidence, now, now, itemId],
    );
    await enqueueUpsert(tx, 'food_items', itemId, {
      ...foodPayload(row), quantity, unit: nextUnit, calories_kcal: values[0], protein_g: values[1],
      carbohydrate_g: values[2], fat_g: values[3], fibre_g: fibre, source: 'manual', confidence: null,
      is_user_edited: true, client_updated_at: now, deleted_at: null,
    });
  });
}

/** What one removal changed, so Undo can put back exactly that and nothing else (#85). */
export type DailyFoodRemoval = {
  itemId: string; mealId: string; name: string; removedAt: string;
  mealRemoved: boolean; mealNameBefore: string | null; mealNameAfter: string | null;
};

export async function removeDailyFoodItem(db: SQLiteDatabase, itemId: string): Promise<DailyFoodRemoval> {
  return withExclusiveTransaction(db, async (tx): Promise<DailyFoodRemoval> => {
    const row = await activeFood(tx, itemId);
    const now = new Date().toISOString();
    const activeNames = 'SELECT id, name FROM food_items WHERE meal_id = ? AND deleted_at IS NULL ORDER BY sort_order, created_at';
    const before = await tx.getAllAsync<{ id: string; name: string }>(activeNames, [row.meal_id]);
    await tx.runAsync('UPDATE food_items SET deleted_at = ?, updated_at = ?, client_updated_at = ? WHERE id = ?', [now, now, now, itemId]);
    await enqueueUpsert(tx, 'food_items', itemId, { ...foodPayload(row), client_updated_at: now, deleted_at: now });
    const remaining = before.filter((food) => food.id !== itemId);
    const meal = await tx.getFirstAsync<Record<string, unknown> & { name: string }>(
      'SELECT id, name, type, eaten_on, eaten_at, source, notes, is_user_edited, created_at FROM meals WHERE id = ?', [row.meal_id],
    );
    const base = { itemId, mealId: row.meal_id, name: row.name, removedAt: now };
    if (remaining.length === 0) {
      // An empty container must not appear as a meal in Calendar or reminders.
      await tx.runAsync('UPDATE meals SET deleted_at = ?, updated_at = ?, client_updated_at = ? WHERE id = ?', [now, now, now, row.meal_id]);
      await enqueueUpsert(tx, 'meals', row.meal_id, { ...meal, is_user_edited: Boolean(meal?.is_user_edited), client_updated_at: now, deleted_at: now });
      return { ...base, mealRemoved: true, mealNameBefore: null, mealNameAfter: null };
    }
    // A title built from the foods must not keep naming the one just removed (#144).
    const nextName = meal ? mealNameAfterItemChange(meal.name, before.map((food) => food.name), remaining.map((food) => food.name)) : null;
    if (meal && nextName) {
      await tx.runAsync('UPDATE meals SET name = ?, updated_at = ?, client_updated_at = ? WHERE id = ?', [nextName, now, now, row.meal_id]);
      await enqueueUpsert(tx, 'meals', row.meal_id, { ...meal, name: nextName, is_user_edited: Boolean(meal.is_user_edited), client_updated_at: now, deleted_at: null });
    }
    return { ...base, mealRemoved: false, mealNameBefore: meal && nextName ? meal.name : null, mealNameAfter: meal && nextName ? nextName : null };
  });
}

/**
 * Undo one removal: put back the same food row, with its portion and nutrition, and its
 * meal if that removal emptied it. Only undoes that removal: if the row or its meal changed
 * since (another device, another removal), nothing is written and 'changed' is returned.
 */
export async function restoreDailyFoodItem(db: SQLiteDatabase, removal: DailyFoodRemoval): Promise<'restored' | 'already' | 'changed'> {
  return withExclusiveTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<FoodRow & { deleted_at: string | null }>('SELECT * FROM food_items WHERE id = ?', [removal.itemId]);
    if (!row) return 'changed';
    if (row.deleted_at == null) return 'already'; // A repeated Undo is a no-op.
    if (row.deleted_at !== removal.removedAt) return 'changed';
    const now = new Date().toISOString();
    const meal = await tx.getFirstAsync<Record<string, unknown> & { name: string; deleted_at: string | null }>(
      'SELECT id, name, type, eaten_on, eaten_at, source, notes, is_user_edited, created_at, deleted_at FROM meals WHERE id = ?', [removal.mealId],
    );
    if (!meal) return 'changed';
    const { deleted_at: mealDeletedAt, ...mealPayload } = meal;
    if (mealDeletedAt != null && !(removal.mealRemoved && mealDeletedAt === removal.removedAt)) return 'changed';
    // Parent first, so the sync never sends a food whose meal is still a tombstone.
    const restoreName = removal.mealNameBefore != null && meal.name === removal.mealNameAfter ? removal.mealNameBefore : null;
    if (mealDeletedAt != null || restoreName != null) {
      const name = restoreName ?? meal.name;
      await tx.runAsync('UPDATE meals SET name = ?, deleted_at = NULL, updated_at = ?, client_updated_at = ? WHERE id = ?', [name, now, now, removal.mealId]);
      await enqueueUpsert(tx, 'meals', removal.mealId, { ...mealPayload, name, is_user_edited: Boolean(meal.is_user_edited), client_updated_at: now, deleted_at: null });
    }
    await tx.runAsync('UPDATE food_items SET deleted_at = NULL, updated_at = ?, client_updated_at = ? WHERE id = ?', [now, now, removal.itemId]);
    await enqueueUpsert(tx, 'food_items', removal.itemId, { ...foodPayload(row), client_updated_at: now, deleted_at: null });
    return 'restored';
  });
}

/** What one move changed, so Undo can put the food back exactly where it was (#87). */
export type DailyFoodMove = {
  itemId: string; name: string; fromDate: string; toDate: string; movedAt: string;
  /** The food was the only one in its entry, so the entry moved with it. */
  wholeMeal: boolean;
  fromMealId: string; toMealId: string; sortOrderBefore: number; eatenAtBefore: string;
  mealNameBefore: string | null; mealNameAfter: string | null;
};

type MealRow = Record<string, unknown> & {
  id: string; name: string; type: MealType | null; eaten_on: string; eaten_at: string;
  source: MealSource; is_user_edited: number; deleted_at?: string | null;
};
const MEAL_COLUMNS = 'id, name, type, eaten_on, eaten_at, source, notes, is_user_edited, created_at';
const ACTIVE_FOOD_NAMES = 'SELECT id, name FROM food_items WHERE meal_id = ? AND deleted_at IS NULL ORDER BY sort_order, created_at';

/**
 * Move one logged food to another day, keeping its row, portion and nutrition. A food that
 * is alone in its entry moves with that entry; a food that shares an entry gets its own entry
 * on the new day and its old entry keeps the rest. Same time of day, one transaction (#87).
 */
export async function moveDailyFoodItem(db: SQLiteDatabase, itemId: string, targetDate: string): Promise<DailyFoodMove> {
  const toDate = mealDateQueryKey(targetDate);
  if (toDate > toLocalDateKey()) throw new Error('Food can move to today or an earlier day.');
  return withExclusiveTransaction(db, async (tx): Promise<DailyFoodMove> => {
    const row = await activeFood(tx, itemId);
    const meal = await tx.getFirstAsync<MealRow>(`SELECT ${MEAL_COLUMNS} FROM meals WHERE id = ?`, [row.meal_id]);
    if (!meal) throw new Error('This food is no longer in your log. Close this panel and refresh the day.');
    if (meal.eaten_on === toDate) throw new Error('This food is already on that day.');
    const now = new Date().toISOString();
    const eatenAt = localTimestampForDate(toDate, new Date(meal.eaten_at));
    const foods = await tx.getAllAsync<{ id: string; name: string }>(ACTIVE_FOOD_NAMES, [row.meal_id]);
    const base = {
      itemId, name: row.name, fromDate: meal.eaten_on, toDate, movedAt: now, fromMealId: meal.id,
      sortOrderBefore: row.sort_order, eatenAtBefore: meal.eaten_at,
    };
    if (foods.length <= 1) {
      await tx.runAsync('UPDATE meals SET eaten_on = ?, eaten_at = ?, is_user_edited = 1, updated_at = ?, client_updated_at = ? WHERE id = ?',
        [toDate, eatenAt, now, now, meal.id]);
      await enqueueUpsert(tx, 'meals', meal.id, { ...meal, eaten_on: toDate, eaten_at: eatenAt, is_user_edited: true, client_updated_at: now, deleted_at: null });
      return { ...base, wholeMeal: true, toMealId: meal.id, mealNameBefore: null, mealNameAfter: null };
    }
    // Parent first, so the sync never sends a food whose new entry does not exist yet.
    const toMealId = Crypto.randomUUID();
    const mealPayload = {
      id: toMealId, name: row.name, type: meal.type, eaten_on: toDate, eaten_at: eatenAt, source: meal.source,
      notes: null, photo_storage_path: null, ai_context: null,
      ai_status: meal.source === 'ai_photo' ? 'completed' : 'not_requested', ai_error_code: null,
      is_user_edited: true, created_at: now, client_updated_at: now, deleted_at: null,
    };
    await tx.runAsync(
      `INSERT INTO meals (id, name, type, eaten_on, eaten_at, source, notes, is_user_edited, created_at, updated_at, client_updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?, ?, ?)`,
      [toMealId, row.name, meal.type, toDate, eatenAt, meal.source, now, now, now],
    );
    await enqueueUpsert(tx, 'meals', toMealId, mealPayload);
    await tx.runAsync('UPDATE food_items SET meal_id = ?, sort_order = 0, updated_at = ?, client_updated_at = ? WHERE id = ?', [toMealId, now, now, itemId]);
    await enqueueUpsert(tx, 'food_items', itemId, { ...foodPayload(row), meal_id: toMealId, sort_order: 0, client_updated_at: now, deleted_at: null });
    // A title built from the foods must not keep naming the one that left (#144).
    const remaining = foods.filter((food) => food.id !== itemId);
    const nextName = mealNameAfterItemChange(meal.name, foods.map((food) => food.name), remaining.map((food) => food.name));
    if (nextName) {
      await tx.runAsync('UPDATE meals SET name = ?, updated_at = ?, client_updated_at = ? WHERE id = ?', [nextName, now, now, meal.id]);
      await enqueueUpsert(tx, 'meals', meal.id, { ...meal, name: nextName, is_user_edited: Boolean(meal.is_user_edited), client_updated_at: now, deleted_at: null });
    }
    return { ...base, wholeMeal: false, toMealId, mealNameBefore: nextName ? meal.name : null, mealNameAfter: nextName };
  });
}

/**
 * Undo one move: put the food back on its old day, in its old entry, with that entry's title.
 * Only undoes that move: if the food or either entry changed since, nothing is written and
 * 'changed' is returned. A repeated Undo returns 'already'.
 */
export async function undoDailyFoodMove(db: SQLiteDatabase, move: DailyFoodMove): Promise<'restored' | 'already' | 'changed'> {
  return withExclusiveTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<FoodRow & { deleted_at: string | null }>('SELECT * FROM food_items WHERE id = ?', [move.itemId]);
    if (!row || row.deleted_at != null) return 'changed';
    const from = await tx.getFirstAsync<MealRow & { client_updated_at: string }>(
      `SELECT ${MEAL_COLUMNS}, client_updated_at, deleted_at FROM meals WHERE id = ?`, [move.fromMealId]);
    if (!from || from.deleted_at != null) return 'changed';
    const now = new Date().toISOString();
    if (move.wholeMeal) {
      if (from.eaten_on === move.fromDate && from.eaten_at === move.eatenAtBefore) return 'already';
      if (from.eaten_on !== move.toDate || from.client_updated_at !== move.movedAt) return 'changed';
      const { deleted_at: _deleted, client_updated_at: _updated, ...payload } = from;
      await tx.runAsync('UPDATE meals SET eaten_on = ?, eaten_at = ?, updated_at = ?, client_updated_at = ? WHERE id = ?',
        [move.fromDate, move.eatenAtBefore, now, now, from.id]);
      await enqueueUpsert(tx, 'meals', from.id, { ...payload, eaten_on: move.fromDate, eaten_at: move.eatenAtBefore, is_user_edited: Boolean(from.is_user_edited), client_updated_at: now, deleted_at: null });
      return 'restored';
    }
    if (row.meal_id === move.fromMealId) return 'already';
    const to = await tx.getFirstAsync<MealRow & { client_updated_at: string }>(`SELECT ${MEAL_COLUMNS}, client_updated_at, deleted_at FROM meals WHERE id = ?`, [move.toMealId]);
    if (row.meal_id !== move.toMealId || !to || to.deleted_at != null || to.client_updated_at !== move.movedAt) return 'changed';
    const others = await tx.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM food_items WHERE meal_id = ? AND deleted_at IS NULL AND id <> ?', [move.toMealId, move.itemId]);
    if ((others?.count ?? 0) > 0) return 'changed';
    // Back into the old entry first, then the emptied new entry becomes a tombstone.
    await tx.runAsync('UPDATE food_items SET meal_id = ?, sort_order = ?, updated_at = ?, client_updated_at = ? WHERE id = ?',
      [move.fromMealId, move.sortOrderBefore, now, now, move.itemId]);
    await enqueueUpsert(tx, 'food_items', move.itemId, { ...foodPayload(row), meal_id: move.fromMealId, sort_order: move.sortOrderBefore, client_updated_at: now, deleted_at: null });
    const { deleted_at: _toDeleted, client_updated_at: _toUpdated, ...toPayload } = to;
    await tx.runAsync('UPDATE meals SET deleted_at = ?, updated_at = ?, client_updated_at = ? WHERE id = ?', [now, now, now, move.toMealId]);
    await enqueueUpsert(tx, 'meals', move.toMealId, { ...toPayload, is_user_edited: Boolean(to.is_user_edited), client_updated_at: now, deleted_at: now });
    if (move.mealNameBefore != null && from.name === move.mealNameAfter) {
      const { deleted_at: _fromDeleted, client_updated_at: _fromUpdated, ...fromPayload } = from;
      await tx.runAsync('UPDATE meals SET name = ?, updated_at = ?, client_updated_at = ? WHERE id = ?', [move.mealNameBefore, now, now, from.id]);
      await enqueueUpsert(tx, 'meals', from.id, { ...fromPayload, name: move.mealNameBefore, is_user_edited: Boolean(from.is_user_edited), client_updated_at: now, deleted_at: null });
    }
    return 'restored';
  });
}

async function activeFood(db: SQLiteDatabase, id: string): Promise<FoodRow> {
  const row = await db.getFirstAsync<FoodRow>(
    `SELECT f.* FROM food_items f JOIN meals m ON m.id = f.meal_id
     WHERE f.id = ? AND f.deleted_at IS NULL AND m.deleted_at IS NULL`, [id],
  );
  if (!row) throw new Error('This food is no longer in your log. Close this panel and refresh the day.');
  return row;
}

function foodPayload(row: FoodRow) {
  // Explicit remote columns: never spread local-only fields into the sync payload.
  return {
    id: row.id, meal_id: row.meal_id, sort_order: row.sort_order, name: row.name,
    quantity: row.quantity, unit: row.unit, calories_kcal: row.calories_kcal, protein_g: row.protein_g,
    carbohydrate_g: row.carbohydrate_g, fat_g: row.fat_g, fibre_g: row.fibre_g,
    source: row.source, confidence: row.confidence, original_source: row.original_source ?? row.source,
    original_confidence: row.original_confidence ?? row.confidence,
    is_user_edited: Boolean(row.is_user_edited), created_at: row.created_at,
  };
}
