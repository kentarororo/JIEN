import assert from 'node:assert/strict';
import test from 'node:test';

import {
  convertServingQuantity,
  multipliedPortion,
  portionChipLabel,
  portionReference,
  PORTION_MULTIPLIERS,
  scaleServingMacros,
  servingScale,
  servingUnitOptions,
} from './serving.ts';

test('scales food macros when the portion changes', () => {
  const scale = servingScale(150, 'g', 100, 'g');
  assert.equal(scale, 1.5);
  assert.deepEqual(
    scaleServingMacros(
      { caloriesKcal: 100, proteinG: 10, carbohydrateG: 5, fatG: 2, fibreG: 1 },
      scale!,
    ),
    { caloriesKcal: 150, proteinG: 15, carbohydrateG: 7.5, fatG: 3, fibreG: 1.5 },
  );
});

test('converts compatible units without changing the physical portion', () => {
  assert.ok(Math.abs(convertServingQuantity(100, 'g', 'oz')! - 3.527396) < 0.0001);
  assert.equal(servingScale(1, 'kg', 100, 'g'), 10);
  assert.equal(servingScale(1, 'cup', 100, 'g'), null);
  assert.deepEqual(servingUnitOptions('ml'), ['ml', 'l', 'cup', 'tbsp', 'tsp']);
});

test('offers natural count units and inline multipliers from the saved portion', () => {
  assert.deepEqual(servingUnitOptions('plate'), ['plate', 'piece', 'bowl', 'scoop', 'serving']);
  assert.deepEqual(PORTION_MULTIPLIERS, [0.5, 1, 1.5, 2]);
  assert.equal(multipliedPortion(1.5, 0.5), 0.75);
  assert.equal(multipliedPortion(0, 2), null);
});

test('portion chips on a logged bowl go back to one bowl after a mis-tapped 2x (#127)', () => {
  const reference = portionReference(2, 'bowl');
  assert.equal(reference, 1);
  assert.equal(multipliedPortion(reference, 1), 1);
  assert.equal(portionChipLabel(1, reference, 'bowl'), '1× · 1 bowl');
  assert.equal(portionChipLabel(0.5, reference, 'serving'), '½× · 0.5 serving');
});

test('gram portions scale the saved amount and show the result on the chip (#127)', () => {
  const reference = portionReference(200, 'g');
  assert.equal(reference, 200);
  assert.equal(portionChipLabel(1.5, reference, 'g'), '1½× · 300 g');
});
