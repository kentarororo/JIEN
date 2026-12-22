import type { NutritionDayState } from '@/lib/db/types';
import { shiftLocalDateKey } from '../time';

export const UNKNOWN_INTAKE = '—';

export type FoodDayCalorieDisplay = {
  /** The big calorie number: a whole number, or an em dash when nothing is logged. */
  calories: string;
  /** Whether a progress bar against the target means anything for this day. */
  showProgress: boolean;
  /** The quiet value beside the number ("1,020 kcal left"), or null when there is nothing to compare. */
  targetLine: { text: string; over: boolean } | null;
};

/**
 * How the Food day calorie hero frames a day's intake. A Not logged day is unknown,
 * not zero, so it isn't shown as 0 against the target or as "X kcal left"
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
  const over = Math.round(input.caloriesKcal) > Math.round(input.targetKcal);
  return {
    calories,
    showProgress: true,
    targetLine: { text: `${difference} kcal ${over ? 'over' : 'left'}`, over },
  };
}

/** A macro amount on the Food day hero: grams, or an em dash on a Not logged day. */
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
export type FoodDayMacroDisplay = {
  /** Logged grams as a whole number, or an em dash on a Not logged day. */
  logged: string;
  /** "160 g", or null when no target is set. */
  target: string | null;
  /** "68 g left" or "12 g over"; null without a target or on a Not logged day. */
  remaining: { text: string; over: boolean } | null;
  /** 0 to 1 toward the target, or null when a bar means nothing. */
  progress: number | null;
  /** What a screen reader announces for the whole line. */
  accessibilityLabel: string;
};

/**
 * One macro line under the calorie hero (#205). A macro is never shown without its
 * target when one exists (Ken's direction 4), and a Not logged day keeps the dash
 * rule from #103: no bar and no "left".
 */
export function foodDayMacroDisplay(input: {
  label: string;
  dayState: NutritionDayState;
  grams: number;
  targetG: number | null | undefined;
}): FoodDayMacroDisplay {
  const notLogged = input.dayState === 'not_logged';
  const target = input.targetG && input.targetG > 0 ? Math.round(input.targetG) : null;
  const logged = notLogged ? UNKNOWN_INTAKE : String(Math.round(input.grams));
  const targetText = target == null ? null : `${target} g`;
  let remaining: FoodDayMacroDisplay['remaining'] = null;
  if (!notLogged && target != null) {
    const difference = target - Math.round(input.grams);
    remaining = difference >= 0 ? { text: `${difference} g left`, over: false } : { text: `${Math.abs(difference)} g over`, over: true };
  }
  const progress = notLogged || target == null ? null : Math.max(0, Math.min(1, input.grams / target));
  const accessibilityLabel = [
    input.label,
    notLogged ? 'not logged' : target == null ? `${logged} g` : `${logged} of ${targetText}`,
    notLogged ? (targetText ? `target ${targetText}` : null) : remaining?.text ?? 'no target set',
  ].filter(Boolean).join(', ');
  return { logged, target: targetText, remaining, progress, accessibilityLabel };
}
