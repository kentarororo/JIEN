/**
 * A soft, non-blocking check that typed calories agree with the typed macros (issue 86).
 * Extra-zero typos (1200 kcal for a 120 kcal shake with 24 P / 3 C / 2 F) or a missed
 * zero (23 kcal for a 230 kcal pau) were added to the day and saved as private foods
 * silently, so the typo came back through Quick add. The check never blocks Add to day
 * or Save: it states what the macros add up to and offers a corrected figure in one tap.
 */
export type CalorieCheck = {
  /** What the macros add up to, e.g. "1,200 kcal: the macros add up to about 126 kcal." */
  message: string;
  /** Calories to use instead, as text for the Calories field. */
  suggestedCalories: string;
};

/** Calories this many times off the macros are worth a second look. Extra zeros are 10×. */
const MISMATCH_MULTIPLE = 3;
/** Small gaps (a 60 kcal snack typed as 180) aren't worth a note. */
const MIN_GAP_KCAL = 100;
/** Below this the macros are too small to compare with (black coffee, a glass of wine). */
const MIN_MACRO_KCAL = 40;
/** How close a figure with a zero added or dropped must be to the macros to be offered. */
const CLOSE_MULTIPLE = 1.5;

/**
 * Check one food row. Fields are the raw text from the form. Only runs once protein,
 * carbs and fat are all filled in (0 counts), so a calories-and-protein-only entry, or a
 * row still being typed, is never second-guessed.
 */
export function checkCaloriesAgainstMacros(input: {
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
}): CalorieCheck | null {
  const fields = [input.calories, input.protein, input.carbs, input.fat];
  if (fields.some((field) => !field.trim())) return null;
  const [calories, protein, carbs, fat] = fields.map((field) => Number(field.trim()));
  if (![calories, protein, carbs, fat].every((value) => Number.isFinite(value) && value! >= 0)) return null;
  if (calories! <= 0) return null;

  const fromMacros = protein! * 4 + carbs! * 4 + fat! * 9;
  if (fromMacros < MIN_MACRO_KCAL) return null;
  const ratio = calories! / fromMacros;
  const gap = Math.abs(calories! - fromMacros);
  if (gap < MIN_GAP_KCAL || (ratio < MISMATCH_MULTIPLE && ratio > 1 / MISMATCH_MULTIPLE)) return null;

  // Alcohol has energy but no macros here, so drinks can read well above their macros. A
  // gap that large still deserves the note; the button just offers the zero fix first.
  const zeroFix = ratio > 1 ? calories! / 10 : calories! * 10;
  const zeroFixIsClose = zeroFix <= fromMacros * CLOSE_MULTIPLE && zeroFix * CLOSE_MULTIPLE >= fromMacros;
  const suggested = zeroFixIsClose ? zeroFix : fromMacros;
  return {
    message: `${formatKcal(calories!)} kcal: the macros add up to about ${formatKcal(Math.round(fromMacros))} kcal.`,
    suggestedCalories: String(Math.round(suggested)),
  };
}

function formatKcal(value: number): string {
  return (Math.round(value * 10) / 10).toLocaleString('en-GB');
}
