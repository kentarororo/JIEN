import { evaluateAdaptiveNutritionTarget, isPlausibleCompleteDay, type AdaptiveNutritionHistoryDay } from './nutrition/adaptive-targets.ts';
import { aggregateWeeklyVolume, isoWeekKey, type VolumeSet } from './progression/index.ts';
import { shiftLocalDateKey } from './time.ts';
import { buildSmoothedBodyWeightTrend } from './wellness/body-trend.ts';

type Target = { proteinG: number; caloriesKcal: number; desiredWeeklyWeightChangePercent: number };
const average = (values: number[]) => values.length ? Math.round(values.reduce((a,b) => a+b,0) / values.length) : null;
const usable = (row: AdaptiveNutritionHistoryDay) => row.dayState === 'complete' && isPlausibleCompleteDay(row.caloriesKcal);

export function weeklyReview(today: string, history: AdaptiveNutritionHistoryDay[], sets: VolumeSet[], target: Target | null) {
  const monday = shiftLocalDateKey(today, -((new Date(today+'T12:00:00').getDay()+6)%7));
  const volumes = aggregateWeeklyVolume(sets);
  const trend = buildSmoothedBodyWeightTrend(history.flatMap(row => row.bodyWeightKg == null ? [] : [{
    id:row.date, loggedAt:row.date+'T12:00:00', bodyWeightKg:row.bodyWeightKg,
  }]));
  const weeks = Array.from({length:4}, (_,index) => {
    const start = shiftLocalDateKey(monday, -7 * (3-index));
    const key = isoWeekKey(start);
    const logged = history.filter(row => isoWeekKey(row.date) === key);
    const food = logged.filter(usable);
    const weight = trend.points.filter(row => isoWeekKey(row.date) === key).at(-1);
    const volume = volumes.find(row => row.week === key);
    return {
      start, work:volume?.totalKg ?? null,
      days:food.length, partial:logged.filter(row => row.dayState === 'partial').length,
      calories:average(food.map(row => row.caloriesKcal!)),
      protein:average(food.flatMap(row => row.proteinG == null ? [] : [row.proteinG])),
      weight:weight?.trendKg ?? null,
    };
  });
  const since = shiftLocalDateKey(today,-6);
  const workInWindow = (start: string, end: string) => {
    const logs = aggregateWeeklyVolume(sets.filter(set => {
      const date = set.performedOn ?? set.completedAt.slice(0,10);
      return date >= start && date <= end;
    }));
    return logs.length ? Math.round(logs.reduce((sum, week) => sum + week.totalKg, 0)) : null;
  };
  const work = workInWindow(since,today);
  const previousWork = workInWindow(shiftLocalDateKey(today,-13),shiftLocalDateKey(today,-7));
  const recent = history.filter(row => row.date >= since && row.date <= today);
  const meals = recent.filter(usable);
  const calories = average(meals.map(row => row.caloriesKcal!));
  const protein = average(meals.flatMap(row => row.proteinG == null ? [] : [row.proteinG]));
  const weights = recent.filter(row => row.bodyWeightKg != null).length;
  const evaluation = target && target.proteinG > 0 ? evaluateAdaptiveNutritionTarget({
    currentCaloriesKcal:target.caloriesKcal,currentProteinTargetG:target.proteinG,
    desiredWeeklyWeightChangePercent:target.desiredWeeklyWeightChangePercent,history,
  }) : null;
  const change = evaluation?.trend.smoothedWeeklyWeightChangePercent;
  const enough = evaluation?.dataSufficiency.sufficient && change != null && weights >= 3 && meals.length >= 3;
  const headline = enough
    ? evaluation.recommendation.reason === 'within_desired_range' ? 'Weight is tracking your goal'
      : `Weight trend ${change > 0 ? '+' : ''}${change.toFixed(2)}% a week`
    : work != null && previousWork != null && previousWork > 0
      ? work === previousWork ? 'Training volume held steady' : `Training volume ${work > previousWork ? 'up' : 'down'} ${Math.round(Math.abs(work - previousWork) * 100 / previousWork)}%`
      : meals.length >= 3 ? 'Food pattern emerging' : 'Building a baseline';
  const why = enough
    ? `Smoothed change ${change.toFixed(2)}% per week against a goal of ${target!.desiredWeeklyWeightChangePercent}%. The logs alone can’t show what caused the change.`
    : 'Too little consistent history to judge a weight change. Missing days are excluded.';
  const action = meals.length < 3
    ? { title:'Complete one food day', reason:`${meals.length} of the last 7 days have complete, usable totals. Mark a day complete after the final meal.`, link:'/food' }
    : target && protein != null && protein < target.proteinG
    ? { title:'Plan protein at your next meal', reason:`Complete days averaged ${protein} g of your current ${target.proteinG} g daily target. Check the remaining grams before saving.`, link:'/meals/new' }
    : weights < 3
    ? { title:'Add one weigh-in', reason:`${weights} ${weights === 1 ? 'weigh-in' : 'weigh-ins'} in 7 days. Another measurement helps separate the trend from daily fluctuations.`, link:'/wellness/body' }
    : enough && evaluation.action === 'recommend_adjustment'
    ? { title:'Review the calorie target', reason:'The weight trend differs from your goal. Review the estimate before changing your target.', link:'/settings/macros' }
    : { title:'Record a comparable workout', reason:'Use the same exercises so changes in set volume can be compared with earlier sessions.', link:'/train' };
  return { weeks, work, previousWork, calories, headline, why, action, weights, complete:meals.length, protein, trend };
}
