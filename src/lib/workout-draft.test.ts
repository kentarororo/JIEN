import assert from 'node:assert/strict';
import test from 'node:test';

import {
  legacyWorkoutDraftStorageKey,
  parseWorkoutDraft,
  prefillWorkoutSetFromHistory,
  resolveUntickedSets,
  summarizeWorkoutDraft,
  workoutDraftContext,
  workoutDraftStorageKey,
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
  assert.equal(parsed?.version, 3);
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
    blankSetCount: 0,
    work: 320,
  });
});

test('version three drafts keep superset groups; older drafts and malformed group ids load ungrouped', () => {
  const groupId = '3f2b8c1e-5a7d-4e9f-9b2a-1c3d5e7f9a0b';
  const draft = (version: number, blocks: unknown[]) => JSON.stringify({
    version, ownerUserId: owner, workoutId: 'workout-3', context: 'new:2026-11-05',
    title: 'Upper superset', unit: 'kg', startedAt: null, updatedAt: '2026-11-05T08:00:00.000Z',
    restTimerSeconds: 60, restEndsAt: null, blocks,
  });
  const sets = [{ load: '20', reps: '10', rpe: '', kind: 'working', completed: true }];
  const parsed = parseWorkoutDraft(draft(3, [
    { exerciseId: 'squat', groupId, sets },
    { exerciseId: 'press', groupId, sets },
    { exerciseId: 'curl', groupId: null, sets },
    { exerciseId: 'row', groupId: 'not-a-uuid', sets },
  ]), owner, 'new:2026-11-05');
  assert.deepEqual(parsed?.blocks.map((block) => block.groupId), [groupId, groupId, null, null]);

  const versionTwo = parseWorkoutDraft(draft(2, [{ exerciseId: 'squat', sets }]), owner, 'new:2026-11-05');
  assert.equal(versionTwo?.blocks[0]?.groupId, null);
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

test('Mark all as done ticks every savable row and leaves invalid and blank rows alone (#78)', () => {
  const [block] = resolveUntickedSets([{ sets: [
    { load: '16', reps: '12', rpe: '', completed: false },
    { load: '16', reps: '10', rpe: '', completed: true },
    { load: '16', reps: 'x', rpe: '', completed: false },
    { load: '', reps: '', rpe: '', completed: false },
  ] }], 'all');
  assert.deepEqual(block!.sets.map((set) => set.completed), [true, true, false, false]);
});

test('Save only completed sets drops unticked rows, which may be untouched suggestions (#78)', () => {
  const [block] = resolveUntickedSets([{ sets: [
    { load: '16', reps: '12', rpe: '', completed: true },
    { load: '16', reps: '10', rpe: '', completed: false },
    { load: '', reps: '', rpe: '', completed: false },
  ] }], 'ticked');
  assert.deepEqual(block!.sets.map((set) => [set.reps, set.completed]), [['12', true], ['', false]]);
});
