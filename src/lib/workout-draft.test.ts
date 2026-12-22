import assert from 'node:assert/strict';
import test from 'node:test';

import {
  blankLoadMeansBodyweight,
  fillBlankWorkoutLoads,
  finishWorkoutDecision,
  firstTickedProblem,
  isSavableWorkoutSet,
  latestValidWorkoutLoad,
  legacyWorkoutDraftStorageKey,
  parseWorkoutDraft,
  prefillWorkoutSetFromHistory,
  removeSetLabel,
  resolveUntickedSets,
  summarizeWorkoutDraft,
  unsavedUntickedReason,
  workoutDraftContext,
  workoutDraftStorageKey,
  readWorkoutNumber,
  workoutSetLoadText,
  workoutSetLoadValue,
  workoutSetProblem,
  workoutSetRpeValue,
} from './workout-draft.ts';

const owner = 'c42da174-94bc-4b52-9df9-6476353e127a';

test('failure targets reset effort and completion while completed drops and failure still count', () => {
  assert.deepEqual(prefillWorkoutSetFromHistory(
    { load: '', reps: '', rpe: '', kind: 'working', completed: false },
    { load: '40', reps: '10', kind: 'failure' },
  ), { load: '40', reps: '10', rpe: '', kind: 'working', completed: false });
  const summary = summarizeWorkoutDraft([{ sets: (['working', 'failure', 'drop', 'warmup'] as const).map((kind) => ({
    kind, load: '20', reps: '10', rpe: '', completed: true,
  })) }]);
  assert.equal(summary.work, 600);
  assert.equal(summary.completedSetCount, 4);
});

test('workout recovery drafts are account and route scoped', () => {
  const value = JSON.stringify({
    version: 1, ownerUserId: owner, workoutId: 'workout-1', context: 'new:2026-08-20',
    title: 'Push day', unit: 'kg', startedAt: null, updatedAt: '2026-08-20T12:00:00.000Z',
    blocks: [{ exerciseId: 'bench', sets: [{ load: '80', reps: '8', rpe: '8' }] }],
  });
  assert.equal(parseWorkoutDraft(value, owner, 'new:2026-08-20')?.blocks[0]?.sets[0]?.load, '80');
  assert.equal(parseWorkoutDraft(value, 'other-user', 'new:2026-08-20'), null);
  assert.equal(parseWorkoutDraft(value, owner, 'new:2026-08-21'), null);
  assert.match(workoutDraftStorageKey(owner, 'new:2026-08-20'), new RegExp(`${owner}.*new%3A2026-08-20`));
  assert.match(legacyWorkoutDraftStorageKey(owner, 'new:2026-08-20'), /workout-draft:v1/);
});

test('workout draft contexts keep edits, plans, templates and dates separate', () => {
  assert.equal(workoutDraftContext({ editWorkoutId: 'w1' }), 'edit:w1');
  assert.equal(workoutDraftContext({ planWorkoutId: 'p1' }), 'plan:p1');
  assert.equal(workoutDraftContext({ templateWorkoutId: 't1' }), 'template:t1');
  assert.equal(workoutDraftContext({ templateWorkoutId: 't1', sessionApproach: 'repeat' }), 'template:t1:repeat');
  assert.notEqual(workoutDraftContext({ templateWorkoutId: 't1', sessionApproach: 'repeat' }), workoutDraftContext({ templateWorkoutId: 't1', sessionApproach: 'ease_off' }));
  assert.equal(workoutDraftContext({ date: '2026-08-20' }), 'new:2026-08-20');
});

test('history prefills targets without copying observed effort or completion', () => {
  const existing = { load: '', reps: '', rpe: '', kind: 'working' as const, completed: false };
  assert.deepEqual(prefillWorkoutSetFromHistory(existing, { load: '82.5', reps: '9' }), {
    load: '82.5', reps: '9', rpe: '', kind: 'working', completed: false,
  });
  assert.deepEqual(prefillWorkoutSetFromHistory(
    { ...existing, rpe: '8' },
    { load: '82.5', reps: '9' },
  ), { ...existing, rpe: '8' });
});

test('version two drafts preserve performed state and set kind while version one remains recoverable', () => {
  const versionTwo = JSON.stringify({
    version: 2, ownerUserId: owner, workoutId: 'workout-2', context: 'new:2026-09-04',
    title: 'Pull', unit: 'kg', startedAt: null, updatedAt: '2026-09-04T10:00:00.000Z',
    restTimerSeconds: 90, restEndsAt: 1_800_000_000_000,
    blocks: [{ exerciseId: 'row', sets: [{ load: '50', reps: '10', rpe: '8', kind: 'warmup', completed: true }] }],
  });
  const parsed = parseWorkoutDraft(versionTwo, owner, 'new:2026-09-04');
  assert.equal(parsed?.version, 2);
  assert.equal(parsed?.blocks[0]?.sets[0]?.kind, 'warmup');
  assert.equal(parsed?.blocks[0]?.sets[0]?.completed, true);
  assert.equal(parsed?.restTimerSeconds, 90);

  const legacy = JSON.stringify({
    version: 1, ownerUserId: owner, workoutId: 'workout-1', context: 'new:2026-09-04',
    title: 'Pull', unit: 'kg', startedAt: null, updatedAt: '2026-09-04T09:00:00.000Z',
    blocks: [{ exerciseId: 'row', sets: [{ load: '50', reps: '10', rpe: '8' }] }],
  });
  assert.equal(parseWorkoutDraft(legacy, owner, 'new:2026-09-04')?.blocks[0]?.sets[0]?.completed, false);
});

test('only completed working sets contribute to the active workout summary', () => {
  assert.deepEqual(summarizeWorkoutDraft([{ sets: [
    { load: '20', reps: '10', rpe: '', kind: 'warmup', completed: true },
    { load: '40', reps: '8', rpe: '8', kind: 'working', completed: true },
    { load: '40', reps: '8', rpe: '', kind: 'working', completed: false },
  ] }]), {
    completedSetCount: 2,
    untickedSetCount: 1,
    needsAttentionCount: 0,
    unsavableUntickedCount: 0,
    blankSetCount: 0,
    work: 320,
  });
});

test('filled but unticked rows are counted as unticked, not as rows needing attention (#78)', () => {
  const summary = summarizeWorkoutDraft([{ sets: [
    { load: '16', reps: '12', rpe: '', completed: false },
    { load: '16', reps: '10', rpe: '', completed: false },
    { load: '16', reps: '', rpe: '', completed: false },
    { load: '', reps: '', rpe: '', completed: false },
  ] }]);
  assert.equal(summary.untickedSetCount, 2);
  assert.equal(summary.needsAttentionCount, 1);
  assert.equal(summary.blankSetCount, 1);
  assert.equal(summary.completedSetCount, 0);
});

test('Mark all as done ticks every savable row, leaves blank rows alone and drops unticked rows that cannot be saved (#78, #236)', () => {
  const [block] = resolveUntickedSets([{ sets: [
    { load: '16', reps: '12', rpe: '', completed: false },
    { load: '16', reps: '10', rpe: '', completed: true },
    { load: '16', reps: 'x', rpe: '', completed: false },
    { load: '', reps: '', rpe: '', completed: false },
  ] }], 'all');
  assert.deepEqual(block!.sets.map((set) => [set.reps, set.completed]), [['12', true], ['10', true], ['', false]]);
});

test('Save only completed sets drops unticked rows, which may be untouched suggestions (#78)', () => {
  const [block] = resolveUntickedSets([{ sets: [
    { load: '16', reps: '12', rpe: '', completed: true },
    { load: '16', reps: '10', rpe: '', completed: false },
    { load: '', reps: '', rpe: '', completed: false },
  ] }], 'ticked');
  assert.deepEqual(block!.sets.map((set) => [set.reps, set.completed]), [['12', true], ['', false]]);
});

test('a blank load means bodyweight only for bodyweight and custom exercises (#177)', () => {
  assert.equal(blankLoadMeansBodyweight('bodyweight'), true);
  assert.equal(blankLoadMeansBodyweight('custom'), true);
  assert.equal(blankLoadMeansBodyweight(null), true);
  assert.equal(blankLoadMeansBodyweight('barbell'), false);
  assert.equal(blankLoadMeansBodyweight('machine'), false);

  const plank = { load: '', reps: '30', rpe: '' };
  assert.equal(isSavableWorkoutSet(plank, true), true);
  assert.equal(isSavableWorkoutSet(plank, false), false);
  assert.equal(isSavableWorkoutSet(plank), false);
  assert.equal(workoutSetLoadText(plank, true), '0');
  assert.equal(workoutSetLoadText({ load: ' 10 ', reps: '8', rpe: '' }, true), '10');
  // Reps are still required, and a typed load still has to be a real number.
  assert.equal(isSavableWorkoutSet({ load: '', reps: '', rpe: '7' }, true), false);
  assert.equal(isSavableWorkoutSet({ load: 'abc', reps: '10', rpe: '' }, true), false);
});

test('reps-only plank sets reach the Mark all as done prompt instead of blocking Save (#177)', () => {
  const blocks = [
    { blankLoadIsBodyweight: false, sets: [
      { load: '60', reps: '10', rpe: '', completed: true },
    ] },
    { blankLoadIsBodyweight: true, sets: [
      { load: '', reps: '30', rpe: '', completed: false },
      { load: '', reps: '25', rpe: '', completed: false },
      { load: '', reps: '20', rpe: '', completed: false },
    ] },
  ];
  const summary = summarizeWorkoutDraft(blocks);
  assert.equal(summary.needsAttentionCount, 0);
  assert.equal(summary.untickedSetCount, 3);
  assert.equal(summary.completedSetCount, 1);

  const resolved = resolveUntickedSets(blocks, 'all');
  assert.deepEqual(resolved[1]!.sets.map((set) => set.completed), [true, true, true]);
  // The load stays blank in the form; Save reads it as bodyweight.
  assert.deepEqual(resolved[1]!.sets.map((set) => set.load), ['', '', '']);
  const after = summarizeWorkoutDraft(resolved);
  assert.equal(after.completedSetCount, 4);
  assert.equal(after.work, 600);
});

test('a loaded exercise with a blank load still needs attention (#177)', () => {
  const summary = summarizeWorkoutDraft([{ blankLoadIsBodyweight: false, sets: [
    { load: '', reps: '10', rpe: '', completed: false },
  ] }]);
  assert.equal(summary.needsAttentionCount, 1);
  assert.equal(summary.untickedSetCount, 0);
});

test('each set Remove button names its exercise, so set 3 of one exercise is never taken for another (#141)', () => {
  assert.equal(removeSetLabel(3, 'Pallof Press', 4), 'Remove set 3 of Pallof Press');
  assert.equal(removeSetLabel(3, 'Rope Pressdown', 2), 'Remove set 3 of Rope Pressdown');
  assert.notEqual(removeSetLabel(3, 'Pallof Press', 4), removeSetLabel(3, 'Rope Pressdown', 2));
  assert.equal(removeSetLabel(1, null, 2), 'Remove set 1 of exercise 2', 'an exercise not chosen yet is named by its position');
  assert.equal(removeSetLabel(1, '  ', 3), 'Remove set 1 of exercise 3');
});

test('a comma-decimal load or RPE from a phone keypad is read as a decimal (#107)', () => {
  assert.equal(readWorkoutNumber('102,5'), 102.5);
  assert.equal(readWorkoutNumber(' 102.5 '), 102.5);
  assert.equal(readWorkoutNumber(',5'), 0.5);
  assert.equal(readWorkoutNumber('0,125'), 0.125);
  // "1,500" could mean 1.5 or 1500, so it isn't guessed.
  assert.ok(Number.isNaN(readWorkoutNumber('1,500')));
  assert.ok(Number.isNaN(readWorkoutNumber('10,2,5')));
  assert.ok(Number.isNaN(readWorkoutNumber('-5')));
  assert.ok(Number.isNaN(readWorkoutNumber('abc')));
  assert.ok(Number.isNaN(readWorkoutNumber('')));

  const set = { load: '102,5', reps: '5', rpe: '9,5', completed: true };
  assert.equal(isSavableWorkoutSet(set), true);
  assert.equal(workoutSetLoadValue(set), 102.5);
  assert.equal(workoutSetRpeValue(set), 9.5);
  assert.equal(workoutSetRpeValue({ ...set, rpe: '' }), null);
});

test('the bench session from #107 counts all four sets, including 102,5 kg', () => {
  const summary = summarizeWorkoutDraft([{ sets: [
    { load: '100', reps: '8', rpe: '', completed: true },
    { load: '100', reps: '8', rpe: '', completed: true },
    { load: '100', reps: '7', rpe: '', completed: true },
    { load: '102,5', reps: '5', rpe: '', completed: true },
  ] }]);
  assert.equal(summary.needsAttentionCount, 0);
  assert.equal(summary.completedSetCount, 4);
  assert.equal(summary.work, 2_812.5);
});

test('quick fill copies a comma-decimal load like any other load (#107)', () => {
  const sets = [
    { load: '22,5', reps: '10', rpe: '' },
    { load: '', reps: '', rpe: '' },
  ];
  assert.equal(latestValidWorkoutLoad(sets), '22,5');
  const filled = fillBlankWorkoutLoads(sets);
  assert.equal(filled.copiedLoad, '22,5');
  assert.equal(filled.sets[1]!.load, '22,5');
});

test('a row that cannot be saved names the one field to change (#107)', () => {
  const row = (load: string, reps: string, rpe = '') => ({ load, reps, rpe });
  assert.equal(workoutSetProblem(row('100', '8')), null);
  assert.equal(workoutSetProblem(row('', '')), 'enter both load and reps');
  assert.equal(workoutSetProblem(row('100', '')), 'enter the reps');
  assert.equal(workoutSetProblem(row('', '8')), 'enter the load');
  assert.equal(workoutSetProblem(row('', '8'), true), null);
  assert.match(workoutSetProblem(row('1,500', '8'))!, /^write the load as a number/);
  assert.match(workoutSetProblem(row('100', '8.5'))!, /^reps are a whole number/);
  // RPE 95 (the point was missed) is named as the RPE, not as the load or reps.
  assert.match(workoutSetProblem(row('32', '8', '95'))!, /^RPE runs from 1 to 10/);
  assert.equal(workoutSetProblem(row('32', '8', '9,5')), null);
});

test('an unticked half-typed set no longer blocks the finish card, and either choice leaves it out (#236)', () => {
  // Grok's repro: three exercises ticked, Walking Lunge set 1 ticked, set 2 typed, set 3 load only.
  const blocks = [
    { blankLoadIsBodyweight: false, sets: [
      { load: '40', reps: '10', rpe: '', completed: true },
      { load: '40', reps: '10', rpe: '', completed: true },
      { load: '40', reps: '10', rpe: '', completed: true },
    ] },
    { blankLoadIsBodyweight: false, sets: [
      { load: '10', reps: '10', rpe: '', completed: true },
      { load: '10', reps: '10', rpe: '', completed: false },
      { load: '10', reps: '', rpe: '', completed: false },
    ] },
  ];
  const summary = summarizeWorkoutDraft(blocks);
  assert.equal(summary.needsAttentionCount, 1);
  assert.equal(summary.unsavableUntickedCount, 1);
  assert.equal(summary.untickedSetCount, 1);
  assert.deepEqual(finishWorkoutDecision(summary), { kind: 'prompt', offerMarkAll: true });
  assert.equal(unsavedUntickedReason(blocks[1]!.sets[2]!, false), 'has no reps');

  const ticked = resolveUntickedSets(blocks, 'ticked');
  assert.deepEqual(ticked[1]!.sets.map((set) => [set.reps, set.completed]), [['10', true]]);
  assert.equal(firstTickedProblem(ticked), null);
  assert.equal(summarizeWorkoutDraft(ticked).completedSetCount, 4);

  const all = resolveUntickedSets(blocks, 'all');
  assert.deepEqual(all[1]!.sets.map((set) => [set.reps, set.completed]), [['10', true], ['10', true]]);
  assert.equal(firstTickedProblem(all), null);
  assert.equal(summarizeWorkoutDraft(all).completedSetCount, 5);
});

test('when only half-typed unticked rows are left, the card offers the ticked sets without Mark all as done (#236)', () => {
  const summary = summarizeWorkoutDraft([{ sets: [
    { load: '10', reps: '10', rpe: '', completed: true },
    { load: '10', reps: '', rpe: '', completed: false },
  ] }]);
  assert.deepEqual(finishWorkoutDecision(summary), { kind: 'prompt', offerMarkAll: false });
});

test('Save goes straight on when nothing would be left, or when a ticked row needs fixing (#236)', () => {
  // Only a half-typed unticked row: no card, Save names the row.
  assert.deepEqual(finishWorkoutDecision(summarizeWorkoutDraft([{ sets: [
    { load: '10', reps: '', rpe: '', completed: false },
  ] }])), { kind: 'save' });
  // A ticked row that can't be saved still blocks, even beside rows that could be ticked.
  assert.deepEqual(finishWorkoutDecision(summarizeWorkoutDraft([{ sets: [
    { load: '10', reps: '', rpe: '', completed: true },
    { load: '10', reps: '8', rpe: '', completed: false },
  ] }])), { kind: 'save' });
  // Everything ticked: save.
  assert.deepEqual(finishWorkoutDecision(summarizeWorkoutDraft([{ sets: [
    { load: '10', reps: '8', rpe: '', completed: true },
  ] }])), { kind: 'save' });
});

test('Save names the ticked row that needs fixing, not an unticked row in an earlier exercise (#236)', () => {
  const blocks = [
    { blankLoadIsBodyweight: false, sets: [
      { load: '140', reps: '10', rpe: '', completed: true },
      { load: '140', reps: '9', rpe: '', completed: false },
    ] },
    { blankLoadIsBodyweight: true, sets: [
      { load: '20', reps: '90', rpe: '', completed: true },
      { load: '20', reps: '1:00', rpe: '', completed: true },
    ] },
  ];
  assert.deepEqual(firstTickedProblem(blocks), { blockIndex: 1, setIndex: 1, problem: 'reps are a whole number, like 8' });
});

test('an unticked row that cannot be saved is described by what it is missing (#236)', () => {
  assert.equal(unsavedUntickedReason({ load: '10', reps: '', rpe: '', completed: false }), 'has no reps');
  assert.equal(unsavedUntickedReason({ load: '', reps: '10', rpe: '', completed: false }), 'has no load');
  assert.equal(unsavedUntickedReason({ load: '', reps: '', rpe: '8', completed: false }), 'has no load or reps');
  assert.equal(unsavedUntickedReason({ load: 'abc', reps: '10', rpe: '', completed: false }), 'has a load that isn\'t a number');
  assert.equal(unsavedUntickedReason({ load: '20', reps: '1:00', rpe: '', completed: false }), 'has reps that aren\'t a whole number');
  assert.equal(unsavedUntickedReason({ load: '20', reps: '8', rpe: '12', completed: false }), 'has an RPE outside 1 to 10');
  // A bodyweight row with reps only can be saved, so it isn't named.
  assert.equal(unsavedUntickedReason({ load: '', reps: '10', rpe: '', completed: false }, true), null);
  // Ticked, blank and savable rows aren't named either.
  assert.equal(unsavedUntickedReason({ load: '10', reps: '', rpe: '', completed: true }), null);
  assert.equal(unsavedUntickedReason({ load: '', reps: '', rpe: '', completed: false }), null);
  assert.equal(unsavedUntickedReason({ load: '10', reps: '8', rpe: '', completed: false }), null);
});
