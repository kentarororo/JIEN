export type ServingMacros = {
  caloriesKcal: number;
  proteinG: number;
  carbohydrateG: number;
  fatG: number;
  fibreG: number;
};

type UnitDefinition = { dimension: 'mass' | 'volume' | 'count'; factor: number; label: string };

const UNIT_ALIASES: Record<string, UnitDefinition> = {
  g: { dimension: 'mass', factor: 1, label: 'g' },
  gram: { dimension: 'mass', factor: 1, label: 'g' },
  grams: { dimension: 'mass', factor: 1, label: 'g' },
  kg: { dimension: 'mass', factor: 1000, label: 'kg' },
  kilogram: { dimension: 'mass', factor: 1000, label: 'kg' },
  kilograms: { dimension: 'mass', factor: 1000, label: 'kg' },
  oz: { dimension: 'mass', factor: 28.349523125, label: 'oz' },
  ounce: { dimension: 'mass', factor: 28.349523125, label: 'oz' },
  ounces: { dimension: 'mass', factor: 28.349523125, label: 'oz' },
  lb: { dimension: 'mass', factor: 453.59237, label: 'lb' },
  lbs: { dimension: 'mass', factor: 453.59237, label: 'lb' },
  ml: { dimension: 'volume', factor: 1, label: 'ml' },
  millilitre: { dimension: 'volume', factor: 1, label: 'ml' },
  millilitres: { dimension: 'volume', factor: 1, label: 'ml' },
  l: { dimension: 'volume', factor: 1000, label: 'l' },
  litre: { dimension: 'volume', factor: 1000, label: 'l' },
  litres: { dimension: 'volume', factor: 1000, label: 'l' },
  tsp: { dimension: 'volume', factor: 4.92892159375, label: 'tsp' },
  teaspoon: { dimension: 'volume', factor: 4.92892159375, label: 'tsp' },
  tbsp: { dimension: 'volume', factor: 14.78676478125, label: 'tbsp' },
  tablespoon: { dimension: 'volume', factor: 14.78676478125, label: 'tbsp' },
  cup: { dimension: 'volume', factor: 236.5882365, label: 'cup' },
  cups: { dimension: 'volume', factor: 236.5882365, label: 'cup' },
  serving: { dimension: 'count', factor: 1, label: 'serving' },
  servings: { dimension: 'count', factor: 1, label: 'serving' },
  item: { dimension: 'count', factor: 1, label: 'item' },
  items: { dimension: 'count', factor: 1, label: 'item' },
  piece: { dimension: 'count', factor: 1, label: 'piece' },
  pieces: { dimension: 'count', factor: 1, label: 'piece' },
  bowl: { dimension: 'count', factor: 1, label: 'bowl' },
  bowls: { dimension: 'count', factor: 1, label: 'bowl' },
  plate: { dimension: 'count', factor: 1, label: 'plate' },
  plates: { dimension: 'count', factor: 1, label: 'plate' },
  scoop: { dimension: 'count', factor: 1, label: 'scoop' },
  scoops: { dimension: 'count', factor: 1, label: 'scoop' },
};

function unitDefinition(value: string): UnitDefinition {
  const normalized = value.trim().toLocaleLowerCase();
  return UNIT_ALIASES[normalized] ?? { dimension: 'count', factor: 1, label: value.trim() || 'serving' };
}

export function servingUnitOptions(value: string): string[] {
  const definition = unitDefinition(value);
  if (definition.dimension === 'mass') return ['g', 'oz', 'kg', 'lb'];
  if (definition.dimension === 'volume') return ['ml', 'l', 'cup', 'tbsp', 'tsp'];
  return Array.from(new Set([definition.label, 'piece', 'bowl', 'plate', 'scoop', 'serving']));
}

/** Units a typed (manually entered) food can use, so a weighed food can be entered per 100 g (#73). */
export const TYPED_FOOD_UNITS = ['serving', 'piece', 'bowl', 'plate', 'scoop', 'g', 'ml'] as const;

export function typedFoodUnitOptions(value: string): string[] {
  return Array.from(new Set<string>([...TYPED_FOOD_UNITS, unitDefinition(value).label]));
}

/**
 * Quantity to show when a food moves to a different kind of unit (count ↔ weight ↔ volume).
 * The calories stay as typed. The person's last typed amount is kept as it is; only an
 * untouched default (1 serving, 100 g) moves to the new unit's default, so it never reads
 * as 1 g carrying a whole serving.
 */
export function unitSwitchQuantity(currentQuantity: number, fromUnit: string, toUnit: string, typedByPerson = false): number {
  const defaultFor = (unit: string) => unitDefinition(unit).dimension === 'count' ? 1 : 100;
  if (!Number.isFinite(currentQuantity) || currentQuantity <= 0) return defaultFor(toUnit);
  if (typedByPerson) return currentQuantity;
  if (currentQuantity === defaultFor(fromUnit)) {
    return defaultFor(toUnit);
  }
  return currentQuantity;
}

export const PORTION_MULTIPLIERS = [0.5, 1, 1.5, 2] as const;

const VULGAR_FRACTIONS: Record<string, number> = {
  '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8,
};

/**
 * Read a typed portion (issue 77). Phones set to a comma-decimal locale give "0,75" from
 * the decimal keypad, so a lone comma is a decimal point. "1,500" is left unread because
 * it could mean 1.5 or 1500; the sheet then asks for a plain number instead of guessing.
 * Halves and quarters are read the way people write them (issue 101): "1/2", "1 1/2",
 * "½" and "1½".
 * Returns null for anything that is not a positive number.
 */
export function parsePortionQuantity(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const fraction = parseFractionQuantity(trimmed);
  if (fraction !== undefined) return fraction;
  let clean = trimmed.replace(/\s+/g, '');
  const comma = /^(\d*),(\d+)$/.exec(clean);
  if (comma) {
    const [, whole, decimals] = comma;
    if (decimals!.length === 3 && whole !== '' && Number(whole) !== 0) return null;
    clean = `${whole || '0'}.${decimals}`;
  }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(clean)) return null;
  const quantity = Number(clean);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : null;
}

/** undefined: not written as a fraction. null: a fraction that can't be a portion (1/0). */
function parseFractionQuantity(text: string): number | null | undefined {
  const glyph = /^(\d+)?\s*([½¼¾⅓⅔⅛])$/.exec(text);
  if (glyph) return positive(Number(glyph[1] ?? 0) + VULGAR_FRACTIONS[glyph[2]!]!);
  const slash = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (!slash) return undefined;
  const [, whole, numerator, denominator] = slash;
  if (Number(denominator) === 0) return null;
  return positive(Number(whole ?? 0) + Number(numerator) / Number(denominator));
}

function positive(value: number): number | null {
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Calories and macros scaled from a reference portion, as the form shows them (issue 109):
 * whole kilocalories and grams to one decimal. What is shown is what gets saved, so a
 * weighed 250 g of yogurt reads 147 kcal, not 147.06.
 */
export function roundScaledMacros(macros: ServingMacros): ServingMacros {
  const tenth = (value: number) => Math.round(value * 10) / 10;
  return {
    caloriesKcal: Math.round(macros.caloriesKcal),
    proteinG: tenth(macros.proteinG),
    carbohydrateG: tenth(macros.carbohydrateG),
    fatG: tenth(macros.fatG),
    fibreG: tenth(macros.fibreG),
  };
}

/**
 * What the portion chips multiply (issue 127). For a count unit (serving, bowl, piece)
 * 1× is always one of that unit, so tapping 1× after a mis-tapped 2× goes back to one
 * bowl. For grams or millilitres there is no "one", so the chips scale the saved amount
 * and show the result before you tap.
 */
export function portionReference(savedQuantity: number, unit: string): number {
  return unitDefinition(unit).dimension === 'count' ? 1 : savedQuantity;
}

export function portionChipLabel(multiplier: number, reference: number, unit: string): string {
  const symbol = multiplier === 0.5 ? '½×' : multiplier === 1.5 ? '1½×' : `${multiplier}×`;
  const result = multipliedPortion(reference, multiplier);
  if (result == null) return symbol;
  const label = unitDefinition(unit).label;
  return `${symbol} · ${result} ${label}`;
}

export function multipliedPortion(referenceQuantity: number, multiplier: number): number | null {
  const quantity = referenceQuantity * multiplier;
  return Number.isFinite(quantity) && quantity > 0 ? Math.round(quantity * 100) / 100 : null;
}

export function convertServingQuantity(quantity: number, fromUnit: string, toUnit: string): number | null {
  const from = unitDefinition(fromUnit);
  const to = unitDefinition(toUnit);
  if (!Number.isFinite(quantity) || from.dimension !== to.dimension) return null;
  return (quantity * from.factor) / to.factor;
}

export function servingScale(
  quantity: number,
  unit: string,
  referenceQuantity: number,
  referenceUnit: string,
): number | null {
  if (!Number.isFinite(quantity) || quantity < 0 || referenceQuantity <= 0) return null;
  const current = unitDefinition(unit);
  const reference = unitDefinition(referenceUnit);
  if (current.dimension !== reference.dimension) return null;
  return (quantity * current.factor) / (referenceQuantity * reference.factor);
}

export function scaleServingMacros(macros: ServingMacros, scale: number): ServingMacros {
  return {
    caloriesKcal: macros.caloriesKcal * scale,
    proteinG: macros.proteinG * scale,
    carbohydrateG: macros.carbohydrateG * scale,
    fatG: macros.fatG * scale,
    fibreG: macros.fibreG * scale,
  };
}
