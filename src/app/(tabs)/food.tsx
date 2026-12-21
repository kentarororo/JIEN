import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from '@/lib/db/database-context';
import { useCallback, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { AnimatedNumber, ScreenSkeleton } from '@/components/motion';
import { AppText, Button, Card, EmptyState, ProgressBar, Screen, ScreenHeading, SectionHeading, StatePanel } from '@/components/ui';
import { useScreenData } from '@/hooks/use-screen-data';
import { DailyFoodEntry, DailyFoodQuickAdd, type FoodSelection } from '@/components/daily-food-entry';
import { FoodCopyActions } from '@/components/food-copy-actions';
import { QuickMacros } from '@/components/quick-macros';
import { reconcileMealGapNotification } from '@/lib/notifications';
import {
  discardQueuedMealPhoto,
  addFoodCatalogItemsToDay,
  getDailyNutrition,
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
  type DailyFoodRemoval,
  type FoodCatalogItem,
} from '@/lib/db';
import { dayRouteParams, historicalDateKey, shiftLocalDateKey, toLocalDateKey, formatTime } from '@/lib/time';
import { foodDayCalorieDisplay, foodDayMacroText, UNKNOWN_INTAKE } from '@/lib/nutrition/food-day-display';
import {
  isPlausibleCompleteDay,
  MIN_PLAUSIBLE_COMPLETE_DAY_KCAL,
} from '@/lib/nutrition/adaptive-targets';
import { radii, spacing, typography, useJienTheme } from '@/theme';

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

function Macro({ label, value, target, color, notLogged = false }: { label: string; value: number; target?: number; color?: string; notLogged?: boolean }) {
  const remaining = target == null || notLogged ? null : target - value;
  return (
    <View style={styles.macro}>
      <View style={styles.row}><AppText>{label}</AppText><AppText style={styles.value}>{notLogged ? UNKNOWN_INTAKE : Math.round(value)}{target ? ` / ${Math.round(target)}` : ''} g</AppText></View>
      {notLogged ? null : <ProgressBar value={target ? value / target : 0} color={color} />}
      {remaining != null ? <AppText style={styles.remaining}>{remaining >= 0 ? `${Math.round(remaining)} g remaining` : `${Math.abs(Math.round(remaining))} g over`}</AppText> : null}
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

function MacroSnapshot({ label, value, grams }: { label: string; value: string; grams: number | null }) {
  const { colors } = useJienTheme();
  return (
    <View style={[styles.macroSnapshot, { backgroundColor: colors.surfaceMuted }]}>
      <AppText style={[styles.snapshotLabel, { color: colors.textMuted }]}>{label}</AppText>
      {grams == null
        ? <AppText style={styles.snapshotValue}>{value}</AppText>
        : <AnimatedNumber style={styles.snapshotValue} value={grams} format={(amount) => `${Math.round(amount)} g`} />}
    </View>
  );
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
    const [nutrition, photoQueue, items] = await Promise.all([
      getDailyNutrition(db, selectedDate),
      getMealPhotoQueueSummary(db),
      listDailyFoodItems(db, selectedDate),
    ]);
    return { nutrition, photoQueue, items };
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

  return (
    <Screen footer={!selection ? <Button label="Add food" accessibilityLabel="Add food" icon="add-circle-outline" onPress={() => addFood()} /> : undefined}>
      <ScreenHeading
        title="Food"
        eyebrow={selectedDate === todayKey ? 'Today' : formatFoodDate(selectedDate)}
        action={<View style={styles.actionRow}>
          <Button label="My foods" accessibilityLabel="My foods" icon="library-outline" onPress={() => router.push('/foods' as never)} variant="secondary" />
          <Button label="Add food" accessibilityLabel="Add food from header" onPress={() => addFood()} variant="quiet" />
        </View>}
      />
      <Card style={[styles.dateNavigator, { backgroundColor: colors.surfaceMuted }]}>
        <View style={styles.dateNavigatorRow}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous day" onPress={() => openDate(shiftLocalDateKey(selectedDate, -1))} style={({ pressed }) => [styles.dayButton, { borderColor: colors.border }, pressed && styles.pressed]}>
            <Ionicons name="chevron-back" size={24} color={colors.accent} />
          </Pressable>
          <View style={styles.dateNavigatorLabel}>
            <AppText style={styles.mealName}>{selectedDate === todayKey ? 'Today' : selectedDate === shiftLocalDateKey(todayKey, -1) ? 'Yesterday' : formatFoodDate(selectedDate)}</AppText>
            <AppText style={{ color: colors.textMuted }}>{formatFoodDate(selectedDate)}</AppText>
          </View>
          {selectedDate < todayKey ? <Pressable accessibilityRole="button" accessibilityLabel="Next day" onPress={() => openDate(shiftLocalDateKey(selectedDate, 1))} style={({ pressed }) => [styles.dayButton, { borderColor: colors.border }, pressed && styles.pressed]}>
            <Ionicons name="chevron-forward" size={24} color={colors.accent} />
          </Pressable> : <View style={styles.dayButtonSpace} />}
        </View>
        {selectedDate !== todayKey ? <Button label="Back to today" onPress={() => openDate(todayKey)} variant="secondary" /> : null}
      </Card>
      {loading && !data ? <ScreenSkeleton layout="food" label="Loading food" /> : null}
      {error ? <StatePanel title="Food log unavailable" body={error} actionLabel="Try again" onAction={() => void reload()} /> : null}
      {loading && data && !nutrition ? <ScreenSkeleton layout="food" label="Loading this day" /> : null}
      {data && nutrition ? (
        <>
          {data.photoQueue.readyCount > 0 && data.photoQueue.latestReadyId ? (
            <Card style={{ backgroundColor: colors.successSoft, borderColor: colors.success }}>
              <AppText style={styles.mealName}>{data.photoQueue.readyCount} photo result{data.photoQueue.readyCount === 1 ? '' : 's'} ready</AppText>
              <AppText style={{ color: colors.textMuted }}>Open the latest estimate, then review and edit every item before saving.</AppText>
              <Button label="Review latest result" onPress={() => router.push({ pathname: '/meals/new', params: { photoJob: data.photoQueue.latestReadyId! } })} variant="secondary" />
            </Card>
          ) : null}
          {data.photoQueue.pendingCount > 0 ? (
            <Card style={{ backgroundColor: colors.accentSoft, borderColor: colors.accent }}>
              <AppText style={styles.mealName}>{data.photoQueue.pendingCount} meal photo{data.photoQueue.pendingCount === 1 ? '' : 's'} waiting</AppText>
              <AppText style={{ color: colors.textMuted }}>Stored on this device and processed after your signed-in connection is ready.</AppText>
            </Card>
          ) : null}
          {data.photoQueue.actionRequiredCount > 0 ? (
            <Card style={{ backgroundColor: colors.warningSoft, borderColor: colors.warning }}>
              <AppText style={styles.mealName}>Queued photo needs attention</AppText>
              <AppText>{data.photoQueue.latestFailureMessage ?? 'Check sign-in, AI consent, or the server configuration, then try again.'}</AppText>
              <View style={styles.actionRow}>
                <Button label="Try again" onPress={() => void retryQueuedPhotos()} busy={queueBusy} variant="secondary" />
                <Button label="Remove photo" onPress={() => void discardFailedPhoto()} disabled={queueBusy} variant="quiet" />
              </View>
            </Card>
          ) : null}
          {queueMessage ? <Card style={{ backgroundColor: colors.surfaceMuted }}><AppText>{queueMessage}</AppText></Card> : null}
          <Card>
            <View style={styles.calorieLine}>
              <View style={styles.calorieValue}><AppText style={[styles.kicker, { color: colors.textMuted }]}>CALORIES</AppText>{nutrition.dayState === 'not_logged'
                ? <AppText style={styles.calories}>{calorieDisplay.calories}</AppText>
                : <AnimatedNumber style={styles.calories} value={nutrition.totals.caloriesKcal} />}
              <AppText style={{ color: colors.textMuted }}>{nutrition.target ? `of ${Math.round(nutrition.target.caloriesKcal).toLocaleString()} kcal` : 'No target set'}</AppText></View>
              {calorieDisplay.targetLine && nutrition.target ? <View style={styles.calorieValue}>
                <AnimatedNumber style={[styles.calories, { color: calorieDisplay.targetLine.over ? colors.warning : colors.textMuted }]} value={Math.abs(Math.round(nutrition.target.caloriesKcal - nutrition.totals.caloriesKcal))} />
                <AppText style={{ color: colors.textMuted }}>{calorieDisplay.targetLine.over ? 'kcal above target' : 'kcal below target'}</AppText>
              </View> : null}
            </View>
            {calorieDisplay.showProgress ? <ProgressBar value={nutrition.target ? nutrition.totals.caloriesKcal / nutrition.target.caloriesKcal : 0} /> : null}
            <View style={styles.macroSummary}>
              <MacroSnapshot label="Protein" value={foodDayMacroText(nutrition.dayState, nutrition.totals.proteinG)} grams={nutrition.dayState === 'not_logged' ? null : nutrition.totals.proteinG} />
              <MacroSnapshot label="Carbs" value={foodDayMacroText(nutrition.dayState, nutrition.totals.carbohydrateG)} grams={nutrition.dayState === 'not_logged' ? null : nutrition.totals.carbohydrateG} />
              <MacroSnapshot label="Fat" value={foodDayMacroText(nutrition.dayState, nutrition.totals.fatG)} grams={nutrition.dayState === 'not_logged' ? null : nutrition.totals.fatG} />
            </View>
            <Button
              label={showNutritionDetails ? 'Hide nutrition details' : 'Nutrition details'}
              icon={showNutritionDetails ? 'chevron-up-outline' : 'chevron-down-outline'}
              onPress={() => setShowNutritionDetails((visible) => !visible)}
              expanded={showNutritionDetails}
              variant="quiet"
            />
            {showNutritionDetails ? (
              <View style={styles.nutritionDetails}>
                <Macro label="Protein" value={nutrition.totals.proteinG} target={nutrition.target?.proteinG} color={colors.success} notLogged={notLogged} />
                <Macro label="Carbs" value={nutrition.totals.carbohydrateG} target={nutrition.target?.carbohydrateG} color={colors.wood} notLogged={notLogged} />
                <Macro label="Fat" value={nutrition.totals.fatG} target={nutrition.target?.fatG} color={colors.warning} notLogged={notLogged} />
                <MacroCalorieSplit protein={nutrition.totals.proteinG} carbs={nutrition.totals.carbohydrateG} fat={nutrition.totals.fatG} />
                {nutrition.target ? <AppText style={{ color: colors.textMuted }}>Targets use your profile and goal. You can edit them at any time.</AppText> : null}
                <Button label={nutrition.target ? 'Edit macro targets' : 'Set macro targets'} onPress={() => router.push('/settings/macros')} variant="secondary" />
              </View>
            ) : null}
          </Card>

          <Card
            accessibilityLabel={`Food day status: ${nutrition.dayState === 'not_logged' ? 'Not logged' : nutrition.dayState === 'complete' ? 'Complete' : 'Partial'}`}
            style={{
              backgroundColor: nutrition.dayState === 'complete' ? colors.successSoft : colors.surface,
              borderColor: nutrition.dayState === 'complete' ? colors.success : colors.border,
            }}
          >
            <View style={styles.dayStateHeader}>
              <View style={styles.flex}>
                <AppText style={[styles.kicker, { color: colors.textMuted }]}>FOOD DAY STATUS</AppText>
                <AppText style={styles.mealName}>
                  {nutrition.dayState === 'not_logged' ? 'Not logged' : nutrition.dayState === 'complete' ? 'Complete' : 'Partial'}
                </AppText>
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
            <AppText style={{ color: colors.textMuted }}>
              {nutrition.dayState === 'not_logged'
                ? 'No food is recorded for this day. Adaptive nutrition treats the intake as unknown, not zero.'
                : nutrition.dayState === 'complete'
                  ? isPlausibleCompleteDay(nutrition.totals.caloriesKcal)
                    ? 'This day’s calorie and protein totals count in adaptive nutrition.'
                    : `This day is marked complete, but its totals stay out of adaptive nutrition averages until at least ${MIN_PLAUSIBLE_COMPLETE_DAY_KCAL.toLocaleString()} kcal are logged.`
                  : 'This day’s calorie and protein totals stay out of adaptive nutrition until the log is complete.'}
            </AppText>
            {dayStateMessage ? <AppText accessibilityLiveRegion="polite">{dayStateMessage}</AppText> : null}
            {dayStateError ? (
              <AppText accessibilityLiveRegion="assertive" style={{ color: colors.danger }}>
                {dayStateError} Try again.
              </AppText>
            ) : null}
          </Card>

          {copyPickerOpen ? null : (
            <DailyFoodQuickAdd key={selectedDate} refreshKey={data.items.length} resetKey={quickAddResetKey} onSelect={setSelection}
              onQuickAdd={(food) => savedFastFood([food])} onMultiAdd={savedFastFood} onMore={addFood}
              onActionStart={() => showFoodMessage(null)} />
          )}
          <FoodCopyActions key={`copy-${selectedDate}-${data.items.length}`} date={selectedDate}
            onCopied={refreshAfterFastWrite} onOpenChange={setCopyPickerOpen} />
          <QuickMacros date={selectedDate} onSaved={(message) => refreshAfterFastWrite(message)} />
          {foodMessage ? <AppText accessibilityLiveRegion="polite">{foodMessage}</AppText> : null}
          {foodMessage && undo ? <View style={styles.actionRow}>
            <Button label={undo.kind === 'copy' ? 'Undo copy' : 'Undo'} variant="secondary"
              busy={undoBusy} onPress={() => void undoLast()} />
          </View> : null}
          <SectionHeading title="Daily food log" detail={`${data.items.length} item${data.items.length === 1 ? '' : 's'} · Tap an item to adjust its portion`} />
          {data.items.length === 0 ? <EmptyState message="No food logged" /> : null}
          <View style={styles.list}>
            {data.items.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${item.name}, ${Math.round(item.caloriesKcal)} calories`}
                onPress={() => setSelection({ kind: 'logged', food: item })}
                style={({ pressed }) => [styles.mealPressable, pressed && styles.pressed]}
              >
                <Card>
                  <View style={styles.mealRow}>
                    <View style={styles.flex}><AppText style={styles.mealName}>{item.name}</AppText><AppText style={{ color: colors.textMuted }}>{Math.round(item.quantity * 100) / 100} {item.unit} · {formatTime(item.eatenAt)}</AppText></View>
                    <View style={styles.mealTotal}><AppText style={styles.value}>{Math.round(item.caloriesKcal)} kcal</AppText><Ionicons name="chevron-forward" size={18} color={colors.textMuted} /></View>
                  </View>
                  <AppText style={{ color: colors.textMuted }}>P {Math.round(item.proteinG)} g · C {Math.round(item.carbohydrateG)} g · F {Math.round(item.fatG)} g</AppText>
                </Card>
              </Pressable>
            ))}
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
  dayButton: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radii.control, borderWidth: StyleSheet.hairlineWidth },
  dayButtonSpace: { width: 48 },
  dateNavigator: { gap: spacing.xs },
  dateNavigatorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dateNavigatorLabel: { flex: 1, minWidth: 0, alignItems: 'center' },
  calorieLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: spacing.md },
  calorieValue: { flex: 1, minWidth: 0 },
  kicker: { ...typography.caption, fontWeight: '700', letterSpacing: 0.7 },
  calories: { ...typography.display, fontWeight: '700' },
  macro: { gap: spacing.xs },
  remaining: { ...typography.caption, opacity: 0.7, textAlign: 'right' },
  splitSection: { gap: spacing.xs, marginTop: spacing.xs },
  splitTrack: { height: 12, borderRadius: radii.pill, overflow: 'hidden', flexDirection: 'row' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  dayStateHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  value: { fontWeight: '700' },
  flex: { flex: 1, minWidth: 0 },
  macroSummary: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  macroSnapshot: { flexGrow: 1, flexBasis: 80, minWidth: 80, borderRadius: radii.control, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  snapshotLabel: { ...typography.caption, fontWeight: '600' },
  snapshotValue: { ...typography.bodyLarge, fontWeight: '700', fontVariant: ['tabular-nums'] },
  nutritionDetails: { gap: spacing.sm },
  list: { gap: spacing.sm },
  mealName: { ...typography.bodyLarge, fontWeight: '700' },
  mealPressable: { minHeight: 44 },
  mealRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  mealTotal: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  pressed: { opacity: 0.68 },
});

function formatFoodDate(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    .format(new Date(`${dateKey}T12:00:00`));
}
