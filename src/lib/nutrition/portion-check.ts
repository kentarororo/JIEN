import { servingScale } from './serving.ts';

/**
 * A soft, non-blocking check on a typed portion (issue 76). Extra-zero typos (1500 g of
 * rice for 150 g, 60 wings for 6) logged silently and wrecked the day's total. The check
 * never blocks Add to day: it states what the portion comes to and, when the amount
 * reads like one extra zero, offers the amount without it in one tap.
 */
export type PortionCheck = {
  /** What the portion comes to, e.g. "1,500 g: 1,950 kcal, 15× the usual 100 g." */
  message: string;
  /** The amount without the extra zero, when that reads as a normal portion. */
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
  if (scale == null || scale < PORTION_MULTIPLE) return null;
  const unitKey = unit.trim().toLocaleLowerCase();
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
