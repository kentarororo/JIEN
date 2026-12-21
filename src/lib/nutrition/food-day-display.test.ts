import assert from 'node:assert/strict';
import test from 'node:test';

import { foodDayCalorieDisplay, foodDayMacroText, foodMoveDayLabel, foodMoveDays } from './food-day-display.ts';

test('a Not logged day shows unknown intake, not 0 against the target (#103)', () => {
  assert.deepEqual(foodDayCalorieDisplay({ dayState: 'not_logged', caloriesKcal: 0, targetKcal: 2020 }), {
    calories: '—', showProgress: false, targetLine: null,
  });
  assert.equal(foodDayMacroText('not_logged', 0), '—');
});

test('logged days keep the number, the bar and the below or above target line', () => {
  assert.deepEqual(foodDayCalorieDisplay({ dayState: 'partial', caloriesKcal: 1000.4, targetKcal: 2020 }), {
    calories: (1000).toLocaleString(), showProgress: true, targetLine: { text: `${(1020).toLocaleString()} kcal below target`, over: false },
  });
  assert.deepEqual(foodDayCalorieDisplay({ dayState: 'complete', caloriesKcal: 2300, targetKcal: 2020 }).targetLine, {
    text: '280 kcal above target', over: true,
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
