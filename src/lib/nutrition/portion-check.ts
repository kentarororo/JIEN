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
/** Below this, even a large multiple is a small amount of food (a 50 g knob of butter). */
const ENERGY_FLOOR_KCAL = 750;
/** A kilogram or litre of one food is worth a second look whatever its energy. */
const MASS_OR_VOLUME_FLOOR = 1000;

const MASS_OR_VOLUME_UNITS = new Set(['g', 'gram', 'grams', 'ml', 'millilitre', 'millilitres']);

export function checkPortion(input: {
  quantity: number;
  unit: string;
  referenceQuantity: number;
  referenceUnit: string;
  caloriesKcal: number;
}): PortionCheck | null {
  const { quantity, unit, referenceQuantity, referenceUnit, caloriesKcal } = input;
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(caloriesKcal)) return null;
  const scale = servingScale(quantity, unit, referenceQuantity, referenceUnit);
  if (scale == null) return null;
  const unitKey = unit.trim().toLocaleLowerCase();
  if (scale <= SMALL_PORTION_SHARE) return checkSmallPortion({ quantity, unit, unitKey, referenceQuantity, referenceUnit, caloriesKcal });
  if (scale < PORTION_MULTIPLE) return null;
  const largeAmount = MASS_OR_VOLUME_UNITS.has(unitKey) && quantity >= MASS_OR_VOLUME_FLOOR;
  if (caloriesKcal < ENERGY_FLOOR_KCAL && !largeAmount) return null;

  const tenth = quantity / 10;
  const suggestedQuantity = Number.isInteger(quantity) && quantity % 10 === 0 && scale / 10 < PORTION_MULTIPLE ? tenth : null;
  const usual = amountWithUnit(referenceQuantity, referenceUnit);
  const multiple = Math.round(scale);
  return {
    message: `${amountWithUnit(quantity, unit)}: ${formatAmount(Math.round(caloriesKcal))} kcal, ${multiple}× the usual ${usual}.`,
    suggestedQuantity,
  };
}

/** A gram or millilitre amount at most this share of the usual portion is worth a second look. */
const SMALL_PORTION_SHARE = 0.1;
/** Typed numbers below this read like a count of portions, not a weight (2, 0.5, ¾). */
const SMALL_AMOUNT_CEILING = 10;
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
  if (!MASS_OR_VOLUME_UNITS.has(unitKey) || quantity >= SMALL_AMOUNT_CEILING) return null;
  const usualInUnit = convertServingQuantity(referenceQuantity, referenceUnit, unit);
  if (usualInUnit == null || !Number.isFinite(usualInUnit) || usualInUnit <= 0) return null;
  const portions = quantity * usualInUnit;
  const suggestedQuantity = quantity <= MOST_PORTIONS_OFFERED ? Math.round(portions * 100) / 100 : null;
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
  return (Math.round(value * 100) / 100).toLocaleString('en-GB');
}
