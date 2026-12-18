import assert from 'node:assert/strict';
import test from 'node:test';

import { readTypedDecimal } from './typed-number.ts';

test('a comma-decimal weigh-in from a phone keypad reads as the same weight (#264)', () => {
  assert.equal(readTypedDecimal('78,6'), 78.6);
  assert.equal(readTypedDecimal('78.6'), 78.6);
  assert.equal(readTypedDecimal(' 78,65 '), 78.65);
  assert.equal(readTypedDecimal('175'), 175);
  assert.equal(readTypedDecimal('18,5'), 18.5);
  assert.equal(readTypedDecimal(',5'), 0.5);
});

test('an ambiguous or non-numeric entry stays unread', () => {
  // "78,600" could be 78.6 or 78600, so it is not guessed.
  assert.ok(Number.isNaN(readTypedDecimal('78,600')));
  assert.ok(Number.isNaN(readTypedDecimal('')));
  assert.ok(Number.isNaN(readTypedDecimal('78kg')));
  assert.ok(Number.isNaN(readTypedDecimal('-78')));
  assert.ok(Number.isNaN(readTypedDecimal('78,6,1')));
});
