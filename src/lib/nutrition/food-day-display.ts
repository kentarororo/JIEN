import type { NutritionDayState } from '@/lib/db/types';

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
