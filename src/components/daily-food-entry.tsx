import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSQLiteContext } from '@/lib/db/database-context';
import { AppText, Button, Card, Field, Pill, ScreenHeading, StatePanel } from '@/components/ui';
import {
  changeDailyFoodPortion, findUsualFoodServing, markFoodCatalogItemUsed, moveDailyFoodItem, removeDailyFoodItem, saveMeal, searchLocalFoodCatalog,
  type DailyFoodItem, type DailyFoodMove, type DailyFoodRemoval, type FoodCatalogItem,
} from '@/lib/db';
import { buildFoodAgainMeal } from '@/lib/nutrition/food-copy';
import { foodMoveDayLabel, foodMoveDays } from '@/lib/nutrition/food-day-display';
import { localTimestampForDate, toLocalDateKey } from '@/lib/time';
import { checkPortion } from '@/lib/nutrition/portion-check';
import { convertServingQuantity, multipliedPortion, parsePortionQuantity, PORTION_MULTIPLIERS, portionChipLabel, portionReference, servingScale, servingUnitOptions } from '@/lib/nutrition/serving';
import { radii, spacing, typography, useJienTheme } from '@/theme';

export type FoodSelection = { kind: 'logged'; food: DailyFoodItem } | { kind: 'catalog'; food: FoodCatalogItem };

export function DailyFoodQuickAdd({ onSelect, onQuickAdd, onMultiAdd, onMore, onActionStart, refreshKey, resetKey }: {
  onSelect: (selection: FoodSelection) => void;
  onQuickAdd: (food: FoodCatalogItem) => Promise<void>;
  onMultiAdd: (foods: FoodCatalogItem[]) => Promise<void>;
  onMore: (query: string) => void;
  onActionStart?: () => void;
  refreshKey?: number;
  resetKey?: number;
}) {
  const db = useSQLiteContext();
  const { colors } = useJienTheme();
  const [query, setQuery] = useState('');
  const [foods, setFoods] = useState<FoodCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);
  const previousResetKey = useRef(resetKey);
  useEffect(() => {
    if (previousResetKey.current === resetKey) return;
    previousResetKey.current = resetKey;
    setQuery('');
    setSelectedIds([]);
  }, [resetKey]);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSelectedIds([]);
    const timer = setTimeout(() => {
      void searchLocalFoodCatalog(db, query, query.trim() ? 8 : 6).then((rows) => {
        if (active) setFoods(rows);
      }).catch(() => {
        if (active) { setFoods([]); setError('Saved foods could not be loaded. You can still add food below.'); }
      }).finally(() => { if (active) setLoading(false); });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [db, query, refreshKey]);
  const toggle = (id: string) => setSelectedIds((current) => current.includes(id)
    ? current.filter((value) => value !== id)
    : [...current, id]);
  const quickAdd = async (food: FoodCatalogItem) => {
    onActionStart?.();
    setSavingId(food.id); setError(null);
    try { await onQuickAdd(food); setQuery(''); } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The food could not be added. Try again.');
    } finally { setSavingId(null); }
  };
  const multiAdd = async () => {
    const selected = foods.filter((food) => selectedIds.includes(food.id));
    if (!selected.length) return;
    onActionStart?.();
    setSavingId('multi'); setError(null);
    try { await onMultiAdd(selected); setSelectedIds([]); setQuery(''); } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The selected foods could not be added. Try again.');
    } finally { setSavingId(null); }
  };
  return <Card>
    <Field label="Quick add" placeholder="Search saved foods" value={query} onChangeText={setQuery} returnKeyType="search" onSubmitEditing={() => onMore(query)} />
    {error ? <AppText accessibilityRole="alert" style={{ color: colors.danger }}>{error}</AppText> : null}
    {loading ? <AppText style={{ color: colors.textMuted }}>Finding saved foods…</AppText> : foods.length ? <>
      <AppText style={{ color: colors.textMuted }}>{query.trim() ? 'Your matches first' : 'Recent & frequent for this time of day'}</AppText>
      <View style={styles.suggestionList}>{foods.map((food) => {
        const selected = selectedIds.includes(food.id);
        return <View key={food.id} style={[styles.suggestionRow, { borderColor: colors.border }]}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityLabel={`Select ${food.name}`}
            accessibilityState={{ checked: selected }}
            onPress={() => toggle(food.id)}
            style={({ pressed }) => [styles.suggestionChoice, pressed && styles.pressed]}
          >
            <View style={[styles.check, { borderColor: selected ? colors.accent : colors.border, backgroundColor: selected ? colors.accent : 'transparent' }]}>
              {selected ? <AppText style={{ color: colors.textOnAccent }}>✓</AppText> : null}
            </View>
            <View style={styles.suggestionCopy}>
              <AppText style={styles.suggestionName}>{food.name}{food.brand ? ` · ${food.brand}` : ''}</AppText>
              <AppText style={{ color: colors.textMuted }}>{food.servingQuantity} {food.servingUnit} · {Math.round(food.caloriesKcal)} kcal{food.isFromHistory ? ' · last logged portion' : ''}</AppText>
            </View>
          </Pressable>
          <View style={styles.suggestionActions}>
            <Button label={`Add ${food.name}`} accessibilityLabel={`Add ${food.name}`} variant="secondary"
              busy={savingId === food.id} disabled={savingId != null} onPress={() => void quickAdd(food)} />
            <Button label="Portion" accessibilityLabel={`Adjust ${food.name} portion`} variant="quiet"
              disabled={savingId != null} onPress={() => { onActionStart?.(); onSelect({ kind: 'catalog', food }); }} />
          </View>
        </View>;
      })}</View>
      {selectedIds.length ? <Button label={`Add ${selectedIds.length} selected food${selectedIds.length === 1 ? '' : 's'}`}
        busy={savingId === 'multi'} disabled={savingId != null} onPress={() => void multiAdd()} /> : null}
    </> : <AppText style={{ color: colors.textMuted }}>No saved matches. Search online or enter a new food.</AppText>}
    <Button label="More foods, barcode or photo" variant="secondary" onPress={() => onMore(query)} />
  </Card>;
}

/** Mount a fresh sheet per selection so portions and confirmation cannot leak between items. */
export function DailyFoodEntry({ selection, date, onClose, onSaved, onLoggedAgain, onDetails }: {
  selection: FoodSelection; date: string; onClose: () => void;
  /** A removal or a move hands back what it changed, so the day can offer Undo (issues 85, 87). */
  onSaved: (message: string, removal?: DailyFoodRemoval, move?: DailyFoodMove) => void;
  /** Log again hands back the new entry, so the day can offer Undo (issue 142). */
  onLoggedAgain?: (message: string, mealIds: string[]) => void;
  onDetails: (mealId: string) => void;
}) {
  const db = useSQLiteContext();
  const { colors } = useJienTheme();
  const originalQuantity = selection.kind === 'logged' ? selection.food.quantity : selection.food.servingQuantity;
  const originalUnit = selection.kind === 'logged' ? selection.food.unit : selection.food.servingUnit;
  const [quantity, setQuantity] = useState(String(originalQuantity));
  const [unit, setUnit] = useState(originalUnit);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [choosingDay, setChoosingDay] = useState(false);
  const todayKey = toLocalDateKey();
  const portion = parsePortionQuantity(quantity);
  const valid = portion != null && originalQuantity > 0;
  const scale = valid ? servingScale(portion, unit, originalQuantity, originalUnit) ?? 0 : 0;
  const portionHint = quantity.trim() && portion == null ? 'Enter a portion above 0, like 1.5 or 0.5.' : undefined;
  const food = selection.food;
  const totals = {
    caloriesKcal: food.caloriesKcal * scale, proteinG: food.proteinG * scale,
    carbohydrateG: food.carbohydrateG * scale, fatG: food.fatG * scale,
    fibreG: food.fibreG == null ? null : food.fibreG * scale,
  };
  // Keep the typed digits for the soft check. Only the parsed portion drives the preview and save.
  // It compares against the food's usual serving, not a saved or last-logged slip (2 g).
  const usual = useUsualServing(selection);
  const portionCheck = valid ? checkPortion({
    quantity: portion, typedQuantity: quantity, unit, caloriesKcal: totals.caloriesKcal,
    referenceQuantity: usual?.quantity ?? originalQuantity, referenceUnit: usual?.unit ?? originalUnit,
  }) : null;
  // Logged rows: 1× is one bowl/serving, not "keep what's saved" (issue 127).
  const multiplierReference = selection.kind === 'logged' ? portionReference(originalQuantity, originalUnit) : originalQuantity;
  const useMultiplier = (multiplier: number) => {
    const next = multipliedPortion(multiplierReference, multiplier);
    if (next != null) { setUnit(originalUnit); setQuantity(String(next)); }
  };
  const changeUnit = (nextUnit: string) => {
    const converted = portion == null ? null : convertServingQuantity(portion, unit, nextUnit);
    setUnit(nextUnit);
    if (converted != null) setQuantity(String(Math.round(converted * 100) / 100));
  };
  const save = async (remove = false) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    let removal: DailyFoodRemoval | undefined;
    try {
      if (selection.kind === 'logged') {
        if (remove) removal = await removeDailyFoodItem(db, food.id);
        else {
          if (portion == null) throw new Error('Enter a portion above 0, like 1.5 or 0.5.');
          await changeDailyFoodPortion(db, food.id, portion, unit);
        }
      } else {
        if (!valid || Object.values(totals).some((value) => value != null && !Number.isFinite(value))) throw new Error('Enter a valid portion.');
        await saveMeal(db, {
          name: food.name, type: 'other', eatenAt: localTimestampForDate(date),
          items: [{ name: food.name, quantity: portion!, unit, ...totals,
            source: food.source === 'starter' || food.source === 'custom' ? 'manual' : 'imported', confidence: null }],
        });
        // A cache failure must not turn a committed food into a duplicate on retry.
        void markFoodCatalogItemUsed(db, food.id).catch(() => undefined);
      }
      onSaved(remove ? `${food.name} removed.` : selection.kind === 'logged' ? 'Portion updated.' : `${food.name} added.`, removal);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The food could not be saved. Try again.');
    } finally { lock.current = false; setBusy(false); }
  };
  // Only the food on this row, at the portion shown, as a new entry on today (issue 142).
  const logAgain = async () => {
    if (lock.current || selection.kind !== 'logged' || !onLoggedAgain) return;
    lock.current = true; setBusy(true); setError(null);
    try {
      if (portion == null || !valid) throw new Error('Enter a portion above 0, like 1.5 or 0.5.');
      const mealId = await saveMeal(db, buildFoodAgainMeal({ name: food.name, quantity: portion, unit, ...totals }, toLocalDateKey()));
      onLoggedAgain(`${food.name} added to today.`, [mealId]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The food could not be added. Try again.');
    } finally { lock.current = false; setBusy(false); }
  };
  // One tap on a day moves the food there, with Undo on the day afterwards (issue 87).
  const moveTo = async (targetDate: string) => {
    if (lock.current || selection.kind !== 'logged') return;
    lock.current = true; setBusy(true); setError(null);
    try {
      const move = await moveDailyFoodItem(db, food.id, targetDate);
      const day = foodMoveDayLabel(targetDate, todayKey);
      onSaved(`${food.name} moved to ${day === 'Today' || day === 'Yesterday' ? day.toLowerCase() : day}.`, undefined, move);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The food could not be moved. Try again.');
    } finally { lock.current = false; setBusy(false); }
  };
  return <Modal visible transparent animationType="none" onRequestClose={() => { if (!busy) onClose(); }}>
    <KeyboardAvoidingView style={[styles.overlay, { backgroundColor: colors.overlay }]}
      behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined}>
    <SafeAreaView style={[styles.sheet, { backgroundColor: colors.canvas }]} edges={['bottom', 'left', 'right']}>
      <View style={styles.sheetContent}>
        <ScreenHeading title={selection.kind === 'logged' ? 'Edit portion' : 'Add food'} eyebrow={new Intl.DateTimeFormat(undefined,
          { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${date}T12:00:00`))} />
        <View style={styles.editor}>
          <AppText style={styles.title}>{food.name}</AppText>
          <View accessibilityLabel="Portion nutrition preview" accessibilityLiveRegion="polite">
            <AppText style={styles.title}>{Math.round(totals.caloriesKcal)} kcal</AppText>
            <AppText>P {round(totals.proteinG)} g · C {round(totals.carbohydrateG)} g · F {round(totals.fatG)} g</AppText>
          </View>
          <View style={styles.amountRow}>
            <Field label="Portion" containerStyle={styles.amountField} value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" editable={!busy} />
            <View style={styles.unitField}>
              <AppText>Unit</AppText>
              <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.unitOptions}>
                {servingUnitOptions(unit).map((option) => <Pill key={option}
                  label={option} active={unit === option} onPress={busy ? undefined : () => changeUnit(option)} />)}
              </ScrollView>
            </View>
          </View>
          {portionHint ? <AppText accessibilityLiveRegion="polite" style={{ color: colors.warning }}>{portionHint}</AppText> : null}
          {portionCheck ? <View accessibilityLiveRegion="polite" style={[styles.portionCheck, { backgroundColor: colors.accentSoft }]}>
            <AppText>{portionCheck.message}</AppText>
            {portionCheck.suggestedQuantity != null ? <Button label={`Use ${formatAmount(portionCheck.suggestedQuantity)} ${unit}`}
              variant="secondary" disabled={busy} onPress={() => setQuantity(String(portionCheck.suggestedQuantity))} /> : null}
          </View> : null}
        </View>
        <ScrollView style={styles.details} contentContainerStyle={styles.detailsContent} keyboardShouldPersistTaps="handled">
        <Card>
          {selection.kind === 'catalog' && selection.food.brand ? <AppText>{selection.food.brand}</AppText> : null}
          {selection.kind === 'catalog' ? <AppText style={{ color: colors.textMuted }}>{({
            starter: 'JIEN starter estimate', custom: 'Your saved food', community: 'JIEN community · unverified',
            sg_estimate: 'JIEN estimate (SG) · USDA recipe-derived',
            usda_fdc: 'USDA FoodData Central · public domain', open_food_facts: 'Open Food Facts contributors · ODbL',
            fatsecret: 'FatSecret Platform', ai_photo: 'Photo estimate',
          })[selection.food.source]}</AppText> : null}
          <View style={styles.multiplierRow}>
            {PORTION_MULTIPLIERS.map((multiplier) => <Button key={multiplier}
              label={portionChipLabel(multiplier, multiplierReference, originalUnit)}
              accessibilityLabel={`Set portion to ${multipliedPortion(multiplierReference, multiplier) ?? multiplier} ${originalUnit}`}
              onPress={() => useMultiplier(multiplier)} disabled={busy} variant="quiet" />)}
          </View>
          <AppText style={{ color: colors.textMuted }}>{(selection.kind === 'logged' ? selection.food.originalSource : food.source) === 'ai_photo' ? 'Photo estimate. Check the portion and ingredients. Not medical advice.'
            : selection.kind === 'catalog' ? (selection.food.isShared || selection.food.source === 'community' ? 'Community food · unverified. Check the serving and nutrition.' : 'Check the serving and nutrition before adding.') : 'Only this item will change. Other foods in the same entry stay unchanged.'}</AppText>
        </Card>
        {error ? <StatePanel title="Food not saved" body={error} /> : null}
        {selection.kind === 'logged' ? <>
          {onLoggedAgain ? <Button label="Log again today" accessibilityLabel={`Log ${food.name} again today`} variant="secondary"
            disabled={busy || !valid || confirmRemove} onPress={() => void logAgain()} /> : null}
          {choosingDay ? <Card>
            <AppText>Move {food.name} to</AppText>
            <View style={styles.actions}>
              {foodMoveDays(date, todayKey).map((day) => <Pill key={day} label={foodMoveDayLabel(day, todayKey)}
                accessibilityLabel={`Move ${food.name} to ${foodMoveDayLabel(day, todayKey)}`}
                onPress={busy ? undefined : () => void moveTo(day)} />)}
            </View>
            <Button label="Keep on this day" variant="secondary" disabled={busy} onPress={() => setChoosingDay(false)} />
          </Card> : <Button label="Move to another day" icon="calendar-outline" variant="quiet" disabled={busy || confirmRemove}
            onPress={() => { setConfirmRemove(false); setChoosingDay(true); }} />}
          <Button label="Edit nutrition or view original entry" variant="quiet" disabled={busy} onPress={() => onDetails(selection.food.mealId)} />
          {confirmRemove ? <Card>
            <AppText>Remove {food.name} from this day? This removal will sync to your account.</AppText>
            <View style={styles.actions}>
              <Button label="Remove item" variant="danger" busy={busy} onPress={() => void save(true)} />
              <Button label="Keep item" variant="secondary" disabled={busy} onPress={() => setConfirmRemove(false)} />
            </View>
          </Card> : <Button label="Remove from day" variant="danger" disabled={busy || choosingDay} onPress={() => setConfirmRemove(true)} />}
        </> : null}
        </ScrollView>
        <View style={[styles.footer, { borderColor: colors.border }]}>
          <Button label={selection.kind === 'logged' ? 'Save portion' : 'Add to day'} onPress={() => void save()} busy={busy} disabled={!valid || confirmRemove || choosingDay} />
          <Button label="Close" variant="quiet" disabled={busy} onPress={onClose} />
        </View>
      </View>
    </SafeAreaView>
    </KeyboardAvoidingView>
  </Modal>;
}

/** The catalogue serving to check a portion against; the row's own amount until it loads. */
function useUsualServing(selection: FoodSelection): { quantity: number; unit: string } | null {
  const db = useSQLiteContext();
  const catalogUsual = selection.kind === 'catalog' && selection.food.usualServingQuantity != null && selection.food.usualServingUnit
    ? { quantity: selection.food.usualServingQuantity, unit: selection.food.usualServingUnit } : null;
  const [loggedUsual, setLoggedUsual] = useState<{ quantity: number; unit: string } | null>(null);
  const loggedName = selection.kind === 'logged' ? selection.food.name : null;
  useEffect(() => {
    if (!loggedName) return;
    let active = true;
    // A lookup failure leaves the check on the row's own amount; it never blocks the sheet.
    void findUsualFoodServing(db, loggedName).then((found) => { if (active) setLoggedUsual(found); }).catch(() => undefined);
    return () => { active = false; };
  }, [db, loggedName]);
  return catalogUsual ?? loggedUsual;
}

function round(value: number) { return Math.round(value * 10) / 10; }
function formatAmount(value: number) { return (Math.round(value * 100) / 100).toLocaleString('en-GB'); }
const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', paddingTop: spacing.xxl },
  sheet: { width: '100%', maxWidth: 700, maxHeight: '100%', alignSelf: 'center', borderTopLeftRadius: radii.sheet, borderTopRightRadius: radii.sheet, overflow: 'hidden', flexShrink: 1 },
  sheetContent: { padding: spacing.md, gap: spacing.sm, flexShrink: 1 },
  editor: { gap: spacing.xs },
  portionCheck: { padding: spacing.md, borderRadius: radii.control, gap: spacing.sm, alignItems: 'flex-start' },
  amountRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end' },
  amountField: { width: 96 },
  unitField: { flex: 1, minWidth: 0, gap: spacing.xs },
  unitOptions: { gap: spacing.xs, alignItems: 'center' },
  details: { flexShrink: 1 },
  detailsContent: { gap: spacing.sm },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.sm, gap: spacing.xs },
  title: { ...typography.section, fontWeight: '700' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  suggestionList: { gap: spacing.xs },
  suggestionRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.xs, gap: spacing.xs },
  suggestionChoice: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  suggestionCopy: { flex: 1, minWidth: 0 },
  suggestionName: { fontWeight: '700' },
  suggestionActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  check: { width: 24, height: 24, borderWidth: 1.5, borderRadius: radii.compact, alignItems: 'center', justifyContent: 'center' },
  multiplierRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  pressed: { opacity: 0.68 },
});
