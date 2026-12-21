import assert from 'node:assert/strict';
import test from 'node:test';

import { buildFoodAgainMeal, buildFoodCopyMeals, describePreviousFoodCopyMeal, foodCopyEmptyMessage, type FoodCopyRow } from './food-copy.ts';

const row = (overrides: Partial<FoodCopyRow> = {}): FoodCopyRow => ({
  mealId: 'lunch', mealName: 'Hawker lunch', mealType: 'lunch', eatenAt: '2026-10-20T04:30:00.000Z',
  itemId: 'rice', sortOrder: 0, name: 'Chicken rice', quantity: 1, unit: 'plate',
  caloriesKcal: 650, proteinG: 35, carbohydrateG: 80, fatG: 18, fibreG: 3,
  ...overrides,
});

test('copies a day as grouped editable meals while preserving selected item portions', () => {
  const copied = buildFoodCopyMeals([
    row({ itemId: 'drink', sortOrder: 1, name: 'Kopi C', caloriesKcal: 90 }),
    row(),
    row({ mealId: 'shake', mealName: 'Protein shake', mealType: 'snack', itemId: 'whey', sortOrder: 0,
      name: 'Whey', quantity: 1.5, unit: 'scoop', caloriesKcal: 180 }),
  ], '2026-10-21', new Date('2026-10-21T14:00:00.000Z'));

  assert.equal(copied.length, 2);
  assert.deepEqual(copied[0]?.items.map((item) => item.name), ['Chicken rice', 'Kopi C']);
  assert.equal(copied[1]?.items[0]?.quantity, 1.5);
  assert.equal(copied[1]?.items[0]?.source, 'manual');
});

test('a selected subset copies only those foods and clamps a future same-day meal time', () => {
  const [copied] = buildFoodCopyMeals([row({ itemId: 'rice' })], '2026-10-21', new Date('2026-10-21T03:00:00.000Z'));
  assert.deepEqual(copied?.items.map((item) => item.name), ['Chicken rice']);
  assert.ok(new Date(copied!.eatenAt).getTime() <= new Date('2026-10-21T03:00:00.000Z').getTime());
});

test('Copy previous meal names the meal it will copy before the tap (#97)', () => {
  const format = { time: (iso: string) => ({ '2026-11-10T00:12:00.000Z': '8:12 am', '2026-11-09T14:00:00.000Z': '10:00 pm' } as Record<string, string>)[iso] ?? '?', date: () => '7 Nov' };
  const breakfast = { name: 'Rolled oats, dry, Whey isolate', type: 'breakfast' as const, eatenAt: '2026-11-10T00:12:00.000Z',
    eatenOn: '2026-11-10', itemCount: 2, caloriesKcal: 539.6 };
  assert.deepEqual(describePreviousFoodCopyMeal(breakfast, '2026-11-10', format), {
    line: 'Previous meal: Breakfast, today at 8:12 am · 2 foods, 540 kcal',
    source: 'breakfast, today at 8:12 am',
  });
  // At 7am the previous meal is last night's: the card says so instead of leaving it to guesswork.
  const preBed = { ...breakfast, name: 'Rolled oats, dry, Casein shake', type: 'other' as const,
    eatenAt: '2026-11-09T14:00:00.000Z', eatenOn: '2026-11-09', itemCount: 1, caloriesKcal: 1272 };
  assert.deepEqual(describePreviousFoodCopyMeal(preBed, '2026-11-10', format), {
    line: 'Previous meal: Rolled oats, dry, Casein shake, yesterday at 10:00 pm · 1 food, 1,272 kcal',
    source: 'Rolled oats, dry, Casein shake, yesterday at 10:00 pm',
  });
  const older = describePreviousFoodCopyMeal({ ...preBed, type: null, name: 'Lor mee, no fried fish, Ngoh hiang, Air tebu and more', eatenOn: '2026-11-07' }, '2026-11-10', format);
  assert.equal(older.line, 'Previous meal: Lor mee, no fried fish, Ngoh hiang, Air…, 7 Nov at 10:00 pm · 1 food, 1,272 kcal');
});

test('the copy card only says nothing can be copied when nothing on it works (#102)', () => {
  assert.equal(foodCopyEmptyMessage(true, true), null);
  assert.equal(foodCopyEmptyMessage(true, false), null);
  assert.equal(foodCopyEmptyMessage(false, true), 'No earlier days to copy yet. Copy previous meal works with meals from this day.');
  assert.equal(foodCopyEmptyMessage(false, false), 'No earlier food is available to copy.');
});

const barley = {
  name: 'Barley (iced, less sweet)', quantity: 1, unit: 'cup',
  caloriesKcal: 100, proteinG: 1, carbohydrateG: 24, fatG: 0, fibreG: null,
};

test('Log again from one food row copies only that food, as its own entry on the target day (#142)', () => {
  const now = new Date(2026, 10, 28, 13, 5);
  const meal = buildFoodAgainMeal(barley, '2026-11-28', now);
  assert.equal(meal.name, 'Barley (iced, less sweet)');
  assert.equal(meal.items.length, 1);
  assert.deepEqual(meal.items[0], { ...barley, source: 'manual', confidence: null });
  const eaten = new Date(meal.eatenAt);
  assert.equal(eaten.getDate(), 28);
  assert.equal(eaten.getHours(), 13);
  assert.equal(eaten.getMinutes(), 5);
});

test('Log again keeps the portion shown in the sheet, not the saved one (#142)', () => {
  const meal = buildFoodAgainMeal({ ...barley, quantity: 2, caloriesKcal: 200, carbohydrateG: 48 }, '2026-11-28', new Date(2026, 10, 28, 9));
  assert.equal(meal.items[0]?.quantity, 2);
  assert.equal(meal.items[0]?.caloriesKcal, 200);
});

test('Log again refuses an empty or broken portion instead of logging zero (#142)', () => {
  const now = new Date(2026, 10, 28, 9);
  assert.throws(() => buildFoodAgainMeal({ ...barley, quantity: 0 }, '2026-11-28', now), /portion above 0/);
  assert.throws(() => buildFoodAgainMeal({ ...barley, caloriesKcal: Number.NaN }, '2026-11-28', now), /portion above 0/);
  assert.throws(() => buildFoodAgainMeal({ ...barley, fibreG: -1 }, '2026-11-28', now), /portion above 0/);
});
