import assert from 'node:assert/strict';
import test from 'node:test';

import { foodDayCalorieDisplay, foodDayMacroText } from './food-day-display.ts';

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
