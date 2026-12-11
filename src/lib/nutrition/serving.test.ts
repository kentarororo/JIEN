import assert from 'node:assert/strict';
import test from 'node:test';

import {
  convertServingQuantity,
  parsePortionQuantity,
  multipliedPortion,
  typedFoodUnitOptions,
  unitSwitchQuantity,
  portionChipLabel,
  portionReference,
  PORTION_MULTIPLIERS,
  roundScaledMacros,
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

test('typed foods can use grams or millilitres, and a unit switch keeps an honest reference (#73)', () => {
  assert.deepEqual(typedFoodUnitOptions('serving'), ['serving', 'piece', 'bowl', 'plate', 'scoop', 'g', 'ml']);
  assert.deepEqual(typedFoodUnitOptions('grams'), ['serving', 'piece', 'bowl', 'plate', 'scoop', 'g', 'ml']);
  assert.ok(typedFoodUnitOptions('cup').includes('cup'), 'an unusual saved unit stays selectable');
  assert.deepEqual(servingUnitOptions('g'), ['g', 'oz', 'kg', 'lb'], 'catalogue foods keep same-kind units only');
  // The untouched default (1 serving) becomes 100 g, never 1 g carrying the whole serving's calories.
  assert.equal(unitSwitchQuantity(1, 'serving', 'g'), 100);
  assert.equal(unitSwitchQuantity(100, 'g', 'serving'), 1);
  assert.equal(unitSwitchQuantity(Number.NaN, 'serving', 'ml'), 100);
  // A quantity the person typed is kept.
  assert.equal(unitSwitchQuantity(250, 'serving', 'g'), 250);
  // Weighed food then scales exactly: 100 g reference, 250 g portion.
  assert.equal(servingScale(250, 'g', unitSwitchQuantity(1, 'serving', 'g'), 'g'), 2.5);
  // Ken, 10 Dec: the person's last typed amount wins, even 1.
  assert.equal(unitSwitchQuantity(1, 'serving', 'g', true), 1);
  assert.equal(unitSwitchQuantity(100, 'g', 'bowl', true), 100);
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

test('typed portions accept a comma decimal from the phone keypad (#77)', () => {
  assert.equal(parsePortionQuantity('0,75'), 0.75);
  assert.equal(parsePortionQuantity('1,5'), 1.5);
  assert.equal(parsePortionQuantity(',5'), 0.5);
  assert.equal(parsePortionQuantity('0,125'), 0.125);
  assert.equal(parsePortionQuantity(' 1.5 '), 1.5);
  assert.equal(parsePortionQuantity('2'), 2);
  assert.equal(parsePortionQuantity('.5'), 0.5);
  assert.equal(parsePortionQuantity('3.'), 3);
});

test('a portion that is not a positive number is not read as 0 (#77)', () => {
  for (const text of ['', '  ', 'o.5', '0', '0,0', '-1', '1,500', '1.2.3', '1,2,3', 'abc', '1e3', '1/0', '0/2', '1/2/3', '½½', '-1/2']) {
    assert.equal(parsePortionQuantity(text), null, text);
  }
});

test('typed portions read halves and quarters the way people write them (#101)', () => {
  assert.equal(parsePortionQuantity('1/2'), 0.5);
  assert.equal(parsePortionQuantity(' 3/4 '), 0.75);
  assert.equal(parsePortionQuantity('1 1/2'), 1.5);
  assert.equal(parsePortionQuantity('2 1/4'), 2.25);
  assert.equal(parsePortionQuantity('1 / 4'), 0.25);
  assert.equal(parsePortionQuantity('½'), 0.5);
  assert.equal(parsePortionQuantity('1½'), 1.5);
  assert.equal(parsePortionQuantity('1 ¾'), 1.75);
  assert.ok(Math.abs(parsePortionQuantity('1/3')! - 1 / 3) < 1e-9);
});

test('scaled calories show whole and macros to one decimal, as saved (#109)', () => {
  // Greek yogurt, plain nonfat: 170 g reference, weighed portion 250 g.
  const scaled = scaleServingMacros(
    { caloriesKcal: 100, proteinG: 17.3, carbohydrateG: 6, fatG: 0.7, fibreG: 0 },
    servingScale(250, 'g', 170, 'g')!,
  );
  assert.deepEqual(roundScaledMacros(scaled), { caloriesKcal: 147, proteinG: 25.4, carbohydrateG: 8.8, fatG: 1, fibreG: 0 });
  assert.deepEqual(roundScaledMacros({ caloriesKcal: 14.71, proteinG: 2.545, carbohydrateG: 0.04, fatG: 0, fibreG: 0.05 }),
    { caloriesKcal: 15, proteinG: 2.5, carbohydrateG: 0, fatG: 0, fibreG: 0.1 });
});
