import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyReview } from './weekly-review.ts';

const target = {proteinG:120,caloriesKcal:2100,desiredWeeklyWeightChangePercent:0};
const rows = [1,2,3].map(i=>({date:'2027-01-0'+i,dayState:'complete' as const,bodyWeightKg:70+i,proteinG:90,caloriesKcal:2000}));
test('three days support a protein review without claiming a weight result',()=>{
  const review = weeklyReview('2027-01-04',[...rows,{...rows[0]!,date:'2027-01-04',dayState:'partial',caloriesKcal:100,proteinG:0}],[],target);
  assert.equal(review.protein,90);
  assert.equal(review.weeks[2]?.calories,2000);
  assert.equal(review.weeks[3]?.calories,null);
  assert.equal(review.weeks[3]?.partial,1);
  assert.equal(review.action.link,'/meals/new');
  assert.equal(review.headline,'Food pattern emerging');
  assert.ok(review.weeks[2]!.weight! < 73);
});
test('no data is unknown and training uses the same local Monday as food',()=>{
  const set = {loadValue:10,loadUnit:'kg' as const,reps:8,performedOn:'2027-01-03',completedAt:'2027-01-04T00:00:00Z',movementPattern:'press',primaryMuscleGroup:'chest',secondaryMuscleGroups:[]};
  const review = weeklyReview('2027-01-04',[],[set,{...set,kind:'warmup'}],null);
  assert.equal(review.work,80);
  assert.equal(review.previousWork,null);
  assert.equal(review.weeks[2]?.work,80);
  assert.equal(review.weeks[3]?.work,null);
  assert.equal(review.protein,null);
  assert.equal(review.action.link,'/food');
});

test('rolling weeks cross Monday and exclude day 15 and warmups', () => {
  const set = (performedOn: string, reps: number) => ({
    performedOn, completedAt: performedOn + 'T12:00:00Z',
    loadValue: 10, loadUnit: 'kg' as const, reps,
    movementPattern: 'press', primaryMuscleGroup: 'chest', secondaryMuscleGroups: [],
  });

  // Each rolling week runs from Tuesday through Monday.
  const review = weeklyReview('2027-01-18', [], [
    set('2027-01-04', 20), // Day 15, outside both windows.
    set('2027-01-05', 4),
    { ...set('2027-01-10', 10), kind: 'warmup' },
    set('2027-01-11', 6),
    set('2027-01-12', 7),
    { ...set('2027-01-17', 10), kind: 'warmup' },
    set('2027-01-18', 8),
  ], null);

  assert.equal(review.previousWork, 100);
  assert.equal(review.work, 150);
  assert.equal(review.headline, 'Training volume up 50%');
});
