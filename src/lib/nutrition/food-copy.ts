import type { FoodCopyDay } from '../db/daily-food.ts';
import { formatShortDate, formatTime, localTimestampForDate, shiftLocalDateKey, toLocalDateKey } from '../time.ts';
import type { MealType, SaveMealInput } from '../db/types.ts';

export type FoodCopyRow = {
  mealId: string;
  mealName: string;
  mealType: MealType | null;
  eatenAt: string;
  itemId: string;
  sortOrder: number;
  name: string;
  quantity: number;
  unit: string;
  caloriesKcal: number;
  proteinG: number;
  carbohydrateG: number;
  fatG: number;
  fibreG: number | null;
};

/** Convert immutable history snapshots into new manual logs without retaining provider/AI claims. */
export function buildFoodCopyMeals(
  rows: FoodCopyRow[],
  targetDate: string,
  now = new Date(),
): SaveMealInput[] {
  const groups = new Map<string, FoodCopyRow[]>();
  for (const row of rows) groups.set(row.mealId, [...(groups.get(row.mealId) ?? []), row]);
  return [...groups.values()].map((mealRows) => {
    const first = mealRows[0]!;
    const sourceClock = new Date(first.eatenAt);
    let eatenAt = localTimestampForDate(targetDate, sourceClock);
    if (new Date(eatenAt).getTime() > now.getTime()) eatenAt = localTimestampForDate(targetDate, now);
    return {
      name: first.mealName,
      type: first.mealType ?? 'other',
      eatenAt,
      items: mealRows
        .slice()
        .sort((left, right) => left.sortOrder - right.sortOrder || left.itemId.localeCompare(right.itemId))
        .map((row) => ({
          name: row.name,
          quantity: row.quantity,
          unit: row.unit,
          caloriesKcal: row.caloriesKcal,
          proteinG: row.proteinG,
          carbohydrateG: row.carbohydrateG,
          fatG: row.fatG,
          fibreG: row.fibreG,
          source: 'manual',
          confidence: null,
        })),
    };
  });
}

export type FoodAgainSource = {
  name: string;
  quantity: number;
  unit: string;
  caloriesKcal: number;
  proteinG: number;
  carbohydrateG: number;
  fatG: number;
  fibreG: number | null;
};

/**
 * One logged food as a new entry of its own on the target day, for Log again from a food row
 * (#142). Only this food is copied, never the rest of its meal. The time is now, so the copy
 * lands where it was eaten, and it is a manual log like every other copy.
 */
export function buildFoodAgainMeal(food: FoodAgainSource, targetDate: string, now = new Date()): SaveMealInput {
  const numbers = [food.quantity, food.caloriesKcal, food.proteinG, food.carbohydrateG, food.fatG];
  if (!(food.quantity > 0) || numbers.some((value) => !Number.isFinite(value) || value < 0)
    || (food.fibreG != null && (!Number.isFinite(food.fibreG) || food.fibreG < 0))) {
    throw new Error('Enter a portion above 0, like 1.5 or 0.5.');
  }
  return {
    name: food.name,
    type: 'other',
    eatenAt: localTimestampForDate(targetDate, now),
    items: [{
      name: food.name,
      quantity: food.quantity,
      unit: food.unit,
      caloriesKcal: food.caloriesKcal,
      proteinG: food.proteinG,
      carbohydrateG: food.carbohydrateG,
      fatG: food.fatG,
      fibreG: food.fibreG,
      source: 'manual',
      confidence: null,
    }],
  };
}

const MEAL_TYPE_NAMES: Partial<Record<MealType, string>> = {
  breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack',
};

/**
 * Names the meal Copy previous meal will copy, so the person sees it before the tap
 * (#97): "Breakfast, today at 8:12 am · 2 foods, 540 kcal". `source` is the same meal
 * for the "copied from" message.
 */
export function describePreviousFoodCopyMeal(
  meal: { name: string; type: MealType | null; eatenAt: string; eatenOn: string; itemCount: number; caloriesKcal: number },
  today: string,
  format: { time: (iso: string) => string; date: (iso: string) => string } = { time: formatTime, date: formatShortDate },
): { line: string; source: string } {
  const typed = meal.type ? MEAL_TYPE_NAMES[meal.type] : undefined;
  const name = meal.name.trim();
  const what = typed ?? (name ? (name.length > 40 ? `${name.slice(0, 39).trimEnd()}…` : name) : 'Meal');
  const day = meal.eatenOn === today
    ? 'today'
    : meal.eatenOn === shiftLocalDateKey(today, -1)
      ? 'yesterday'
      : format.date(`${meal.eatenOn}T12:00:00`);
  const when = `${day} at ${format.time(meal.eatenAt)}`;
  const foods = `${meal.itemCount} food${meal.itemCount === 1 ? '' : 's'}`;
  const kcal = `${Math.round(meal.caloriesKcal).toLocaleString('en-GB')} kcal`;
  return {
    line: `Previous meal: ${what}, ${when} · ${foods}, ${kcal}`,
    source: `${typed ? what.toLowerCase() : what}, ${when}`,
  };
}

/**
 * The line under the Copy food buttons when part of the card can't be used. Only
 * says there is nothing to copy when nothing on the card works (#102).
 */
export function foodCopyEmptyMessage(hasEarlierDays: boolean, hasPreviousMeal: boolean): string | null {
  if (hasEarlierDays) return null;
  return hasPreviousMeal
    ? 'No earlier days to copy yet. Copy previous meal works with meals from this day.'
    : 'No earlier food is available to copy.';
}


export function foodTimeBand(hour: number): 'morning' | 'midday' | 'evening' | 'late' {
  if (hour < 10) return 'morning';
  if (hour < 15) return 'midday';
  if (hour < 21) return 'evening';
  return 'late';
}

const mealByBand = { morning: 'breakfast', midday: 'lunch', evening: 'dinner', late: 'snack' } as const;

export function repeatChoices(days: FoodCopyDay[], target: string, now = new Date()) {
  const band = foodTimeBand(now.getHours());
  const slot = mealByBand[band];
  // Copy history is newest day first, oldest meal first within each day.
  const meals = days.filter(day => day.date <= target).flatMap(day =>
    day.meals.slice().reverse().map(meal => {
      const items = day.items.filter(item => item.mealId === meal.id);
      return {
        ...meal, eatenOn: day.date, items,
        name: items.map(item => item.name).join(', '),
        caloriesKcal: items.reduce((sum, item) => sum + item.caloriesKcal, 0),
      };
    }),
  ).filter(meal => meal.items.length && Date.parse(meal.eatenAt) <= now.getTime());
  const latest = meals[0];
  if (!latest) return [];
  const recent = { ...latest, title: 'Repeat latest meal' };
  // Backfilling has no meaningful current time. Never infer a different slot for a tagged meal.
  if (target !== toLocalDateKey(now)) return [recent];
  const match = meals.find(meal => {
    if (meal.type && meal.type !== 'other') return meal.type === slot;
    return foodTimeBand(new Date(meal.eatenAt).getHours()) === band;
  });
  if (!match || match.id === latest.id) return [recent];
  const label = band === 'late' ? 'late meal' : slot;
  return [{ ...match, title: `Repeat last ${label}` }, recent];
}
