import assert from 'node:assert/strict';
import test from 'node:test';

import type { Exercise } from '../db/types.ts';
import { DEFAULT_EXERCISES } from '../db/migrate.ts';
import { exerciseEquipmentFamily, exerciseEquipmentLabel, filterExerciseCatalog } from './exercise-catalog.ts';

const catalog: Exercise[] = [
  exercise('back-squat', 'Barbell Back Squat', 'quads', ['glutes', 'adductors'], 'barbell'),
  exercise('split-squat', 'Bulgarian Split Squat', 'quads', ['glutes', 'adductors'], 'dumbbell'),
  exercise('smith-press', 'Smith Machine Shoulder Press', 'front_delts', ['triceps', 'side_delts'], 'smith_machine'),
  exercise('pulldown', 'Single-arm Lat Pulldown', 'lats', ['biceps'], 'cable'),
];

test('search accepts multiple plain-language muscle, equipment, and name terms', () => {
  assert.deepEqual(filterExerciseCatalog(catalog, { query: 'quadriceps dumbbell' }).map((item) => item.id), ['split-squat']);
  assert.deepEqual(filterExerciseCatalog(catalog, { query: 'single arm back' }).map((item) => item.id), ['pulldown']);
  assert.deepEqual(filterExerciseCatalog(catalog, { query: 'shoulders smith' }).map((item) => item.id), ['smith-press']);
});

test('quick filters include assisting muscles and group Smith equipment with machines', () => {
  assert.deepEqual(filterExerciseCatalog(catalog, { muscleSection: 'Legs', equipment: 'barbell' }).map((item) => item.id), ['back-squat']);
  assert.deepEqual(filterExerciseCatalog(catalog, { muscleSection: 'Arms', equipment: 'machine' }).map((item) => item.id), ['smith-press']);
  assert.equal(exerciseEquipmentLabel('smith_machine'), 'Smith machine');
});

test('exercises without equipment retain the bodyweight fallback', () => {
  assert.equal(exerciseEquipmentFamily(null), 'bodyweight');
  assert.equal(exerciseEquipmentLabel(undefined), 'Bodyweight');
});

// The built-in library, as the logger, plan builder and exercise list search it.
const library: Exercise[] = DEFAULT_EXERCISES.map((row) => ({
  ...exercise(String(row[0]), String(row[1]), String(row[3]), JSON.parse(String(row[4])) as string[], String(row[5])),
  movementPattern: String(row[2]),
}));

function firstMatch(query: string): string | undefined {
  return filterExerciseCatalog(library, { query })[0]?.name;
}

test('one-letter slips still find the exercise, closest first (issue 79)', () => {
  assert.equal(firstMatch('goblit'), 'Goblet Squat');
  assert.equal(firstMatch('goblit squat'), 'Goblet Squat');
  assert.equal(firstMatch('goblet sqaut'), 'Goblet Squat');
  assert.equal(firstMatch('goblet sqat'), 'Goblet Squat');
  assert.equal(firstMatch('incline dumbell'), 'Incline Dumbbell Bench Press');
  assert.equal(firstMatch('lateral raize'), 'Cable Lateral Raise');
  assert.equal(firstMatch('lat pulldwon'), 'Lat Pulldown');
  assert.equal(firstMatch('lat pulldwn'), 'Lat Pulldown');
  assert.equal(firstMatch('lat puldown'), 'Lat Pulldown');
  assert.equal(firstMatch('reverse pec dek'), 'Reverse Pec Deck');
  assert.equal(firstMatch('hack sqaut'), 'Hack Squat');
  assert.equal(firstMatch('hak squat'), 'Hack Squat');
  assert.equal(firstMatch('back sqaut'), 'Barbell Back Squat');
  assert.equal(firstMatch('ez bar crul'), 'EZ-bar Biceps Curl');
  assert.equal(firstMatch('cable curll'), 'Cable Curl');
  assert.equal(firstMatch('seated cabel row'), 'Seated Cable Row');
  assert.equal(firstMatch('lge press'), 'Leg Press');
});

test('a correct search is unchanged: close matches only show when nothing matches as typed', () => {
  const rows = filterExerciseCatalog(library, { query: 'row' });
  assert.equal(rows.length > 0, true);
  assert.equal(rows.every((item) => item.name.toLocaleLowerCase().includes('row') || item.movementPattern.includes('row')), true);
  assert.deepEqual(filterExerciseCatalog(library, { query: 'goblet' }).map((item) => item.name), ['Goblet Squat', 'Kettlebell Goblet Squat']);
});

test('typo matching does not invent matches for unrelated words', () => {
  assert.deepEqual(filterExerciseCatalog(library, { query: 'qwerty' }), []);
  // "pushdown" is two letters from "pulldown": a different exercise, so no guess (aliases are issue 128).
  assert.deepEqual(filterExerciseCatalog(library, { query: 'pushdown' }), []);
  // Two-letter words are too short to guess from.
  assert.deepEqual(filterExerciseCatalog(library, { query: 'zz' }), []);
});

test('close matches respect the muscle and equipment filters', () => {
  assert.deepEqual(filterExerciseCatalog(library, { query: 'goblit', equipment: 'kettlebell' }).map((item) => item.name), ['Kettlebell Goblet Squat']);
  assert.deepEqual(filterExerciseCatalog(library, { query: 'goblit', muscleSection: 'Arms' }), []);
});

function exercise(id: string, name: string, primaryMuscleGroup: string, secondaryMuscleGroups: string[], equipment: string): Exercise {
  return {
    id,
    name,
    movementPattern: 'test_pattern',
    primaryMuscleGroup,
    secondaryMuscleGroups,
    equipment,
    targetRepMin: 8,
    targetRepMax: 12,
    loadIncrement: 2.5,
    notes: null,
    isArchived: false,
  };
}
