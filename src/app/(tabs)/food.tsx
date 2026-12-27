import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from '@/lib/db/database-context';
import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { AnimatedNumber, ScreenSkeleton } from '@/components/motion';
import { AppText, pressedFeedback, Button, Card, EmptyState, ProgressBar, Screen, ScreenHeading, SectionHeading, StatePanel } from '@/components/ui';
import { useScreenData } from '@/hooks/use-screen-data';
import { DailyFoodEntry, DailyFoodQuickAdd, type FoodSelection } from '@/components/daily-food-entry';
import { FoodCopyActions } from '@/components/food-copy-actions';
import { QuickMacros } from '@/components/quick-macros';
import { reconcileMealGapNotification } from '@/lib/notifications';
import {
  discardQueuedMealPhoto,
  addFoodCatalogItemsToDay,
  getDailyNutrition, listRecentFoodCopyDays, copyFoodHistoryToDay,
  listDailyFoodItems,
  getMealPhotoQueueSummary,
  markFoodCatalogItemUsed,
  processPendingMealPhotoJobs,
  retryQueuedMealPhotos,
  restoreDailyFoodItem,
  setNutritionDayState,
  undoDailyFoodMove,
  undoFoodCopy,
  type DailyFoodMove,
  type DailyFoodItem,
  type DailyFoodRemoval,
  type FoodCatalogItem,
} from '@/lib/db';
import type { NutritionDayState } from '@/lib/db/types';
import { dayRouteParams, historicalDateKey, shiftLocalDateKey, toLocalDateKey, formatTime } from '@/lib/time';
import { foodDayCalorieDisplay, foodDayMacroDisplay, UNKNOWN_INTAKE, type FoodDayMacroDisplay } from '@/lib/nutrition/food-day-display';
import {
  isPlausibleCompleteDay,
  MIN_PLAUSIBLE_COMPLETE_DAY_KCAL,
} from '@/lib/nutrition/adaptive-targets';
import { repeatChoices } from '@/lib/nutrition/food-copy';
import { controls, radii, spacing, typography, useJienTheme } from '@/theme';

function confirmNearEmptyDay(caloriesKcal: number): Promise<boolean> {
  if (isPlausibleCompleteDay(caloriesKcal)) return Promise.resolve(true);
  const message = `This day has ${Math.round(caloriesKcal).toLocaleString()} kcal logged. Complete days below ${MIN_PLAUSIBLE_COMPLETE_DAY_KCAL.toLocaleString()} kcal stay out of adaptive nutrition averages. Mark it complete anyway?`;
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm(message));
  return new Promise((resolve) => {
    Alert.alert(
      'Mark this day complete?',
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Mark complete', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

function MacroLine({ label, macro, color, compact = false }: { label: string; macro: FoodDayMacroDisplay; color: string; compact?: boolean }) {
  const { colors } = useJienTheme();
  const suffix = macro.target ? ` / ${macro.target}` : macro.logged === UNKNOWN_INTAKE ? '' : ' g';
  return (
    <View accessible role="group" accessibilityLabel={macro.accessibilityLabel} style={[styles.macroLine, compact && styles.macroLineCompact]}>
      <View style={styles.row}>
        <View style={styles.macroLabelRow}>
          <AppText style={[compact ? styles.macroLabelCompact : styles.macroLabel, compact && { color: colors.textMuted }]}>{label}</AppText>
          {!compact && macro.remaining ? (
            <AppText style={[styles.macroRemaining, { color: macro.remaining.over ? colors.warning : colors.textMuted }]}>{macro.remaining.text}</AppText>
          ) : null}
        </View>
        <AppText style={compact ? styles.macroAmountCompact : styles.macroAmount}>
          {macro.logged}<AppText style={[compact ? styles.macroAmountCompact : styles.macroAmount, styles.macroTarget, { color: colors.textMuted }]}>{suffix}</AppText>
        </AppText>
      </View>
      {macro.progress != null ? <ProgressBar value={macro.progress} color={color} /> : null}
    </View>
  );
}

function MacroCalorieSplit({ protein, carbs, fat }: { protein: number; carbs: number; fat: number }) {
  const { colors } = useJienTheme();
  const values = [protein * 4, carbs * 4, fat * 9];
  const total = values.reduce((sum, value) => sum + value, 0);
  return (
    <View style={styles.splitSection}>
      <View style={styles.row}><AppText style={styles.value}>Macro calorie split</AppText><AppText style={{ color: colors.textMuted }}>P / C / F</AppText></View>
      <View accessibilityLabel="Macro calorie split" style={[styles.splitTrack, { backgroundColor: colors.surfaceMuted }]}>
        {total > 0 ? (
          <>
            <View style={{ flex: values[0], backgroundColor: colors.success }} />
            <View style={{ flex: values[1], backgroundColor: colors.wood }} />
            <View style={{ flex: values[2], backgroundColor: colors.warning }} />
          </>
        ) : null}
      </View>
    </View>
  );
}

/** One logged food in the day's grouped list: name, portion and time, calories trailing. */
function FoodRow({ item, onPress }: { item: DailyFoodItem; onPress: () => void }) {
  const { colors } = useJienTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Edit ${item.name}, ${Math.round(item.caloriesKcal)} calories`}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [styles.foodRow, { borderColor: focused ? colors.accent : 'transparent' }, pressed && { backgroundColor: colors.surfaceMuted }]}
    >
      <View style={styles.flex}>
        <AppText numberOfLines={2} style={styles.foodName}>{item.name}</AppText>
        <AppText style={[styles.foodDetail, { color: colors.textMuted }]}>{Math.round(item.quantity * 100) / 100} {item.unit} · {formatTime(item.eatenAt)}</AppText>
      </View>
      <AppText style={[styles.foodCalories, { color: colors.textMuted }]}>{Math.round(item.caloriesKcal).toLocaleString()} kcal</AppText>
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

function dayStateLabel(dayState: NutritionDayState): string {
  return dayState === 'not_logged' ? 'Not logged' : dayState === 'complete' ? 'Complete' : 'Partial';
}

function dayStateNote(dayState: NutritionDayState, caloriesKcal: number): string {
  if (dayState === 'not_logged') return 'Intake counts as unknown, not zero.';
  if (dayState === 'partial') return 'Left out of adaptive nutrition until complete.';
  return isPlausibleCompleteDay(caloriesKcal)
    ? 'Counts in adaptive nutrition.'
    : `Left out of adaptive averages until ${MIN_PLAUSIBLE_COMPLETE_DAY_KCAL.toLocaleString()} kcal are logged.`;
}

type FoodUndo = { kind: 'copy' | 'add'; mealIds: string[]; dayLabel?: string } | { kind: 'remove'; removal: DailyFoodRemoval }
  | { kind: 'move'; move: DailyFoodMove };

export default function FoodScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { date, repeatTargetDate } = useLocalSearchParams<{ date?: string; repeatTargetDate?: string }>();
  const { colors } = useJienTheme();
  const todayKey = toLocalDateKey();
  const selectedDate = historicalDateKey(date, todayKey);
  const loader = useCallback(async () => {
    const [nutrition, photoQueue, items, days] = await Promise.all([
      getDailyNutrition(db, selectedDate),
      getMealPhotoQueueSummary(db),
      listDailyFoodItems(db, selectedDate),
      listRecentFoodCopyDays(db, shiftLocalDateKey(selectedDate, 1)),
    ]);
    return { nutrition, photoQueue, items, choices: repeatChoices(days, selectedDate) };
  }, [db, selectedDate]);
  const { data, error, loading, reload } = useScreenData(loader);
  const [queueBusy, setQueueBusy] = useState(false);
  const [queueMessage, setQueueMessage] = useState<string | null>(null);
  const [showNutritionDetails, setShowNutritionDetails] = useState(false);
  const [selection, setSelection] = useState<FoodSelection | null>(null);
  const [foodMessage, setFoodMessage] = useState<string | null>(null);
  // What the last message can undo. Any newer message replaces the offer, so Undo only ever
  // reverses that one action: the meals a copy or Quick add created (issues 129, 69), or the
  // food just removed (issue 85), or the food just moved to another day (issue 87).
  const [undo, setUndo] = useState<FoodUndo | null>(null);
  const [repeating, setRepeating] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const showFoodMessage = (message: string | null, nextUndo: FoodUndo | null = null) => {
    setFoodMessage(message);
    setUndo(nextUndo && (nextUndo.kind === 'remove' || nextUndo.kind === 'move' || nextUndo.mealIds.length) ? nextUndo : null);
  };
  const [dayStateBusy, setDayStateBusy] = useState(false);
  const [dayStateError, setDayStateError] = useState<string | null>(null);
  const [dayStateMessage, setDayStateMessage] = useState<string | null>(null);
  const [copyPickerOpen, setCopyPickerOpen] = useState(false);
  const [quickAddResetKey, setQuickAddResetKey] = useState(0);
  const addFood = (query = '') => router.push({ pathname: '/meals/new', params: { date: selectedDate, query } });
  const nutrition = data?.nutrition.date === selectedDate ? data.nutrition : null;
  const notLogged = nutrition?.dayState === 'not_logged';
  const calorieDisplay = foodDayCalorieDisplay({
    dayState: nutrition?.dayState ?? 'not_logged',
    caloriesKcal: nutrition?.totals.caloriesKcal ?? 0,
    targetKcal: nutrition?.target?.caloriesKcal ?? null,
  });
  const openDate = (nextDate: string) => {
    setSelection(null);
    showFoodMessage(null);
    setDayStateError(null);
    setDayStateMessage(null);
    router.replace({
      pathname: '/food',
      params: {
        ...dayRouteParams(nextDate, todayKey),
        ...(nextDate < todayKey ? { repeatTargetDate: selectedDate } : {}),
      },
    } as never);
  };

  const savedFastFood = async (foods: FoodCatalogItem[]) => {
    const mealIds = await addFoodCatalogItemsToDay(db, selectedDate, foods);
    showFoodMessage(`${foods.length} food${foods.length === 1 ? '' : 's'} added.`, { kind: 'add', mealIds });
    await reload();
    void Promise.all(foods.map((food) => markFoodCatalogItemUsed(db, food.id))).catch(() => undefined);
    void reconcileMealGapNotification(db).catch(() => undefined);
  };

  const refreshAfterFastWrite = (message: string, copiedMealIds: string[] | null = null) => {
    showFoodMessage(message, copiedMealIds ? { kind: 'copy', mealIds: copiedMealIds } : null);
    void reload();
    void reconcileMealGapNotification(db).catch(() => undefined);
  };

  const undoLast = async () => {
    if (!undo || undoBusy) return;
    setUndoBusy(true);
    try {
      if (undo.kind === 'move') {
        const result = await undoDailyFoodMove(db, undo.move);
        refreshAfterFastWrite(result === 'changed'
          ? `${undo.move.name} has changed since it was moved, so it stayed where it is.`
          : `${undo.move.name} is back on this day.`);
      } else if (undo.kind === 'remove') {
        const result = await restoreDailyFoodItem(db, undo.removal);
        refreshAfterFastWrite(result === 'changed'
          ? `${undo.removal.name} has changed since it was removed, so it was not put back. Add it again from Quick add.`
          : `${undo.removal.name} is back on this day.`);
      } else {
        const removed = await undoFoodCopy(db, undo.mealIds);
        refreshAfterFastWrite(undo.kind === 'add'
          ? `Removed. ${removed} food${removed === 1 ? '' : 's'} taken off ${undo.dayLabel ?? 'this day'}.`
          : `Copy undone. ${removed} food${removed === 1 ? '' : 's'} removed from this day.`);
      }
    } catch {
      // Keep the offer so a retry reverses the same rows; rows already reversed are skipped.
      setFoodMessage(undo.kind === 'move'
        ? `${undo.move.name} could not be moved back. Nothing changed. Try Undo again.`
        : undo.kind === 'remove'
        ? `${undo.removal.name} could not be put back. Nothing changed. Try Undo again.`
        : undo.kind === 'add'
          ? 'That food could not be removed. Try Undo again.'
          : 'The copy could not be undone. No food was removed. Try Undo copy again.');
    } finally { setUndoBusy(false); }
  };

  const toggleDayState = async () => {
    if (!nutrition || nutrition.dayState === 'not_logged') return;
    // Read the day again: a food added a moment ago may still be on its way
    // into the totals on screen, and the near-empty check must see it.
    const current = await getDailyNutrition(db, selectedDate);
    if (current.dayState === 'not_logged') return;
    const nextState = current.dayState === 'complete' ? 'partial' : 'complete';
    if (nextState === 'complete' && !await confirmNearEmptyDay(current.totals.caloriesKcal)) return;
    const qualifiesForAdaptiveAverages = isPlausibleCompleteDay(current.totals.caloriesKcal);
    setDayStateBusy(true);
    setDayStateError(null);
    setDayStateMessage(null);
    try {
      await setNutritionDayState(db, selectedDate, nextState);
      setDayStateMessage(nextState === 'complete'
        ? qualifiesForAdaptiveAverages
          ? 'Day marked complete. Its calorie and protein totals now count in adaptive nutrition.'
          : `Day marked complete. Its totals stay out of adaptive nutrition averages because fewer than ${MIN_PLAUSIBLE_COMPLETE_DAY_KCAL.toLocaleString()} kcal are logged.`
        : 'Day marked partial. Its calorie and protein totals no longer count in adaptive nutrition.');
      await reload();
    } catch (cause) {
      setDayStateError(cause instanceof Error ? cause.message : 'The food day status could not be changed.');
    } finally {
      setDayStateBusy(false);
    }
  };

  const retryQueuedPhotos = async () => {
    setQueueBusy(true);
    setQueueMessage(null);
    try {
      await retryQueuedMealPhotos(db);
      const result = await processPendingMealPhotoJobs(db);
      setQueueMessage(result.state === 'completed'
        ? 'A queued photo is ready to review.'
        : result.state === 'action_required'
          ? 'Photo analysis still needs account, consent, or server configuration attention.'
          : 'The photo remains queued on this device and will retry when a connection is available.');
      await reload();
    } catch (cause) {
      setQueueMessage(cause instanceof Error ? cause.message : 'Queued photos could not be retried.');
    } finally {
      setQueueBusy(false);
    }
  };

  const discardFailedPhoto = async () => {
    const jobId = data?.photoQueue.latestFailedId;
    if (!jobId) return;
    setQueueBusy(true);
    try {
      await discardQueuedMealPhoto(db, jobId);
      setQueueMessage('The failed queued photo was removed from this device.');
      await reload();
    } finally {
      setQueueBusy(false);
    }
  };

  const dayLabel = selectedDate === todayKey ? 'Today' : selectedDate === shiftLocalDateKey(todayKey, -1) ? 'Yesterday' : formatFoodDate(selectedDate);
  const target = nutrition?.target ?? null;
  const macros = nutrition ? {
    protein: foodDayMacroDisplay({ label: 'Protein', dayState: nutrition.dayState, grams: nutrition.totals.proteinG, targetG: target?.proteinG }),
    carbs: foodDayMacroDisplay({ label: 'Carbs', dayState: nutrition.dayState, grams: nutrition.totals.carbohydrateG, targetG: target?.carbohydrateG }),
    fat: foodDayMacroDisplay({ label: 'Fat', dayState: nutrition.dayState, grams: nutrition.totals.fatG, targetG: target?.fatG }),
  } : null;
  const calorieLabel = nutrition ? [
    'Calories',
    notLogged ? 'not logged' : target ? `${calorieDisplay.calories} of ${Math.round(target.caloriesKcal).toLocaleString()} kcal` : `${calorieDisplay.calories} kcal`,
    calorieDisplay.targetLine?.text ?? (target ? null : 'no target set'),
  ].filter(Boolean).join(', ') : 'Calories';

  return (
    <Screen footer={!selection ? <Button label="Add food" accessibilityLabel="Add food" icon="add-circle-outline" onPress={() => addFood()} /> : undefined}>
      <ScreenHeading
        title="Food"
        action={<Button label="My foods" accessibilityLabel="My foods" icon="library-outline" onPress={() => router.push('/foods' as never)} variant="secondary" />}
      />
      <View style={styles.dateNavigator}>
        <View style={styles.dateNavigatorRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous day" onPress={() => openDate(shiftLocalDateKey(selectedDate, -1))} style={({ pressed }) => [styles.dayButton, pressed && { backgroundColor: colors.surfaceMuted }]}>
            <Ionicons name="chevron-back" size={24} color={colors.accent} />
          </Pressable>
          <View style={styles.dateNavigatorLabel}>
            <AppText style={styles.dateLabel}>{dayLabel}</AppText>
            {dayLabel !== formatFoodDate(selectedDate) ? <AppText style={[styles.dateDetail, { color: colors.textMuted }]}>{formatFoodDate(selectedDate)}</AppText> : null}
          </View>
          {selectedDate < todayKey ? <Pressable accessibilityRole="button" accessibilityLabel="Next day" onPress={() => openDate(shiftLocalDateKey(selectedDate, 1))} style={({ pressed }) => [styles.dayButton, pressed && { backgroundColor: colors.surfaceMuted }]}>
            <Ionicons name="chevron-forward" size={24} color={colors.accent} />
          </Pressable> : <View style={styles.dayButtonSpace} />}
        </View>
        {selectedDate !== todayKey ? <Button label="Back to today" onPress={() => openDate(todayKey)} variant="secondary" /> : null}
      </View>
      {loading && !data ? <ScreenSkeleton layout="food" label="Loading food" /> : null}
      {error ? <StatePanel title="Food log unavailable" body={error} actionLabel="Try again" onAction={() => void reload()} /> : null}
      {loading && data && !nutrition ? <ScreenSkeleton layout="food" label="Loading this day" /> : null}
      {data && nutrition && macros ? (
        <>
          {data.photoQueue.readyCount > 0 && data.photoQueue.latestReadyId ? (
            <Card style={{ backgroundColor: colors.successSoft, borderColor: colors.success }}>
              <AppText style={styles.cardTitle}>{data.photoQueue.readyCount} photo result{data.photoQueue.readyCount === 1 ? '' : 's'} ready</AppText>
              <AppText style={{ color: colors.textMuted }}>Open the latest estimate, then review and edit every item before saving.</AppText>
              <Button label="Review latest result" onPress={() => router.push({ pathname: '/meals/new', params: { photoJob: data.photoQueue.latestReadyId! } })} variant="secondary" />
            </Card>
          ) : null}
          {data.photoQueue.pendingCount > 0 ? (
            <Card style={{ backgroundColor: colors.accentSoft, borderColor: colors.accent }}>
              <AppText style={styles.cardTitle}>{data.photoQueue.pendingCount} meal photo{data.photoQueue.pendingCount === 1 ? '' : 's'} waiting</AppText>
              <AppText style={{ color: colors.textMuted }}>Stored on this device and processed after your signed-in connection is ready.</AppText>
            </Card>
          ) : null}
          {data.photoQueue.actionRequiredCount > 0 ? (
            <Card style={{ backgroundColor: colors.warningSoft, borderColor: colors.warning }}>
              <AppText style={styles.cardTitle}>Queued photo needs attention</AppText>
              <AppText>{data.photoQueue.latestFailureMessage ?? 'Check sign-in, AI consent, or the server configuration, then try again.'}</AppText>
              <View style={styles.actionRow}>
                <Button label="Try again" onPress={() => void retryQueuedPhotos()} busy={queueBusy} variant="secondary" />
                <Button label="Remove photo" onPress={() => void discardFailedPhoto()} disabled={queueBusy} variant="quiet" />
              </View>
            </Card>
          ) : null}
          {queueMessage ? <Card style={{ backgroundColor: colors.surfaceMuted }}><AppText>{queueMessage}</AppText></Card> : null}

          {data.choices.length && !selection && !undo && !loading && !error ? (
            <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {data.choices.map((meal, index) => {
                const day = meal.eatenOn === todayKey ? 'Today'
                  : meal.eatenOn === shiftLocalDateKey(todayKey, -1) ? 'Yesterday' : formatFoodDate(meal.eatenOn);
                const summary = `${day}, ${formatTime(meal.eatenAt)} · ${meal.items.length} food${meal.items.length === 1 ? '' : 's'} · ${Math.round(meal.caloriesKcal)} kcal`;
                return (
                  <View key={meal.id}>
                    {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                    <Pressable accessibilityRole="button" disabled={repeating}
                      accessibilityLabel={`${meal.title === 'Repeat latest meal' ? 'Repeat ' + meal.name + ', latest meal' : meal.title + ', ' + meal.name}. ${summary}`}
                      accessibilityState={{ disabled: repeating, busy: repeating }}
                      style={({ pressed }) => [styles.repeatRow, (pressed || repeating) && pressedFeedback]}
                      onPress={async () => {
                        if (repeating) return;
                        setRepeating(true);
                        try {
                          const copy = await copyFoodHistoryToDay(db, {
                            mealId: meal.id, expectedItems: meal.items, targetDate: selectedDate,
                          });
                          showFoodMessage(`${meal.name} added.`, { kind: 'copy', mealIds: copy.mealIds });
                        } catch {
                          showFoodMessage('Could not repeat this meal. Check the food log and try again.');
                        } finally {
                          await reload();
                          setRepeating(false);
                        }
                      }}>
                      <Ionicons name="repeat-outline" size={22} color={colors.accent} />
                      <View style={styles.repeatText}>
                        <AppText style={[styles.repeatTitle, { color: colors.accent }]}>{meal.title}</AppText>
                        <AppText>{meal.name}</AppText>
                        <AppText style={[styles.repeatSummary, { color: colors.textMuted }]}>{summary}</AppText>
                      </View>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ) : null}
          <View style={[styles.group, styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View accessible role="group" accessibilityLabel={calorieLabel} style={styles.calorieBlock}>
              <View style={styles.calorieLine}>
                <View style={styles.calorieValue}>
                  {notLogged ? <AppText style={styles.calories}>{calorieDisplay.calories}</AppText> : <AnimatedNumber style={styles.calories} value={nutrition.totals.caloriesKcal} format={amount => Math.round(amount).toLocaleString()} />}
                  <AppText style={[styles.calorieUnit, { color: colors.textMuted }]}>{target ? `of ${Math.round(target.caloriesKcal).toLocaleString()} kcal` : 'kcal · no target set'}</AppText>
                </View>
                {calorieDisplay.targetLine ? (
                  <AppText style={[styles.calorieLeft, { color: calorieDisplay.targetLine.over ? colors.warning : colors.textMuted }]}>{calorieDisplay.targetLine.text}</AppText>
                ) : null}
              </View>
              {calorieDisplay.showProgress && target ? <ProgressBar value={nutrition.totals.caloriesKcal / target.caloriesKcal} color={calorieDisplay.targetLine?.over ? colors.warning : colors.accent} /> : null}
            </View>
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <View style={styles.macroSummary}>
              <MacroLine label="Protein" macro={macros.protein} color={colors.success} />
              <View style={styles.macroPair}>
                <MacroLine label="Carbs" macro={macros.carbs} color={colors.wood} compact />
                <MacroLine label="Fat" macro={macros.fat} color={colors.warning} compact />
              </View>
            </View>
            {target ? null : <Button label="Set macro targets" onPress={() => router.push('/settings/macros')} variant="secondary" />}
          </View>
          <View style={styles.details}>
            <Button
              label={showNutritionDetails ? 'Hide nutrition details' : 'Nutrition details'}
              icon={showNutritionDetails ? 'chevron-up-outline' : 'chevron-down-outline'}
              onPress={() => setShowNutritionDetails((visible) => !visible)}
              expanded={showNutritionDetails}
              variant="quiet"
            />
            {showNutritionDetails ? (
              <View style={styles.nutritionDetails}>
                <MacroCalorieSplit protein={nutrition.totals.proteinG} carbs={nutrition.totals.carbohydrateG} fat={nutrition.totals.fatG} />
                {target ? <AppText style={{ color: colors.textMuted }}>Targets use your profile and goal. You can edit them at any time.</AppText> : null}
                {target ? <Button label="Edit macro targets" onPress={() => router.push('/settings/macros')} variant="quiet" /> : null}
              </View>
            ) : null}
          </View>

          <View style={styles.section}>
            <View style={styles.groupHeader}>
              <AppText role="heading" aria-level={2} style={[styles.groupTitle, { color: colors.textMuted }]}>Daily food log</AppText>
              {data.items.length ? <AppText style={[styles.groupTitle, { color: colors.textMuted }]}>{data.items.length} item{data.items.length === 1 ? '' : 's'}</AppText> : null}
            </View>
            {data.items.length === 0 ? (
              <View style={[styles.group, styles.emptyGroup, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <AppText style={[styles.emptyText, { color: colors.textMuted }]}>No food logged</AppText>
              </View>
            ) : (
              <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {data.items.map((item, index) => (
                  <View key={item.id}>
                    {index > 0 ? <View style={[styles.divider, styles.rowDivider, { backgroundColor: colors.border }]} /> : null}
                    <FoodRow item={item} onPress={() => setSelection({ kind: 'logged', food: item })} />
                  </View>
                ))}
              </View>
            )}
            {foodMessage ? <AppText accessibilityLiveRegion="polite" style={styles.message}>{foodMessage}</AppText> : null}
            {foodMessage && undo ? <View style={styles.actionRow}>
              <Button label={undo.kind === 'copy' ? 'Undo copy' : 'Undo'} variant="secondary"
                busy={undoBusy} onPress={() => void undoLast()} />
            </View> : null}
          </View>

          {copyPickerOpen ? null : (
            <DailyFoodQuickAdd key={selectedDate} refreshKey={data.items.length} resetKey={quickAddResetKey} onSelect={setSelection}
              onQuickAdd={(food) => savedFastFood([food])} onMultiAdd={savedFastFood} onMore={addFood}
              onActionStart={() => showFoodMessage(null)} />
          )}
          <FoodCopyActions key={`copy-${selectedDate}-${data.items.length}`} date={selectedDate}
            onCopied={refreshAfterFastWrite} onOpenChange={setCopyPickerOpen} />
          <QuickMacros date={selectedDate} onSaved={(message) => refreshAfterFastWrite(message)} />

          <View
            accessibilityLabel={`Food day status: ${dayStateLabel(nutrition.dayState)}`}
            style={[styles.group, styles.dayState, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <View style={styles.dayStateHeader}>
              <Ionicons
                name={nutrition.dayState === 'complete' ? 'checkmark-circle' : nutrition.dayState === 'partial' ? 'ellipse-outline' : 'remove-circle-outline'}
                size={22}
                color={nutrition.dayState === 'complete' ? colors.success : colors.textMuted}
              />
              <View style={styles.dayStateCopy}>
                <AppText style={styles.dayStateTitle}>{dayStateLabel(nutrition.dayState)}</AppText>
                <AppText style={[styles.foodDetail, { color: colors.textMuted }]}>{dayStateNote(nutrition.dayState, nutrition.totals.caloriesKcal)}</AppText>
              </View>
              {nutrition.dayState !== 'not_logged' ? (
                <Button
                  label={nutrition.dayState === 'complete' ? 'Mark day partial' : 'Mark day complete'}
                  onPress={() => void toggleDayState()}
                  busy={dayStateBusy}
                  variant="secondary"
                />
              ) : null}
            </View>
            {dayStateMessage ? <AppText accessibilityLiveRegion="polite">{dayStateMessage}</AppText> : null}
            {dayStateError ? (
              <AppText accessibilityLiveRegion="assertive" style={{ color: colors.danger }}>
                {dayStateError} Try again.
              </AppText>
            ) : null}
          </View>
        </>
      ) : null}
      {selection ? <DailyFoodEntry key={selection.kind + selection.food.id} selection={selection} date={selectedDate}
        onClose={() => setSelection(null)}
        onSaved={(message, removal, move) => {
          setSelection(null); setQuickAddResetKey((current) => current + 1);
          showFoodMessage(message, removal ? { kind: 'remove', removal } : move ? { kind: 'move', move } : null); void reload();
          void reconcileMealGapNotification(db).catch(() => undefined);
        }}
        onLoggedAgain={(message, mealIds) => {
          setSelection(null); setQuickAddResetKey((current) => current + 1);
          showFoodMessage(message, { kind: 'add', mealIds, dayLabel: 'today' }); void reload();
          void reconcileMealGapNotification(db).catch(() => undefined);
        }}
        onDetails={(mealId) => {
          setSelection(null);
          router.push({
            pathname: '/meals/[id]',
            params: { id: mealId, repeatDate: selectedDate, repeatTargetDate },
          });
        }} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  dayButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill },
  dayButtonSpace: { width: 48 },
  repeatRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, minHeight: controls.minimumTouchTarget },
  repeatText: { flex: 1, minWidth: 0 },
  repeatTitle: { fontWeight: '600' },
  repeatSummary: { ...typography.label, fontVariant: ['tabular-nums'] },
  dateNavigator: { gap: spacing.xs },
  dateNavigatorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dateNavigatorLabel: { flex: 1, minWidth: 0, alignItems: 'center' },
  dateLabel: { ...typography.bodyLarge, fontWeight: '600' },
  dateDetail: { ...typography.label },
  group: { borderRadius: radii.card, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  hero: { padding: spacing.lg, gap: spacing.lg },
  calorieBlock: { gap: spacing.sm },
  calorieLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.md },
  calorieValue: { flexShrink: 1, minWidth: 0 },
  calories: { ...typography.display, fontWeight: '700', fontVariant: ['tabular-nums'] },
  calorieUnit: { ...typography.label },
  calorieLeft: { ...typography.bodyLarge, fontWeight: '500', fontVariant: ['tabular-nums'], paddingBottom: spacing.xxs },
  divider: { height: StyleSheet.hairlineWidth },
  rowDivider: { marginLeft: spacing.md },
  macroSummary: { gap: spacing.md },
  macroPair: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  macroLine: { gap: spacing.xs },
  macroLineCompact: { flexGrow: 1, flexBasis: 120, minWidth: 0 },
  macroLabel: { fontWeight: '600' },
  macroLabelCompact: { ...typography.label, fontWeight: '500' },
  macroAmount: { fontWeight: '600', fontVariant: ['tabular-nums'] },
  macroAmountCompact: { ...typography.label, fontWeight: '600', fontVariant: ['tabular-nums'] },
  macroTarget: { fontWeight: '400' },
  macroLabelRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.xs, flexShrink: 1, minWidth: 0 },
  macroRemaining: { ...typography.label, fontVariant: ['tabular-nums'] },
  details: { gap: spacing.sm },
  splitSection: { gap: spacing.xs, marginTop: spacing.xs },
  splitTrack: { height: 12, borderRadius: radii.pill, overflow: 'hidden', flexDirection: 'row' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  section: { gap: spacing.xs },
  groupHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', gap: spacing.md, paddingHorizontal: spacing.md },
  groupTitle: { ...typography.label, fontWeight: '600' },
  emptyGroup: { minHeight: 56, alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  emptyText: { textAlign: 'center' },
  foodRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderWidth: 2, borderRadius: radii.control },
  foodName: { fontWeight: '500' },
  foodDetail: { ...typography.label },
  foodCalories: { fontVariant: ['tabular-nums'] },
  message: { paddingHorizontal: spacing.md, paddingTop: spacing.xs },
  dayState: { padding: spacing.md, gap: spacing.sm },
  dayStateHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  dayStateCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0 },
  dayStateTitle: { fontWeight: '600' },
  cardTitle: { ...typography.bodyLarge, fontWeight: '700' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  value: { fontWeight: '700' },
  flex: { flex: 1, minWidth: 0 },
  nutritionDetails: { gap: spacing.sm },
});

function formatFoodDate(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    .format(new Date(`${dateKey}T12:00:00`));
}
