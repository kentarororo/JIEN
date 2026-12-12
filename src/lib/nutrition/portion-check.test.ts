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
