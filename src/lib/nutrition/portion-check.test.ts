import assert from 'node:assert/strict';
import test from 'node:test';

import { checkPortion } from './portion-check.ts';

test('an extra zero on a weighed portion is named and the amount without it is offered (#76)', () => {
  const rice = checkPortion({ quantity: 1500, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 1950 });
  assert.deepEqual(rice, { message: '1,500 g: 1,950 kcal, 15× the usual 100 g.', suggestedQuantity: 150 });

  const oats = checkPortion({ quantity: 800, unit: 'g', referenceQuantity: 40, referenceUnit: 'g', caloriesKcal: 3040 });
  assert.equal(oats?.suggestedQuantity, 80);

  const chicken = checkPortion({ quantity: 2000, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 3300 });
  assert.equal(chicken?.suggestedQuantity, 200);
});

test('a kilogram or more of a light food is still checked (#76: 1500 g Greek yogurt, 882 kcal)', () => {
  const yogurt = checkPortion({ quantity: 1500, unit: 'g', referenceQuantity: 170, referenceUnit: 'g', caloriesKcal: 882 });
  assert.equal(yogurt?.suggestedQuantity, 150);
});

test('count portions are checked too, with a suggestion only when it reads as a normal portion', () => {
  const wings = checkPortion({ quantity: 60, unit: 'piece', referenceQuantity: 1, referenceUnit: 'piece', caloriesKcal: 5700 });
  assert.deepEqual(wings, { message: '60 pieces: 5,700 kcal, 60× the usual 1 piece.', suggestedQuantity: 6 });

  const bananas = checkPortion({ quantity: 11, unit: 'medium', referenceQuantity: 1, referenceUnit: 'medium', caloriesKcal: 1155 });
  assert.equal(bananas?.suggestedQuantity, null, '11 has no extra zero to take off');
  assert.match(bananas!.message, /^11 medium: 1,155 kcal/);

  const manyBananas = checkPortion({ quantity: 120, unit: 'medium', referenceQuantity: 1, referenceUnit: 'medium', caloriesKcal: 12600 });
  assert.equal(manyBananas?.suggestedQuantity, null, '12 bananas is still far from one, so no one-tap fix is offered');
});

test('ordinary and large-but-plausible portions pass without a note', () => {
  assert.equal(checkPortion({ quantity: 150, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 195 }), null);
  assert.equal(checkPortion({ quantity: 400, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 520 }), null);
  assert.equal(checkPortion({ quantity: 2, unit: 'plate', referenceQuantity: 1, referenceUnit: 'plate', caloriesKcal: 1400 }), null);
  assert.equal(checkPortion({ quantity: 50, unit: 'g', referenceQuantity: 5, referenceUnit: 'g', caloriesKcal: 360 }), null, 'a big multiple of a tiny portion is still a small amount');
});

test('unreadable or unscalable portions are left to the existing hints', () => {
  assert.equal(checkPortion({ quantity: Number.NaN, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 0 }), null);
  assert.equal(checkPortion({ quantity: 1500, unit: 'g', referenceQuantity: 1, referenceUnit: 'serving', caloriesKcal: 1950 }), null);
  assert.equal(checkPortion({ quantity: 1500, unit: 'g', referenceQuantity: 0, referenceUnit: 'g', caloriesKcal: 1950 }), null);
});

test('a heavier unit of the same kind is compared by weight, not by the number typed', () => {
  const kilo = checkPortion({ quantity: 1.5, unit: 'kg', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 1950 });
  assert.equal(kilo?.suggestedQuantity, null);
  assert.match(kilo!.message, /^1\.5 kg: 1,950 kcal, 15× the usual 100 g\.$/);
});

test('a count typed into a gram portion is named and that many usual portions are offered (#139)', () => {
  const twoBowls = checkPortion({ quantity: 2, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 2.6 });
  assert.deepEqual(twoBowls, { message: '2 g: 3 kcal. The usual portion is 100 g.', suggestedQuantity: 200 });

  const halfPlate = checkPortion({ quantity: 0.5, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 0.65 });
  assert.deepEqual(halfPlate, { message: '0.5 g: 1 kcal. The usual portion is 100 g.', suggestedQuantity: 50 });

  const threeQuarters = checkPortion({ quantity: 0.75, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 1 });
  assert.equal(threeQuarters?.suggestedQuantity, 75);

  const milk = checkPortion({ quantity: 1, unit: 'ml', referenceQuantity: 250, referenceUnit: 'ml', caloriesKcal: 0.5 });
  assert.equal(milk?.suggestedQuantity, 250);
});

test('a small gram amount compares against the usual portion in the unit being typed', () => {
  const ounces = checkPortion({ quantity: 2, unit: 'g', referenceQuantity: 3.5, referenceUnit: 'oz', caloriesKcal: 3 });
  assert.equal(ounces?.suggestedQuantity, 198.45);
  assert.match(ounces!.message, /The usual portion is 3\.5 oz\.$/);
});

test('small amounts are named without a one-tap fix when the count would be an unlikely meal', () => {
  const eight = checkPortion({ quantity: 8, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 10.4 });
  assert.equal(eight?.suggestedQuantity, null);
  assert.equal(eight?.message, '8 g: 10 kcal. The usual portion is 100 g.');
});

test('ordinary small portions and weighed amounts of 10 g or more pass without a note', () => {
  assert.equal(checkPortion({ quantity: 10, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 13 }), null, 'ten grams can be weighed on purpose');
  assert.equal(checkPortion({ quantity: 50, unit: 'g', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 65 }), null);
  assert.equal(checkPortion({ quantity: 16, unit: 'g', referenceQuantity: 32, referenceUnit: 'g', caloriesKcal: 94 }), null, 'half a serving of peanut butter');
  assert.equal(checkPortion({ quantity: 3, unit: 'g', referenceQuantity: 5, referenceUnit: 'g', caloriesKcal: 27 }), null, 'most of a small usual portion');
  assert.equal(checkPortion({ quantity: 0.5, unit: 'serving', referenceQuantity: 1, referenceUnit: 'serving', caloriesKcal: 200 }), null, 'half a serving is a count, not a slip');
  assert.equal(checkPortion({ quantity: 0.1, unit: 'kg', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 130 }), null, '0.1 kg is the usual 100 g');
});

test('a tiny amount in ounces or kilograms is named by its weight, without reinterpreting the number', () => {
  const ounce = checkPortion({ quantity: 0.1, unit: 'oz', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 3.7 });
  assert.deepEqual(ounce, { message: '0.1 oz: 4 kcal. The usual portion is 100 g.', suggestedQuantity: null });
  const kilo = checkPortion({ quantity: 0.002, unit: 'kg', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 2.6 });
  assert.equal(kilo?.suggestedQuantity, null);
  assert.match(kilo!.message, /^0\.002 kg: 3 kcal\. The usual portion is 100 g\.$/);
  assert.equal(checkPortion({ quantity: 1, unit: 'tsp', referenceQuantity: 100, referenceUnit: 'ml', caloriesKcal: 3 }), null, 'a teaspoon is a portion in its own right');
  assert.equal(checkPortion({ quantity: 2, unit: 'oz', referenceQuantity: 100, referenceUnit: 'g', caloriesKcal: 74 }), null, '2 oz is 57 g');
});
