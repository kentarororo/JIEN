import assert from 'node:assert/strict';
import test from 'node:test';

import { foodDayCalorieDisplay, foodDayMacroDisplay, foodDayMacroText, foodMoveDayLabel, foodMoveDays } from './food-day-display.ts';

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

test('a food logged today can move to the six days before, yesterday first (#87)', () => {
  assert.deepEqual(foodMoveDays('2026-12-14', '2026-12-14'),
    ['2026-12-13', '2026-12-12', '2026-12-11', '2026-12-10', '2026-12-09', '2026-12-08']);
});

test('a food on an earlier day can move to later days up to today, never the future (#87)', () => {
  assert.deepEqual(foodMoveDays('2026-12-12', '2026-12-14'),
    ['2026-12-14', '2026-12-13', '2026-12-11', '2026-12-10', '2026-12-09', '2026-12-08']);
  assert.deepEqual(foodMoveDays('2026-12-01', '2026-12-14'),
    ['2026-12-04', '2026-12-03', '2026-12-02', '2026-11-30', '2026-11-29', '2026-11-28']);
  assert.ok(!foodMoveDays('2026-12-14', '2026-12-14').includes('2026-12-14'), 'never the day it is already on');
});

test('move days read Today, Yesterday, then a short date (#87)', () => {
  assert.equal(foodMoveDayLabel('2026-12-14', '2026-12-14'), 'Today');
  assert.equal(foodMoveDayLabel('2026-12-13', '2026-12-14'), 'Yesterday');
  assert.equal(foodMoveDayLabel('2026-12-10', '2026-12-14'), 'Thu 10 Dec');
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
