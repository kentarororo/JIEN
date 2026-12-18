import assert from 'node:assert/strict';
import test from 'node:test';

import { foodDayCalorieDisplay, foodDayMacroDisplay, foodDayMacroText } from './food-day-display.ts';

test('a Not logged day shows unknown intake, not 0 against the target (#103)', () => {
  assert.deepEqual(foodDayCalorieDisplay({ dayState: 'not_logged', caloriesKcal: 0, targetKcal: 2020 }), {
    calories: '—', showProgress: false, targetLine: null,
  });
  assert.equal(foodDayMacroText('not_logged', 0), '—');
});

test('logged days keep the number, the bar and a quiet left or over value (#205)', () => {
  assert.deepEqual(foodDayCalorieDisplay({ dayState: 'partial', caloriesKcal: 1000.4, targetKcal: 2020 }), {
    calories: (1000).toLocaleString(), showProgress: true, targetLine: { text: `${(1020).toLocaleString()} kcal left`, over: false },
  });
  assert.deepEqual(foodDayCalorieDisplay({ dayState: 'complete', caloriesKcal: 2300, targetKcal: 2020 }).targetLine, {
    text: '280 kcal over', over: true,
  });
  assert.deepEqual(foodDayCalorieDisplay({ dayState: 'partial', caloriesKcal: 2020.3, targetKcal: 2020 }).targetLine, {
    text: '0 kcal left', over: false,
  });
  assert.deepEqual(foodDayCalorieDisplay({ dayState: 'partial', caloriesKcal: 450, targetKcal: null }), {
    calories: '450', showProgress: true, targetLine: null,
  });
  assert.equal(foodDayMacroText('partial', 31.6), '32 g');
});

test('a macro shows logged, its target, what is left and a bar (#205)', () => {
  assert.deepEqual(foodDayMacroDisplay({ label: 'Protein', dayState: 'partial', grams: 91.6, targetG: 160 }), {
    logged: '92', target: '160 g', remaining: { text: '68 g left', over: false }, progress: 91.6 / 160,
    accessibilityLabel: 'Protein, 92 of 160 g, 68 g left',
  });
  const over = foodDayMacroDisplay({ label: 'Fat', dayState: 'complete', grams: 82, targetG: 70 });
  assert.deepEqual(over.remaining, { text: '12 g over', over: true });
  assert.equal(over.progress, 1, 'the bar stops at full rather than overflowing');
});

test('a Not logged day keeps the dash rule for macros: no bar, no left, target still in view', () => {
  assert.deepEqual(foodDayMacroDisplay({ label: 'Protein', dayState: 'not_logged', grams: 0, targetG: 160 }), {
    logged: '—', target: '160 g', remaining: null, progress: null,
    accessibilityLabel: 'Protein, not logged, target 160 g',
  });
});

test('without a target the macro says so instead of drawing an empty bar', () => {
  assert.deepEqual(foodDayMacroDisplay({ label: 'Carbs', dayState: 'partial', grams: 40, targetG: null }), {
    logged: '40', target: null, remaining: null, progress: null,
    accessibilityLabel: 'Carbs, 40 g, no target set',
  });
  assert.equal(foodDayMacroDisplay({ label: 'Carbs', dayState: 'partial', grams: 40, targetG: 0 }).target, null);
});
