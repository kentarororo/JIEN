import assert from 'node:assert/strict';
import test from 'node:test';

import { checkSetLoad } from './load-check.ts';

const none: never[] = [];

test('an extra zero against recent loads is named, with the load without it offered (#80)', () => {
  const goblet = checkSetLoad({ load: '160', unit: 'kg', equipment: 'dumbbell', recentSets: [{ loadValue: 16 }, { loadValue: 16 }], earlierSets: none });
  assert.deepEqual(goblet, { message: '160 kg: 10× your recent 16 kg.', suggestedLoad: '16' });

  const press = checkSetLoad({ load: '800', unit: 'kg', equipment: 'machine', recentSets: [{ loadValue: 70 }, { loadValue: 80 }], earlierSets: none });
  assert.equal(press?.suggestedLoad, '80');
  assert.equal(press?.message, '800 kg: 10× your recent 80 kg.');

  const lateral = checkSetLoad({ load: '75', unit: 'kg', equipment: 'cable', recentSets: [{ loadValue: 7.5 }], earlierSets: none });
  assert.deepEqual(lateral, { message: '75 kg: 10× your recent 7.5 kg.', suggestedLoad: '7.5' });

  const legCurl = checkSetLoad({ load: '400', unit: 'kg', equipment: 'machine', recentSets: [{ loadValue: 40 }], earlierSets: none });
  assert.equal(legCurl?.suggestedLoad, '40');
});

test('with no history, the rows above in today\'s workout are the reference', () => {
  const calf = checkSetLoad({ load: '450', unit: 'kg', equipment: 'machine', recentSets: none, earlierSets: [{ load: '45' }] });
  assert.deepEqual(calf, { message: '450 kg: 10× your recent 45 kg.', suggestedLoad: '45' });

  const comma = checkSetLoad({ load: '250', unit: 'kg', equipment: 'cable', recentSets: none, earlierSets: [{ load: '22,5' }] });
  assert.equal(comma?.suggestedLoad, '25');
});

test('with no reference at all, an equipment ceiling still catches the extra zero', () => {
  const goblet = checkSetLoad({ load: '160', unit: 'kg', equipment: 'dumbbell', recentSets: none, earlierSets: none });
  assert.deepEqual(goblet, { message: '160 kg: dumbbell sets rarely go past 100 kg.', suggestedLoad: '16' });

  const pressdown = checkSetLoad({ load: '250', unit: 'kg', equipment: 'cable', recentSets: none, earlierSets: none });
  assert.equal(pressdown?.suggestedLoad, '25');

  const lb = checkSetLoad({ load: '400', unit: 'lb', equipment: 'dumbbell', recentSets: none, earlierSets: none });
  assert.deepEqual(lb, { message: '400 lb: dumbbell sets rarely go past 220 lb.', suggestedLoad: '40' });
});

test('normal loads and normal jumps get no note', () => {
  assert.equal(checkSetLoad({ load: '16', unit: 'kg', equipment: 'dumbbell', recentSets: [{ loadValue: 16 }], earlierSets: none }), null);
  assert.equal(checkSetLoad({ load: '100', unit: 'kg', equipment: 'barbell', recentSets: [{ loadValue: 90 }], earlierSets: none }), null);
  // A heavy leg press is normal; with no history it is under the machine ceiling.
  assert.equal(checkSetLoad({ load: '360', unit: 'kg', equipment: 'machine', recentSets: none, earlierSets: none }), null);
  // Light dumbbells: 3 kg to 22 kg is over 6× but only a 19 kg step, under the 20 kg floor.
  assert.equal(checkSetLoad({ load: '22', unit: 'kg', equipment: 'dumbbell', recentSets: [{ loadValue: 3 }], earlierSets: none }), null);
  // Blank, zero and unreadable loads are left to the row's own message.
  assert.equal(checkSetLoad({ load: '', unit: 'kg', equipment: 'bodyweight', recentSets: none, earlierSets: none }), null);
  assert.equal(checkSetLoad({ load: '0', unit: 'kg', equipment: 'machine', recentSets: [{ loadValue: 40 }], earlierSets: none }), null);
  assert.equal(checkSetLoad({ load: '1,500', unit: 'kg', equipment: 'machine', recentSets: [{ loadValue: 40 }], earlierSets: none }), null);
  // Custom exercises have no ceiling to compare with.
  assert.equal(checkSetLoad({ load: '500', unit: 'kg', equipment: 'custom', recentSets: none, earlierSets: none }), null);
});

test('warm-up sets never vouch for or against a working load', () => {
  // Empty bar warm-up then a working set, first time on the exercise.
  assert.equal(checkSetLoad({ load: '140', unit: 'kg', equipment: 'barbell', recentSets: none, earlierSets: [{ load: '20', kind: 'warmup' }] }), null);
  // Last session's warm-ups are ignored too; its working sets are the reference.
  const squat = checkSetLoad({ load: '1000', unit: 'kg', equipment: 'barbell', recentSets: [{ loadValue: 20, kind: 'warmup' }, { loadValue: 100 }], earlierSets: none });
  assert.equal(squat?.message, '1,000 kg: 10× your recent 100 kg.');
  assert.equal(squat?.suggestedLoad, '100');
});

test('history wins over today\'s rows, so a typo copied down by Add set is still flagged', () => {
  const copied = checkSetLoad({ load: '160', unit: 'kg', equipment: 'machine', recentSets: [{ loadValue: 16 }], earlierSets: [{ load: '160' }] });
  assert.equal(copied?.suggestedLoad, '16');
});

test('no one-tap fix when dropping a zero would not read as a normal load either', () => {
  // 900 on a 10 kg history: 90 is still 9× recent, so no suggestion, only the note.
  const big = checkSetLoad({ load: '900', unit: 'kg', equipment: 'machine', recentSets: [{ loadValue: 10 }], earlierSets: none });
  assert.equal(big?.suggestedLoad, null);
  assert.equal(big?.message, '900 kg: 90× your recent 10 kg.');
  // 102.25 has no single extra zero to drop.
  const odd = checkSetLoad({ load: '1022.25', unit: 'kg', equipment: 'barbell', recentSets: [{ loadValue: 100 }], earlierSets: none });
  assert.equal(odd?.suggestedLoad, null);
});
