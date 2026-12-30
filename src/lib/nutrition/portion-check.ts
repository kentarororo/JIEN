import { convertServingQuantity, servingScale } from './serving.ts';

/**
 * A soft, non-blocking check on a typed portion (issue 76). Extra-zero typos (1500 g of
 * rice for 150 g, 60 wings for 6) logged silently and wrecked the day's total. The check
 * never blocks Add to day: it states what the portion comes to and, when the amount
 * reads like one extra zero, offers the amount without it in one tap.
 *
 * The opposite slip is checked too (issue 139): a food weighed in grams, typed as a count
 * ("2" for two bowls of rice, "0.5" for half a plate), logs 2 g or 0.5 g and a near-zero
 * calorie row. That offers the same number of usual portions instead (2 × 100 g = 200 g).
 */
export type PortionCheck = {
  /** What the portion comes to, e.g. "1,500 g: 1,950 kcal, 15× the usual 100 g." */
  message: string;
  /** The amount to offer in one tap, when one reads as a normal portion. */
  suggestedQuantity: number | null;
};

/** Portions this many times the food's usual one are worth a second look. */
const PORTION_MULTIPLE = 8;
// A bowl, plate or serving can represent an entire meal. Keep the higher threshold for pieces and weights.
const MEAL_UNITS = new Set(['bowl', 'bowls', 'plate', 'plates', 'serving', 'servings']);
/** Below this, even a large multiple is a small amount of food (a 50 g knob of butter). */
const ENERGY_FLOOR_KCAL = 750;
/** A kilogram or litre of one food is worth a second look whatever its energy. */
const MASS_OR_VOLUME_FLOOR = 1000;

const MASS_OR_VOLUME_UNITS = new Set(['g', 'gram', 'grams', 'ml', 'millilitre', 'millilitres']);

export function checkPortion(input: {
  typedQuantity?: string;
  quantity: number;
  unit: string;
  referenceQuantity: number;
  referenceUnit: string;
  caloriesKcal: number;
}): PortionCheck | null {
  const { quantity, unit, referenceQuantity, referenceUnit, caloriesKcal } = input;
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(caloriesKcal)) return null;
  const unitKey = unit.trim().toLowerCase();
  const mealUnit = MEAL_UNITS.has(unitKey);
  const digits = input.typedQuantity?.trim();
  // A missing decimal is ambiguous even for low-energy foods. Offer only an exact
  // one- or two-place fraction that the editor can display without rounding.
  if (mealUnit && digits && /^0[0-9]{1,2}$/.test(digits) && Number(digits) === quantity) {
    return {
      message: `${digits} means ${amountWithUnit(quantity, unit)}: ${formatAmount(Math.round(caloriesKcal))} kcal.`,
      suggestedQuantity: Number(`0.${digits.slice(1)}`),
    };
  }
  const scale = servingScale(quantity, unit, referenceQuantity, referenceUnit);
  if (scale == null) return null;
  if (scale <= SMALL_PORTION_SHARE) return checkSmallPortion({ quantity, unit, unitKey, referenceQuantity, referenceUnit, caloriesKcal });
  const manyServings = mealUnit && quantity > MOST_PORTIONS_OFFERED && scale > MOST_PORTIONS_OFFERED;
  if (!manyServings && scale < PORTION_MULTIPLE) return null;
  const largeAmount = MASS_OR_VOLUME_UNITS.has(unitKey) && quantity >= MASS_OR_VOLUME_FLOOR;
  if (caloriesKcal < ENERGY_FLOOR_KCAL && !largeAmount) return null;

  const tenth = quantity / 10;
  const suggestedQuantity = Number.isInteger(quantity) && quantity % 10 === 0 && scale / 10 < PORTION_MULTIPLE ? tenth : null;
  const usual = amountWithUnit(referenceQuantity, referenceUnit);
  const multiple = formatAmount(scale);
  return {
    message: `${amountWithUnit(quantity, unit)}: ${formatAmount(Math.round(caloriesKcal))} kcal, ${multiple}× the usual ${usual}.`,
    suggestedQuantity,
  };
}

/** A gram or millilitre amount at most this share of the usual portion is worth a second look. */
const SMALL_PORTION_SHARE = 0.1;
/** Below this many grams or millilitres, an amount reads like a count of portions (2, 0.5, ¾). */
const SMALL_AMOUNT_CEILING = 10;
/** Weights and volumes a small amount is checked in; spoons and cups are portions in their own right. */
const SMALL_CHECK_BASE: Record<string, 'g' | 'ml'> = {
  g: 'g', gram: 'g', grams: 'g', kg: 'g', kilogram: 'g', kilograms: 'g', oz: 'g', ounce: 'g', ounces: 'g', lb: 'g', lbs: 'g',
  ml: 'ml', millilitre: 'ml', millilitres: 'ml', l: 'ml', litre: 'ml', litres: 'ml',
};
/** Offer "that many usual portions" only up to this many; 8 bowls is not a likely meaning. */
const MOST_PORTIONS_OFFERED = 4;

function checkSmallPortion(input: {
  quantity: number;
  unit: string;
  unitKey: string;
  referenceQuantity: number;
  referenceUnit: string;
  caloriesKcal: number;
}): PortionCheck | null {
  const { quantity, unit, unitKey, referenceQuantity, referenceUnit, caloriesKcal } = input;
  const base = SMALL_CHECK_BASE[unitKey];
  if (!base) return null;
  const baseAmount = convertServingQuantity(quantity, unit, base);
  if (baseAmount == null || baseAmount >= SMALL_AMOUNT_CEILING) return null;
  const usualInUnit = convertServingQuantity(referenceQuantity, referenceUnit, unit);
  if (usualInUnit == null || !Number.isFinite(usualInUnit) || usualInUnit <= 0) return null;
  // "2" in grams reads as two portions; 0.1 oz is named but not reinterpreted.
  const typedAsCount = MASS_OR_VOLUME_UNITS.has(unitKey) && quantity <= MOST_PORTIONS_OFFERED;
  const suggestedQuantity = typedAsCount ? Math.round(quantity * usualInUnit * 100) / 100 : null;
  return {
    message: `${amountWithUnit(quantity, unit)}: ${formatAmount(Math.round(caloriesKcal))} kcal. The usual portion is ${amountWithUnit(referenceQuantity, referenceUnit)}.`,
    suggestedQuantity,
  };
}

const COUNT_UNITS = new Set(['serving', 'item', 'piece', 'bowl', 'plate', 'scoop', 'slice', 'cup']);

/** "60 pieces", "1 piece", "1,500 g", "11 medium". */
function amountWithUnit(quantity: number, unit: string): string {
  const label = unit.trim();
  const plural = quantity !== 1 && COUNT_UNITS.has(label.toLocaleLowerCase()) ? `${label}s` : label;
  return `${formatAmount(quantity)} ${plural}`;
}

function formatAmount(value: number): string {
  // Keep a thousandth for tiny amounts, so 0.002 kg never reads as 0 kg.
  const places = Math.abs(value) > 0 && Math.abs(value) < 0.1 ? 1000 : 100;
  return (Math.round(value * places) / places).toLocaleString('en-GB', { maximumFractionDigits: 3 });
}
