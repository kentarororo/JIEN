import assert from 'node:assert/strict';
import test from 'node:test';

import { seededFoodName } from './food-name.ts';

test('a lower-case search seeds the private food name with a capital first letter (#112)', () => {
  assert.equal(seededFoodName('milo kosong'), 'Milo kosong');
  assert.equal(seededFoodName('  fish soup  '), 'Fish soup');
  assert.equal(seededFoodName('teh c siew dai'), 'Teh c siew dai');
});

test('a search with any capital the person typed is kept exactly as typed', () => {
  assert.equal(seededFoodName('teh C siew dai'), 'teh C siew dai');
  assert.equal(seededFoodName('KFC wings'), 'KFC wings');
  assert.equal(seededFoodName('Chwee kueh'), 'Chwee kueh');
});

test('text that has no letter case to change is left alone', () => {
  assert.equal(seededFoodName(''), '');
  assert.equal(seededFoodName('   '), '');
  assert.equal(seededFoodName('7up'), '7up');
  assert.equal(seededFoodName('鸡饭'), '鸡饭');
});
