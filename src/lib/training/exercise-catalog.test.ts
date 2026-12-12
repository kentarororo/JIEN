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
  // "pushdown" is two letters from "pulldown", a different exercise: it finds the pressdowns by name (issue 128), never a pulldown.
  assert.equal(filterExerciseCatalog(library, { query: 'pushdown' }).every((item) => item.name.includes('Pressdown')), true);
  // Two-letter words are too short to guess from.
  assert.deepEqual(filterExerciseCatalog(library, { query: 'zz' }), []);
});

function names(query: string): string[] {
  return filterExerciseCatalog(library, { query }).map((item) => item.name);
}

test('common gym names find the library exercise instead of nothing (issue 128)', () => {
  assert.deepEqual(names('pushdown'), ['Rope Pressdown', 'Single-arm Cable Pressdown']);
  assert.deepEqual(names('tricep pushdown'), ['Rope Pressdown', 'Single-arm Cable Pressdown']);
  assert.deepEqual(names('rope pushdown'), ['Rope Pressdown']);
  assert.equal(firstMatch('rope pushdwn'), 'Rope Pressdown');
  assert.deepEqual(names('rdl').sort(), ['Barbell Romanian Deadlift', 'Dumbbell Romanian Deadlift', 'Single-leg Dumbbell Romanian Deadlift', 'Smith Machine Romanian Deadlift']);
  assert.deepEqual(names('dumbbell rdl'), ['Dumbbell Romanian Deadlift', 'Single-leg Dumbbell Romanian Deadlift']);
  assert.deepEqual(names('ohp'), ['Barbell Overhead Press']);
  assert.deepEqual(names('military press'), ['Barbell Overhead Press']);
  assert.deepEqual(names('skull crusher'), ['EZ-bar Skull Crusher']);
  assert.deepEqual(names('skullcrushers'), ['EZ-bar Skull Crusher']);
  assert.deepEqual(names('lying triceps extension'), ['EZ-bar Skull Crusher']);
  assert.equal(firstMatch('db bench'), 'Dumbbell Bench Press');
  assert.equal(firstMatch('incline db'), 'Incline Dumbbell Bench Press');
  assert.equal(firstMatch('shoulder press db'), 'Dumbbell Shoulder Press');
  assert.equal(firstMatch('bb row'), 'Barbell Bent-over Row');
  assert.deepEqual(names('kb swing'), ['Kettlebell Swing']);
  assert.equal(firstMatch('pushup'), 'Push-up');
  assert.equal(firstMatch('push up'), 'Push-up');
  assert.equal(firstMatch('press up'), 'Push-up');
  assert.deepEqual(names('pullups').slice(0, 2), ['Pull-up', 'Assisted Pull-up']);
  assert.equal(firstMatch('chinup'), 'Chin-up');
  assert.deepEqual(names('hanging leg raise'), ['Hanging Knee Raise']);
  assert.equal(firstMatch('hangin leg raise'), 'Hanging Knee Raise');
  assert.equal(firstMatch('single arm dumbbell row'), 'One-arm Dumbbell Row');
  assert.equal(firstMatch('one arm cable row'), 'Single-arm Cable Row');
  assert.equal(firstMatch('cable crossover'), 'Cable Fly');
  assert.equal(names('hamstring curl').includes('Seated Leg Curl'), true);
  assert.equal(firstMatch('cable flyes'), 'Cable Fly');
});

test('plurals search by the singular, and short forms only count as whole words', () => {
  assert.deepEqual(names('face pulls'), ['Rope Face Pull']);
  assert.equal(names('hammer curls').length, 3);
  assert.deepEqual(names('bicep curls').slice(0, 3).sort(), ['Barbell Biceps Curl', 'Dumbbell Biceps Curl', 'EZ-bar Biceps Curl']);
  // "bb" spells out only as its own word; the "bb" inside "dumbbell" doesn't count.
  assert.equal(names('bb').length > 0, true);
  assert.equal(names('bb').some((item) => item.includes('Dumbbell')), false);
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
