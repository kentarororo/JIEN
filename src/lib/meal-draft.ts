import { parsePhotoReview, type PhotoReview } from './nutrition/photo-review';
import { parsePortionQuantity } from './nutrition/serving';

export type MealDraftType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'other';

export type MealDraftFood = {
  key: string;
  catalogId: string | null;
  name: string;
  brand?: string;
  barcode?: string;
  isShared?: boolean;
  quantity: string;
  unit: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  fibre: string;
  source: 'manual' | 'ai_photo' | 'imported';
  sourceLabel: string | null;
  confidence: number | null;
  photoReview?: PhotoReview;
  referenceQuantity: number;
  referenceUnit: string;
  /** The catalogue serving when the draft started from a last logged portion (#139). */
  usualQuantity?: number;
  usualUnit?: string;
  referenceMacros: {
    caloriesKcal: number;
    proteinG: number;
    carbohydrateG: number;
    fatG: number;
    fibreG: number;
  };
};

export type MealDraftPhotoAnalysis = {
  requestId: string;
  description: string;
  itemKeys: string[];
};

export type MealDraftSnapshot = {
  version: 1;
  ownerUserId: string;
  context: string;
  name: string;
  type: MealDraftType;
  foods: MealDraftFood[];
  appliedPhotoRequestIds: string[];
  photoAnalyses: MealDraftPhotoAnalysis[];
  updatedAt: string;
};

export type MealDraftSummary = {
  completedFoodCount: number;
  needsAttentionCount: number;
  blankFoodCount: number;
  totals: {
    caloriesKcal: number;
    proteinG: number;
    carbohydrateG: number;
    fatG: number;
    fibreG: number;
  };
};

const TYPES = new Set<MealDraftType>(['breakfast', 'lunch', 'dinner', 'snack', 'other']);
const SOURCES = new Set<MealDraftFood['source']>(['manual', 'ai_photo', 'imported']);

export function mealDraftStorageKey(ownerUserId: string, context: string): string {
  return `jien:meal-draft:v1:${encodeURIComponent(ownerUserId)}:${encodeURIComponent(context)}`;
}

export function mealDraftContext(dateKey: string, photoJob?: string, templateMealId?: string): string {
  const job = boundedString(photoJob, 120);
  if (job) return `photo:${job}`;
  const template = boundedString(templateMealId, 120);
  return template ? `repeat:${template}:date:${dateKey}` : `date:${dateKey}`;
}

export function mealDraftHasContent(
  draft: Pick<MealDraftSnapshot, 'name' | 'type' | 'foods' | 'photoAnalyses'>,
  initialType: MealDraftType,
): boolean {
  return draft.name.trim() !== 'Meal'
    || draft.type !== initialType
    || draft.photoAnalyses.length > 0
    || draft.foods.some((food) => Boolean(
      food.name.trim()
      || food.brand?.trim()
      || food.barcode?.trim()
      || food.calories.trim()
      || food.protein.trim()
      || food.carbs.trim()
      || food.fat.trim(),
    ));
}

export function isBlankMealDraftFood(food: MealDraftFood): boolean {
  return !food.name.trim()
    && !food.brand?.trim()
    && !food.barcode?.trim()
    && !food.calories.trim()
    && !food.protein.trim()
    && !food.carbs.trim()
    && !food.fat.trim();
}

/**
 * The row already in this meal for a food someone is about to add again: the same
 * catalogue food, or the same barcode. Adding it twice by accident doubles the
 * meal's calories without any sign on screen, so the screen asks first.
 * Photo estimates are never matched: two photo items can be two real portions.
 */
export function findMealDraftDuplicate(
  foods: MealDraftFood[],
  item: { id: string; barcode?: string | null; source?: string },
): { food: MealDraftFood; index: number } | null {
  if (item.source === 'ai_photo') return null;
  const catalogId = item.id.startsWith('history:') ? null : item.id;
  const barcode = item.barcode?.trim() ?? '';
  const index = foods.findIndex((food) => food.source !== 'ai_photo' && (
    (catalogId !== null && food.catalogId === catalogId)
    || (barcode !== '' && food.barcode?.trim() === barcode)
  ));
  return index < 0 ? null : { food: foods[index]!, index };
}

/**
 * The first started row that can't be saved yet, and what it is missing, in the
 * words the form uses. Add to day names this row instead of a generic rule (#91).
 */
export function firstMealDraftRowNeedingAttention(
  foods: MealDraftFood[],
): { key: string; position: number; message: string } | null {
  for (const [index, food] of foods.entries()) {
    if (isBlankMealDraftFood(food)) continue;
    const missing: string[] = [];
    const invalid: string[] = [];
    if (!food.name.trim()) missing.push('a name');
    // Same reader as the save, so 1/2 or 0,5 never counts as a bad quantity here.
    const quantity = parsePortionQuantity(food.quantity) ?? Number.NaN;
    if (!food.quantity.trim()) missing.push('a quantity');
    else if (!Number.isFinite(quantity) || quantity <= 0) invalid.push('quantity');
    for (const [label, value, required] of [
      ['calories', food.calories, true],
      ['protein', food.protein, true],
      ['carbs', food.carbs, false],
      ['fat', food.fat, false],
      ['fibre', food.fibre, false],
    ] as const) {
      if (!value.trim()) {
        if (required) missing.push(label);
        continue;
      }
      const numeric = Number(value);
      if (!Number.isFinite(numeric) || numeric < 0) invalid.push(label);
    }
    if (!missing.length && !invalid.length) continue;
    const name = food.name.trim();
    const label = name ? `Food ${index + 1} (${name})` : `Food ${index + 1}`;
    const macros = invalid.filter((field) => field !== 'quantity');
    const message = missing.length
      ? `${label} needs ${joinWords(missing)}.`
      : invalid.includes('quantity')
        ? `${label} needs a quantity above 0.`
        : `${label}: ${joinWords(macros)} must be ${macros.length === 1 ? 'a number' : 'numbers'}, 0 or more.`;
    return { key: food.key, position: index + 1, message };
  }
  return null;
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export function summarizeMealDraft(foods: MealDraftFood[]): MealDraftSummary {
  const summary: MealDraftSummary = {
    completedFoodCount: 0,
    needsAttentionCount: 0,
    blankFoodCount: 0,
    totals: { caloriesKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0, fibreG: 0 },
  };
  for (const food of foods) {
    if (isBlankMealDraftFood(food)) {
      summary.blankFoodCount += 1;
      continue;
    }
    const quantity = parsePortionQuantity(food.quantity) ?? Number.NaN;
    const caloriesKcal = Number(food.calories);
    const proteinG = Number(food.protein);
    const carbohydrateG = food.carbs.trim() ? Number(food.carbs) : 0;
    const fatG = food.fat.trim() ? Number(food.fat) : 0;
    const fibreG = food.fibre.trim() ? Number(food.fibre) : 0;
    const valid = food.name.trim().length > 0
      && food.quantity.trim().length > 0
      && food.calories.trim().length > 0
      && food.protein.trim().length > 0
      && Number.isFinite(quantity)
      && quantity > 0
      && [caloriesKcal, proteinG, carbohydrateG, fatG, fibreG]
        .every((value) => Number.isFinite(value) && value >= 0);
    if (!valid) {
      summary.needsAttentionCount += 1;
      continue;
    }
    summary.completedFoodCount += 1;
    summary.totals.caloriesKcal += caloriesKcal;
    summary.totals.proteinG += proteinG;
    summary.totals.carbohydrateG += carbohydrateG;
    summary.totals.fatG += fatG;
    summary.totals.fibreG += fibreG;
  }
  return summary;
}

export function parseMealDraft(
  serialized: string,
  expectedOwnerUserId: string,
  expectedContext: string,
): MealDraftSnapshot | null {
  try {
    const value: unknown = JSON.parse(serialized);
    if (!isRecord(value)
      || value.version !== 1
      || value.ownerUserId !== expectedOwnerUserId
      || value.context !== expectedContext
      || !isBoundedString(value.ownerUserId, 1, 160)
      || !isBoundedString(value.context, 1, 180)
      || !isBoundedString(value.name, 0, 120)
      || typeof value.type !== 'string'
      || !TYPES.has(value.type as MealDraftType)
      || !Array.isArray(value.foods)
      || value.foods.length < 1
      || value.foods.length > 30
      || !Array.isArray(value.appliedPhotoRequestIds)
      || value.appliedPhotoRequestIds.length > 20
      || !Array.isArray(value.photoAnalyses)
      || value.photoAnalyses.length > 10
      || !isBoundedString(value.updatedAt, 1, 40)
      || !Number.isFinite(Date.parse(value.updatedAt))) return null;

    const foods = value.foods.map(parseFood);
    if (foods.some((food) => food == null)) return null;
    const appliedPhotoRequestIds = parseStringList(value.appliedPhotoRequestIds, 120);
    if (!appliedPhotoRequestIds) return null;
    const photoAnalyses = value.photoAnalyses.map(parsePhotoAnalysis);
    if (photoAnalyses.some((analysis) => analysis == null)) return null;

    const foodKeys = new Set((foods as MealDraftFood[]).map((food) => food.key));
    const activePhotoAnalyses = (photoAnalyses as MealDraftPhotoAnalysis[])
      .map((analysis) => ({ ...analysis, itemKeys: analysis.itemKeys.filter((key) => foodKeys.has(key)) }))
      .filter((analysis) => analysis.itemKeys.length > 0);

    return {
      version: 1,
      ownerUserId: value.ownerUserId,
      context: value.context,
      name: value.name,
      type: value.type as MealDraftType,
      foods: foods as MealDraftFood[],
      appliedPhotoRequestIds,
      photoAnalyses: activePhotoAnalyses,
      updatedAt: value.updatedAt,
    };
  } catch {
    return null;
  }
}

function parseFood(value: unknown): MealDraftFood | null {
  if (!isRecord(value)
    || !isBoundedString(value.key, 1, 100)
    || !(value.catalogId === null || isBoundedString(value.catalogId, 1, 200))
    || !isBoundedString(value.name, 0, 180)
    || !(value.brand == null || isBoundedString(value.brand, 0, 160))
    || !(value.barcode == null || isBoundedString(value.barcode, 0, 32))
    || !(value.isShared == null || typeof value.isShared === 'boolean')
    || !isBoundedString(value.quantity, 0, 40)
    || !isBoundedString(value.unit, 1, 40)
    || !isBoundedString(value.calories, 0, 40)
    || !isBoundedString(value.protein, 0, 40)
    || !isBoundedString(value.carbs, 0, 40)
    || !isBoundedString(value.fat, 0, 40)
    || !isBoundedString(value.fibre, 0, 40)
    || typeof value.source !== 'string'
    || !SOURCES.has(value.source as MealDraftFood['source'])
    || !(value.sourceLabel === null || isBoundedString(value.sourceLabel, 0, 120))
    || !(value.confidence === null || isFiniteRange(value.confidence, 0, 1))
    || !isFiniteRange(value.referenceQuantity, 0.000001, 1_000_000)
    || !isBoundedString(value.referenceUnit, 1, 40)
    || !(value.usualQuantity == null || isFiniteRange(value.usualQuantity, 0.000001, 1_000_000))
    || !(value.usualUnit == null || isBoundedString(value.usualUnit, 1, 40))
    || !isRecord(value.referenceMacros)) return null;

  const macros = value.referenceMacros;
  if (!isFiniteRange(macros.caloriesKcal, 0, 1_000_000)
    || !isFiniteRange(macros.proteinG, 0, 1_000_000)
    || !isFiniteRange(macros.carbohydrateG, 0, 1_000_000)
    || !isFiniteRange(macros.fatG, 0, 1_000_000)
    || !isFiniteRange(macros.fibreG, 0, 1_000_000)) return null;

  try {
    const photoReview = parsePhotoReview(value.photoReview);
    return { ...value, ...(photoReview ? { photoReview } : {}) } as MealDraftFood;
  } catch {
    return null;
  }
}

function parsePhotoAnalysis(value: unknown): MealDraftPhotoAnalysis | null {
  if (!isRecord(value)
    || !isBoundedString(value.requestId, 1, 120)
    || !isBoundedString(value.description, 0, 500)
    || !Array.isArray(value.itemKeys)
    || value.itemKeys.length > 30) return null;
  const itemKeys = parseStringList(value.itemKeys, 100);
  return itemKeys ? { requestId: value.requestId, description: value.description, itemKeys } : null;
}

function parseStringList(value: unknown[], maximumLength: number): string[] | null {
  if (!value.every((item) => isBoundedString(item, 1, maximumLength))) return null;
  return [...new Set(value as string[])];
}

function boundedString(value: unknown, maximumLength: number): string | null {
  return typeof value === 'string' && value.length <= maximumLength ? value : null;
}

function isBoundedString(value: unknown, minimumLength: number, maximumLength: number): value is string {
  return typeof value === 'string' && value.length >= minimumLength && value.length <= maximumLength;
}

function isFiniteRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
