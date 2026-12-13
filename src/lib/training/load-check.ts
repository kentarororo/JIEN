import type { LoadUnit, SetKind } from '../db/types';
import { readWorkoutNumber } from '../workout-draft.ts';

/**
 * A soft, non-blocking check on a typed set load (issue 80). Extra-zero typos (160 kg for
 * a 16 kg goblet squat, 75 for a 7.5 kg lateral raise) saved silently and inflated the
 * exercise's kg·reps, baseline and next progression target. The check never blocks a
 * tick or Save: it states how the load compares and, when the load reads like one extra
 * zero, offers it without that zero in one tap. Same pattern as food portions (#76).
 */
export type LoadCheck = {
  /** How the load compares, e.g. "160 kg: 10× your recent 16 kg." */
  message: string;
  /** The load without the extra zero, as text for the Load field, when that reads as normal. */
  suggestedLoad: string | null;
};

/** A load this many times the recent one is worth a second look. Extra zeros are 10×. */
const LOAD_MULTIPLE = 6;
/** Small absolute jumps (4 kg to 24 kg) are never flagged, however large the multiple. */
const MIN_JUMP_KG = 20;
const KG_PER_LB = 0.45359237;

/**
 * Loads past which a set of this equipment is rare even for strong lifters. Used when the
 * exercise has no recent loads to compare with, and as a backstop when it does.
 */
const EQUIPMENT_CEILING_KG: Record<string, number> = {
  dumbbell: 100,
  kettlebell: 100,
  cable: 150,
  barbell: 400,
  smith_machine: 400,
  machine: 600,
  bodyweight: 150,
};

const EQUIPMENT_NAME: Record<string, string> = {
  dumbbell: 'dumbbell',
  kettlebell: 'kettlebell',
  cable: 'cable',
  barbell: 'barbell',
  smith_machine: 'Smith machine',
  machine: 'machine',
  bodyweight: 'added-weight',
};

export type LoadCheckReference = { loadValue: number; kind?: SetKind };

/**
 * Check one typed load.
 *
 * `recentSets` are the exercise's last logged session, already in `unit`. `earlierSets`
 * are the rows above this one in today's workout; they count only when there is no
 * history, so a typo copied into the next row by Add set can't vouch for itself.
 * Warm-up sets never count as a reference: an empty bar before a working weight is normal.
 */
export function checkSetLoad(input: {
  load: string;
  unit: LoadUnit;
  equipment: string | null | undefined;
  recentSets: LoadCheckReference[];
  earlierSets: Array<{ load: string; kind?: SetKind }>;
}): LoadCheck | null {
  const value = readWorkoutNumber(input.load);
  if (!Number.isFinite(value) || value <= 0) return null;

  const reference = referenceLoad(input.recentSets, input.earlierSets);
  const ceiling = ceilingFor(input.equipment, input.unit);
  const minJump = input.unit === 'lb' ? MIN_JUMP_KG / KG_PER_LB : MIN_JUMP_KG;

  const farAboveRecent = reference != null && value >= reference * LOAD_MULTIPLE && value - reference >= minJump;
  const aboveCeiling = ceiling != null && value > ceiling;
  if (!farAboveRecent && !aboveCeiling) return null;

  const tenth = Math.round(value) === value || Math.round(value * 10) === value * 10 ? value / 10 : null;
  const tenthReadsNormal = tenth != null && tenth > 0
    && (ceiling == null || tenth <= ceiling)
    && (reference == null || (tenth < reference * LOAD_MULTIPLE && tenth * LOAD_MULTIPLE > reference));
  const suggestedLoad = tenthReadsNormal ? String(Math.round(tenth! * 100) / 100) : null;

  const typed = `${formatLoad(value)} ${input.unit}`;
  if (farAboveRecent) {
    return { message: `${typed}: ${Math.round(value / reference!)}× your recent ${formatLoad(reference!)} ${input.unit}.`, suggestedLoad };
  }
  const name = EQUIPMENT_NAME[input.equipment ?? ''] ?? 'these';
  return { message: `${typed}: ${name} sets rarely go past ${formatLoad(ceiling!)} ${input.unit}.`, suggestedLoad };
}

function referenceLoad(recentSets: LoadCheckReference[], earlierSets: Array<{ load: string; kind?: SetKind }>): number | null {
  const recent = recentSets
    .filter((set) => set.kind !== 'warmup' && Number.isFinite(set.loadValue) && set.loadValue > 0)
    .map((set) => set.loadValue);
  if (recent.length) return Math.max(...recent);
  const earlier = earlierSets
    .filter((set) => set.kind !== 'warmup')
    .map((set) => readWorkoutNumber(set.load))
    .filter((load) => Number.isFinite(load) && load > 0);
  return earlier.length ? Math.max(...earlier) : null;
}

function ceilingFor(equipment: string | null | undefined, unit: LoadUnit): number | null {
  const kg = EQUIPMENT_CEILING_KG[equipment ?? ''];
  if (kg == null) return null;
  return unit === 'lb' ? roundTo(kg / KG_PER_LB, 5) : kg;
}

function roundTo(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/** "16", "7.5", "102.5", "1,600". */
function formatLoad(value: number): string {
  return (Math.round(value * 100) / 100).toLocaleString('en-GB');
}
