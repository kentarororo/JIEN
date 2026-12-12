import assert from 'node:assert/strict';
import test from 'node:test';

import {
  findMealDraftDuplicate,
  firstMealDraftRowNeedingAttention,
  mealDraftContext,
  mealDraftHasContent,
  mealDraftStorageKey,
  parseMealDraft,
  summarizeMealDraft,
  type MealDraftSnapshot,
} from './meal-draft.ts';

function draft(): MealDraftSnapshot {
  return {
    version: 1,
    ownerUserId: 'user-a',
    context: 'date:2026-08-21',
    name: 'Post training',
    type: 'dinner',
    foods: [{
      key: 'food-1', catalogId: 'catalog-1', name: 'Chicken rice', quantity: '1.5', unit: 'serving',
      calories: '650', protein: '42', carbs: '78', fat: '18', fibre: '4', source: 'ai_photo',
      sourceLabel: 'AI photo estimate', confidence: 0.8, referenceQuantity: 1, referenceUnit: 'serving',
      referenceMacros: { caloriesKcal: 433.3, proteinG: 28, carbohydrateG: 52, fatG: 12, fibreG: 2.7 },
    }],
    appliedPhotoRequestIds: ['request-1'],
    photoAnalyses: [{ requestId: 'request-1', description: 'chicken rice', itemKeys: ['food-1'] }],
    updatedAt: '2026-08-21T10:00:00.000Z',
  };
}

test('meal drafts are isolated by account and logging context', () => {
  const serialized = JSON.stringify(draft());
  assert.ok(parseMealDraft(serialized, 'user-a', 'date:2026-08-21'));
  assert.equal(parseMealDraft(serialized, 'user-b', 'date:2026-08-21'), null);
  assert.equal(parseMealDraft(serialized, 'user-a', 'date:2026-08-22'), null);
  assert.notEqual(mealDraftStorageKey('user-a', 'date:2026-08-21'), mealDraftStorageKey('user-b', 'date:2026-08-21'));
  assert.equal(mealDraftContext('2026-08-21', 'job/id'), 'photo:job/id');
  assert.equal(mealDraftContext('2026-08-21', undefined, 'meal-1'), 'repeat:meal-1:date:2026-08-21');
});

test('meal draft recovery preserves editable rows and AI provenance', () => {
  const restored = parseMealDraft(JSON.stringify(draft()), 'user-a', 'date:2026-08-21');
  assert.equal(restored?.foods[0]?.quantity, '1.5');
  assert.deepEqual(restored?.photoAnalyses[0]?.itemKeys, ['food-1']);
  assert.deepEqual(restored?.appliedPhotoRequestIds, ['request-1']);
});

test('food brand and barcode survive draft recovery without invalidating older drafts', () => {
  const input = draft();
  input.foods[0] = { ...input.foods[0]!, brand: 'SG Test Brand', barcode: '0012345678905' };
  const restored = parseMealDraft(JSON.stringify(input), input.ownerUserId, input.context);
  assert.equal(restored?.foods[0]?.brand, 'SG Test Brand');
  assert.equal(restored?.foods[0]?.barcode, '0012345678905');
  assert.ok(parseMealDraft(JSON.stringify(draft()), input.ownerUserId, input.context));
  assert.equal(parseMealDraft(JSON.stringify({ ...input, foods: [{ ...input.foods[0], brand: 'x'.repeat(161) }] }), input.ownerUserId, input.context), null);
});

test('meal draft parser rejects malformed and oversized data, then removes detached provenance', () => {
  assert.equal(parseMealDraft('{bad json', 'user-a', 'date:2026-08-21'), null);
  assert.equal(parseMealDraft(JSON.stringify({ ...draft(), foods: [] }), 'user-a', 'date:2026-08-21'), null);
  assert.deepEqual(
    parseMealDraft(JSON.stringify({ ...draft(), photoAnalyses: [{ requestId: 'request-1', description: '', itemKeys: ['missing-food'] }] }), 'user-a', 'date:2026-08-21')?.photoAnalyses,
    [],
  );
  assert.equal(parseMealDraft(JSON.stringify({ ...draft(), foods: Array(31).fill(draft().foods[0]) }), 'user-a', 'date:2026-08-21'), null);
});

test('draft persistence contains no raw photo payload and ignores untouched defaults', () => {
  const serialized = JSON.stringify(draft());
  assert.equal(serialized.includes('base64'), false);
  assert.equal(serialized.includes('mediaType'), false);
  assert.equal(mealDraftHasContent({ name: 'Meal', type: 'dinner', foods: [{ ...draft().foods[0]!, name: '', calories: '', protein: '', carbs: '', fat: '', fibre: '' }], photoAnalyses: [] }, 'dinner'), false);
  assert.equal(mealDraftHasContent(draft(), 'dinner'), true);
});

test('live meal summary matches the durable save boundary and ignores untouched rows', () => {
  const base = draft().foods[0]!;
  const summary = summarizeMealDraft([
    base,
    { ...base, key: 'food-2', name: 'Rice', quantity: '2', calories: '260', protein: '5', carbs: '56', fat: '1', fibre: '' },
    { ...base, key: 'partial', name: 'Sauce', calories: '', protein: '0', carbs: '0', fat: '0', fibre: '' },
    { ...base, key: 'negative', name: 'Invalid', quantity: '-1' },
    { ...base, key: 'blank', name: '', calories: '', protein: '', carbs: '', fat: '', fibre: '' },
  ]);
  assert.deepEqual(summary, {
    completedFoodCount: 2,
    needsAttentionCount: 2,
    blankFoodCount: 1,
    totals: {
      caloriesKcal: 910,
      proteinG: 47,
      carbohydrateG: 134,
      fatG: 19,
      fibreG: 4,
    },
  });
});

test('adding a food that is already in the meal finds the existing row by food or barcode', () => {
  const bar = { ...draft().foods[0]!, key: 'bar', catalogId: 'off:123', name: 'Protein bar', barcode: '9310000000001', source: 'imported' as const };
  const rice = { ...draft().foods[0]!, key: 'rice', catalogId: 'starter:rice', name: 'White rice', barcode: '', source: 'manual' as const };
  const foods = [rice, bar];

  // The same barcode looked up twice (#72), whether the second lookup came back with the same id or not.
  assert.deepEqual(findMealDraftDuplicate(foods, { id: 'off:123', barcode: '9310000000001' }), { food: bar, index: 1 });
  assert.deepEqual(findMealDraftDuplicate(foods, { id: 'local:abc', barcode: ' 9310000000001 ' }), { food: bar, index: 1 });
  // The same search result tapped twice.
  assert.deepEqual(findMealDraftDuplicate(foods, { id: 'starter:rice', barcode: null }), { food: rice, index: 0 });
  // A different food, an empty barcode, or a history row with no catalogue id is new.
  assert.equal(findMealDraftDuplicate(foods, { id: 'starter:egg', barcode: '' }), null);
  assert.equal(findMealDraftDuplicate(foods, { id: 'history:white-rice', barcode: null }), null);
  // Photo estimates are never treated as repeats.
  assert.equal(findMealDraftDuplicate(foods, { id: 'starter:rice', source: 'ai_photo' }), null);
  assert.equal(findMealDraftDuplicate([{ ...rice, source: 'ai_photo' }], { id: 'starter:rice' }), null);
});

test('Add to day names the first started row it cannot save and what that row is missing (#91)', () => {
  const oats = { ...draft().foods[0]!, key: 'oats', name: 'Rolled oats, dry', quantity: '80', unit: 'g', calories: '304', protein: '10.6', carbs: '54', fat: '5.3', fibre: '8' };
  const eggWhites = { ...oats, key: 'egg', name: 'egg whites', quantity: '1', unit: 'serving', calories: '', protein: '', carbs: '', fat: '', fibre: '' };
  const untouched = { ...eggWhites, key: 'blank', name: '' };

  assert.equal(firstMealDraftRowNeedingAttention([oats]), null);
  assert.equal(firstMealDraftRowNeedingAttention([oats, untouched]), null);
  assert.deepEqual(firstMealDraftRowNeedingAttention([oats, eggWhites]), {
    key: 'egg', position: 2, message: 'Food 2 (egg whites) needs calories and protein.',
  });
  assert.equal(firstMealDraftRowNeedingAttention([oats, { ...eggWhites, name: '', calories: '104' }])?.message,
    'Food 2 needs a name and protein.');
  // A fraction or comma decimal the save accepts is never flagged (#101).
  assert.equal(firstMealDraftRowNeedingAttention([{ ...oats, quantity: '1/2' }]), null);
  assert.equal(firstMealDraftRowNeedingAttention([{ ...oats, quantity: '0,5' }]), null);
  assert.equal(firstMealDraftRowNeedingAttention([{ ...oats, quantity: '0' }])?.message,
    'Food 1 (Rolled oats, dry) needs a quantity above 0.');
  assert.equal(firstMealDraftRowNeedingAttention([{ ...oats, fat: '-1' }])?.message,
    'Food 1 (Rolled oats, dry): fat must be a number, 0 or more.');
  // Whatever this names, the summary agrees the meal can't be saved yet.
  assert.equal(summarizeMealDraft([oats, eggWhites]).needsAttentionCount, 1);
  assert.equal(summarizeMealDraft([oats, untouched]).needsAttentionCount, 0);
});
