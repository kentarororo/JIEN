import type { NutritionDayState } from '@/lib/db/types';
import { shiftLocalDateKey } from '../time';

export const UNKNOWN_INTAKE = '—';

export type FoodDayCalorieDisplay = {
  /** The big calorie number: a whole number, or an em dash when nothing is logged. */
  calories: string;
  /** Whether a progress bar against the target means anything for this day. */
  showProgress: boolean;
  /** The line under the bar ("1,020 kcal below target"), or null when there is nothing to compare. */
  targetLine: { text: string; over: boolean } | null;
};

/**
 * How the Food day calorie card frames a day's intake. A Not logged day is unknown,
 * not zero, so it isn't shown as 0 against the target or as "X kcal below target"
 * (#103). Adaptive nutrition already treats these days as unknown.
 */
export function foodDayCalorieDisplay(input: {
  dayState: NutritionDayState;
  caloriesKcal: number;
  targetKcal: number | null;
}): FoodDayCalorieDisplay {
  if (input.dayState === 'not_logged') {
    return { calories: UNKNOWN_INTAKE, showProgress: false, targetLine: null };
  }
  const calories = Math.round(input.caloriesKcal).toLocaleString();
  if (!input.targetKcal) return { calories, showProgress: true, targetLine: null };
  const difference = Math.round(Math.abs(input.targetKcal - input.caloriesKcal)).toLocaleString();
  const over = input.caloriesKcal > input.targetKcal;
  return {
    calories,
    showProgress: true,
    targetLine: { text: `${difference} kcal ${over ? 'above' : 'below'} target`, over },
  };
}

/** A macro amount on the Food day card: grams, or an em dash on a Not logged day. */
export function foodDayMacroText(dayState: NutritionDayState, grams: number): string {
  return dayState === 'not_logged' ? UNKNOWN_INTAKE : `${Math.round(grams)} g`;
}

/**
 * The days a logged food can move to from `fromDate` (#87): up to three later days that are
 * not in the future, then earlier days, six in all, newest first. The day before comes right
 * after any later days, so the common midnight slip is one tap.
 */
export function foodMoveDays(fromDate: string, todayKey: string, total = 6): string[] {
  const later: string[] = [];
  for (let offset = 3; offset >= 1; offset -= 1) {
    const day = shiftLocalDateKey(fromDate, offset);
    if (day <= todayKey) later.push(day);
  }
  const earlier: string[] = [];
  for (let offset = 1; later.length + earlier.length < total; offset += 1) earlier.push(shiftLocalDateKey(fromDate, -offset));
  return [...later, ...earlier];
}

/** A day option's label: Today, Yesterday, or a short weekday and date. */
export function foodMoveDayLabel(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === shiftLocalDateKey(todayKey, -1)) return 'Yesterday';
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(`${dateKey}T12:00:00`));
}
