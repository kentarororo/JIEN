import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const today = readFileSync(new URL('../src/app/(tabs)/today.tsx', import.meta.url), 'utf8');
const training = readFileSync(new URL('../src/app/(tabs)/train.tsx', import.meta.url), 'utf8');
const exercises = readFileSync(new URL('../src/app/exercises/index.tsx', import.meta.url), 'utf8');
const workoutPlan = readFileSync(new URL('../src/app/workouts/plan.tsx', import.meta.url), 'utf8');
const tabLayout = readFileSync(new URL('../src/app/(tabs)/_layout.tsx', import.meta.url), 'utf8');
const rootLayout = readFileSync(new URL('../src/app/_layout.tsx', import.meta.url), 'utf8');
const workoutLogger = readFileSync(new URL('../src/app/workouts/new.tsx', import.meta.url), 'utf8');
const mealLogger = readFileSync(new URL('../src/app/meals/new.tsx', import.meta.url), 'utf8');
const lookupFailure = readFileSync(new URL('../src/lib/nutrition/lookup-failure.ts', import.meta.url), 'utf8');
const settings = readFileSync(new URL('../src/app/(tabs)/settings.tsx', import.meta.url), 'utf8');
const privateFood = readFileSync(new URL('../src/lib/db/private-food.ts', import.meta.url), 'utf8');
const progression = readFileSync(new URL('../src/lib/progression/index.ts', import.meta.url), 'utf8');
const workoutRepository = readFileSync(new URL('../src/lib/db/workouts.ts', import.meta.url), 'utf8');
const exerciseCatalog = readFileSync(new URL('../src/lib/training/exercise-catalog.ts', import.meta.url), 'utf8');
const routineStarters = readFileSync(new URL('../src/lib/planning/routine-starters.ts', import.meta.url), 'utf8');
const cloudSync = readFileSync(new URL('../src/lib/db/cloud-sync.ts', import.meta.url), 'utf8');
const syncHealth = readFileSync(new URL('../src/lib/db/sync-health.ts', import.meta.url), 'utf8');
const appErrorBoundary = readFileSync(new URL('../src/components/app-error-boundary.tsx', import.meta.url), 'utf8');
const runtimeDiagnostics = readFileSync(new URL('../src/lib/db/runtime-diagnostics.ts', import.meta.url), 'utf8');
const ui = readFileSync(new URL('../src/components/ui.tsx', import.meta.url), 'utf8');
const packageManifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('Today is week-first while preserving the month and day workspace', () => {
  assert.match(today, /const \[monthExpanded, setMonthExpanded\] = useState\(false\)/);
  assert.match(today, /monthExpanded \? cells : weekCells/);
  assert.match(today, /label=\{monthExpanded \? 'Show week' : 'Show month'\}/);
  assert.match(today, /<Button label="Open day"/);
  assert.match(today, /isRepeatedCalendarDayActivation/);
});

test('Today leads with calorie and protein targets, a next-workout row, and no count tiles (#63)', () => {
  assert.match(today, /accessibilityLabel="Today nutrition"/);
  assert.match(today, /accessibilityLabel="Today calories"/);
  assert.match(today, /accessibilityLabel="Today protein"/);
  assert.match(today, /summary\.nutrition\.dayState !== 'not_logged'/);
  assert.match(today, /'Not logged'/);
  assert.match(today, /summary\.nutrition\.totals\.caloriesKcal/);
  assert.match(today, /summary\.nutrition\.totals\.proteinG/);
  assert.match(today, /accessibilityLabel="Next workout"/);
  assert.match(today, /planWorkoutId: plan\.id/);
  assert.match(today, /router\.push\('\/food'\)/);
  assert.match(today, /router\.push\('\/wellness\/body' as never\)/);
  assert.match(today, /Set macro targets/);
  assert.doesNotMatch(today, /Food items|Sleep entries|todayActivity\?\.sleepLogCount|No missed sessions/);
  assert.doesNotMatch(today, /#[\da-fA-F]{6}/, 'screen colors must come from semantic theme tokens');
});

test('Training separates overview from searchable history without dropping either journey', () => {
  assert.match(training, /useState<'overview' \| 'history'>\('overview'\)/);
  assert.match(training, /trainingView === 'overview'/);
  assert.match(training, /trainingView === 'history'/);
  assert.match(training, /Find a workout or exercise/);
  assert.match(training, /Exercise targets/);
  assert.match(training, /NEXT WORKOUT/);
  assert.match(training, /buildMuscleGroupAdvisory/);
  assert.match(training, /source: 'advisory'/);
  assert.match(training, /Plan from this focus/);
  assert.match(training, /Muscle guidance uses set credits, not cross-exercise weight totals/);
  assert.match(today, /TRAINING FOCUS/);
  assert.match(today, /summary\.trainingAdvisory/);
});

test('Muscle guidance uses personal set-credit coverage while exercise overload remains specific', () => {
  assert.match(progression, /export function buildMuscleGroupAdvisory/);
  assert.match(progression, /baselineWeeks\.reduce/);
  assert.match(progression, /trainedWithin48Hours/);
  assert.match(progression, /muscleGroupFamilyKey/);
  assert.match(progression, /buildSetProgressionPlan/);
  assert.match(workoutLogger, /This session’s muscle coverage/);
  assert.match(workoutLogger, /summarizeDraftMuscleCredits/);
});

test('Recorded sets snapshot muscle targets so exercise edits do not rewrite history', () => {
  assert.match(workoutRepository, /primary_muscle_group: normalizeMuscleGroupKey\(entry\.exercise\.primaryMuscleGroup\)/);
  assert.match(workoutRepository, /secondary_muscle_groups: \[\.\.\.new Set\(entry\.exercise\.secondaryMuscleGroups/);
  assert.match(workoutRepository, /COALESCE\(s\.primary_muscle_group, e\.primary_muscle_group\)/);
  assert.match(workoutRepository, /COALESCE\(s\.secondary_muscle_groups, e\.secondary_muscle_groups\)/);
});

test('Exercise review is incremental, reason-coded, and keeps every target selectable', () => {
  assert.match(exercises, /useState\(24\)/);
  assert.match(exercises, /filteredExercises\.slice\(0, catalogLimit\)/);
  assert.match(exercises, /Duplicate name/);
  assert.match(exercises, /exerciseTargetsNeedReview/);
  assert.match(exercises, /MUSCLE_GROUP_SECTIONS\.map[\s\S]*setActiveSection/);
  assert.match(exercises, /updateExerciseTargets/);
  assert.match(exercises, /Muscle area/);
  assert.match(exercises, /Equipment/);
  assert.match(exercises, /filterExerciseCatalog/);
  assert.match(exerciseCatalog, /terms\.every/);
  assert.match(exerciseCatalog, /exerciseEquipmentFamily/);
});

test('Workout planning keeps repeat, scheduling, catalog, and save in one progressive journey', () => {
  assert.match(workoutPlan, /Repeat latest session/);
  assert.match(workoutPlan, /showScheduleEditor/);
  assert.match(workoutPlan, /expanded=\{showScheduleEditor\}/);
  assert.match(workoutPlan, /scheduleMode === 'flexible'/);
  assert.match(workoutPlan, /label="No set time"/);
  assert.match(workoutPlan, /label="Set date and time"/);
  assert.match(workoutPlan, /scheduledAt = !startNow && scheduleMode === 'scheduled'[^\n]+: null/);
  assert.match(workoutPlan, /Start workout now/);
  assert.match(workoutPlan, /Quick date/);
  assert.match(workoutPlan, /Exact date/);
  assert.match(workoutPlan, /results\.slice\(0, catalogLimit\)/);
  assert.match(workoutPlan, /Start from a routine/);
  assert.match(workoutPlan, /resolveRoutineStarter\(starter, catalog, availableEquipment\)/);
  assert.match(workoutPlan, /getRecentExerciseSessionSets\(db, exercise\.id\)/);
  assert.match(workoutPlan, /listVolumeHistory/);
  assert.match(workoutPlan, /rankRoutineStarters/);
  assert.match(workoutPlan, /CURRENT MUSCLE FOCUS/);
  assert.match(workoutPlan, /Draft muscle coverage/);
  assert.match(workoutPlan, /Replacing \{planned\[replacementIndex\]\.exerciseName\}/);
  assert.match(workoutPlan, /moveExercise\(index, -1\)/);
  assert.match(workoutPlan, /moveExercise\(index, 1\)/);
  assert.match(workoutPlan, /Repeated movement patterns/);
  assert.match(routineStarters, /'push' \| 'pull' \| 'legs' \| 'upper' \| 'lower' \| 'full_body'/);
  assert.match(routineStarters, /exerciseEquipmentFamily/);
  assert.match(routineStarters, /trainedWithin48Hours/);
  assert.match(routineStarters, /summarizePlannedMuscleCredits/);
  assert.match(workoutPlan, /savePlannedWorkout/);
  assert.match(workoutPlan, /router\.replace/);
  assert.doesNotMatch(workoutPlan, /<ScreenHeading/, 'the native modal header is the sole level-one heading');
});

test('Navigation exposes one tab bar and keeps core targets at least 44 points', () => {
  assert.match(tabLayout, /tabBar=\{\(\) => null\}/);
  assert.match(tabLayout, /detachInactiveScreens/);
  assert.match(tabLayout, /freezeOnBlur: true/);
  assert.match(today, /screenCompact: \{ paddingHorizontal: spacing\.md \}/);
  assert.match(today, /calendarCardCompact: \{ paddingHorizontal: 0 \}/);
  assert.match(rootLayout, /headerBack: \{ width: 44, height: 44/);
});

test('Settings separates general preferences, reminders, and local data controls', () => {
  assert.match(settings, /useState<'general' \| 'reminders' \| 'data'>\('general'\)/);
  assert.match(settings, /accessibilityRole="tablist"/);
  assert.match(settings, /label="General"[\s\S]*label="Reminders"[\s\S]*label="Data"/);
  assert.match(settings, /settingsView === 'general'[\s\S]*Profile[\s\S]*Appearance[\s\S]*AI connection/);
  assert.match(settings, /settingsView === 'reminders'[\s\S]*Possible missing meal[\s\S]*Planned workout approaching[\s\S]*Sync needs attention/);
  assert.match(settings, /settingsView === 'data'[\s\S]*Account and sync[\s\S]*SQLite remains the on-device source of truth[\s\S]*Export/);
  assert.match(settings, /getAccountSyncHealth/);
  assert.match(settings, /subscribeToAccountSyncHealth/);
  assert.match(settings, /Last successful cloud sync/);
  assert.match(settings, /Needs attention/);
  assert.match(settings, /Saved offline/);
  assert.match(cloudSync, /recordAccountSyncHealth\(db, result\)/);
  assert.match(syncHealth, /ACCOUNT_SYNC_HEALTH_KEY = 'account_sync_health_v1'/);
  assert.match(settings, /App recovery/);
  assert.match(settings, /Clear recovery history/);
  assert.match(settings, /only recovery codes and timestamps/);
  assert.match(settings, /Type DELETE to continue/);
  assert.match(settings, /Permanently delete account/);
  assert.match(settings, /deleteCloudAccount\(\)[\s\S]*finishAccountDeletionOnDevice\(db, userId\)/);
  assert.match(rootLayout, /<AppErrorBoundary scope="startup">/);
  assert.match(rootLayout, /<AppErrorBoundary scope="runtime" onError=\{recordError\}>/);
  assert.match(rootLayout, /recordRuntimeDiagnostic\(db, error\)/);
  assert.match(appErrorBoundary, /Recovery code: \{code\}/);
  assert.match(runtimeDiagnostics, /RUNTIME_DIAGNOSTICS_KEY = 'runtime_diagnostics_v1'/);
  assert.doesNotMatch(runtimeDiagnostics, /componentStack|pathname|userId|email/);
  assert.doesNotMatch(settings, /#[\da-fA-F]{6}/, 'settings colors must come from semantic theme tokens');
});

test('Shared fields expose their visible labels to assistive technology', () => {
  assert.match(ui, /accessibilityLabel=\{props\.accessibilityLabel \?\? label\}/);
});

test('Workout logging keeps guidance available without delaying set entry', () => {
  assert.match(workoutLogger, /const \[showRpeGuide, setShowRpeGuide\] = useState\(false\)/);
  assert.match(workoutLogger, /showRpeGuide \? 'Hide RPE guide' : 'RPE guide'/);
  assert.match(workoutLogger, /expanded=\{showRpeGuide\}/);
  assert.match(workoutLogger, /\{showWorkoutOptions && showRpeGuide \? \(/);
  assert.match(workoutLogger, /JointProgressionChoicePanel/);
  assert.match(workoutLogger, /jointProgressionChoice === 'hold'/);
  assert.match(workoutLogger, /chooseJointProgression[\s\S]*historyStatus: 'idle'/, 'changing the session choice rebuilds every visible progression suggestion');
  assert.match(workoutLogger, /saveWorkout/);
  assert.match(workoutLogger, /completePlannedWorkout/);
  assert.match(workoutLogger, /updateWorkout/);
  assert.match(workoutLogger, /Recent baseline/);
  assert.match(workoutLogger, /Fill from latest/);
  assert.match(workoutLogger, /baselineSessions: block\.baselineSessions/);
  assert.match(workoutRepository, /getRecentExerciseSessionSets/);
  assert.match(workoutRepository, /calculateRecentExerciseBaseline\(recentSessions\)/);
});

test('Joint considerations recommend a hold but preserve an explicit session choice', () => {
  const choicePanel = readFileSync(new URL('../src/components/joint-progression-choice.tsx', import.meta.url), 'utf8');
  const planning = readFileSync(new URL('../src/app/workouts/plan.tsx', import.meta.url), 'utf8');
  const repository = readFileSync(new URL('../src/lib/db/workouts.ts', import.meta.url), 'utf8');
  assert.match(choicePanel, /Hold progression[\s\S]*Recommended:/);
  assert.match(choicePanel, /Continue progression[\s\S]*suggestions for this session/);
  assert.match(choicePanel, /changes suggestions only/);
  assert.match(planning, /jointProgressionChoice: hasJointConsideration \? jointProgressionChoice : undefined/);
  assert.match(repository, /jointProgressionChoice: input\.jointProgressionChoice/);
});

test('Workout set completion connects local history to the five-percent progression review', () => {
  assert.match(workoutLogger, /startedSets\.every\(\(set\) => set\.completed\)/);
  assert.match(workoutLogger, /buildCompletedExerciseVolumeFeedback\(\{[\s\S]*currentSets: draftSetsForProgression\(block\.sets, unit\)[\s\S]*baselineSessions: block\.baselineSessions/);
  assert.match(workoutLogger, /sourceSets: history,[\s\S]*baselineSessions: recentSessions,[\s\S]*historyStatus: 'ready'/, 'the latest set structure and recent baseline are retained together');
  assert.match(workoutLogger, /block\.exerciseId !== exerciseId \|\| block\.historyRequestId !== requestId/, 'an obsolete lookup cannot attach history to a changed or superseded exercise request');
  assert.match(workoutLogger, /historyStatus === 'idle'/, 'only idle exercise histories are loaded automatically');
  assert.match(workoutLogger, /historyStatus: 'error'/, 'history failures settle into a recoverable state instead of an endless loading panel');
  assert.match(workoutLogger, /Recent sets unavailable[\s\S]*Retry history/, 'failed history reads explain that entered sets are safe and offer an explicit retry');
  assert.match(workoutLogger, /function completeSets\(blockKey: string\)[\s\S]*completed: true/);
  assert.match(workoutLogger, /function toggleSetCompleted\(blockKey: string, setKey: string\)/);
  assert.match(workoutLogger, /set\.completed \? 'Undo completed set' : 'Mark set complete'/);
  assert.match(workoutLogger, /<SetKindPicker value=\{set\.kind\}/);
  assert.match(workoutLogger, /kind === 'working'/);
  assert.match(workoutLogger, /restTimerSeconds[\s\S]*restEndsAt/);
  assert.match(workoutLogger, /label=\{setsComplete \? 'Check again' : 'Complete sets'\}/);
  assert.match(workoutLogger, /5% VOLUME GUIDE/);
  assert.match(workoutLogger, /Next time[\s\S]*formatCompletionCues/);
});

test('Workout drafts are part of the standard suite and recover active execution state from SQLite', () => {
  const standardTests = packageManifest.scripts.test;
  const drafts = readFileSync(new URL('../src/lib/db/workout-drafts.ts', import.meta.url), 'utf8');
  assert.match(standardTests, /src\/lib\/workout-draft\.test\.ts/);
  assert.match(standardTests, /src\/lib\/meal-draft\.test\.ts/);
  assert.match(workoutLogger, /getWorkoutDraft/);
  assert.match(workoutLogger, /saveWorkoutDraft/);
  assert.match(workoutLogger, /recoveryDraftKey/);
  assert.match(workoutRepository, /clearRecoveryDraft\(db, input\.recoveryDraftKey\)/);
  assert.match(drafts, /withExclusiveTransaction/);
  assert.match(drafts, /excluded\.updated_at >= app_settings\.updated_at/);
});

test('Programme continuity stays explicit, local-first, and adaptable to available time', () => {
  const workoutDetail = readFileSync(new URL('../src/app/workouts/[id].tsx', import.meta.url), 'utf8');
  assert.match(workoutPlan, /TRAINING_SPLITS\.map/);
  assert.match(workoutPlan, /routineStarterForProgram\(splitId, sessionIndex\)/);
  assert.match(workoutPlan, /previewShorterSession\(planned, timeBudget\)/);
  assert.doesNotMatch(workoutPlan, /exerciseLimitForSessionMinutes/);
  assert.match(workoutPlan, /Use shorter plan/);
  assert.match(workoutPlan, /Undo shorter plan/);
  assert.match(workoutPlan, /missedSessionPolicy/);
  assert.match(workoutRepository, /export async function reschedulePlannedWorkout/);
  assert.match(workoutDetail, /Move to tomorrow/);
  assert.match(workoutDetail, /Mark skipped/);
  assert.match(workoutDetail, /Plan next programme session/);
});

test('Meal no-match entry saves an editable private food through the SQLite catalog', () => {
  assert.match(mealLogger, /No database matches found/);
  assert.match(mealLogger, /Create private food/);
  assert.match(mealLogger, /catch \(cause\) \{[\s\S]*?foodSearchFailure\(cause[\s\S]*?setNoMatchQuery\(localItems\.length \? null : cleanQuery\)/);
  assert.match(lookupFailure, /still create a private food below/);
  assert.match(mealLogger, /savePrivateFood\(db, \{/);
  assert.match(mealLogger, /Save as private food/);
  assert.match(mealLogger, /Update private food/);
  assert.match(mealLogger, /source === 'custom'/);
  assert.match(privateFood, /withExclusiveTransaction\(db, async \(transactionDb\)/);
  assert.match(privateFood, /ON CONFLICT\(id\) DO UPDATE SET/);
  assert.match(privateFood, /last_used_at = excluded\.last_used_at/);
});

test('Meal search reports actual sources and keeps provider attribution concise', () => {
  const catalog = readFileSync(new URL('../src/lib/db/food-catalog.ts', import.meta.url), 'utf8');
  const openFoodFacts = readFileSync(new URL('../src/lib/db/open-food-facts.ts', import.meta.url), 'utf8');
  const serverSearch = readFileSync(new URL('../supabase/functions/_shared/open-food-facts-search.ts', import.meta.url), 'utf8');
  const edgeFunction = readFileSync(new URL('../supabase/functions/food-search/index.ts', import.meta.url), 'utf8');
  assert.match(mealLogger, /Your history and saved foods are ranked first/);
  assert.match(mealLogger, /sourceName\(item\.source\)/);
  assert.match(mealLogger, /Sources appear on each result/);
  assert.doesNotMatch(mealLogger, /Licensed FatSecret Platform results/);
  assert.match(catalog, /rankOpenFoodFactsProductsForSingapore\(response\.products/);
  assert.match(serverSearch, /https:\/\/search\.openfoodfacts\.org\/search/);
  assert.match(serverSearch, /method: 'POST'/);
  assert.match(catalog, /acceptedSources: \['open_food_facts'\]/);
  assert.match(edgeFunction, /acceptedSources\.includes\('open_food_facts'\)/);
  assert.match(edgeFunction, /source: 'open_food_facts', promise: searchOpenFoodFactsFoods\(clean\)/);
  assert.match(openFoodFacts, /countries_tags/);
  assert.match(openFoodFacts, /normalized === 'singapore'/);
});
