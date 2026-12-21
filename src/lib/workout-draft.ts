import type { LoadUnit, SetKind } from './db/types';
import { countsTowardTraining, targetSetKind } from '../../supabase/functions/_shared/training-set-policy.ts';

const DRAFT_VERSION = 3;

export type RecoverableWorkoutDraft = {
  version: typeof DRAFT_VERSION;
  ownerUserId: string;
  workoutId: string;
  context: string;
  title: string;
  unit: LoadUnit;
  startedAt: string | null;
  updatedAt: string;
  restTimerSeconds: number;
  restEndsAt: number | null;
  blocks: Array<{
    exerciseId: string;
    groupId: string | null;
    sets: Array<{
      id?: string;
      load: string;
      reps: string;
      rpe: string;
      kind: SetKind;
      completed: boolean;
    }>;
  }>;
};

export type WorkoutEntrySet = {
  load: string;
  reps: string;
  rpe: string;
  kind?: SetKind;
  completed?: boolean;
};

export type WorkoutDraftSummary = {
  completedSetCount: number;
  /** Rows with a usable load and reps that haven't been ticked yet. Not an error. */
  untickedSetCount: number;
  /** Rows that are started but can't be saved as they are (missing or invalid numbers). */
  needsAttentionCount: number;
  blankSetCount: number;
  work: number;
};

/**
 * Read a typed load or RPE (issue 107). Phone keypads set to a comma-decimal locale give
 * "102,5", so a lone comma is a decimal point. "1,500" is left unread, as with food
 * portions, because it could mean 1.5 or 1500. Returns NaN for anything that is not a
 * plain non-negative number.
 */
export function readWorkoutNumber(text: string): number {
  let clean = text.trim();
  if (!clean) return Number.NaN;
  const comma = /^(\d*),(\d+)$/.exec(clean);
  if (comma) {
    const [, whole, decimals] = comma;
    if (decimals!.length === 3 && whole !== '' && Number(whole) !== 0) return Number.NaN;
    clean = `${whole || '0'}.${decimals}`;
  }
  if (!/^(\d+\.?\d*|\.\d+)$/.test(clean)) return Number.NaN;
  return Number(clean);
}

function isReadableLoad(text: string): boolean {
  const numeric = readWorkoutNumber(text);
  return Number.isFinite(numeric) && numeric >= 0;
}

export function latestValidWorkoutLoad(sets: WorkoutEntrySet[]): string | null {
  for (let index = sets.length - 1; index >= 0; index -= 1) {
    const load = sets[index]!.load.trim();
    if (load && isReadableLoad(load)) return load;
  }
  return null;
}

export function fillBlankWorkoutLoads<T extends WorkoutEntrySet>(sets: T[]): {
  sets: T[];
  copiedLoad: string | null;
  filledCount: number;
} {
  const copiedLoad = sets.find((set) => {
    const load = set.load.trim();
    return load.length > 0 && isReadableLoad(load);
  })?.load.trim() ?? null;
  if (copiedLoad == null) return { sets, copiedLoad: null, filledCount: 0 };
  let filledCount = 0;
  let previousValidLoad: string | null = null;
  const nextSets = sets.map((set) => {
    const load = set.load.trim();
    if (load.length > 0) {
      if (isReadableLoad(load)) previousValidLoad = load;
      return set;
    }
    filledCount += 1;
    return { ...set, load: previousValidLoad ?? copiedLoad };
  });
  return { copiedLoad, sets: nextSets, filledCount };
}

export function prefillWorkoutSetFromHistory<T extends WorkoutEntrySet>(
  existing: T,
  source: { load: string; reps: string; kind?: SetKind },
): T {
  if (existing.load.trim() || existing.reps.trim() || existing.rpe.trim()) return existing;
  return {
    ...existing,
    load: source.load,
    reps: source.reps,
    rpe: '',
    kind: targetSetKind(source.kind),
    completed: false,
  };
}

/**
 * Bodyweight and custom exercises (planks, holds, push-ups) are often logged with reps
 * only. For those, a blank load means bodyweight and saves as 0, so Save, Mark all as
 * done and the set tick work without typing a fake 0 (issue 177). Loaded exercises
 * still need a load: a forgotten load on a barbell row shouldn't save as zero.
 */
/**
 * Accessible name for a set's Remove button (issue 141). Every exercise has a set 3, so
 * "Remove set 3" alone matched several buttons and screen-reader, voice and test taps
 * removed another exercise's filled set. The name carries the exercise, like the
 * Complete-set checkbox next to it.
 */
export function removeSetLabel(setNumber: number, exerciseName: string | null | undefined, exerciseNumber: number): string {
  const exercise = exerciseName?.trim() || `exercise ${exerciseNumber}`;
  return `Remove set ${setNumber} of ${exercise}`;
}

export function blankLoadMeansBodyweight(equipment: string | null | undefined): boolean {
  return !equipment || equipment === 'bodyweight' || equipment === 'custom';
}

/** The load a row saves with: the typed load, or 0 when blank means bodyweight. */
export function workoutSetLoadText(set: WorkoutEntrySet, blankLoadIsBodyweight = false): string {
  const loadText = set.load.trim();
  return !loadText && blankLoadIsBodyweight ? '0' : loadText;
}

/** The load a row saves with, as a number. NaN when it can't be read. */
export function workoutSetLoadValue(set: WorkoutEntrySet, blankLoadIsBodyweight = false): number {
  return readWorkoutNumber(workoutSetLoadText(set, blankLoadIsBodyweight));
}

/** The RPE a row saves with: null when left blank, NaN when it can't be read. */
export function workoutSetRpeValue(set: WorkoutEntrySet): number | null {
  return set.rpe.trim() ? readWorkoutNumber(set.rpe) : null;
}

/**
 * What a started row still needs before it can be ticked or saved, naming the one field
 * to change (issue 107). Null when the row can be saved as it is.
 */
export function workoutSetProblem(set: WorkoutEntrySet, blankLoadIsBodyweight = false): string | null {
  const loadText = workoutSetLoadText(set, blankLoadIsBodyweight);
  const repsText = set.reps.trim();
  if (!repsText) return loadText ? 'enter the reps' : 'enter both load and reps';
  if (!loadText) return 'enter the load';
  if (!isReadableLoad(loadText)) return 'write the load as a number, like 102.5';
  const reps = Number(repsText);
  if (!Number.isInteger(reps) || reps <= 0) return 'reps are a whole number, like 8';
  const rpe = workoutSetRpeValue(set);
  if (rpe != null && (!Number.isFinite(rpe) || rpe < 1 || rpe > 10)) return 'RPE runs from 1 to 10, like 8 or 9.5. Leave it blank if you didn\'t rate the set';
  return null;
}

/** A started row with a usable load, whole-number reps and an optional RPE from 1 to 10. */
export function isSavableWorkoutSet(set: WorkoutEntrySet, blankLoadIsBodyweight = false): boolean {
  return workoutSetProblem(set, blankLoadIsBodyweight) === null;
}

/**
 * Save choices for rows that are filled in but not ticked (issue 78). People who log
 * after the gym fill every row and never tick; they shouldn't have to go back and tick
 * each set. Rows can be pre-filled from history or a plan, so the person still picks:
 * "all" ticks every savable row, "ticked" drops the unticked rows (their numbers may
 * be untouched suggestions). Invalid and blank rows are left as they are.
 */
export function resolveUntickedSets<B extends { sets: WorkoutEntrySet[]; blankLoadIsBodyweight?: boolean }>(
  blocks: B[],
  choice: 'all' | 'ticked',
): B[] {
  return blocks.map((block): B => ({
    ...block,
    sets: block.sets.flatMap((set) => {
      if (set.completed !== false || !isSavableWorkoutSet(set, block.blankLoadIsBodyweight)) return [set];
      return choice === 'all' ? [{ ...set, completed: true }] : [];
    }),
  }));
}

export function summarizeWorkoutDraft(
  blocks: Array<{ sets: WorkoutEntrySet[]; blankLoadIsBodyweight?: boolean }>,
): WorkoutDraftSummary {
  const summary: WorkoutDraftSummary = { completedSetCount: 0, untickedSetCount: 0, needsAttentionCount: 0, blankSetCount: 0, work: 0 };
  for (const { sets, blankLoadIsBodyweight } of blocks) {
    for (const set of sets) {
      const loadText = set.load.trim();
      const repsText = set.reps.trim();
      const rpeText = set.rpe.trim();
      if (!loadText && !repsText && !rpeText) {
        summary.blankSetCount += 1;
        continue;
      }
      if (!isSavableWorkoutSet(set, blankLoadIsBodyweight)) {
        summary.needsAttentionCount += 1;
        continue;
      }
      const load = workoutSetLoadValue(set, blankLoadIsBodyweight);
      const reps = Number(repsText);
      if (set.completed === false) {
        summary.untickedSetCount += 1;
        continue;
      }
      summary.completedSetCount += 1;
      if (countsTowardTraining(set.kind)) summary.work += load * reps;
    }
  }
  return summary;
}

export function workoutDraftStorageKey(ownerUserId: string, context = 'default'): string {
  return `jien:workout-draft:v${DRAFT_VERSION}:${ownerUserId.toLowerCase()}:${encodeURIComponent(context)}`;
}

export function legacyWorkoutDraftStorageKey(ownerUserId: string, context = 'default'): string {
  return `jien:workout-draft:v1:${ownerUserId.toLowerCase()}:${encodeURIComponent(context)}`;
}

export function parseWorkoutDraft(
  value: string | null,
  ownerUserId: string,
  context: string,
): RecoverableWorkoutDraft | null {
  if (!value) return null;
  try {
    const draft = JSON.parse(value) as Omit<Partial<RecoverableWorkoutDraft>, 'version' | 'blocks'> & {
      version?: number;
      blocks?: unknown;
    };
    if ((draft.version !== 1 && draft.version !== 2 && draft.version !== DRAFT_VERSION)
      || draft.ownerUserId !== ownerUserId
      || draft.context !== context
      || typeof draft.workoutId !== 'string'
      || typeof draft.title !== 'string'
      || (draft.unit !== 'kg' && draft.unit !== 'lb')
      || (draft.startedAt != null && typeof draft.startedAt !== 'string')
      || typeof draft.updatedAt !== 'string'
      || !Array.isArray(draft.blocks)
      || draft.blocks.length > 40) return null;
    const blocks = draft.blocks.map((rawBlock) => {
      const block = rawBlock as Record<string, unknown> | null;
      if (!block || typeof block.exerciseId !== 'string' || !Array.isArray(block.sets) || block.sets.length > 50) {
        throw new Error('invalid draft block');
      }
      return {
        exerciseId: block.exerciseId,
        groupId: typeof block.groupId === 'string' && isUuid(block.groupId) ? block.groupId : null,
        sets: block.sets.map((rawSet) => {
          const set = rawSet as Record<string, unknown> | null;
          if (!set || typeof set.load !== 'string' || typeof set.reps !== 'string' || typeof set.rpe !== 'string') {
            throw new Error('invalid draft set');
          }
          return {
            id: typeof set.id === 'string' ? set.id : undefined,
            load: set.load.slice(0, 20), reps: set.reps.slice(0, 20), rpe: set.rpe.slice(0, 20),
            kind: isSetKind(set.kind) ? set.kind : 'working',
            completed: draft.version === 1 ? false : set.completed === true,
          };
        }),
      };
    });
    return {
      ...draft,
      version: DRAFT_VERSION,
      restTimerSeconds: normalizeRestTimerSeconds(draft.restTimerSeconds),
      restEndsAt: typeof draft.restEndsAt === 'number' && Number.isFinite(draft.restEndsAt)
        ? draft.restEndsAt
        : null,
      blocks,
    } as RecoverableWorkoutDraft;
  } catch {
    return null;
  }
}

function isSetKind(value: unknown): value is SetKind {
  return value === 'working' || value === 'warmup' || value === 'drop' || value === 'failure';
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function normalizeRestTimerSeconds(value: unknown): number {
  return value === 60 || value === 90 || value === 120 || value === 180 ? value : 0;
}

export function workoutDraftContext(input: {
  date?: string;
  templateWorkoutId?: string;
  planWorkoutId?: string;
  editWorkoutId?: string;
  sessionApproach?: string;
}): string {
  if (input.editWorkoutId) return `edit:${input.editWorkoutId}`;
  if (input.planWorkoutId) return `plan:${input.planWorkoutId}`;
  if (input.templateWorkoutId) return `template:${input.templateWorkoutId}${input.sessionApproach ? `:${input.sessionApproach}` : ''}`;
  return `new:${input.date ?? 'today'}`;
}
