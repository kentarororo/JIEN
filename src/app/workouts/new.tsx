import * as Crypto from 'expo-crypto';
import { countsTowardTraining, countsTowardProgression, targetSetKind } from '../../../supabase/functions/_shared/training-set-policy';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from '@/lib/db/database-context';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText, Button, Card, Field, Pill, Screen, SectionHeading, StatePanel } from '@/components/ui';
import { JointProgressionChoicePanel, type JointProgressionChoice } from '@/components/joint-progression-choice';
import {
  createCustomExercise,
  completePlannedWorkout,
  getRecentExerciseSessionSets,
  getWorkoutDraft,
  getWorkoutDraftOwnerId,
  getWorkoutDetail,
  getUserProfile,
  listExercises,
  listPlannedWorkoutsForDate,
  saveWorkout,
  saveWorkoutDraft,
  updateWorkout,
  type Exercise,
  type LoadUnit,
  type SetKind,
  type WorkoutDetail,
} from '@/lib/db';
import {
  buildCompletedExerciseVolumeFeedback,
  buildSetProgressionPlan,
  calculateRecentExerciseBaseline,
  MUSCLE_GROUP_OPTIONS,
  MUSCLE_GROUP_SECTIONS,
  muscleGroupFamilyKey,
  muscleGroupFamilyLabel,
  muscleGroupLabel,
  type CompletedExerciseVolumeFeedback,
  type ProgressionSet,
  type SetProgressionCue,
  type SetProgressionPlan,
} from '@/lib/progression';
import { exerciseEquipmentLabel, filterExerciseCatalog } from '@/lib/training/exercise-catalog';
import { hasStoredJointConsideration } from '@/lib/planning/workout-plan';
import { liveSetTarget, type LiveSetTarget } from '@/lib/progression/live-set-target';
import { checkSetLoad, type LoadCheck } from '@/lib/training/load-check';
import { isSessionApproach } from '@/lib/planning/session-approach';
import { radii, spacing, typography, useJienTheme } from '@/theme';
import { formatShortDate, localTimestampForDate, toLocalDateKey } from '@/lib/time';
import {
  blankLoadMeansBodyweight,
  fillBlankWorkoutLoads,
  latestValidWorkoutLoad,
  prefillWorkoutSetFromHistory,
  isSavableWorkoutSet,
  parseWorkoutDraft,
  removeSetLabel,
  finishWorkoutDecision,
  firstTickedProblem,
  resolveUntickedSets,
  legacyWorkoutDraftStorageKey,
  summarizeWorkoutDraft,
  readWorkoutNumber,
  workoutSetLoadText,
  workoutSetLoadValue,
  unsavedUntickedReason,
  workoutSetProblem,
  workoutSetRpeValue,
  workoutDraftContext,
  workoutDraftStorageKey,
} from '@/lib/workout-draft';

type DraftSet = {
  key: string;
  id?: string;
  load: string;
  reps: string;
  rpe: string;
  kind: SetKind;
  completed: boolean;
  prefilled?: boolean;
};
type DraftExercise = {
  key: string;
  exerciseId: string;
  sets: DraftSet[];
  progression: SetProgressionPlan | null;
  sourceSets: ProgressionSet[] | null;
  baselineSessions: ProgressionSet[][] | null;
  historyStatus: 'idle' | 'loading' | 'ready' | 'error';
  historyRequestId: string | null;
};

const COMMON_EXERCISE_COUNT = 12;
const newSet = (
  load = '',
  reps = '',
  rpe = '',
  id?: string,
  kind: SetKind = 'working',
  completed = false,
  prefilled = false,
): DraftSet => ({ key: Crypto.randomUUID(), id, load, reps, rpe, kind, completed, prefilled });
const newBlock = (exerciseId: string): DraftExercise => ({
  key: Crypto.randomUUID(),
  exerciseId,
  sets: [newSet(), newSet(), newSet()],
  progression: null,
  sourceSets: null,
  baselineSessions: null,
  historyStatus: 'idle',
  historyRequestId: null,
});
type UntickedPrompt = {
  blocks: DraftExercise[];
  unit: LoadUnit;
  untickedCount: number;
  offerMarkAll: boolean;
  /** Unticked rows that can't be saved, named so leaving them out is never silent. */
  unsaved: string[];
};

function untickedPromptTitle({ untickedCount, unsaved }: UntickedPrompt): string {
  if (untickedCount > 0) return untickedCount === 1 ? '1 set is filled in but not ticked' : `${untickedCount} sets are filled in but not ticked`;
  return unsaved.length === 1 ? '1 set is half filled and not ticked' : `${unsaved.length} sets are half filled and not ticked`;
}

const isRowEmpty = (set: DraftSet) => !set.load.trim() && !set.reps.trim() && !set.rpe.trim();

export default function NewWorkoutScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { templateWorkoutId, planWorkoutId, editWorkoutId, date, sessionApproach } = useLocalSearchParams<{ templateWorkoutId?: string; planWorkoutId?: string; editWorkoutId?: string; date?: string; sessionApproach?: string }>();
  const workoutIdRef = useRef(editWorkoutId ?? planWorkoutId ?? Crypto.randomUUID());
  const submitLockRef = useRef(false);
  const draftPersistenceActiveRef = useRef(true);
  const { width } = useWindowDimensions();
  const compact = width < 520;
  const { colors } = useJienTheme();
  const [catalog, setCatalog] = useState<Exercise[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // A set row that can't be ticked yet, shown under that exercise's Complete sets button.
  const [blockError, setBlockError] = useState<{ blockKey: string; message: string } | null>(null);
  // Filled-in rows nobody ticked: Save asks once instead of blocking (issue 78).
  const [pendingReview, setUntickedPrompt] = useState<UntickedPrompt | null>(null);
  // Save's own message sits beside the Save button, so a tap never looks like it did
  // nothing while the reason is thousands of pixels up the form (issue 236). It belongs
  // to the form as it was, so it clears as soon as a set changes.
  const [saveError, setSaveError] = useState<{ message: string; blocks: DraftExercise[] } | null>(null);
  // A plan due today, offered when Log workout was tapped instead of Start (issue 125).
  const [todayPlan, setTodayPlan] = useState<{ id: string; title: string; exerciseCount: number } | null>(null);
  const freeLogToday = !planWorkoutId && !editWorkoutId && !templateWorkoutId && (!date || date === toLocalDateKey());
  useEffect(() => {
    if (!freeLogToday) return;
    let active = true;
    void listPlannedWorkoutsForDate(db, toLocalDateKey()).then((plans) => {
      if (active && plans[0]) setTodayPlan({ id: plans[0].id, title: plans[0].title, exerciseCount: plans[0].exerciseCount });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [db, freeLogToday]);
  const [title, setTitle] = useState('Training session');
  const [unit, setUnit] = useState<LoadUnit>('kg');
  const [hasJointConsideration, setHasJointConsideration] = useState(false);
  const [jointProgressionChoice, setJointProgressionChoice] = useState<JointProgressionChoice>('hold');
  const [blocks, setBlocks] = useState<DraftExercise[]>([]);
  const [exerciseQueries, setExerciseQueries] = useState<Record<string, string>>({});
  const [exerciseBrowsers, setExerciseBrowsers] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [editStartedAt, setEditStartedAt] = useState<string | null>(() => new Date().toISOString());
  const [draftOwnerUserId, setDraftOwnerUserId] = useState<string | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftRecovered, setDraftRecovered] = useState(false);
  const [restTimerSeconds, setRestTimerSeconds] = useState(90);
  const [swap, setSwap] = useState<{key:string; id:string} | null>(null);
  const [draftError, setDraftError] = useState(false);
  const moveBlock = (index: number, step: number) => setBlocks(current => {
    const next = [...current];
    const destination = index + step;
    if (!next[index] || !next[destination]) return current;
    next.splice(destination, 0, ...next.splice(index, 1));
    return next;
  });
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const openedAt = useRef(Date.now());
  const [rowDetails, setRowDetails] = useState<Record<string, boolean>>({});
  const [timerNow, setTimerNow] = useState(() => Date.now());
  const [showRpeGuide, setShowRpeGuide] = useState(false);
  const [showWorkoutOptions, setShowWorkoutOptions] = useState(false);
  const [planIncreaseHold, setPlanIncreaseHold] = useState(false);
  const [editedCountIds, setEditedCountIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState<Record<string, boolean>>({});
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customNotes, setCustomNotes] = useState('');
  const [customMuscle, setCustomMuscle] = useState<string>(MUSCLE_GROUP_OPTIONS[0].value);
  const [customSecondaryMuscles, setCustomSecondaryMuscles] = useState<string[]>([]);
  const [customSaving, setCustomSaving] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoadError(null);
    try {
      const [exercises, profile, template] = await Promise.all([
        listExercises(db),
        getUserProfile(db),
        templateWorkoutId || planWorkoutId || editWorkoutId
          ? getWorkoutDetail(db, editWorkoutId ?? planWorkoutId ?? templateWorkoutId!)
          : Promise.resolve(null),
      ]);
      setCatalog(exercises);
      setHasJointConsideration(hasStoredJointConsideration(profile?.injuryFlags));
      setJointProgressionChoice(template?.plan?.jointProgressionChoice ?? 'hold');
      if (template?.sets[0]) setUnit(template.sets[0].loadUnit);
      else if (template?.plan?.exercises[0]?.sets[0]) setUnit(template.plan.exercises[0].sets[0].loadUnit);
      else if (profile) setUnit(profile.preferredLoadUnit);
      if (template) {
        if (planWorkoutId && (template.status !== 'planned' || !template.plan)) throw new Error('This plan is no longer available to start. Return to Training and open its current record.');
        const approach = planWorkoutId ? template.plan?.sessionApproach
          : isSessionApproach(sessionApproach) ? sessionApproach : undefined;
        setPlanIncreaseHold(approach === 'repeat' || approach === 'ease_off');
        setEditedCountIds(planWorkoutId ? template.plan?.exercises.filter((item) => item.setCountEdited).map((item) => item.exerciseId) ?? [] : []);
        setTitle(template.title);
        setEditStartedAt(editWorkoutId
          ? template.completedAt
          : planWorkoutId ? new Date().toISOString() : templateWorkoutId ? new Date().toISOString() : null);
        setBlocks(template.status === 'planned'
          ? blocksFromPlan(template)
          : editWorkoutId ? blocksFromEdit(template) : blocksFromTemplate(template, approach));
      } else {
        if (planWorkoutId || editWorkoutId || templateWorkoutId) throw new Error('Workout not found. Return to Training and choose another workout.');
        // A blank workout starts with the exercise search, not a guessed exercise (issue 125).
        setBlocks((current) => current.length ? current : [newBlock('')]);
      }
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load exercises.');
    }
  }, [db, editWorkoutId, planWorkoutId, templateWorkoutId, sessionApproach]);

  useEffect(() => { void loadCatalog(); }, [loadCatalog]);

  const draftContext = useMemo(() => workoutDraftContext({ date, templateWorkoutId, planWorkoutId, editWorkoutId,
    sessionApproach: isSessionApproach(sessionApproach) ? sessionApproach : undefined,
  }), [date, editWorkoutId, planWorkoutId, templateWorkoutId, sessionApproach]);
  const blankLoadIsBodyweight = useCallback((exerciseId: string | undefined) => {
    const exercise = catalog?.find((item) => item.id === exerciseId);
    return exercise ? blankLoadMeansBodyweight(exercise.equipment) : false;
  }, [catalog]);
  const withBodyweightLoads = useCallback((items: DraftExercise[]) => items.map((block) => ({
    ...block,
    blankLoadIsBodyweight: blankLoadIsBodyweight(block.exerciseId),
  })), [blankLoadIsBodyweight]);
  // Only offer to omit rows the user has just reviewed. History updates
  // replace the block object but leave its immutable set list intact.
  const untickedPrompt = pendingReview && pendingReview.unit === unit
    && pendingReview.blocks.length === blocks.length
    && pendingReview.blocks.every((previous, index) => {
      const current = blocks[index];
      return current && previous.key === current.key && previous.exerciseId === current.exerciseId && previous.sets === current.sets;
    }) ? pendingReview : null;
  // Keep row numbers stable for validation and leave the live draft intact on save failure.
  const finishBlocks = useMemo(() => blocks.map((block) => ({
    ...block,
    sets: block.sets.map((set) => set.prefilled && !set.completed
      ? { ...set, load: '', reps: '', rpe: '' }
      : set),
  })), [blocks]);
  const draftSummary = useMemo(() => summarizeWorkoutDraft(withBodyweightLoads(finishBlocks)), [finishBlocks, withBodyweightLoads]);
  const readySummary = useMemo(() => summarizeWorkoutDraft(
    resolveUntickedSets(withBodyweightLoads(finishBlocks), 'all'),
  ), [finishBlocks, withBodyweightLoads]);
  const draftMuscleCredits = useMemo(() => summarizeDraftMuscleCredits(blocks, catalog ?? []), [blocks, catalog]);

  useEffect(() => {
    let active = true;
    void getWorkoutDraftOwnerId(db).then((owner) => {
      if (active) setDraftOwnerUserId(owner);
    }).catch(() => {
      if (active) setDraftOwnerUserId('local-device');
    });
    return () => { active = false; };
  }, [db]);

  useEffect(() => {
    if (!catalog || !draftOwnerUserId || draftReady) return;
    let active = true;
    void (async () => {
      let recovered = await getWorkoutDraft(db, draftOwnerUserId, draftContext);
      if (!recovered && process.env.EXPO_OS === 'web') {
        recovered = parseWorkoutDraft(
          globalThis.localStorage?.getItem(workoutDraftStorageKey(draftOwnerUserId, draftContext))
            ?? globalThis.localStorage?.getItem(legacyWorkoutDraftStorageKey(draftOwnerUserId, draftContext))
            ?? null,
          draftOwnerUserId,
          draftContext,
        );
        if (recovered) await saveWorkoutDraft(db, recovered);
      }
      if (!active) return;
      if (recovered) {
        workoutIdRef.current = recovered.workoutId;
        setTitle(recovered.title);
        setUnit(recovered.unit);
        setEditStartedAt(recovered.startedAt ?? new Date().toISOString());
        setRestTimerSeconds(recovered.restTimerSeconds);
        setRestEndsAt(recovered.restEndsAt && recovered.restEndsAt > Date.now() ? recovered.restEndsAt : null);
        setBlocks(recovered.blocks.map((block) => ({
          key: Crypto.randomUUID(),
          exerciseId: block.exerciseId,
          sets: block.sets.map((set) => ({
            ...set, key: Crypto.randomUUID(),
          })),
          progression: null,
          sourceSets: null,
          baselineSessions: null,
          historyStatus: 'idle',
          historyRequestId: null,
        })));
        setDraftRecovered(true);
      }
      setDraftReady(true);
    })().catch(() => {
      if (active) setDraftReady(true);
    });
    return () => { active = false; };
  }, [catalog, db, draftContext, draftOwnerUserId, draftReady]);

  useEffect(() => {
    if (!draftReady || !draftOwnerUserId || blocks.length === 0) return;
    const draft = {
      version: 2 as const,
      ownerUserId: draftOwnerUserId,
      workoutId: workoutIdRef.current,
      context: draftContext,
      title,
      unit,
      startedAt: editStartedAt,
      updatedAt: new Date().toISOString(),
      restTimerSeconds,
      restEndsAt,
      blocks: blocks.map((block) => ({
        exerciseId: block.exerciseId,
        sets: block.sets.map(({ id, load, reps, rpe, kind, completed, prefilled }) => ({ id, load, reps, rpe, kind, completed, prefilled })),
      })),
    };
    if (!draftPersistenceActiveRef.current) return;
    void saveWorkoutDraft(db, draft).then(() => setDraftError(false), () => setDraftError(true));
  }, [blocks, db, draftContext, draftOwnerUserId, draftReady, editStartedAt, restEndsAt, restTimerSeconds, title, unit]);

  useEffect(() => {
    setTimerNow(Date.now());
    const timer = setInterval(() => {
      const now = Date.now();
      setTimerNow(now);
      if (restEndsAt != null && now >= restEndsAt) setRestEndsAt(null);
    }, 1_000);
    return () => clearInterval(timer);
  }, [restEndsAt]);

  const jointProgressionHold = hasJointConsideration && jointProgressionChoice === 'hold';

  const updateProgression = useCallback(async (blockKey: string, exerciseId: string) => {
    const exercise = catalog?.find((item) => item.id === exerciseId);
    if (!exercise) return;
    const requestId = Crypto.randomUUID();
    setBlocks((current) => {
      let updated = false;
      const next = current.map((block) => {
        if (block.key !== blockKey || block.exerciseId !== exerciseId) return block;
        updated = true;
        return { ...block, historyStatus: 'loading' as const, historyRequestId: requestId };
      });
      return updated ? next : current;
    });
    try {
      const recentSessions = await getRecentExerciseSessionSets(db, exerciseId, {
        excludeWorkoutId: editWorkoutId,
        beforeCompletedAt: editWorkoutId ? editStartedAt ?? undefined : undefined,
      });
      const rawHistory = recentSessions[0] ?? [];
      const history = rawHistory.map((set) => ({
        ...set,
        loadValue: convertLoadValue(set.loadValue, set.loadUnit, unit),
        loadUnit: unit,
      }));
      const progression = buildSetProgressionPlan({
        sets: history,
        repMin: exercise.targetRepMin,
        repMax: exercise.targetRepMax,
        loadIncrement: unit === 'lb' ? Math.max(5, exercise.loadIncrement) : exercise.loadIncrement,
        jointFlag: jointProgressionHold,
      });
      setBlocks((current) => {
        let updated = false;
        const next = current.map((block) => {
          if (block.key !== blockKey || block.exerciseId !== exerciseId || block.historyRequestId !== requestId) return block;
          updated = true;
          return {
            ...block,
            progression,
            sourceSets: history,
            baselineSessions: recentSessions,
            historyStatus: 'ready' as const,
            historyRequestId: null,
          };
        });
        return updated ? next : current;
      });
    } catch {
      setBlocks((current) => {
        let updated = false;
        const next = current.map((block) => {
          if (block.key !== blockKey || block.exerciseId !== exerciseId || block.historyRequestId !== requestId) return block;
          updated = true;
          return { ...block, progression: null, sourceSets: null, baselineSessions: null, historyStatus: 'error' as const, historyRequestId: null };
        });
        return updated ? next : current;
      });
    }
  }, [catalog, db, editStartedAt, editWorkoutId, jointProgressionHold, unit]);

  const chooseJointProgression = (choice: JointProgressionChoice) => {
    setJointProgressionChoice(choice);
    setBlocks((current) => current.map((block) => ({
      ...block,
      progression: null,
      historyStatus: 'idle',
      historyRequestId: null,
    })));
  };

  useEffect(() => {
    blocks.forEach((block) => {
      if (block.exerciseId && block.historyStatus === 'idle') void updateProgression(block.key, block.exerciseId);
    });
  }, [blocks, updateProgression]);

  const completedFeedbackByKey = useMemo(() => {
    const feedback = new Map<string, CompletedExerciseVolumeFeedback>();
    for (const block of blocks) {
      const startedSets = block.sets.filter((set) => !isRowEmpty(set));
      if (!startedSets.length || startedSets.some((set) => !set.completed) || block.baselineSessions == null) continue;
      const exercise = catalog?.find((item) => item.id === block.exerciseId);
      if (!exercise) continue;
      feedback.set(block.key, buildCompletedExerciseVolumeFeedback({
        currentSets: draftSetsForProgression(block.sets, unit),
        baselineSessions: block.baselineSessions,
        repMin: exercise.targetRepMin,
        repMax: exercise.targetRepMax,
        loadIncrement: unit === 'lb' ? Math.max(5, exercise.loadIncrement) : exercise.loadIncrement,
        jointFlag: jointProgressionHold,
      }));
    }
    return feedback;
  }, [blocks, catalog, jointProgressionHold, unit]);

  const completedBlockCount = blocks.filter((block) => {
    const startedSets = block.sets.filter((set) => !isRowEmpty(set));
    return startedSets.length > 0 && startedSets.every((set) => set.completed);
  }).length;

  function completeSets(blockKey: string) {
    const block = blocks.find((item) => item.key === blockKey);
    const exercise = catalog?.find((item) => item.id === block?.exerciseId);
    if (!block || !exercise) {
      setFormError('Choose an exercise before completing its sets.');
      return;
    }
    const startedRows = block.sets
      .map((set, index) => ({ set, index }))
      .filter(({ set }) => !isRowEmpty(set));
    if (startedRows.length === 0) {
      setFormError(`${exercise.name}: enter at least one set before completing it.`);
      return;
    }
    // Complete every row that can be saved and name the first one that can't, instead of
    // leaving the whole exercise unticked over one row (issue 107).
    const bodyweight = blankLoadMeansBodyweight(exercise.equipment);
    const invalid = startedRows.find(({ set }) => validateDraftSet(set, '', bodyweight) !== null);
    const validKeys = new Set(startedRows
      .filter(({ set }) => validateDraftSet(set, '', bodyweight) === null)
      .map(({ set }) => set.key));
    setFormError(null);
    setBlockError(invalid ? {
      blockKey,
      message: validateDraftSet(invalid.set, `${exercise.name}, set ${invalid.index + 1}`, bodyweight)!,
    } : null);
    if (validKeys.size === 0) return;
    setBlocks((current) => current.map((item) => item.key === blockKey ? {
      ...item,
      sets: item.sets.map((set) => validKeys.has(set.key) ? { ...set, completed: true } : set),
    } : item));
    if (restTimerSeconds > 0) setRestEndsAt(Date.now() + restTimerSeconds * 1_000);
  }

  // Preserve the target marker when a tap copies history into the draft. Undo must
  // skip that row again unless the user edited the set.
  function suggestedRow(block: DraftExercise, row: DraftSet) {
    if (editWorkoutId || row.kind !== 'working' || !isRowEmpty(row) || row.completed) return row;
    const index = block.sets.slice(0, block.sets.indexOf(row)).filter(s => countsTowardProgression(s.kind)).length;
    const source = block.sourceSets?.filter(s => countsTowardProgression(s.kind))[index];
    return source ? prefillWorkoutSetFromHistory({ ...row, prefilled: true }, {
      load: String(convertLoadValue(source.loadValue, source.loadUnit, unit)),
      reps: String(source.reps),
    }) : row;
  }

  function toggleSetCompleted(blockKey: string, setKey: string) {
    const block = blocks.find((item) => item.key === blockKey);
    const original = block?.sets.find((item) => item.key === setKey);
    const set = block && original ? suggestedRow(block, original) : null;
    const exercise = catalog?.find((item) => item.id === block?.exerciseId);
    if (!block || !set || !exercise) return;
    if (!set.completed) {
      const rowNumber = block.sets.findIndex((item) => item.key === setKey) + 1;
      const error = validateDraftSet(set, `${exercise.name}, set ${rowNumber}`, blankLoadMeansBodyweight(exercise.equipment));
      if (error) {
        setFormError(null);
        setBlockError({ blockKey, message: error });
        return;
      }
    }
    setFormError(null);
    setBlockError(null);
    setBlocks((current) => current.map((item) => item.key === blockKey ? {
      ...item,
      sets: item.sets.map((row) => row.key === setKey ? { ...set, completed: !row.completed } : row),
    } : item));
    if (set.completed) {
      setRestEndsAt(null);
    } else if (restTimerSeconds > 0) {
      setRestEndsAt(Date.now() + restTimerSeconds * 1_000);
    }
  }

  function setSetKind(blockKey: string, setKey: string, kind: SetKind) {
    setBlocks((current) => current.map((block) => block.key === blockKey ? {
      ...block,
      sets: block.sets.map((set) => set.key === setKey && set.kind !== kind
        ? { ...set, kind, prefilled: false }
        : set),
    } : block));
  }

  function removeSet(blockKey: string, setKey: string) {
    setBlocks((current) => current.map((block) => block.key === blockKey
      ? { ...block, sets: block.sets.filter((set) => set.key !== setKey) }
      : block));
  }

  function removeExercise(blockKey: string) {
    setBlocks((current) => current.filter((block) => block.key !== blockKey));
  }

  function changeUnit(nextUnit: LoadUnit) {
    if (nextUnit === unit) return;
    setBlocks((current) => current.map((block) => ({
      ...block,
      progression: null,
      historyStatus: 'idle',
      historyRequestId: null,
    })));
    setUnit(nextUnit);
  }

  const setExercise = (blockKey: string, exerciseId: string, confirmed = false) => {
    const currentBlock = blocks.find(b => b.key === blockKey);
    if (!confirmed && currentBlock?.exerciseId && currentBlock.exerciseId !== exerciseId &&
        currentBlock.sets.some(set => !isRowEmpty(set))) {
      setSwap({key: blockKey, id: exerciseId});
      return;
    }
    setSwap(null);
    setBlocks((current) => current.map((block) => block.key === blockKey ? {
      ...block,
      exerciseId,
      progression: null,
      sourceSets: null,
      baselineSessions: null,
      historyStatus: 'idle',
      historyRequestId: null,
    } : block));
    setPickerOpen((current) => ({ ...current, [blockKey]: false }));
    setExerciseQueries((current) => ({ ...current, [blockKey]: '' }));
    setExerciseBrowsers((current) => ({ ...current, [blockKey]: false }));
  };

  const fillFromLatestSets = (blockKey: string) => {
    setBlocks((current) => current.map((block) => {
      if (block.key !== blockKey || !block.sourceSets?.length) return block;
      const count = Math.max(block.sets.length, block.sourceSets.length);
      return {
        ...block,
        sets: Array.from({ length: count }, (_, index) => {
          const existing = block.sets[index] ?? newSet();
          const source = block.sourceSets?.[index];
          if (!source || !isRowEmpty(existing)) return existing;
          return prefillWorkoutSetFromHistory({ ...existing, prefilled: true }, {
            load: String(convertLoadValue(source.loadValue, source.loadUnit, unit)),
            reps: String(source.reps),
            kind: source.kind,
          });
        }),
      };
    }));
  };

  const updateSet = (blockKey: string, setKey: string, field: 'load' | 'reps' | 'rpe', value: string) => {
    setFormError(null);
    setBlockError((current) => current?.blockKey === blockKey ? null : current);
    setBlocks((current) => current.map((block) => block.key === blockKey ? {
      ...block,
      // Correcting a ticked set keeps it ticked; Save still checks the numbers (issue 140).
      sets: block.sets.map((set) => set.key === setKey ? { ...(field === 'rpe' ? set : suggestedRow(block, set)), [field]: value, prefilled: false } : set),
    } : block));
  };

  const addSet = (blockKey: string, kind: 'working' | 'drop' = 'working') => {
    setFormError(null);
    setBlocks((current) => current.map((block) => block.key === blockKey ? {
      ...block,
      sets: [...block.sets, kind === 'drop' ? { ...newSet(), kind } : newSet(latestValidWorkoutLoad(block.sets) ?? '')],
    } : block));
  };

  const fillBlankLoads = (blockKey: string) => {
    setFormError(null);
    setBlocks((current) => current.map((block) => {
      if (block.key !== blockKey) return block;
      const filled = fillBlankWorkoutLoads(block.sets);
      return filled.filledCount ? { ...block, sets: filled.sets } : block;
    }));
  };

  const useLiveTarget = (blockKey: string, rowIndex: number) => {
    if (editWorkoutId) return;
    setBlocks((current) => current.map((block) => {
      if (block.key !== blockKey || block.historyStatus !== 'ready') return block;
      const target = liveSetTarget({ rows: block.sets, rowIndex, unit, history: block.sourceSets ?? [], plan: block.progression,
        allowIncrease: !editWorkoutId && !planIncreaseHold && !editedCountIds.includes(block.exerciseId), jointHold: jointProgressionHold });
      if (!target) return block;
      return { ...block, sets: block.sets.map((set, index) => index === rowIndex ? {
        ...set, load: String(target.loadValue), reps: String(target.targetReps), rpe: '', completed: false, prefilled: false,
      } : set) };
    }));
  };

  const addExercise = () => {
    const unused = catalog?.find((exercise) => !blocks.some((block) => block.exerciseId === exercise.id));
    if (!unused) return;
    setBlocks((current) => [...current, newBlock('')]);
  };

  const addCustomExercise = async () => {
    const name = customName.trim();
    if (!name) {
      setFormError('Give your custom exercise a name.');
      return;
    }
    setCustomSaving(true);
    setFormError(null);
    try {
      const exercise = await createCustomExercise(db, {
        name,
        movementPattern: `custom_${customMuscle}`,
        primaryMuscleGroup: customMuscle,
        secondaryMuscleGroups: customSecondaryMuscles,
        equipment: 'custom',
        targetRepMin: 8,
        targetRepMax: 12,
        loadIncrement: unit === 'kg' ? 2.5 : 5,
        notes: customNotes.trim() || undefined,
      });
      setCatalog((current) => [exercise, ...(current ?? [])]);
      setBlocks((current) => {
        const last = current.at(-1);
        if (last && last.sets.every(isRowEmpty)) {
          return current.map((block) => block.key === last.key ? {
            ...block,
            exerciseId: exercise.id,
            progression: null,
            sourceSets: null,
            baselineSessions: null,
            historyStatus: 'idle',
            historyRequestId: null,
          } : block);
        }
        return [...current, newBlock(exercise.id)];
      });
      setCustomName('');
      setCustomNotes('');
      setCustomSecondaryMuscles([]);
      setCustomOpen(false);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Could not add that exercise.');
    } finally {
      setCustomSaving(false);
    }
  };

  const describeUnsavedUntickedRows = (items: DraftExercise[]): string[] => items.flatMap((block, blockIndex) => {
    const exercise = catalog?.find((item) => item.id === block.exerciseId);
    const bodyweight = exercise ? blankLoadMeansBodyweight(exercise.equipment) : false;
    const name = exercise?.name ?? `Exercise ${blockIndex + 1}`;
    return block.sets.flatMap((set, setIndex) => {
      const reason = unsavedUntickedReason(set, bodyweight);
      return reason ? [`${name}, set ${setIndex + 1} ${reason} and won't be saved.`] : [];
    });
  });

  const submit = async (untickedChoice?: 'all' | 'ticked') => {
    if (!catalog || submitLockRef.current) return;
    if (!untickedChoice) {
      const pending = draftSummary;
      const decision = finishWorkoutDecision(pending);
      // Pre-331 plan drafts have no target marker. Keep their original review step.
      const legacyTargets = (planWorkoutId || templateWorkoutId) && blocks.some((block) =>
        block.sets.some((set) => set.prefilled == null && !set.completed && !isRowEmpty(set)));
      if (decision.kind === 'prompt' && !pending.needsAttentionCount && !legacyTargets) {
        untickedChoice = 'all';
      } else if (decision.kind === 'prompt') {
        setFormError(null);
        setSaveError(null);
        setUntickedPrompt({
          blocks,
          unit,
          untickedCount: pending.untickedSetCount,
          offerMarkAll: decision.offerMarkAll,
          unsaved: describeUnsavedUntickedRows(finishBlocks),
        });
        return;
      }
    }
    setUntickedPrompt(null);
    const sourceBlocks = untickedChoice
      ? resolveUntickedSets(withBodyweightLoads(finishBlocks), untickedChoice).map(({ blankLoadIsBodyweight: _, ...block }) => block)
      : finishBlocks;
    submitLockRef.current = true;
    let saved = false;
    setSaving(true);
    setFormError(null);
    setSaveError(null);
    try {
      // A ticked row that can't be saved is named first, wherever it is, so an unticked
      // row in an earlier exercise isn't blamed for it (issue 236).
      const tickedProblem = firstTickedProblem(withBodyweightLoads(sourceBlocks));
      if (tickedProblem) {
        const exercise = catalog.find((item) => item.id === sourceBlocks[tickedProblem.blockIndex]?.exerciseId);
        throw new Error(`${exercise?.name ?? `Exercise ${tickedProblem.blockIndex + 1}`}, set ${tickedProblem.setIndex + 1}: ${tickedProblem.problem}, or clear the row.`);
      }
      const exercises = sourceBlocks.flatMap((block) => {
        const startedRows = block.sets.filter((set) => !isRowEmpty(set));
        if (startedRows.length === 0) return [];
        const exercise = catalog.find((item) => item.id === block.exerciseId);
        if (!exercise) throw new Error('Choose an exercise for every completed set.');
        const bodyweight = blankLoadMeansBodyweight(exercise.equipment);
        const invalidIndex = block.sets.findIndex((set) => !isRowEmpty(set) && !isSavableWorkoutSet(set, bodyweight));
        if (invalidIndex >= 0) {
          throw new Error(`${exercise.name}, set ${invalidIndex + 1}: ${workoutSetProblem(block.sets[invalidIndex]!, bodyweight)}, or clear the row.`);
        }
        const unfinishedIndex = block.sets.findIndex((set) => !isRowEmpty(set) && !set.completed);
        if (unfinishedIndex >= 0) {
          throw new Error(`${exercise.name}, set ${unfinishedIndex + 1}: mark the set complete or clear the row.`);
        }
        const completedRows = startedRows.filter((set) => set.completed);
        const sets = completedRows.map((set, index) => {
          const loadText = workoutSetLoadText(set, bodyweight);
          if (!loadText || !set.reps.trim()) {
            throw new Error(`${exercise.name}, set ${index + 1}: enter both load and reps.`);
          }
          return {
            id: set.id,
            loadValue: workoutSetLoadValue(set, bodyweight),
            reps: Number(set.reps),
            rpe: workoutSetRpeValue(set),
            loadUnit: unit,
            kind: set.kind,
          };
        });
        return [{ exercise, sets }];
      });
      if (exercises.length === 0) throw new Error('Enter a set or mark a suggested set complete before saving.');
      if (exercises.some((entry) => entry.sets.some((set) =>
        !Number.isFinite(set.loadValue)
        || set.loadValue < 0
        || !Number.isInteger(set.reps)
        || set.reps <= 0
        || (set.rpe != null && (!Number.isFinite(set.rpe) || set.rpe < 1 || set.rpe > 10))
      ))) {
        throw new Error('Use a non-negative load, whole-number reps, and optional RPE from 1–10.');
      }
      const startedAt = (editWorkoutId || planWorkoutId || templateWorkoutId) && editStartedAt
        ? editStartedAt
        : date ? localTimestampForDate(date) : new Date().toISOString();
      const recoveryDraftKey = draftOwnerUserId
        ? workoutDraftStorageKey(draftOwnerUserId, draftContext)
        : undefined;
      draftPersistenceActiveRef.current = false;
      const id = editWorkoutId
        ? await updateWorkout(db, editWorkoutId, { id: workoutIdRef.current, recoveryDraftKey, title, startedAt, exercises })
        : planWorkoutId
        ? await completePlannedWorkout(db, planWorkoutId, { id: workoutIdRef.current, recoveryDraftKey, title, startedAt, exercises })
        : await saveWorkout(db, { id: workoutIdRef.current, recoveryDraftKey, title, startedAt, exercises });
      saved = true;
      if (process.env.EXPO_OS === 'web' && draftOwnerUserId) {
        globalThis.localStorage?.removeItem(workoutDraftStorageKey(draftOwnerUserId, draftContext));
        globalThis.localStorage?.removeItem(legacyWorkoutDraftStorageKey(draftOwnerUserId, draftContext));
      }
      router.replace({ pathname: '/workouts/[id]', params: { id } });
    } catch (cause) {
      draftPersistenceActiveRef.current = true;
      const message = cause instanceof Error ? cause.message : 'Please check the sets and try again.';
      setSaveError({ message, blocks });
      if (process.env.EXPO_OS !== 'web') Alert.alert('Workout not saved', message);
    } finally {
      if (!saved) submitLockRef.current = false;
      setSaving(false);
    }
  };

  if (!catalog && !loadError) return <Screen><StatePanel title="Preparing your exercise list" body="Loading the on-device catalog." loading /></Screen>;
  if (loadError) return <Screen><StatePanel title="Exercise list unavailable" body={loadError} actionLabel="Try again" onAction={() => void loadCatalog()} /></Screen>;

  const commonExercises = catalog?.slice(0, COMMON_EXERCISE_COUNT) ?? [];

  return (
    <Screen
      contentContainerStyle={styles.screenContent}
      header={<View style={[styles.activeBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <AppText style={styles.timerDigits}>{editWorkoutId ? 'Edit workout' : formatRestTime(Math.max(0, Math.floor((timerNow - (editStartedAt ? Date.parse(editStartedAt) : openedAt.current)) / 1_000)))}</AppText>
        {restEndsAt != null ? <AppText accessibilityLiveRegion="polite">Rest {formatRestTime(Math.max(0, Math.ceil((restEndsAt - timerNow) / 1_000)))}</AppText> : null}
        <Button label={editWorkoutId ? 'Save' : 'Finish'} accessibilityLabel={editWorkoutId ? 'Save workout changes' : 'Finish workout'} onPress={() => void submit()} busy={saving} />
      </View>}
      footer={draftError || untickedPrompt || saveError?.blocks === blocks ? (
        <View style={styles.footerStack}>
          {draftError ? <AppText accessibilityRole="alert">Draft could not be saved. Keep this screen open and check device storage.</AppText> : null}
          {untickedPrompt != null ? (
            <Card style={[styles.untickedPrompt, { backgroundColor: colors.surfaceRaised, borderColor: colors.border }]}>
              <AppText accessibilityRole="header" style={styles.suggestionTitle}>
                {untickedPromptTitle(untickedPrompt)}
              </AppText>
              {untickedPrompt.unsaved.slice(0, 3).map((line) => <AppText key={line} style={{ color: colors.textMuted }}>{line}</AppText>)}
              {untickedPrompt.unsaved.length > 3 ? <AppText style={{ color: colors.textMuted }}>{`${untickedPrompt.unsaved.length - 3} more unticked sets won't be saved.`}</AppText> : null}
              {untickedPrompt.offerMarkAll ? <AppText style={{ color: colors.textMuted }}>Save them all, or only the sets you ticked?</AppText> : null}
              {untickedPrompt.offerMarkAll ? <Button label="Mark all as done" onPress={() => void submit('all')} busy={saving} /> : null}
              <Button
                label="Save only completed sets"
                onPress={() => void submit('ticked')}
                variant={untickedPrompt.offerMarkAll ? 'secondary' : 'primary'}
                busy={!untickedPrompt.offerMarkAll && saving}
                disabled={untickedPrompt.offerMarkAll && saving}
              />
              <Button label="Keep editing" onPress={() => setUntickedPrompt(null)} variant="quiet" disabled={saving} />
            </Card>
          ) : null}
          {saveError && saveError.blocks === blocks && untickedPrompt == null ? (
            <View accessibilityRole="alert" style={[styles.errorBanner, { backgroundColor: colors.dangerSoft }]}>
              <AppText style={{ color: colors.danger }}>{saveError.message}</AppText>
            </View>
          ) : null}
        </View>
      ) : undefined}
    >
      {date ? <Card style={{ backgroundColor: colors.surfaceMuted }}><AppText>Logging for <AppText style={{ fontWeight: '700' }}>{formatShortDate(`${date}T12:00:00`)}</AppText></AppText></Card> : null}
      {todayPlan && !blocks.some((block) => block.sets.some((set) => !isRowEmpty(set))) ? (
        <Card style={{ backgroundColor: colors.accentSoft, borderColor: colors.accent }}>
          <AppText style={styles.suggestionTitle}>Today's plan: {todayPlan.title}</AppText>
          <AppText style={{ color: colors.textMuted }}>{todayPlan.exerciseCount} exercise{todayPlan.exerciseCount === 1 ? '' : 's'} with their targets. Nothing is logged until you enter sets.</AppText>
          <Button label={`Load ${todayPlan.title} into this workout`} onPress={() => router.replace({ pathname: '/workouts/new', params: { planWorkoutId: todayPlan.id } })} />
        </Card>
      ) : null}
      {draftRecovered ? <Card style={{ backgroundColor: colors.successSoft, borderColor: colors.success }}><AppText style={{ color: colors.success, fontWeight: '700' }}>Unfinished workout restored</AppText><AppText style={{ color: colors.textMuted }}>Set entries, completion state, set types, and the rest timer were restored from this device.</AppText></Card> : null}
      {<Button label={showWorkoutOptions ? 'Hide workout options' : 'Workout options'} expanded={showWorkoutOptions} onPress={() => setShowWorkoutOptions((value) => !value)} variant="quiet" />}
      {showWorkoutOptions ? <View style={[styles.sessionFields, !compact && styles.sessionFieldsWide]}>
        <Field label="Session name" value={title} onChangeText={setTitle} returnKeyType="done" containerStyle={styles.flex} />
        <View style={styles.unitGroup}>
          <AppText style={styles.label}>Load unit</AppText>
          <View style={styles.pills}><Pill label="kg" active={unit === 'kg'} onPress={() => changeUnit('kg')} /><Pill label="lb" active={unit === 'lb'} onPress={() => changeUnit('lb')} /></View>
        </View>
      </View> : null}

      {templateWorkoutId || planWorkoutId || editWorkoutId ? (
        <View style={[styles.templateBanner, { backgroundColor: colors.successSoft }]}>
          <AppText style={styles.suggestionTitle}>{editWorkoutId ? 'Editing completed workout' : planWorkoutId ? 'Planned workout loaded' : 'Previous workout loaded'}</AppText>
          <AppText style={{ color: colors.textMuted }}>{editWorkoutId ? 'Changes update this calendar entry and its progression totals.' : 'Edit a set or mark it complete to log it. Untouched targets are skipped.'}</AppText>
        </View>
      ) : null}

      {hasJointConsideration ? <JointProgressionChoicePanel value={jointProgressionChoice} onChange={chooseJointProgression} /> : null}

      {showWorkoutOptions && draftMuscleCredits.length ? (
        <Card style={{ backgroundColor: colors.surfaceMuted }}>
          <View><AppText style={styles.suggestionTitle}>This session’s muscle coverage</AppText><AppText style={{ color: colors.textMuted }}>Completed set rows count 1.0 for the primary target and 0.5 for each assisting target.</AppText></View>
          <View style={styles.sessionMuscleGrid}>
            {draftMuscleCredits.map((item) => <Pill key={item.muscleGroup} label={`${item.label} · ${formatSetCredits(item.setCredits)}`} />)}
          </View>
        </Card>
      ) : null}

      {showWorkoutOptions ? <Button
        label={showRpeGuide ? 'Hide RPE guide' : 'RPE guide'}
        onPress={() => setShowRpeGuide((visible) => !visible)}
        expanded={showRpeGuide}
        variant="quiet"
      /> : null}
      {showWorkoutOptions && showRpeGuide ? (
        <Card style={styles.rpeGuide}>
          <AppText style={styles.suggestionTitle}>Rate reps in reserve</AppText>
          <AppText style={{ color: colors.textMuted }}>Optional. Estimate clean reps still possible with the same form, not pain or breathlessness.</AppText>
          <View style={styles.rpeScale}>
            <AppText style={styles.rpeItem}><AppText style={styles.rpeNumber}>6</AppText> · 4+ reps left</AppText>
            <AppText style={styles.rpeItem}><AppText style={styles.rpeNumber}>7</AppText> · 3 left</AppText>
            <AppText style={styles.rpeItem}><AppText style={styles.rpeNumber}>8</AppText> · 2 left</AppText>
            <AppText style={styles.rpeItem}><AppText style={styles.rpeNumber}>9</AppText> · 1 left</AppText>
            <AppText style={styles.rpeItem}><AppText style={styles.rpeNumber}>10</AppText> · 0 clean reps left</AppText>
          </View>
        </Card>
      ) : null}

      {showWorkoutOptions ? <Card style={styles.timerCard}>
        <View style={styles.timerHeader}>
          <View style={styles.flex}>
            <AppText style={styles.suggestionTitle}>Rest timer</AppText>
            <AppText style={{ color: colors.textMuted }}>Starts when a set is marked complete. It does not affect saved training data.</AppText>
          </View>
          {restEndsAt != null ? (
            <View accessibilityLiveRegion="polite" style={[styles.timerValue, { backgroundColor: colors.accentSoft }]}>
              <AppText style={styles.timerDigits}>{formatRestTime(Math.max(0, Math.ceil((restEndsAt - timerNow) / 1_000)))}</AppText>
              <Button label="Stop" onPress={() => setRestEndsAt(null)} variant="quiet" />
            </View>
          ) : null}
        </View>
        <View style={styles.pills}>
          {[0, 60, 90, 120, 180].map((seconds) => (
            <Pill
              key={seconds}
              label={formatRestOption(seconds)}
              active={restTimerSeconds === seconds}
              onPress={() => {
                setRestTimerSeconds(seconds);
                if (seconds === 0) setRestEndsAt(null);
              }}
            />
          ))}
        </View>
      </Card> : null}

      {formError ? <View accessibilityRole="alert" style={[styles.errorBanner, { backgroundColor: colors.dangerSoft }]}><AppText style={{ color: colors.danger }}>{formError}</AppText></View> : null}

      {blocks.map((block, blockIndex) => {
        const selected = catalog?.find((exercise) => exercise.id === block.exerciseId);
        const bodyweightLoad = selected ? blankLoadMeansBodyweight(selected.equipment) : false;
        const query = exerciseQueries[block.key]?.trim().toLocaleLowerCase() ?? '';
        const browserOpen = exerciseBrowsers[block.key] ?? false;
        const matchingResults = query || browserOpen
          ? filterExerciseCatalog(catalog ?? [], { query })
          : [];
        const results = matchingResults.slice(0, 40);
        const loadFill = fillBlankWorkoutLoads(block.sets);
        const latestLoad = latestValidWorkoutLoad(block.sets);
        const startedSets = block.sets.filter((set) => !isRowEmpty(set));
        const setsComplete = startedSets.length > 0 && startedSets.every((set) => set.completed);
        const completionFeedback = completedFeedbackByKey.get(block.key) ?? null;
        const recentBaseline = calculateRecentExerciseBaseline(block.baselineSessions ?? []);
        const currentEffortHold = block.sets.some((set) => countsTowardProgression(set.kind) && (set.kind === 'failure'
          || (set.rpe.trim() && !(Number(workoutSetRpeValue(set)) >= 1 && Number(workoutSetRpeValue(set)) <= 9))));
        const pausedReason = jointProgressionHold ? 'Progression paused for your joint consideration.'
          : currentEffortHold ? 'Progression paused after failure or high/invalid effort. Your entered sets are unchanged.'
          : editWorkoutId ? 'Editing a completed record. No new progression targets are applied.'
          : planIncreaseHold || editedCountIds.includes(block.exerciseId) ? 'This plan keeps increase cues off. Set values remain editable.' : null;
        const loadChecks = block.sets.map((set, rowIndex) => checkSetLoad({
          load: set.load, unit, equipment: selected?.equipment,
          recentSets: block.historyStatus === 'ready' ? block.sourceSets ?? [] : [],
          earlierSets: block.sets.slice(0, rowIndex),
        }));
        const targets = block.sets.map((_, rowIndex) => !editWorkoutId && block.historyStatus === 'ready' ? liveSetTarget({
          rows: block.sets, rowIndex, unit, history: block.sourceSets ?? [], plan: block.progression,
          allowIncrease: !editWorkoutId && !planIncreaseHold && !editedCountIds.includes(block.exerciseId), jointHold: jointProgressionHold,
        }) : null);
        const nextTarget = targets.find(t => t != null);
        const nextIndex = targets.findIndex(t => t != null);
        const workIndex = block.sets.slice(0, nextIndex).filter(s => countsTowardProgression(s.kind)).length;
        const last = block.sourceSets?.filter(s => countsTowardProgression(s.kind))[workIndex];
        const cue = nextTarget && last
          ? nextTarget.loadValue > last.loadValue ? 'Top of range' : nextTarget.targetReps > last.reps ? 'Build reps' : 'Repeat load'
          : 'First session';
        return (
          <Card key={block.key} style={styles.exerciseCard}>
            <View style={[styles.blockHeader, compact && blocks.length > 1 && {flexDirection: 'column',alignItems: 'stretch'}]}>
              <View style={styles.flex}><AppText style={styles.exerciseName}>{selected?.name ?? 'Choose exercise'}</AppText></View>
              <View style={styles.blockHeaderActions}>
                {blockIndex > 0 ? <Button compact label="↑" accessibilityLabel={`Move ${selected?.name} up`} variant="quiet" onPress={() => moveBlock(blockIndex,-1)} /> : null}
                {blockIndex + 1 < blocks.length ? <Button compact label="↓" accessibilityLabel={`Move ${selected?.name} down`} variant="quiet" onPress={() => moveBlock(blockIndex,1)} /> : null}
                {setsComplete ? <Pill label="Sets checked" active /> : null}
                {blocks.length > 1 ? <Button label="Remove" onPress={() => removeExercise(block.key)} variant="quiet" /> : null}
              </View>
            </View>

            {selected ? <Button label={pickerOpen[block.key] ? 'Hide exercise choices' : 'Change exercise'} onPress={() => { setSwap(null); setPickerOpen((current) => ({ ...current, [block.key]: !current[block.key] })); }} variant="quiet" /> : null}
            {swap?.key === block.key ? <View style={{gap: spacing.xs}}>
              <AppText>Move the entered sets to {catalog?.find(x => x.id === swap.id)?.name}?</AppText>
              <Button label="Move sets" onPress={() => setExercise(block.key,swap.id,true)} />
              <Button label="Keep exercise" variant="quiet" onPress={() => setSwap(null)} />
            </View> : null}
            {!selected || pickerOpen[block.key] ? <View style={styles.pickerSection}>
              <AppText style={styles.pickerLabel}>Common exercises</AppText>
              <View style={styles.catalog}>
                {commonExercises.map((exercise) => <Pill key={exercise.id} label={exercise.name} active={exercise.id === block.exerciseId} onPress={() => setExercise(block.key, exercise.id)} />)}
              </View>
              <View style={styles.exerciseSearchHeader}>
                <Field
                  accessibilityLabel={`Find exercise for exercise ${blockIndex + 1}`}
                  placeholder="Search by exercise, muscle, or equipment"
                  value={exerciseQueries[block.key] ?? ''}
                  onChangeText={(value) => setExerciseQueries((current) => ({ ...current, [block.key]: value }))}
                  containerStyle={styles.flex}
                />
                <Button label={browserOpen ? 'Close list' : `Browse all ${catalog?.length ?? 0}`} onPress={() => setExerciseBrowsers((current) => ({ ...current, [block.key]: !browserOpen }))} variant="secondary" />
              </View>
              {query || browserOpen ? (
                <ScrollView style={[styles.exerciseResultScroll, { borderColor: colors.border }]} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                  {results.length ? results.map((exercise) => (
                    <Pressable key={exercise.id} accessibilityRole="button" onPress={() => setExercise(block.key, exercise.id)} style={({ pressed }) => [styles.exerciseResult, { borderBottomColor: colors.border }, pressed && styles.pressed]}>
                      <View style={styles.flex}><AppText style={styles.resultName}>{exercise.name}</AppText><AppText style={{ color: colors.textMuted }}>{muscleGroupLabel(exercise.primaryMuscleGroup)} · {exerciseEquipmentLabel(exercise.equipment)}</AppText></View>
                      <AppText style={{ color: exercise.id === block.exerciseId ? colors.success : colors.accent, fontWeight: '700' }}>{exercise.id === block.exerciseId ? 'Selected' : 'Choose'}</AppText>
                    </Pressable>
                  )) : <AppText style={[styles.noResult, { color: colors.textMuted }]}>No match. Add a custom exercise below.</AppText>}
                  {matchingResults.length > results.length ? <AppText style={[styles.noResult, { color: colors.textMuted }]}>Showing 40 of {matchingResults.length}. Search by name, muscle, or equipment to narrow the list.</AppText> : null}
                </ScrollView>
              ) : null}
            </View> : null}

            {selected ? <AppText style={[styles.range, {color: colors.accent}]}>
              {block.historyStatus === 'error' ? 'History unavailable · enter sets manually'
                : block.historyStatus === 'loading' ? 'Reading previous sets…'
                : pausedReason ? `${selected.targetRepMin}–${selected.targetRepMax} reps · increase paused`
                : nextTarget ? `${nextTarget.loadValue} ${unit} × ${nextTarget.targetReps} · ${last ? cue : 'Match this session'}`
                : `${selected.targetRepMin}–${selected.targetRepMax} reps · ${last ? 'Usual range' : 'Set a baseline'}`}
            </AppText> : null}
            <View style={styles.setTable}>
              <View style={styles.setLabels}>
                <AppText style={styles.setBadgeLabel}>Set</AppText>
                <AppText style={styles.previousLabel}>Previous</AppText>
                <AppText style={styles.setInputLabel}>Load ({unit})</AppText>
                <AppText style={styles.setInputLabel}>Reps</AppText>
                <AppText style={styles.setDoneLabel}>Done</AppText>
              </View>
              {block.sets.map((set, setIndex) => {
                const previous = block.sourceSets?.[setIndex];
                const display = suggestedRow(block,set);
                const detailsOpen = rowDetails[set.key] ?? false;
                return <View key={set.key} style={styles.setRowGroup}>
                  <View style={[styles.setRow, { backgroundColor: set.completed ? colors.successSoft : colors.surface }]}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`Set ${setIndex + 1} type and details`} accessibilityState={{ expanded: detailsOpen }} onPress={() => setRowDetails((current) => ({ ...current, [set.key]: !detailsOpen }))} style={({ pressed }) => [styles.setBadge, pressed && styles.pressed]}>
                      <AppText style={styles.suggestionTitle}>{set.kind === 'working' ? setIndex + 1 : set.kind === 'warmup' ? 'W' : set.kind === 'drop' ? 'D' : 'F'}</AppText>
                    </Pressable>
                    <AppText style={[styles.previousValue, { color: colors.textMuted }]}>{previous ? `${previous.loadValue} ${previous.loadUnit} × ${previous.reps}` : '—'}</AppText>
                    <Field accessibilityLabel={compact ? `Load (${unit})` : `Set ${setIndex + 1} load in ${unit}`} value={display.load} selectTextOnFocus placeholder={bodyweightLoad ? 'BW' : '—'} onChangeText={(value) => updateSet(block.key, set.key, 'load', value)} keyboardType="decimal-pad" style={styles.compactInput} containerStyle={styles.setField} />
                    <Field accessibilityLabel={compact ? 'Reps' : `Set ${setIndex + 1} reps`} value={display.reps} selectTextOnFocus onChangeText={(value) => updateSet(block.key, set.key, 'reps', value)} keyboardType="number-pad" style={styles.compactInput} containerStyle={styles.setField} />
                    <Pressable accessibilityRole="button" accessibilityLabel={set.completed ? 'Undo completed set' : 'Mark set complete'} accessibilityState={{ selected: set.completed }} onPress={() => toggleSetCompleted(block.key, set.key)} style={({ pressed }) => [styles.setDone, { borderColor: set.completed ? colors.success : colors.border }, pressed && styles.pressed]}>
                      <AppText style={{ color: set.completed ? colors.success : colors.textMuted }}>{set.completed ? '✓' : '○'}</AppText>
                    </Pressable>
                  </View>
                  {loadChecks[setIndex] ? <LoadCheckNote check={loadChecks[setIndex]!} unit={unit} onUse={(load) => updateSet(block.key, set.key, 'load', load)} /> : null}
                  {detailsOpen ? <View style={styles.rowDetails}>
                    <SetKindPicker value={set.kind} onChange={(kind) => setSetKind(block.key, set.key, kind)} />
                    <Field label="RPE" value={set.rpe} placeholder="optional" onChangeText={(value) => updateSet(block.key, set.key, 'rpe', value)} keyboardType="decimal-pad" />
                    {targets[setIndex] ? <LiveTargetRow target={targets[setIndex]!} compact onApply={() => useLiveTarget(block.key, setIndex)} /> : null}
                    <Button label={removeSetLabel(setIndex + 1, selected?.name, blockIndex + 1)} disabled={block.sets.length === 1} onPress={() => removeSet(block.key, set.key)} variant="quiet" />
                  </View> : null}
                </View>;
              })}
            </View>
            {block.sets.some(row => suggestedRow(block,row) !== row) ? <AppText style={{color: colors.textMuted}}>Tap ○ to log a previous set. Untouched suggestions are skipped.</AppText> : null}
            {block.progression ? (
              <View style={[styles.suggestion, { backgroundColor: pausedReason || block.progression.action === 'hold' ? colors.warningSoft : colors.successSoft }]}>
                <View style={styles.suggestionCopy}>
                  <AppText style={[styles.suggestionTitle, { color: pausedReason || block.progression.action === 'hold' ? colors.warning : colors.success }]}>{pausedReason ? 'Review your targets' : block.progression.action === 'hold' ? 'Repeat before increasing' : 'Progression suggestion'}</AppText>
                  <AppText style={styles.suggestionText}>{pausedReason ?? block.progression.reason}</AppText>
                  <AppText style={{ color: colors.textMuted }}>Tap a set number to review its target or effort.</AppText>
                  {recentBaseline.volumeKg != null ? (
                    <AppText style={{ color: colors.textMuted }}>
                      Recent baseline · {formatDraftWork(recentBaseline.volumeKg)} kg·reps median across {recentBaseline.sessionCount} matching session{recentBaseline.sessionCount === 1 ? '' : 's'}
                    </AppText>
                  ) : <AppText style={{ color: colors.textMuted }}>No matching session yet. Today will establish this exercise’s baseline.</AppText>}
                </View>
                {block.sourceSets?.length && block.sets.some(isRowEmpty) ? <Button label="Fill from latest" onPress={() => fillFromLatestSets(block.key)} variant="quiet" /> : null}
              </View>
            ) : null}

            <View style={styles.setActions}>
              <Button label="Add set" onPress={() => addSet(block.key)} variant="secondary" />
              {selected && startedSets.some((set) => set.kind !== 'warmup' && isSavableWorkoutSet(set, bodyweightLoad)) ? (
                <Button label="Add drop set" onPress={() => addSet(block.key, 'drop')} variant="secondary" />
              ) : null}
              {loadFill.filledCount > 0 ? <Button label={`Fill ${loadFill.filledCount} blank load${loadFill.filledCount === 1 ? '' : 's'}`} onPress={() => fillBlankLoads(block.key)} variant="quiet" /> : null}
              <AppText style={[styles.setActionNote, { color: colors.textMuted }]}>{latestLoad
                ? `Add set reuses ${latestLoad} ${unit}. Drop sets start blank.`
                : bodyweightLoad
                ? 'Leave Load blank for bodyweight, or enter any weight you add.'
                : 'Enter one load to unlock quick fill. Existing loads are never overwritten.'}</AppText>
            </View>
            <View style={[styles.completeSets, { borderTopColor: colors.border }]}>
              <View style={styles.completeSetsCopy}>
                <AppText style={styles.suggestionTitle}>Review completed sets</AppText>
                <AppText style={{ color: colors.textMuted }}>Completes every valid row. Working and failure sets use your recent matching baseline; drop sets count toward training totals.</AppText>
              </View>
              <Button
                label={setsComplete ? 'Check again' : 'Complete sets'}
                accessibilityLabel={`${setsComplete ? 'Check again' : 'Complete sets'} for ${selected?.name ?? `exercise ${blockIndex + 1}`}`}
                onPress={() => completeSets(block.key)}
                variant="secondary"
              />
            </View>
            {blockError?.blockKey === block.key ? (
              <View accessibilityRole="alert" style={[styles.errorBanner, { backgroundColor: colors.dangerSoft }]}>
                <AppText style={{ color: colors.danger }}>{blockError.message}</AppText>
              </View>
            ) : null}
            {setsComplete && block.historyStatus === 'error' ? (
              <View accessibilityRole="alert" style={[styles.completionReview, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
                <AppText style={[styles.suggestionTitle, { color: colors.warning }]}>Recent sets unavailable</AppText>
                <AppText style={styles.suggestionText}>Your entries have not changed. Retry the history check before using a progression suggestion.</AppText>
                <View style={styles.historyRetryAction}>
                  <Button label="Retry history" onPress={() => void updateProgression(block.key, block.exerciseId)} variant="secondary" />
                </View>
              </View>
            ) : setsComplete && !completionFeedback ? (
              <View accessibilityLiveRegion="polite" style={[styles.completionReview, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
                <AppText style={styles.suggestionTitle}>Reviewing recent history…</AppText>
              </View>
            ) : completionFeedback ? (
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.completionReview,
                  {
                    backgroundColor: completionFeedback.status === 'hold'
                      ? colors.warningSoft
                      : completionFeedback.status === 'progress'
                        ? colors.accentSoft
                        : colors.successSoft,
                    borderColor: completionFeedback.status === 'hold'
                      ? colors.warning
                      : completionFeedback.status === 'progress'
                        ? colors.accent
                        : colors.success,
                  },
                ]}
              >
                <View style={styles.completionHeader}>
                  <View style={styles.flex}>
                    <AppText style={styles.completionEyebrow}>5% VOLUME GUIDE</AppText>
                    <AppText style={styles.completionTitle}>{completionTitle(completionFeedback)}</AppText>
                  </View>
                  <Pill label="Sets checked" active />
                </View>
                <View style={styles.completionMetrics}>
                  <VolumeMetric label={`Recent median (${completionFeedback.baselineSessionCount})`} value={completionFeedback.baselineVolumeKg} />
                  <VolumeMetric label="Today" value={completionFeedback.currentVolumeKg} />
                  <View style={styles.completionMetric}>
                    <AppText style={styles.completionValue}>{formatVolumeChange(completionFeedback.changePercent)}</AppText>
                    <AppText style={{ color: colors.textMuted }}>change</AppText>
                  </View>
                </View>
                <AppText style={{ color: colors.textMuted }}>{completionFeedback.reason}</AppText>
                {completionFeedback.cues.length ? (
                  <View style={[styles.nextExposure, { borderColor: colors.border }]}>
                    <AppText style={styles.suggestionTitle}>Next time</AppText>
                    <AppText>{formatCompletionCues(completionFeedback.cues)}</AppText>
                    {completionFeedback.projectedChangePercent != null ? (
                      <AppText style={{ color: colors.textMuted }}>Projected volume: {formatVolumeChange(completionFeedback.projectedChangePercent)} vs recent baseline. The 5% figure is a guide, not a forced jump.</AppText>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </Card>
        );
      })}

      <Button label="Add another exercise" onPress={addExercise} variant="secondary" disabled={!catalog?.some((exercise) => !blocks.some((block) => block.exerciseId === exercise.id))} />

      <Card>
        <View style={styles.customHeader}>
          <View style={styles.flex}><AppText style={styles.exerciseName}>Custom exercise</AppText><AppText style={{ color: colors.textMuted }}>Add an exercise to use in this and future workouts.</AppText></View>
          <Button label={customOpen ? 'Close' : 'Add custom'} onPress={() => setCustomOpen((value) => !value)} variant="quiet" />
        </View>
        {customOpen ? (
          <View style={styles.customForm}>
            <Field label="Exercise name" placeholder="e.g. Cable high row" value={customName} onChangeText={setCustomName} autoFocus />
            <Field label="Short description (optional)" placeholder="Machine, grip, setup, or cue" value={customNotes} onChangeText={setCustomNotes} multiline />
            <View style={styles.customForm}>
              <View><AppText style={styles.label}>Primary muscle</AppText><AppText style={{ color: colors.textMuted }}>Gets one full working-set credit in the body-part dashboard.</AppText></View>
              {MUSCLE_GROUP_SECTIONS.map((section) => <View key={section} style={styles.muscleSection}><AppText style={[styles.muscleSectionLabel, { color: colors.textMuted }]}>{section}</AppText><View style={styles.searchResults}>{MUSCLE_GROUP_OPTIONS.filter((group) => group.section === section).map((group) => <Pill key={group.value} label={group.label} active={customMuscle === group.value} onPress={() => { setCustomMuscle(group.value); setCustomSecondaryMuscles((current) => current.filter((item) => item !== group.value)); }} />)}</View></View>)}
            </View>
            <View style={styles.customForm}>
              <View><AppText style={styles.label}>Secondary muscles (optional)</AppText><AppText style={{ color: colors.textMuted }}>Each selected assisting muscle gets half-set credit.</AppText></View>
              {MUSCLE_GROUP_SECTIONS.map((section) => <View key={section} style={styles.muscleSection}><AppText style={[styles.muscleSectionLabel, { color: colors.textMuted }]}>{section}</AppText><View style={styles.searchResults}>{MUSCLE_GROUP_OPTIONS.filter((group) => group.section === section && group.value !== customMuscle).map((group) => <Pill key={group.value} label={group.label} active={customSecondaryMuscles.includes(group.value)} onPress={() => setCustomSecondaryMuscles((current) => current.includes(group.value) ? current.filter((item) => item !== group.value) : [...current, group.value])} />)}</View></View>)}
            </View>
            <Button label="Save and use exercise" onPress={() => void addCustomExercise()} busy={customSaving} />
          </View>
        ) : null}
      </Card>

      <SectionHeading title="Finish" detail={editWorkoutId ? 'Removed sets are removed from progression totals; new sets are added to this same session.' : planWorkoutId ? 'Completing this session replaces the calendar plan with the work you actually did.' : 'Review exactly what will be saved to this device first.'} />
      <Card style={{ backgroundColor: draftSummary.needsAttentionCount ? colors.warningSoft : colors.surfaceMuted, borderColor: draftSummary.needsAttentionCount ? colors.warning : colors.border }}>
        <View style={styles.draftSummaryHeader}>
          <View style={styles.flex}>
            <AppText style={styles.suggestionTitle}>{draftSummary.needsAttentionCount
              ? `${draftSummary.needsAttentionCount} set row${draftSummary.needsAttentionCount === 1 ? ' needs' : 's need'} attention`
              : readySummary.completedSetCount ? 'Workout ready to save' : 'No completed sets'}</AppText>
            <AppText style={{ color: colors.textMuted }}>{draftSummary.needsAttentionCount
              ? 'A started row is missing its load or reps, or has a number that can\'t be read. RPE is optional, from 1 to 10.'
              : 'Finish saves entered sets and skips blank rows and untouched targets.'}</AppText>
          </View>
        </View>
        <View style={styles.draftSummaryMetrics}>
          <View style={styles.draftSummaryMetric}><AppText style={styles.draftSummaryValue}>{readySummary.completedSetCount}</AppText><AppText style={{ color: colors.textMuted }}>sets ready</AppText></View>
          <View style={styles.draftSummaryMetric}><AppText style={styles.draftSummaryValue}>{formatDraftWork(readySummary.work)}</AppText><AppText style={{ color: colors.textMuted }}>{unit}·reps work</AppText></View>
          <View style={styles.draftSummaryMetric}><AppText style={styles.draftSummaryValue}>{completedBlockCount}/{blocks.length}</AppText><AppText style={{ color: colors.textMuted }}>exercises checked</AppText></View>
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  loadCheck: { gap: spacing.sm, alignItems: 'flex-start', padding: spacing.md, borderRadius: radii.control },
  footerStack: { gap: spacing.sm },
  untickedPrompt: { gap: spacing.sm },
  activeBar: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  rowDetails: { gap: spacing.xs, padding: spacing.xs },
  setBadge: { width: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  setBadgeLabel: { width: 44, textAlign: 'center', ...typography.caption },
  previousLabel: { width: spacing.jumbo + spacing.sm, textAlign: 'center', ...typography.caption },
  previousValue: { width: spacing.jumbo + spacing.sm, textAlign: 'center', ...typography.caption },
  screenContent: { width: '100%', maxWidth: 980, alignSelf: 'center' },
  sessionFields: { gap: spacing.md },
  sessionFieldsWide: { flexDirection: 'row', alignItems: 'flex-end' },
  unitGroup: { gap: spacing.xs },
  label: { fontWeight: '700' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  flex: { flex: 1 },
  errorBanner: { padding: spacing.md, borderRadius: radii.control },
  templateBanner: { padding: spacing.md, borderRadius: radii.control, gap: spacing.xxs },
  rpeGuide: { gap: spacing.sm },
  rpeScale: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  rpeItem: { ...typography.label },
  rpeNumber: { fontWeight: '700' },
  timerCard: { gap: spacing.sm },
  timerHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  timerValue: { minHeight: 48, borderRadius: radii.control, paddingLeft: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  timerDigits: { ...typography.section, minWidth: 64, fontWeight: '700', fontVariant: ['tabular-nums'] },
  exerciseCard: { paddingHorizontal: 0, overflow: 'hidden' },
  blockHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, gap: spacing.sm },
  blockHeaderActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: spacing.xs },
  blockNumber: { ...typography.caption, fontWeight: '700', opacity: 0.65 },
  exerciseName: { ...typography.section, fontWeight: '700' },
  pickerSection: { gap: spacing.sm, paddingHorizontal: spacing.md },
  pickerLabel: { ...typography.label, fontWeight: '700' },
  catalog: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  exerciseSearchHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: spacing.sm },
  exerciseResultScroll: { maxHeight: 288, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control },
  exerciseResult: { minHeight: 58, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  resultName: { fontWeight: '700' },
  noResult: { padding: spacing.md },
  searchResults: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  muscleSection: { gap: spacing.xs },
  muscleSectionLabel: { ...typography.caption, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  range: { paddingHorizontal: spacing.md },
  suggestion: { marginHorizontal: spacing.md, padding: spacing.sm, borderRadius: radii.control, gap: spacing.sm },
  suggestionCopy: { flex: 1, gap: spacing.xxs },
  suggestionTitle: { ...typography.label, fontWeight: '700' },
  suggestionText: { ...typography.label },
  setTable: { paddingHorizontal: spacing.md, gap: spacing.xs },
  setLabels: { flexDirection: 'row', gap: spacing.xxs, alignItems: 'center' },
  setRowGroup: { gap: spacing.xxs },
  setRow: { flexDirection: 'row', gap: spacing.xxs, alignItems: 'center' },
  setNo: { flexBasis: 40, flexGrow: 0, flexShrink: 0, textAlign: 'center', ...typography.label, fontWeight: '700' },
  setInputLabel: { flex: 1, minWidth: 0, textAlign: 'center', ...typography.caption, fontWeight: '700', opacity: 0.7 },
  setDoneLabel: { width: 44, textAlign: 'center', ...typography.caption, fontWeight: '700', opacity: 0.7 },
  setField: { flex: 1, minWidth: 44 },
  compactInput: { textAlign: 'center', paddingHorizontal: spacing.xs },
  setCue: { marginLeft: spacing.jumbo, paddingLeft: spacing.xs, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  setCueCopy: { flexGrow: 1, flexBasis: 180 },
  setCueCompact: { marginLeft: 0, paddingLeft: 0, flexDirection: 'column', alignItems: 'stretch' },
  removeColumn: { width: 44 },
  setDone: { width: 44, minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  removeSet: { width: 44, minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  setKindPicker: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  setActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md },
  setActionNote: { ...typography.caption, flexGrow: 1, flexBasis: 220 },
  completeSets: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: spacing.xs, paddingHorizontal: spacing.md, paddingTop: spacing.md, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  completeSetsCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 280, gap: spacing.xxs },
  completionReview: { marginHorizontal: spacing.md, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, gap: spacing.sm },
  historyRetryAction: { alignItems: 'flex-start' },
  completionHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  completionEyebrow: { ...typography.caption, fontWeight: '700', letterSpacing: 0.7, opacity: 0.68 },
  completionTitle: { ...typography.section, fontWeight: '700' },
  completionMetrics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  completionMetric: { flexGrow: 1, flexBasis: 120 },
  completionValue: { ...typography.section, fontWeight: '700', fontVariant: ['tabular-nums'] },
  nextExposure: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm, gap: spacing.xxs },
  draftSummaryHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  draftSummaryMetrics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  draftSummaryMetric: { flexGrow: 1, flexBasis: 160 },
  draftSummaryValue: { ...typography.section, fontWeight: '700', fontVariant: ['tabular-nums'] },
  sessionMuscleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  mobileSetList: { paddingHorizontal: spacing.md, gap: spacing.sm },
  mobileSetCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, padding: spacing.sm, gap: spacing.sm },
  mobileSetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mobileSetFields: { flexDirection: 'row', gap: spacing.xs },
  mobileSetField: { flex: 1, minWidth: 0 },
  mobileRemove: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  customHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  customForm: { gap: spacing.md },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.35 },
});

function formatDraftWork(value: number): string {
  return (Math.round(value * 10) / 10).toLocaleString();
}

function summarizeDraftMuscleCredits(blocks: DraftExercise[], catalog: Exercise[]) {
  const credits = new Map<string, number>();
  for (const block of blocks) {
    const exercise = catalog.find((item) => item.id === block.exerciseId);
    if (!exercise) continue;
    const completedSetCount = block.sets.filter((set) => {
      if (!set.completed || !countsTowardTraining(set.kind)) return false;
      if (isRowEmpty(set)) return false;
      const load = set.load.trim() ? readWorkoutNumber(set.load) : 0;
      const reps = Number(set.reps);
      return Number.isFinite(load) && load >= 0 && Number.isInteger(reps) && reps > 0;
    }).length;
    if (completedSetCount === 0) continue;
    const primary = muscleGroupFamilyKey(exercise.primaryMuscleGroup);
    const secondary = [...new Set(exercise.secondaryMuscleGroups.map(muscleGroupFamilyKey))]
      .filter((group) => group !== primary);
    credits.set(primary, (credits.get(primary) ?? 0) + completedSetCount);
    for (const group of secondary) credits.set(group, (credits.get(group) ?? 0) + completedSetCount * 0.5);
  }
  return [...credits.entries()]
    .map(([muscleGroup, setCredits]) => ({ muscleGroup, label: muscleGroupFamilyLabel(muscleGroup), setCredits }))
    .sort((a, b) => b.setCredits - a.setCredits || a.label.localeCompare(b.label));
}

function formatSetCredits(value: number): string {
  const formatted = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return `${formatted} set credit${value === 1 ? '' : 's'}`;
}

function draftSetsForProgression(sets: DraftSet[], unit: LoadUnit): ProgressionSet[] {
  return sets.filter((set) => set.completed && countsTowardProgression(set.kind) && !isRowEmpty(set)).map((set) => ({
    loadValue: set.load.trim() ? readWorkoutNumber(set.load) : 0,
    loadUnit: unit,
    reps: Number(set.reps),
    rpe: workoutSetRpeValue(set),
    kind: set.kind,
  }));
}

function completionTitle(feedback: CompletedExerciseVolumeFeedback): string {
  if (feedback.status === 'baseline') return 'Baseline established';
  if (feedback.status === 'target_reached') return 'Guide reached';
  if (feedback.status === 'hold') return 'Hold here';
  return 'Progression available';
}

function formatVolumeChange(value: number | null): string {
  if (value == null) return '—';
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toLocaleString()}%`;
}

function formatCompletionCues(cues: SetProgressionCue[]): string {
  if (cues.length === 1) {
    const cue = cues[0]!;
    return `Set ${cue.workingSetIndex + 1} · ${cue.label.replace(/^Try /, '')}`;
  }
  const first = cues[0];
  if (first && cues.every((cue) => cue.loadValue === first.loadValue && cue.targetReps === first.targetReps)) {
    return `All ${cues.length} sets · ${first.label.replace(/^Try /, '')}`;
  }
  return cues.map((cue) => `Set ${cue.workingSetIndex + 1}: ${cue.label.replace(/^Try /, '')}`).join(' · ');
}

function VolumeMetric({ label, value }: { label: string; value: number | null }) {
  const { colors } = useJienTheme();
  return (
    <View style={styles.completionMetric}>
      <AppText style={styles.completionValue}>{value == null ? '—' : formatDraftWork(value)}</AppText>
      <AppText style={{ color: colors.textMuted }}>{label.toLocaleLowerCase()} kg·reps</AppText>
    </View>
  );
}

function blocksFromTemplate(template: WorkoutDetail, approach?: string): DraftExercise[] {
  const grouped = new Map<string, DraftExercise>();
  template.sets.forEach((set) => {
    if (approach && !countsTowardProgression(set.kind)) return;
    const block = grouped.get(set.exerciseId) ?? {
      key: Crypto.randomUUID(),
      exerciseId: set.exerciseId,
      sets: [],
      progression: null,
      sourceSets: [],
      baselineSessions: null,
      historyStatus: 'idle',
      historyRequestId: null,
    };
    block.sets.push(newSet(String(set.loadValue), String(set.reps), '', undefined, targetSetKind(set.kind), false, true));
    if (countsTowardProgression(set.kind)) {
      block.sourceSets?.push({
        loadValue: set.loadValue,
        loadUnit: set.loadUnit,
        reps: set.reps,
        rpe: set.rpe,
        kind: set.kind,
      });
    }
    grouped.set(set.exerciseId, block);
  });
  return [...grouped.values()].map((block) => approach === 'ease_off' && block.sets.length > 1
    ? { ...block, sets: block.sets.slice(0, -1) } : block);
}

function LoadCheckNote({ check, unit, onUse }: { check: LoadCheck; unit: LoadUnit; onUse: (load: string) => void }) {
  const { colors } = useJienTheme();
  const suggested = check.suggestedLoad;
  return <View accessibilityLiveRegion="polite" style={[styles.loadCheck, { backgroundColor: colors.accentSoft }]}>
    <AppText>{check.message}</AppText>
    {suggested != null ? <Button label={`Use ${suggested} ${unit}`} onPress={() => onUse(suggested)} variant="secondary" /> : null}
  </View>;
}

function LiveTargetRow({ target, onApply, compact = false }: { target: LiveSetTarget; onApply: () => void; compact?: boolean }) {
  const { colors } = useJienTheme();
  return <View style={[styles.setCue, compact && styles.setCueCompact]}>
    <View style={!compact && styles.setCueCopy}><AppText style={{ color: colors.success }}>{target.label}</AppText><AppText style={{ color: colors.textMuted }}>{target.reason}</AppText></View>
    <Button label="Use target" onPress={onApply} variant="quiet" />
  </View>;
}

function blocksFromEdit(template: WorkoutDetail): DraftExercise[] {
  const grouped = new Map<string, DraftExercise>();
  template.sets.forEach((set) => {
    const block = grouped.get(set.exerciseId) ?? {
      key: Crypto.randomUUID(), exerciseId: set.exerciseId, sets: [], progression: null, sourceSets: null, baselineSessions: null, historyStatus: 'idle', historyRequestId: null,
    };
    block.sets.push(newSet(
      String(set.loadValue), String(set.reps), set.rpe == null ? '' : String(set.rpe), set.id, set.kind, true,
    ));
    grouped.set(set.exerciseId, block);
  });
  return [...grouped.values()];
}

function blocksFromPlan(template: WorkoutDetail): DraftExercise[] {
  return template.plan?.exercises.map((exercise) => ({
    key: Crypto.randomUUID(),
    exerciseId: exercise.exerciseId,
    sets: exercise.sets.map((set) => newSet(
      set.loadValue == null ? '' : String(set.loadValue),
      set.reps == null ? '' : String(set.reps),
      '', undefined, 'working', false, true,
    )),
    progression: exercise.progression,
    sourceSets: exercise.sets.flatMap((set) => set.loadValue == null || set.reps == null ? [] : [{
      loadValue: set.loadValue,
      loadUnit: set.loadUnit,
      reps: set.reps,
      rpe: set.rpe ?? null,
      kind: set.sourceKind ?? 'working',
    }]),
    baselineSessions: null,
    historyStatus: 'idle',
    historyRequestId: null,
  })) ?? [];
}

function SetKindPicker({ value, onChange }: { value: SetKind; onChange: (kind: SetKind) => void }) {
  return (
    <View accessibilityRole="radiogroup" style={styles.setKindPicker}>
      {([
        ['working', 'Working'],
        ['warmup', 'Warm-up'],
        ['drop', 'Drop'],
        ['failure', 'Failure'],
      ] as const).map(([kind, label]) => (
        <Pill key={kind} label={label} active={value === kind} onPress={() => onChange(kind)} accessibilityRole="radio" />
      ))}
    </View>
  );
}

function validateDraftSet(set: DraftSet, label: string, blankLoadIsBodyweight: boolean): string | null {
  const problem = workoutSetProblem(set, blankLoadIsBodyweight);
  return problem ? `${label}: ${problem}.` : null;
}

function formatRestOption(seconds: number): string {
  if (seconds === 0) return 'Off';
  if (seconds === 90) return '1 min 30 sec';
  return `${seconds / 60} min`;
}

function formatRestTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function convertLoadValue(value: number, from: LoadUnit, to: LoadUnit): number {
  if (from === to) return value;
  const converted = from === 'lb' ? value * 0.45359237 : value / 0.45359237;
  return Math.round(converted * 100) / 100;
}
