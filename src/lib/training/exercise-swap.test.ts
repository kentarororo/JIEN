import assert from 'node:assert/strict';
import test from 'node:test';

import { exerciseSwapNotice, loggedSetCount, showExerciseChoices } from './exercise-swap.ts';

const row = (load = '', reps = '', rpe = '', completed = false) => ({ load, reps, rpe, completed });

test('a row counts as logged once anything is typed or it is ticked (#143)', () => {
  assert.equal(loggedSetCount([row(), row(), row()]), 0);
  assert.equal(loggedSetCount([row('  ', ' ')]), 0);
  assert.equal(loggedSetCount([row('100', '12', '', true), row('120', '10', '', true), row('120', '8', '', true)]), 3);
  assert.equal(loggedSetCount([row('', '', '8'), row('', '', '', true), row()]), 2);
});

test('a free block shows its exercise choices only until the first set is logged (#143)', () => {
  assert.equal(showExerciseChoices({ guided: false, loggedSets: 0, open: false }), true);
  assert.equal(showExerciseChoices({ guided: false, loggedSets: 3, open: false }), false);
  assert.equal(showExerciseChoices({ guided: false, loggedSets: 3, open: true }), true);
});

test('a planned or template block keeps its choices behind Change exercise', () => {
  assert.equal(showExerciseChoices({ guided: true, loggedSets: 0, open: false }), false);
  assert.equal(showExerciseChoices({ guided: true, loggedSets: 2, open: true }), true);
});

test('moving logged sets to another exercise names how many and where, for Undo (#143)', () => {
  assert.equal(exerciseSwapNotice({ loggedSets: 3, fromId: 'leg-press', toId: 'seated-leg-curl', toName: 'Seated Leg Curl' }), '3 sets moved to Seated Leg Curl.');
  assert.equal(exerciseSwapNotice({ loggedSets: 1, fromId: 'a', toId: 'b', toName: 'Hip Thrust' }), '1 set moved to Hip Thrust.');
});

test('no notice when nothing was logged or the same exercise was tapped', () => {
  assert.equal(exerciseSwapNotice({ loggedSets: 0, fromId: 'a', toId: 'b', toName: 'Hip Thrust' }), null);
  assert.equal(exerciseSwapNotice({ loggedSets: 3, fromId: 'a', toId: 'a', toName: 'Leg Press' }), null);
});
