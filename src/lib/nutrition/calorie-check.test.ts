import assert from 'node:assert/strict';
import test from 'node:test';

import { checkCaloriesAgainstMacros } from './calorie-check.ts';

const row = (calories: string, protein: string, carbs: string, fat: string) => ({ calories, protein, carbs, fat });

test('an extra zero on typed calories is named, with the calories without it offered (#86)', () => {
  assert.deepEqual(checkCaloriesAgainstMacros(row('1200', '24', '3', '2')), {
    message: '1,200 kcal: the macros add up to about 126 kcal.',
    suggestedCalories: '120',
  });
  // Every repro in the issue thread offers the figure that was meant.
  assert.equal(checkCaloriesAgainstMacros(row('6500', '24', '40', '42'))?.suggestedCalories, '650');
  assert.equal(checkCaloriesAgainstMacros(row('3600', '8', '62', '9'))?.suggestedCalories, '360');
  assert.equal(checkCaloriesAgainstMacros(row('5800', '18', '70', '28'))?.suggestedCalories, '580');
  assert.equal(checkCaloriesAgainstMacros(row('2400', '6', '28', '14'))?.suggestedCalories, '240');
  assert.equal(checkCaloriesAgainstMacros(row('2800', '3', '36', '14'))?.suggestedCalories, '280');
});

test('a missed zero is caught on the low side too', () => {
  assert.deepEqual(checkCaloriesAgainstMacros(row('23', '9', '32', '7')), {
    message: '23 kcal: the macros add up to about 227 kcal.',
    suggestedCalories: '230',
  });
});

test('when a zero fix would not match the macros, the macro total is offered', () => {
  assert.deepEqual(checkCaloriesAgainstMacros(row('900', '20', '10', '5')), {
    message: '900 kcal: the macros add up to about 165 kcal.',
    suggestedCalories: '165',
  });
});

test('calories that roughly agree with the macros get no note', () => {
  assert.equal(checkCaloriesAgainstMacros(row('120', '24', '3', '2')), null);
  assert.equal(checkCaloriesAgainstMacros(row('650', '24', '40', '42')), null);
  // Fibre and rounding on labels make 1.5-2x gaps common on small foods; still no note.
  assert.equal(checkCaloriesAgainstMacros(row('250', '5', '20', '3')), null);
  // A 3x gap of under 100 kcal is too small to bother with.
  assert.equal(checkCaloriesAgainstMacros(row('140', '2', '10', '0')), null);
});

test('a row still being filled in, or with calories and protein only, is never second-guessed', () => {
  assert.equal(checkCaloriesAgainstMacros(row('600', '25', '', '')), null);
  assert.equal(checkCaloriesAgainstMacros(row('600', '25', '70', '')), null);
  assert.equal(checkCaloriesAgainstMacros(row('', '24', '3', '2')), null);
  // Explicit zeros count as filled in.
  assert.equal(checkCaloriesAgainstMacros(row('1000', '0', '25', '0'))?.suggestedCalories, '100');
});

test('tiny macro totals and unreadable numbers are left alone', () => {
  // A glass of wine: energy from alcohol, almost no macros.
  assert.equal(checkCaloriesAgainstMacros(row('125', '0', '4', '0')), null);
  assert.equal(checkCaloriesAgainstMacros(row('0', '24', '3', '2')), null);
  assert.equal(checkCaloriesAgainstMacros(row('1,200', '24', '3', '2')), null);
  assert.equal(checkCaloriesAgainstMacros(row('abc', '24', '3', '2')), null);
});
