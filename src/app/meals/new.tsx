import { AnimatedNumber } from '@/components/motion';
import { useScreenData } from '@/hooks/use-screen-data';
import { favouriteKey, readFavourites, writeFavourites } from '@/lib/db/food-catalog';
import { getWorkoutDraftOwnerId, getDailyNutrition } from '@/lib/db';
import Ionicons from '@expo/vector-icons/Ionicons';
import { EconomyRiceBuilder } from '@/components/economy-rice-builder';
import * as Crypto from 'expo-crypto';
import { CameraView, type BarcodeScanningResult } from 'expo-camera';
import { File as ExpoFile } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from '@/lib/db/database-context';
import { createElement, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Image, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText, Button, Card, Field, Pill, Screen, SectionHeading, StatePanel } from '@/components/ui';
import { getAccountState } from '@/lib/auth';
import {
  analyzeMealPhoto,
  cacheFoodCatalogItems,
  classifyMealPhotoAnalysisError,
  consumeQueuedMealPhotoResult,
  getMealPhotoAnalysisCapability,
  getMealDetail,
  getQueuedMealPhotoResult,
  lookupFoodBarcode,
  lookupLocalFoodBarcode,
  markFoodCatalogItemUsed,
  queueMealPhotoAnalysis,
  saveMeal,
  savePrivateFood,
  stopSharingPrivateFood,
  searchFoodDatabase,
  searchLocalFoodCatalog,
  type FoodCatalogItem,
  type MealType,
} from '@/lib/db';
import { reconcileMealGapNotification } from '@/lib/notifications';
import {
  convertServingQuantity,
  multipliedPortion,
  PORTION_MULTIPLIERS,
  scaleServingMacros,
  servingScale,
  servingUnitOptions,
  typedFoodUnitOptions,
  unitSwitchQuantity,
  type ServingMacros,
  parsePortionQuantity,
  roundScaledMacros,
} from '@/lib/nutrition/serving';
import { checkPortion } from '@/lib/nutrition/portion-check';
import { checkCaloriesAgainstMacros } from '@/lib/nutrition/calorie-check';
import { controls, radii, spacing, typography, useJienTheme } from '@/theme';
import { dayRouteParams, formatShortDate, lastNightDateKey, lastNightOfferDate, loggingDayLabel, mealTimestampForDate, toLocalDateKey, weekdayDateLabel } from '@/lib/time';
import { MAX_WEB_MEAL_PHOTO_BASE64_LENGTH, resolveMealPhotoPickerResult } from '@/lib/media/image-picker';
import { useJienCameraPermissions } from '@/lib/media/camera-permission';
import {
  applyPhotoAnalysisDrafts,
  initialMealPhotoFlowState,
  reduceMealPhotoFlow,
  serializeMealPhotoProvenance,
  type PendingMealPhoto,
} from '@/lib/meal-photo-flow';
import {
  findMealDraftDuplicate,
  firstMealDraftRowNeedingAttention,
  mealDraftContext,
  mealDraftHasContent,
  mealDraftStorageKey,
  parseMealDraft,
  isBlankMealDraftFood,
  summarizeMealDraft,
  type MealDraftFood,
} from '@/lib/meal-draft';
import { buildRepeatMealDraft } from '@/lib/nutrition/meal-template';
import { photoReviewLabel } from '@/lib/nutrition/photo-review';
import { barcodeLookupFailure, foodSearchFailure } from '@/lib/nutrition/lookup-failure';
import { seededFoodName } from '@/lib/nutrition/food-name';
import { createFoodSearchGate, foodSearchStatusFor, type FoodSearchStatus } from '@/lib/nutrition/food-search-request';

type DraftFood = MealDraftFood;

type CameraMode = 'barcode' | 'photo' | null;
type LookupNotice = { kind: 'barcode' | 'search'; message: string };

/** The web app hears the browser's `online` event, so an offline lookup can run itself again. */
const RETRIES_WHEN_ONLINE = Platform.OS === 'web';

function deviceOnline(): boolean | null {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') return null;
  return navigator.onLine;
}
const emptyFood = (): DraftFood => ({
  key: Crypto.randomUUID(), catalogId: null, name: '', quantity: '1', unit: 'serving',
  calories: '', protein: '', carbs: '', fat: '', fibre: '', source: 'manual', sourceLabel: null, confidence: null,
  referenceQuantity: 1,
  referenceUnit: 'serving',
  referenceMacros: { caloriesKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0, fibreG: 0 },
});
const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack', 'other'];

export default function NewMealScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { date, photoJob, templateMealId, query: initialQuery } = useLocalSearchParams<{ date?: string; photoJob?: string; templateMealId?: string; query?: string }>();
  const { colors } = useJienTheme();
  const cameraRef = useRef<CameraView>(null);
  const screenRef = useRef<ScrollView>(null);
  const mealItemsYRef = useRef(0);
  const foodInputRefs = useRef<Record<string, TextInput | null>>({});
  const foodRowYRefs = useRef<Record<string, number>>({});
  const pendingFocusFoodKeyRef = useRef<string | null>(null);
  const photoAnalysisLockRef = useRef(false);
  const photoQueueLockRef = useRef(false);
  const submitLockRef = useRef(false);
  const draftClearedRef = useRef(false);
  const queuedPhotoRecoveryRef = useRef<string | null>(null);
  const templateMealLoadRef = useRef<string | null>(null);
  const barcodeLockRef = useRef(false);
  const pendingPickerResultRef = useRef<ReturnType<typeof ImagePicker.getPendingResultAsync> | null>(null);
  const [cameraPermission, requestCameraPermission] = useJienCameraPermissions();
  const now = new Date();
  const initialMealTypeRef = useRef<MealType>('other');
  const todayKeyRef = useRef(toLocalDateKey(now));
  // Opened for today in the small hours: the supper just eaten most likely belongs to
  // last night, so Add food offers that day in one tap (#88).
  const lastNightKeyRef = useRef(lastNightDateKey(now));
  const [name, setName] = useState('Meal');
  const [showMealDetails, setShowMealDetails] = useState(false);
  const [expandedFoodDetails, setExpandedFoodDetails] = useState<string[]>([]);
  const [type, setType] = useState<MealType>('other');
  const [foods, setFoods] = useState<DraftFood[]>([emptyFood()]);
  const [query, setQuery] = useState(initialQuery ?? '');
  const [results, setResults] = useState<FoodCatalogItem[]>([]);
  const [showBarcodeEntry, setShowBarcodeEntry] = useState(false);
  const [photoFocus, setPhotoFocus] = useState<'take' | 'choose' | null>(null);
  const [searching, setSearching] = useState(false);
  const [noMatchQuery, setNoMatchQuery] = useState<string | null>(null);
  const [searchStatus, setSearchStatus] = useState<FoodSearchStatus | null>(null);
  // Only the newest search may change the list: a slow answer for an older query is dropped, issue 220.
  const searchGateRef = useRef(createFoodSearchGate());
  const [savingPrivateFoodKey, setSavingPrivateFoodKey] = useState<string | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [barcodeCaptured, setBarcodeCaptured] = useState(false);
  const [barcodeStatus, setBarcodeStatus] = useState<string | null>(null);
  const [photoFlow, dispatchPhoto] = useReducer(reduceMealPhotoFlow, initialMealPhotoFlowState);
  const [appliedPhotoRequestIds, setAppliedPhotoRequestIds] = useState<string[]>([]);
  const [photoAnalyses, setPhotoAnalyses] = useState<Array<{
    requestId: string;
    description: string;
    itemKeys: string[];
  }>>([]);
  const [barcodeValue, setBarcodeValue] = useState('');
  const [toolMessage, setToolMessage] = useState<string | null>(null);
  // A food someone tried to add while it was already in the meal, held until they choose.
  const [repeatFood, setRepeatFood] = useState<{ item: FoodCatalogItem; existingKey: string } | null>(null);
  const [lookupNotice, setLookupNotice] = useState<LookupNotice | null>(null);
  const retryWhenOnlineRef = useRef<{ kind: LookupNotice['kind']; run: () => void } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [draftOwnerUserId, setDraftOwnerUserId] = useState<string | null>(null);
  const [draftReady, setDraftReady] = useState(process.env.EXPO_OS !== 'web');
  const [draftRecovered, setDraftRecovered] = useState(false);
  const [draftWarning, setDraftWarning] = useState<string | null>(null);
  const [templateLoaded, setTemplateLoaded] = useState(false);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [templateLoading, setTemplateLoading] = useState(Boolean(templateMealId));
  const photoAccessStatus = photoFlow.failure?.status ?? photoFlow.capability?.status ?? null;
  const photoReference = photoFlow.failure?.requestId ?? photoFlow.capability?.requestId ?? null;
  const photoCanAnalyze = photoFlow.phase === 'failed'
    ? photoFlow.failure?.retryable === true
    : photoFlow.capability?.available === true;
  // A day picked on this screen: "Log for today instead" (issue 113) moves an Add food
  // opened from another day onto today; "Log for <last night>" (#88) moves one opened for
  // today in the small hours onto yesterday. Null keeps the day the screen opened with.
  const [dayChoice, setDayChoice] = useState<{ date?: string } | null>(null);
  const logDate = dayChoice ? dayChoice.date : date;
  const day = logDate ?? todayKeyRef.current;
  const [editing, setEditing] = useState<string | null>(null);
  const [starring, setStarring] = useState(false);
  const menu = useScreenData(useCallback(async () => {
    const owner = await getWorkoutDraftOwnerId(db);
    const [stars, nutrition, choices] = await Promise.all([
      readFavourites(db, owner), getDailyNutrition(db, day), searchLocalFoodCatalog(db, '', Number.MAX_SAFE_INTEGER),
    ]);
    return { owner, stars, nutrition, choices, day };
  }, [db, day]));
  const stars = menu.data?.stars ?? [];
  const toggleStar = async (item: FoodCatalogItem) => {
    if (!menu.data || starring) return;
    setStarring(true);
    try {
      const key = favouriteKey(item);
      await writeFavourites(db, menu.data.owner, stars.includes(key) ? stars.filter(x => x !== key) : [...stars, key]);
      await menu.reload();
    } catch { setToolMessage('Could not update favourites. Try again.'); }
    finally { setStarring(false); }
  };
  const choices = menu.data?.choices ?? [];
  const favourites = choices.filter(item => stars.includes(favouriteKey(item)));
  const likely = choices.filter(item => item.timeOfDayUsageCount && !favourites.includes(item)).slice(0, 3);
  const recent = choices.filter(item => item.lastUsedAt && !likely.includes(item) && !favourites.includes(item))
    .sort((a,b) => b.lastUsedAt!.localeCompare(a.lastUsedAt!)).slice(0, 4);
  const rows = query.trim() ? results : [...favourites, ...likely, ...recent,
    ...results.filter(item => ![...favourites,...likely,...recent].some(food => food.id === item.id))];
  const budget = menu.data?.day === day ? menu.data.nutrition : null;
  const activeFood = foods.find(food => food.key === editing);
  const otherDayLabel = loggingDayLabel(logDate, todayKeyRef.current);
  // The Food tab opens Add food with today's date in the route, so today counts as today.
  const lastNightOfferKey = dayChoice ? null : lastNightOfferDate(logDate, todayKeyRef.current, lastNightKeyRef.current);
  const lastNightOffer = lastNightOfferKey
    ? { date: lastNightOfferKey, label: weekdayDateLabel(lastNightOfferKey) }
    : null;
  const draftContext = useMemo(
    () => mealDraftContext(logDate ?? todayKeyRef.current, photoJob, templateMealId),
    [logDate, photoJob, templateMealId],
  );
  const draftSummary = useMemo(() => summarizeMealDraft(foods), [foods]);
  const repeatNotice = useMemo(() => {
    if (!repeatFood) return null;
    const index = foods.findIndex((food) => food.key === repeatFood.existingKey);
    return index < 0 ? null : { item: repeatFood.item, position: index + 1 };
  }, [foods, repeatFood]);
  const rowNeedingAttention = useMemo(() => firstMealDraftRowNeedingAttention(foods), [foods]);
  const addBlankFood = useCallback(() => {
    setFoods((current) => [...current, emptyFood()]);
  }, []);

  useEffect(() => {
    if (!RETRIES_WHEN_ONLINE || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const retryPendingLookup = () => {
      const retry = retryWhenOnlineRef.current;
      retryWhenOnlineRef.current = null;
      retry?.run();
    };
    window.addEventListener('online', retryPendingLookup);
    return () => window.removeEventListener('online', retryPendingLookup);
  }, []);

  const clearLookupNotice = (kind: LookupNotice['kind']) => {
    if (retryWhenOnlineRef.current?.kind === kind) retryWhenOnlineRef.current = null;
    setLookupNotice((current) => (current?.kind === kind ? null : current));
  };

  useEffect(() => {
    if (process.env.EXPO_OS !== 'web') return;
    void getAccountState().then((account) => {
      const ownerUserId = account.configured ? account.user?.id ?? null : null;
      setDraftOwnerUserId(ownerUserId);
      if (!ownerUserId) setDraftReady(true);
    });
  }, []);

  useEffect(() => {
    if (process.env.EXPO_OS !== 'web' || !draftOwnerUserId || draftReady) return;
    let recovered = null;
    try {
      recovered = parseMealDraft(
        globalThis.localStorage?.getItem(mealDraftStorageKey(draftOwnerUserId, draftContext)) ?? '',
        draftOwnerUserId,
        draftContext,
      );
    } catch {
      setDraftWarning('This browser blocked meal-draft recovery. You can still log and save normally.');
    }
    if (recovered) {
      setName(recovered.name);
      setType(recovered.type);
      setFoods(recovered.foods);
      setAppliedPhotoRequestIds(recovered.appliedPhotoRequestIds);
      setPhotoAnalyses(recovered.photoAnalyses);
      setDraftRecovered(true);
      setTemplateLoading(false);
    }
    setDraftReady(true);
  }, [draftContext, draftOwnerUserId, draftReady]);

  useEffect(() => {
    if (!draftReady || draftRecovered || !templateMealId || templateMealLoadRef.current === templateMealId) return;
    templateMealLoadRef.current = templateMealId;
    let active = true;
    void getMealDetail(db, templateMealId).then((detail) => {
      if (!active) return;
      if (!detail || detail.items.length === 0) {
        setTemplateError('That saved meal is no longer available. You can still build this meal manually.');
        return;
      }
      const repeated = buildRepeatMealDraft(detail, initialMealTypeRef.current, Crypto.randomUUID);
      setName(repeated.name);
      setType(repeated.type);
      setFoods(repeated.foods);
      setAppliedPhotoRequestIds([]);
      setPhotoAnalyses([]);
      setTemplateLoaded(true);
    }).catch((cause) => {
      if (active) setTemplateError(cause instanceof Error ? cause.message : 'The saved meal could not be copied.');
    }).finally(() => {
      if (active) setTemplateLoading(false);
    });
    return () => { active = false; };
  }, [db, draftReady, draftRecovered, templateMealId]);

  useEffect(() => {
    if (process.env.EXPO_OS !== 'web' || !draftReady || !draftOwnerUserId) return;
    const storageKey = mealDraftStorageKey(draftOwnerUserId, draftContext);
    const snapshot = {
      version: 1 as const,
      ownerUserId: draftOwnerUserId,
      context: draftContext,
      name,
      type,
      foods,
      appliedPhotoRequestIds,
      photoAnalyses,
      updatedAt: new Date().toISOString(),
    };
    const persistDraft = () => {
      if (draftClearedRef.current) return;
      try {
        if (mealDraftHasContent(snapshot, initialMealTypeRef.current)) {
          globalThis.localStorage?.setItem(storageKey, JSON.stringify(snapshot));
        } else {
          globalThis.localStorage?.removeItem(storageKey);
        }
        setDraftWarning(null);
      } catch {
        setDraftWarning('This browser could not store a recovery copy. Save this meal before leaving the page.');
      }
    };
    const timer = setTimeout(persistDraft, 180);
    // Flush the current snapshot before navigation/reload can cancel the debounce.
    globalThis.addEventListener?.('pagehide', persistDraft);
    return () => {
      clearTimeout(timer);
      globalThis.removeEventListener?.('pagehide', persistDraft);
    };
  }, [appliedPhotoRequestIds, draftContext, draftOwnerUserId, draftReady, foods, name, photoAnalyses, type]);

  useEffect(() => {
    // A new query makes any lookup still running for the old one stale.
    searchGateRef.current.invalidate();
    setSearching(false);
    let active = true;
    const timer = setTimeout(() => {
      void searchLocalFoodCatalog(db, query).then((items) => {
        if (active) setResults(items);
      }).catch((cause) => {
        if (active) setToolMessage(cause instanceof Error ? cause.message : 'Could not search saved foods.');
      });
    }, 160);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [db, query]);

  useFocusEffect(useCallback(() => {
    if (!photoFlow.selection) return;
    let active = true;
    void getMealPhotoAnalysisCapability().then((capability) => {
      if (active) dispatchPhoto({ type: 'capability_resolved', capability });
    });
    return () => { active = false; };
  }, [photoFlow.selection]));

  useEffect(() => {
    if (!draftReady || !photoJob || queuedPhotoRecoveryRef.current === photoJob) return;
    queuedPhotoRecoveryRef.current = photoJob;
    let active = true;
    void getQueuedMealPhotoResult(db, photoJob).then(async (result) => {
      if (!active) return;
      if (!result) {
        setToolMessage('That queued photo result is no longer available.');
        return;
      }
      if (appliedPhotoRequestIds.includes(result.requestId)) {
        await consumeQueuedMealPhotoResult(db, result.id);
        return;
      }
      const drafts = result.items.map(toDraftFood);
      const itemKeys = drafts.map((item) => item.key);
      setFoods((current) => current.length === 1 && isBlankFood(current[0]!)
        ? drafts
        : [...current, ...drafts]);
      setAppliedPhotoRequestIds((current) => current.includes(result.requestId)
        ? current
        : [...current, result.requestId]);
      setPhotoAnalyses((current) => current.some((item) => item.requestId === result.requestId)
        ? current
        : [...current, { requestId: result.requestId, description: result.description, itemKeys }]);
      setToolMessage(`${itemKeys.length} queued AI-estimated item${itemKeys.length === 1 ? '' : 's'} added. Review every portion and macro before saving.`);
      await consumeQueuedMealPhotoResult(db, result.id);
    }).catch((cause) => {
      if (active) setToolMessage(cause instanceof Error ? cause.message : 'The queued photo result could not be opened.');
    });
    return () => { active = false; };
  }, [appliedPhotoRequestIds, db, draftReady, photoJob]);

  const update = (key: string, field: 'name' | 'brand' | 'barcode', value: string) => {
    setFormError(null);
    setFoods((current) => current.map((food) => food.key === key ? { ...food, [field]: value } : food));
  };

  // Rows whose quantity the person typed: a unit switch keeps their amount as it is.
  const typedQuantityKeys = useRef(new Set<string>());
  const updateQuantity = (key: string, value: string) => {
    typedQuantityKeys.current.add(key);
    setFormError(null);
    setFoods((current) => current.map((food) => {
      if (food.key !== key) return food;
      const scale = servingScale(typedQuantity(value), food.unit, food.referenceQuantity, food.referenceUnit);
      if (scale == null) return { ...food, quantity: value };
      return { ...food, quantity: value, ...macroStrings(scaleServingMacros(food.referenceMacros, scale)) };
    }));
  };

  const updateUnit = (key: string, value: string) => {
    setFormError(null);
    setFoods((current) => current.map((food) => {
      if (food.key !== key || food.unit === value) return food;
      const currentQuantity = typedQuantity(food.quantity);
      const converted = convertServingQuantity(currentQuantity, food.unit, value);
      if (converted != null) {
        return { ...food, unit: value, quantity: formatFoodNumber(converted) };
      }
      // A different kind of unit (1 serving → g): keep the typed calories and macros as the
      // reference for the new unit's quantity, so later quantity changes scale from there.
      const quantity = unitSwitchQuantity(currentQuantity, food.unit, value, typedQuantityKeys.current.has(food.key));
      return {
        ...food,
        unit: value,
        quantity: formatFoodNumber(quantity),
        referenceQuantity: quantity,
        referenceUnit: value,
        referenceMacros: currentMacros(food),
      };
    }));
  };

  const usePortionMultiplier = (food: DraftFood, multiplier: number) => {
    const quantity = multipliedPortion(food.referenceQuantity, multiplier);
    if (quantity == null) return;
    setFormError(null);
    setFoods((current) => current.map((item) => item.key === food.key ? {
      ...item,
      unit: item.referenceUnit,
      quantity: formatFoodNumber(quantity),
      ...macroStrings(scaleServingMacros(item.referenceMacros, multiplier)),
    } : item));
  };

  const updateMacro = (key: string, field: 'calories' | 'protein' | 'carbs' | 'fat' | 'fibre', value: string) => {
    setFormError(null);
    setFoods((current) => current.map((food) => {
      if (food.key !== key) return food;
      const next = { ...food, [field]: value };
      const numeric = Number(value);
      const scale = servingScale(typedQuantity(food.quantity), food.unit, food.referenceQuantity, food.referenceUnit);
      if (!Number.isFinite(numeric) || scale == null || scale <= 0) return next;
      const referenceKey = macroReferenceKey(field);
      return {
        ...next,
        referenceMacros: { ...food.referenceMacros, [referenceKey]: numeric / scale },
      };
    }));
  };

  /** Adds a food to the meal. Returns false when it was already there and nothing was added. */
  const addCatalogFood = async (item: FoodCatalogItem, addAgain = false): Promise<boolean> => {
    setRepeatFood(null);
    const existing = addAgain ? null : findMealDraftDuplicate(foods, item);
    if (existing) {
      setQuery('');
      setResults([]);
      setToolMessage(null);
      setRepeatFood({ item, existingKey: existing.food.key });
      return false;
    }
    const draft = toDraftFood(item);
    setEditing(draft.key);
    setFoods((current) => current.length === 1 && isBlankFood(current[0]!) ? [draft] : [...current, draft]);
    if (draft.brand?.trim() || draft.barcode?.trim()) {
      setExpandedFoodDetails((current) => current.includes(draft.key) ? current : [...current, draft.key]);
    }
    setQuery('');
    setResults([]);
    setToolMessage(`${item.name} added. Adjust the portion or macros if needed.`);
    if (item.source !== 'ai_photo') {
      try {
        await markFoodCatalogItemUsed(db, item.id);
      } catch {
        // Usage ranking is best-effort and must never undo an item already added to the meal.
      }
    }
    return true;
  };

  const runDatabaseSearch = async () => {
    const cleanQuery = query.trim();
    if (cleanQuery.length < 2) {
      setToolMessage('Enter at least two characters to search the online database.');
      return;
    }
    const ticket = searchGateRef.current.begin();
    const isCurrent = () => searchGateRef.current.isCurrent(ticket);
    setSearching(true);
    setToolMessage(null);
    setSearchStatus(null);
    setRepeatFood(null);
    clearLookupNotice('search');
    const localItems = await searchLocalFoodCatalog(db, cleanQuery, 12).catch(() => []);
    try {
      const onlineItems = await searchFoodDatabase(cleanQuery);
      if (isCurrent()) {
        const items = dedupeFoodSearchResults([...localItems, ...onlineItems]);
        setResults(items);
        setNoMatchQuery(items.length ? null : cleanQuery);
        setSearchStatus({
          query: cleanQuery,
          message: items.length
            ? `Found ${items.length} ${items.length === 1 ? 'match' : 'matches'}. Your history and saved foods are ranked first.`
            : 'No database matches found.',
        });
      }
      try {
        await cacheFoodCatalogItems(db, onlineItems);
      } catch {
        // Search results remain usable if the optional local cache write fails.
      }
    } catch (cause) {
      if (!isCurrent()) return;
      const failure = foodSearchFailure(cause, {
        online: deviceOnline(),
        retriesWhenOnline: RETRIES_WHEN_ONLINE,
        localMatches: localItems.length,
      });
      setResults(localItems);
      if (failure.offline) {
        // Offline is not "no such food": don't offer to create one, say what happened instead.
        setNoMatchQuery(null);
        setLookupNotice({ kind: 'search', message: failure.message });
        retryWhenOnlineRef.current = RETRIES_WHEN_ONLINE ? { kind: 'search', run: () => void runDatabaseSearch() } : null;
      } else {
        setNoMatchQuery(localItems.length ? null : cleanQuery);
        setSearchStatus({ query: cleanQuery, message: failure.message });
      }
    } finally {
      if (isCurrent()) setSearching(false);
    }
  };

  const beginPrivateFood = (barcode = '') => {
    const seedName = seededFoodName(noMatchQuery ?? query);
    const nextFood = { ...emptyFood(), name: seedName, barcode };
    setRepeatFood(null);
    pendingFocusFoodKeyRef.current = nextFood.key;
    setFoods((current) => {
      const blankIndex = current.findIndex(isBlankFood);
      if (blankIndex < 0) return [...current, nextFood];
      return current.map((food, index) => index === blankIndex ? nextFood : food);
    });
    if (barcode.trim()) {
      setExpandedFoodDetails((current) => current.includes(nextFood.key) ? current : [...current, nextFood.key]);
    }
    setQuery('');
    setResults([]);
    setNoMatchQuery(null);
    setToolMessage('Add a food name, calories and protein. Carbs, fat and More details are optional.');
  };

  const handleFoodRowLayout = (key: string, y: number) => {
    foodRowYRefs.current[key] = y;
    if (pendingFocusFoodKeyRef.current !== key) return;
    pendingFocusFoodKeyRef.current = null;
    const focusFoodRow = () => {
      foodInputRefs.current[key]?.focus();
      screenRef.current?.scrollTo({
        y: Math.max(0, mealItemsYRef.current + (foodRowYRefs.current[key] ?? 0) - spacing.md),
        // WebKit can leave the focused input above the viewport when a focus
        // scroll races an in-progress animated ScrollView scroll.
        animated: Platform.OS !== 'web',
      });
    };
    // Web refs are attached before onLayout fires. Focusing immediately keeps
    // the handoff inside the button press instead of stealing focus from the
    // next field while a fast keyboard user is already typing.
    if (Platform.OS === 'web') focusFoodRow();
    else setTimeout(focusFoodRow, 80);
  };

  const scrollToFoodRow = (key: string) => {
    const rowY = foodRowYRefs.current[key];
    if (rowY == null) return;
    screenRef.current?.scrollTo({
      y: Math.max(0, mealItemsYRef.current + rowY - spacing.md),
      animated: Platform.OS !== 'web',
    });
  };

  const toggleFoodDetails = (key: string) => {
    setExpandedFoodDetails((current) => current.includes(key)
      ? current.filter((item) => item !== key)
      : [...current, key]);
  };

  const saveFoodForReuse = async (food: DraftFood, isShared?: boolean) => {
    if (savingPrivateFoodKey) return;
    setSavingPrivateFoodKey(food.key);
    setFormError(null);
    try {
      if (isShared === false && food.catalogId) {
        await stopSharingPrivateFood(db, food.catalogId);
        setFoods((current) => current.map((draft) => draft.catalogId === food.catalogId
          ? { ...draft, isShared: false, sourceLabel: 'Private food' } : draft));
        setSavingPrivateFoodKey(null);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        setToolMessage(`${food.name} is private on this device. Removal from community search is queued for sync; previously saved meal entries are unchanged.`);
        return;
      }
      const item = await savePrivateFood(db, {
        id: food.catalogId,
        name: food.name,
        brand: food.brand,
        barcode: food.barcode,
        isShared,
        servingQuantity: typedQuantity(food.quantity),
        servingUnit: food.unit,
        caloriesKcal: Number(food.calories),
        proteinG: Number(food.protein),
        carbohydrateG: Number(food.carbs),
        fatG: Number(food.fat),
        fibreG: food.fibre.trim() ? Number(food.fibre) : null,
      });
      setFoods((current) => current.map((draft) => draft.key === food.key ? {
        ...draft,
        catalogId: item.id,
        name: item.name,
        brand: item.brand ?? '',
        barcode: item.barcode ?? '',
        isShared: item.isShared,
        quantity: String(item.servingQuantity),
        unit: item.servingUnit,
        source: draft.source,
        sourceLabel: item.isShared ? 'Your community food · unverified' : food.catalogId?.startsWith('custom-') || !food.sourceLabel
          ? 'Private food'
          : `Private food · ${food.sourceLabel}`,
        confidence: draft.source === 'ai_photo' ? draft.confidence : null,
        referenceQuantity: item.servingQuantity,
        referenceUnit: item.servingUnit,
        referenceMacros: {
          caloriesKcal: item.caloriesKcal,
          proteinG: item.proteinG,
          carbohydrateG: item.carbohydrateG,
          fatG: item.fatG,
          fibreG: item.fibreG ?? 0,
        },
      } : draft));
      // Commit the enabled button state before announcing completion. On web,
      // callers commonly act on the success message immediately; separating
      // these renders prevents a press from landing during the busy-state swap.
      setSavingPrivateFoodKey(null);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      setToolMessage(item.isShared
        ? `${item.name} saved on this device. Community sharing is queued for account sync; it becomes searchable by other accounts after sync succeeds. Your meal history stays private.`
        : `${item.name} saved to your private foods on this device and queued for account sync. It is not shared with other users.`);
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'This private food could not be saved.');
    } finally {
      setSavingPrivateFoodKey(null);
    }
  };

  const openCamera = async (mode: Exclude<CameraMode, null>) => {
    if (mode === 'barcode') setShowBarcodeEntry(true);
    setToolMessage(null);
    setBarcodeCaptured(false);
    setBarcodeStatus(null);
    setCameraReady(false);
    let granted = cameraPermission?.granted ?? false;
    if (!granted) granted = (await requestCameraPermission()).granted;
    if (!granted) {
      setToolMessage('Camera permission is needed for photos and barcode scanning.');
      return;
    }
    setCameraMode(mode);
  };

  const closeCamera = () => {
    barcodeLockRef.current = false;
    setCameraReady(false);
    setBarcodeCaptured(false);
    setBarcodeStatus(null);
    setCameraMode(null);
  };

  const handleBarcode = async ({ data }: BarcodeScanningResult) => {
    if (cameraBusy || barcodeLockRef.current) return;
    barcodeLockRef.current = true;
    setBarcodeCaptured(true);
    setBarcodeValue(data);
    setBarcodeStatus('Barcode found. Looking up the food…');
    try {
      const matched = await lookupBarcode(data, true);
      if (matched) closeCamera();
    } finally {
      // Keep scanning locked after a failed lookup until the user explicitly retries or scans another code.
    }
  };

  const retryScannedBarcode = async () => {
    if (!barcodeValue || cameraBusy) return;
    barcodeLockRef.current = true;
    setBarcodeStatus('Trying that barcode again…');
    const matched = await lookupBarcode(barcodeValue, true);
    if (matched) closeCamera();
  };

  const scanAnotherBarcode = () => {
    barcodeLockRef.current = false;
    setBarcodeCaptured(false);
    setBarcodeStatus(null);
    setBarcodeValue('');
  };

  const lookupBarcode = async (value = barcodeValue, fromCamera = false): Promise<boolean> => {
    if (cameraBusy) return false;
    setCameraBusy(true);
    if (!fromCamera) setToolMessage(null);
    clearLookupNotice('barcode');
    try {
      const localItems = await lookupLocalFoodBarcode(db, value);
      const items = localItems.length ? localItems : await lookupFoodBarcode(value);
      if (!items[0]) throw new Error('No food matched that barcode. Try another angle or enter it manually.');
      const added = await addCatalogFood(items[0]);
      try {
        await cacheFoodCatalogItems(db, items);
      } catch {
        // The matched product is already in the draft; caching is only an optimization.
      }
      setBarcodeValue('');
      if (added) setToolMessage(`${items[0].name} added from ${sourceName(items[0].source)}. Review the serving and macros.`);
      setBarcodeStatus(added ? `${items[0].name} added.` : `${items[0].name} is already in this meal.`);
      return true;
    } catch (cause) {
      const failure = barcodeLookupFailure(cause, { online: deviceOnline(), retriesWhenOnline: RETRIES_WHEN_ONLINE });
      if (failure.offline) {
        setLookupNotice({ kind: 'barcode', message: failure.message });
        retryWhenOnlineRef.current = RETRIES_WHEN_ONLINE ? { kind: 'barcode', run: () => void lookupBarcode(value, fromCamera) } : null;
      } else {
        setToolMessage(failure.message);
      }
      if (fromCamera) setBarcodeStatus(failure.message);
      return false;
    } finally {
      setCameraBusy(false);
    }
  };

  const preparePhoto = async (uri: string, sourceLabel: string, width?: number) => {
    const context = ImageManipulator.manipulate(uri);
    if (width != null && width > 1280) context.resize({ width: 1280, height: null });
    const rendered = await context.renderAsync();
    const resized = await rendered.saveAsync({ compress: 0.68, format: SaveFormat.JPEG, base64: true });
    if (!resized.base64) throw new Error('The meal photo could not be prepared for analysis.');
    try {
      dispatchPhoto({
        type: 'selected',
        selection: { base64: resized.base64, mediaType: 'image/jpeg', sourceLabel },
      });
    } finally {
      try {
        new ExpoFile(resized.uri).delete();
      } catch {
        // Cache cleanup is best-effort and must not hide the analysis result.
      }
    }
  };

  const analyzePhoto = async () => {
    if (!cameraRef.current || cameraBusy) return;
    setCameraBusy(true);
    setToolMessage('Capturing the visible meal…');
    try {
      const picture = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      if (!picture?.uri) throw new Error('The camera did not return an image.');
      await preparePhoto(picture.uri, 'Camera photo', picture.width);
      closeCamera();
      setToolMessage(null);
    } catch (cause) {
      setToolMessage(cause instanceof Error ? cause.message : 'The meal photo could not be prepared.');
    } finally {
      setCameraBusy(false);
    }
  };

  const chooseNativePhoto = async (description = '') => {
    if (Platform.OS === 'web' || cameraBusy) return;
    setCameraBusy(true);
    setToolMessage('Opening your photo library…');
    try {
      if (Platform.OS === 'ios') {
        const existing = await ImagePicker.getMediaLibraryPermissionsAsync();
        const permission = existing.granted ? existing : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          throw new Error(permission.canAskAgain
            ? 'Photo library permission is needed to choose a meal photo.'
            : 'Photo library access is blocked. Enable Photos access for JIEN in device settings.');
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
        selectionLimit: 1,
        quality: 1,
        base64: false,
        shouldDownloadFromNetwork: true,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      const resolution = resolveMealPhotoPickerResult(result);
      if (resolution.kind === 'canceled' || resolution.kind === 'empty') {
        setToolMessage(null);
        return;
      }
      if (resolution.kind === 'error') throw new Error(resolution.message);
      setToolMessage('Preparing the selected meal photo…');
      await preparePhoto(resolution.asset.uri, 'Photo library', resolution.asset.width);
      dispatchPhoto({ type: 'description_changed', description });
      setToolMessage(null);
    } catch (cause) {
      setToolMessage(cause instanceof Error ? cause.message : 'The selected meal photo could not be analyzed.');
    } finally {
      setCameraBusy(false);
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    pendingPickerResultRef.current ??= ImagePicker.getPendingResultAsync();
    let active = true;
    void pendingPickerResultRef.current.then(async (result) => {
      if (!active) return;
      const resolution = resolveMealPhotoPickerResult(result);
      if (resolution.kind === 'empty' || resolution.kind === 'canceled') return;
      if (resolution.kind === 'error') {
        setToolMessage(resolution.message);
        return;
      }
      setCameraBusy(true);
      setToolMessage('Resuming your selected meal photo…');
      try {
        await preparePhoto(resolution.asset.uri, 'Photo library', resolution.asset.width);
        if (active) setToolMessage(null);
      } catch (cause) {
        if (active) setToolMessage(cause instanceof Error ? cause.message : 'The selected meal photo could not be analyzed.');
      } finally {
        if (active) setCameraBusy(false);
      }
    }).catch((cause) => {
      if (active) setToolMessage(cause instanceof Error ? cause.message : 'The photo picker could not recover its last result.');
    });
    return () => { active = false; };
  }, []);

  const handleWebPhoto = async (event: { target: { files?: FileList | null; value?: string } }, description = '') => {
    const file = event.target.files?.[0];
    if (!file || cameraBusy) return;
    setCameraBusy(true);
    setToolMessage('Preparing the selected photo...');
    try {
      const prepared = await prepareWebPhoto(file);
      dispatchPhoto({ type: 'selected', selection: prepared });
      dispatchPhoto({ type: 'description_changed', description });
      setToolMessage(null);
    } catch (cause) {
      setToolMessage(cause instanceof Error ? cause.message : 'The meal photo could not be analyzed.');
    } finally {
      if (event.target) event.target.value = '';
      setCameraBusy(false);
    }
  };

  const analyzePendingPhoto = async () => {
    const selection = photoFlow.selection;
    if (!selection || cameraBusy || photoAnalysisLockRef.current || !photoFlow.capability?.available) return;
    photoAnalysisLockRef.current = true;
    setCameraBusy(true);
    dispatchPhoto({ type: 'analysis_started' });
    try {
      const context = photoFlow.description.trim();
      const analysis = await analyzeMealPhoto(selection.base64, context, selection.mediaType);
      const drafts = analysis.items.map(toDraftFood);
      const merged = applyPhotoAnalysisDrafts(
        foods,
        drafts,
        analysis.requestId,
        appliedPhotoRequestIds,
        isBlankFood,
      );
      setFoods(merged.items);
      setAppliedPhotoRequestIds(merged.appliedRequestIds);
      if (merged.insertedItems.length) {
        const itemKeys = merged.insertedItems.map((item) => item.key);
        setPhotoAnalyses((current) => current.some((item) => item.requestId === analysis.requestId)
          ? current
          : [...current, { requestId: analysis.requestId, description: context, itemKeys }]);
        dispatchPhoto({ type: 'analysis_succeeded', requestId: analysis.requestId, itemKeys });
        setToolMessage(`${itemKeys.length} AI-estimated item${itemKeys.length === 1 ? '' : 's'} added to this meal draft.`);
      } else {
        dispatchPhoto({
          type: 'analysis_succeeded',
          requestId: analysis.requestId,
          itemKeys: photoFlow.result?.itemKeys ?? [],
        });
      }
    } catch (cause) {
      dispatchPhoto({ type: 'analysis_failed', failure: classifyMealPhotoAnalysisError(cause) });
    } finally {
      photoAnalysisLockRef.current = false;
      setCameraBusy(false);
    }
  };

  const queuePendingPhoto = async () => {
    const selection = photoFlow.selection;
    if (!selection || cameraBusy || photoQueueLockRef.current) return;
    photoQueueLockRef.current = true;
    setCameraBusy(true);
    try {
      await queueMealPhotoAnalysis(db, {
        base64: selection.base64,
        mediaType: selection.mediaType,
        sourceLabel: selection.sourceLabel,
        description: photoFlow.description,
      });
      dispatchPhoto({ type: 'dismissed' });
      setToolMessage('Photo saved on this device. Analysis will resume when your signed-in connection is available; the result will appear on Food.');
    } catch (cause) {
      setToolMessage(cause instanceof Error ? cause.message : 'The photo could not be queued on this device.');
    } finally {
      photoQueueLockRef.current = false;
      setCameraBusy(false);
    }
  };

  const dismissPendingPhoto = (manual = false) => {
    if (cameraBusy) return;
    const description = photoFlow.description.trim();
    if (manual && description) {
      setFoods((current) => current.length === 1 && isBlankFood(current[0]!)
        ? [{ ...current[0]!, name: description }]
        : [...current, { ...emptyFood(), name: description }]);
    }
    dispatchPhoto({ type: 'dismissed' });
    if (manual) setToolMessage(description
      ? 'Photo analysis skipped. The description is in a new food item; add its portion and macros below.'
      : 'Photo analysis skipped. Enter the food and macros manually below.');
  };

  const refreshPhotoCapability = async () => {
    if (!photoFlow.selection || cameraBusy) return;
    dispatchPhoto({ type: 'capability_checking' });
    const capability = await getMealPhotoAnalysisCapability();
    dispatchPhoto({ type: 'capability_resolved', capability });
  };

  const reviewAnalyzedItems = () => {
    dispatchPhoto({ type: 'dismissed' });
    setTimeout(() => {
      screenRef.current?.scrollTo({ y: Math.max(0, mealItemsYRef.current - spacing.md), animated: true });
    }, 80);
  };

  const submit = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      if (!draftSummary.completedFoodCount && !draftSummary.needsAttentionCount) {
        throw new Error('Add at least one food before saving.');
      }
      if (draftSummary.needsAttentionCount) {
        // Name the row and bring it into view: a tap that saves nothing must say why (#91).
        if (rowNeedingAttention) scrollToFoodRow(rowNeedingAttention.key);
        throw new Error(rowNeedingAttention
          ? `${rowNeedingAttention.message} Fill it in or remove it, then add to day.`
          : 'Enter a food name, positive portion, calories and protein for every started row. Optional macros must be non-negative.');
      }
      const completedFoods = foods.filter((food) => !isBlankFood(food));
      const items = completedFoods.map((food) => ({
        name: food.name,
        quantity: typedQuantity(food.quantity),
        unit: food.unit,
        caloriesKcal: Number(food.calories),
        proteinG: Number(food.protein),
        carbohydrateG: Number(food.carbs),
        fatG: Number(food.fat),
        fibreG: food.fibre.trim() ? Number(food.fibre) : null,
        source: food.source,
        confidence: food.confidence,
      }));
      if (!items.length) throw new Error('Add at least one food before saving.');
      if (items.some((item) => [item.quantity, item.caloriesKcal, item.proteinG, item.carbohydrateG, item.fatG, item.fibreG ?? 0].some((value) => !Number.isFinite(value)))) {
        throw new Error('Enter a valid portion and macro estimate for every food.');
      }
      const eatenAt = logDate ? mealTimestampForDate(logDate) : new Date().toISOString();
      const activeAiItemKeys = completedFoods
        .filter((food) => food.source === 'ai_photo')
        .map((food) => food.key);
      const aiContext = serializeMealPhotoProvenance(photoAnalyses, activeAiItemKeys, foods);
      await saveMeal(db, { name: name === 'Meal' ? items.map((item) => item.name).join(', ') : name,
        type, eatenAt, aiContext, items });
      draftClearedRef.current = true;
      if (process.env.EXPO_OS === 'web' && draftOwnerUserId) {
        try {
          globalThis.localStorage?.removeItem(mealDraftStorageKey(draftOwnerUserId, draftContext));
        } catch {
          // The durable meal is committed; browser recovery cleanup is best-effort.
        }
      }
      void reconcileMealGapNotification(db).catch(() => {
        // A reminder failure must never turn a committed meal into a retry that creates a duplicate.
      });
      router.replace({ pathname: '/food', params: dayRouteParams(toLocalDateKey(new Date(eatenAt))) });
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Please check the meal and try again.');
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  const switchDay = (nextDate: string | undefined) => {
    // The draft moves with the meal: drop the old day's recovery copy so it can't
    // reappear there later; the next save writes it under the new day.
    if (process.env.EXPO_OS === 'web' && draftOwnerUserId) {
      try {
        globalThis.localStorage?.removeItem(mealDraftStorageKey(draftOwnerUserId, draftContext));
      } catch {
        // Recovery storage is best-effort; the meal itself is unaffected.
      }
    }
    setDayChoice({ date: nextDate });
    try {
      router.setParams({ date: nextDate });
    } catch {
      // The screen state already holds the day; the URL is a convenience for reloads.
    }
  };
  const switchToToday = () => switchDay(undefined);

  if (templateMealId && templateLoading && !draftRecovered) {
    return <Screen><StatePanel title="Copying saved meal" body="Loading its editable portions and macros from this device." loading /></Screen>;
  }

  const shownSearchStatus = foodSearchStatusFor(searchStatus, query);

  return (
    <Screen
      scrollViewRef={screenRef}
      contentContainerStyle={styles.screenContent}
      footer={draftSummary.completedFoodCount > 0 ? (
        <View style={{ gap: spacing.xxs }}>
          <ScrollView horizontal keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: spacing.xs }}>
            {foods.filter(food => !isBlankFood(food)).map(food => (
              <Pill key={food.key} label={`${food.name || 'Food'} · ${food.quantity} ${food.unit}`}
                active={editing === food.key} onPress={() => setEditing(editing === food.key ? null : food.key)} />
            ))}
          </ScrollView>
          {activeFood ? <View style={styles.toolActions}>
            <Field accessibilityLabel={`Amount of ${activeFood.name}`} keyboardType="decimal-pad" value={activeFood.quantity}
              containerStyle={styles.flex} onChangeText={v => updateQuantity(activeFood.key, v)} />
            <Button compact variant="quiet" label={activeFood.unit || 'Unit'} onPress={() => scrollToFoodRow(activeFood.key)} />
            <Button compact variant="secondary" label="Details" onPress={() => scrollToFoodRow(activeFood.key)} />
            <Button compact variant="quiet" label="Remove" onPress={() => {
              setFoods(current => current.length === 1 ? [emptyFood()] : current.filter(f => f.key !== activeFood.key));
              setEditing(null);
            }} />
          </View> : null}
          {foods.some(f => f.source === 'ai_photo') ? <AppText>AI estimate. Not medical advice.</AppText> : null}
          {budget?.target ? <View style={styles.typeWrap}>
            {(['caloriesKcal','proteinG','carbohydrateG','fatG'] as const).map((key, i) => {
              const left = Math.round(budget.target![key] - budget.totals[key] - draftSummary.totals[key]);
              return <AnimatedNumber key={key} value={left} style={styles.stickySubmitTitle}
                format={n => `${i ? ['','P','C','F'][i] + ' ' : ''}${Math.abs(n)}${i ? 'g' : ' kcal'} ${n < 0 ? 'over' : 'left'}`} />;
            })}
          </View> : <AppText>{budget ? 'No daily targets' : menu.error ? 'Daily totals unavailable' : 'Reading totals…'}</AppText>}
        <View style={styles.stickySubmitRow}>
          <View style={styles.stickySubmitCopy}>
            <AppText style={styles.stickySubmitTitle}>
              {draftSummary.completedFoodCount} food{draftSummary.completedFoodCount === 1 ? '' : 's'} · {formatFoodNumber(draftSummary.totals.caloriesKcal)} kcal
            </AppText>
            {rowNeedingAttention
              ? <AppText style={{ color: colors.warning }}>{rowNeedingAttention.message}</AppText>
              : <AppText style={{ color: otherDayLabel ? colors.warning : colors.textMuted }}>{otherDayLabel ? `Ready to add to ${otherDayLabel}` : 'Ready to add to this day'}</AppText>}
          </View>
          <Button label="Add to day" onPress={() => void submit()} busy={saving} />
        </View></View>
      ) : undefined}
    >
      {otherDayLabel ? (
        <Card style={[styles.otherDayBanner, { backgroundColor: colors.warningSoft, borderColor: colors.warning }]}>
          <AppText>Logging for <AppText style={{ fontWeight: '700' }}>{otherDayLabel}</AppText>, not today.</AppText>
          <Button label="Log for today instead" onPress={switchToToday} variant="secondary" />
        </Card>
      ) : logDate && logDate !== todayKeyRef.current ? <Card style={{ backgroundColor: colors.surfaceMuted }}><AppText>Logging for <AppText style={{ fontWeight: '700' }}>{formatShortDate(`${logDate}T12:00:00`)}</AppText></AppText></Card> : null}
      {lastNightOffer?.label ? (
        <View style={[styles.lastNightRow, { borderColor: colors.border }]}>
          <AppText style={[styles.flex, { color: colors.textMuted }]}>Eaten last night?</AppText>
          <Button
            label={`Log for ${lastNightOffer.label}`}
            accessibilityLabel={`Log for last night, ${lastNightOffer.label}`}
            onPress={() => switchDay(lastNightOffer.date)}
            variant="quiet"
          />
        </View>
      ) : null}
      {draftRecovered ? <View accessibilityLiveRegion="polite" style={[styles.message, { backgroundColor: colors.successSoft }]}><AppText>Your unfinished meal was restored. The draft remains available until you save it.</AppText></View> : null}
      {templateLoaded && !draftRecovered ? <View accessibilityLiveRegion="polite" style={[styles.message, { backgroundColor: colors.successSoft }]}><AppText>Saved meal copied. Adjust any portion or macro, then save it as a new log.</AppText></View> : null}
      {templateError ? <View accessibilityRole="alert" style={[styles.message, { backgroundColor: colors.warningSoft }]}><AppText style={{ color: colors.warning }}>{templateError}</AppText></View> : null}
      {draftWarning ? <View accessibilityRole="alert" style={[styles.message, { backgroundColor: colors.warningSoft }]}><AppText style={{ color: colors.warning }}>{draftWarning}</AppText></View> : null}
      <Card style={styles.discoveryCard}>
        <Field autoFocus label="Food search" value={query} onChangeText={(value) => { searchGateRef.current.invalidate(); setEditing(null); setResults([]); setQuery(value); setNoMatchQuery(null); clearLookupNotice('search'); }} placeholder="Try chicken, rice, yogurt…" returnKeyType="search" onSubmitEditing={() => void runDatabaseSearch()} />
        <View style={styles.toolActions}>
          <Button compact label="Scan" accessibilityLabel="Scan barcode" icon="barcode-outline" onPress={() => void openCamera('barcode')} variant="quiet" />
          {Platform.OS === 'web' ? (
            <>
              <View style={[styles.webPhotoButton, { borderColor: photoFocus === 'take' ? colors.accent : colors.border }]}>
                <Ionicons name="camera-outline" size={18} color={colors.accent} />
                <AppText style={[styles.webPhotoLabel, { color: colors.accent }]}>{cameraBusy ? 'Preparing...' : 'Photo'}</AppText>
                {createElement('input', {
                  'aria-label': 'Take a meal photo',
                  onFocus: () => setPhotoFocus('take'),
                  onBlur: () => setPhotoFocus(null),
                  accept: 'image/jpeg,image/png,image/webp',
                  capture: 'environment',
                  disabled: cameraBusy,
                  onChange: (event) => void handleWebPhoto(event),
                  style: { cursor: 'pointer', inset: 0, opacity: 0, position: 'absolute', width: '100%' },
                  type: 'file',
                })}
              </View>
              <View style={[styles.webPhotoButton, { borderColor: photoFocus === 'choose' ? colors.accent : colors.border }]}>
                <Ionicons name="images-outline" size={18} color={colors.accent} />
                <AppText style={[styles.webPhotoLabel, { color: colors.accent }]}>{cameraBusy ? 'Preparing...' : 'Library'}</AppText>
                {createElement('input', {
                  'aria-label': 'Choose a meal photo from this device',
                  onFocus: () => setPhotoFocus('choose'),
                  onBlur: () => setPhotoFocus(null),
                  accept: 'image/jpeg,image/png,image/webp',
                  disabled: cameraBusy,
                  onChange: (event) => void handleWebPhoto(event),
                  style: { cursor: 'pointer', inset: 0, opacity: 0, position: 'absolute', width: '100%' },
                  type: 'file',
                })}
              </View>
            </>
          ) : (
            <>
              <Button compact label="Photo" accessibilityLabel="Take photo" icon="camera-outline" onPress={() => void openCamera('photo')} disabled={cameraBusy} variant="quiet" />
              <Button compact label="Library" accessibilityLabel="Choose photo" icon="images-outline" onPress={() => void chooseNativePhoto()} busy={cameraBusy} variant="quiet" />
            </>
          )}
        </View>
        <View style={styles.toolActions}>
          <Button compact label="Manual" accessibilityLabel="Enter food manually" onPress={() => beginPrivateFood()} variant="quiet" />
          <Button compact label={showBarcodeEntry ? 'Hide barcode' : 'Type barcode'} expanded={showBarcodeEntry} onPress={() => setShowBarcodeEntry((value) => !value)} variant="quiet" />
          <Button compact label="Online" accessibilityLabel="Search food database" onPress={() => void runDatabaseSearch()} busy={searching} variant="quiet" />
        </View>
        {showBarcodeEntry ? <View style={styles.barcodeRow}>
          <Field label="Barcode number" value={barcodeValue} onChangeText={(value) => { setBarcodeValue(value); clearLookupNotice('barcode'); }} placeholder="Barcode digits" keyboardType="number-pad" returnKeyType="search" onSubmitEditing={() => void lookupBarcode()} />
          <Button label="Look up barcode" onPress={() => void lookupBarcode()} busy={cameraBusy} variant="secondary" />
        </View> : null}
        {lookupNotice ? <View accessibilityRole="alert" style={[styles.message, { backgroundColor: colors.warningSoft }]}><AppText style={{ color: colors.warning }}>{lookupNotice.message}</AppText></View> : null}
        {barcodeValue.trim() ? <Button label="Create food with this barcode" variant="quiet" onPress={() => beginPrivateFood(barcodeValue)} /> : null}

        {menu.error ? <Button variant="quiet" label="Reload favourites and totals" onPress={() => void menu.reload()} /> : null}
        {menu.loading && !menu.data ? <AppText>Reading recent foods…</AppText> : null}
        {!query.trim() && !stars.length ? <AppText style={{ color: colors.textMuted }}>Tap ☆ to save favourites on this device.</AppText> : null}
        {!rows.length && query.trim() && !searching ? <AppText style={{ color: colors.textMuted }}>
          {query.trim().length < 2 ? 'Type another letter.' : 'No local matches. Search online or enter manually.'}
        </AppText> : null}
        {rows.length ? (
          <View style={styles.results}>
            <View style={styles.resultHeading}>
              <AppText style={styles.resultHeadingTitle}>{query.trim() ? 'Matching foods' : 'Recent & frequent · this time of day'}</AppText>
            </View>
            {rows.map((item) => (
              <View key={item.id}>
                {!query.trim() && favourites[0] === item ? <AppText style={styles.resultHeadingTitle}>Favourites</AppText> : null}
                {!query.trim() && likely[0] === item ? <AppText style={styles.resultHeadingTitle}>Usual now</AppText> : null}
                {!query.trim() && recent[0] === item ? <AppText style={styles.resultHeadingTitle}>Recent</AppText> : null}
                <View style={[styles.resultRow, { borderColor: colors.border }]}>
                  <Pressable accessibilityRole="button" onPress={() => void addCatalogFood(item)} style={({ pressed }) => [styles.flex, pressed && styles.pressed]}>
                    <View style={styles.resultTitle}>
                      <AppText style={[styles.flex, styles.resultName]}>{item.name}</AppText>
                      <AppText style={styles.resultCalories}>{Math.round(item.caloriesKcal)} kcal</AppText>
                    </View>
                    <AppText style={[typography.label, { color: colors.textMuted }]}>{item.brand ? `${item.brand} · ` : ''}{item.servingQuantity} {item.servingUnit} · {item.source === 'ai_photo' ? 'AI estimate. Not medical advice.' : item.isFromHistory ? 'Your history · last logged portion' : sourceName(item.source)}</AppText>
                    <AppText style={[typography.label, { color: colors.textMuted }]}>P {roundMacro(item.proteinG)} · C {roundMacro(item.carbohydrateG)} · F {roundMacro(item.fatG)}</AppText>
                  </Pressable>
                  <View style={{ width: controls.iconTouchTarget }}>
                    <Button compact variant="quiet" disabled={starring || !menu.data}
                      label={stars.includes(favouriteKey(item)) ? '★' : '☆'}
                      accessibilityLabel={`${stars.includes(favouriteKey(item)) ? 'Unfavourite' : 'Favourite'} ${item.name}`}
                      onPress={() => void toggleStar(item)} />
                  </View>
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {noMatchQuery ? (
          <View accessibilityLiveRegion="polite" style={[styles.privateFoodPrompt, { backgroundColor: colors.surfaceMuted, borderColor: colors.border }]}>
            <View style={styles.flex}>
              <AppText style={styles.resultHeadingTitle}>Create private food for “{noMatchQuery}”</AppText>
              <AppText style={{ color: colors.textMuted }}>Enter its serving and nutrition label once, then reuse it from local search.</AppText>
            </View>
            <Button label="Create private food" onPress={() => beginPrivateFood()} variant="quiet" />
            {Platform.OS === 'web' ? (
              <View style={[styles.webPhotoButton, { backgroundColor: colors.accentSoft, borderColor: colors.accentSoft }]}>
                <AppText style={[styles.webPhotoLabel, { color: colors.accent }]}>{cameraBusy ? 'Preparing photo...' : 'Photo estimate'}</AppText>
                {createElement('input', {
                  'aria-label': 'Photo estimate',
                  accept: 'image/jpeg,image/png,image/webp',
                  disabled: cameraBusy,
                  onChange: (event) => void handleWebPhoto(event, noMatchQuery),
                  style: { cursor: 'pointer', inset: 0, opacity: 0, position: 'absolute', width: '100%' },
                  type: 'file',
                })}
              </View>
            ) : <Button label="Photo estimate" onPress={() => void chooseNativePhoto(noMatchQuery)} busy={cameraBusy} variant="secondary" />}

          </View>
        ) : null}
        <AppText style={[styles.attribution, { color: colors.textMuted }]}>Sources appear on each result. USDA FoodData Central is public domain; Open Food Facts data is © contributors, ODbL. Review the serving and nutrition before adding.</AppText>
      </Card>

      <EconomyRiceBuilder onAdd={(food) => void addCatalogFood(food)} />

      <Card>
        <Button label={showMealDetails ? 'Hide meal details' : 'Meal details (optional)'} expanded={showMealDetails} onPress={() => setShowMealDetails((value) => !value)} variant="quiet" />
        {showMealDetails ? <>
          <Field label="Meal name" value={name} onChangeText={setName} placeholder="Optional" />
          <View style={styles.typeWrap}>{MEAL_TYPES.map((mealType) => <Pill key={mealType} label={mealType[0]!.toUpperCase() + mealType.slice(1)} active={type === mealType} onPress={() => setType(mealType)} />)}</View>
        </> : null}
      </Card>

      <Modal visible={cameraMode != null} animationType={Platform.OS === 'web' ? 'none' : 'slide'} transparent onRequestClose={closeCamera}>
        <View style={[styles.cameraOverlay, { backgroundColor: colors.overlay }]}>
          <Card style={[styles.cameraSheet, { backgroundColor: colors.surface }]}>
            <View style={styles.header}><View style={styles.flex}><AppText style={styles.sectionTitle}>{cameraMode === 'barcode' ? 'Center the barcode' : 'Frame the whole meal'}</AppText><AppText style={{ color: colors.textMuted }}>{cameraMode === 'barcode' ? 'Lookup starts automatically as soon as the code locks in.' : 'Good light and a short description improve the estimate.'}</AppText></View><Button label="Cancel" onPress={closeCamera} variant="quiet" /></View>
            <View style={[styles.cameraFrame, { backgroundColor: colors.surfaceMuted }]}>
              {cameraMode ? <CameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
                onCameraReady={() => setCameraReady(true)}
                onMountError={(event) => {
                  closeCamera();
                  setToolMessage(`Camera could not start: ${event.message}. Enter the barcode manually below.`);
                }}
                onBarcodeScanned={cameraMode === 'barcode' && !barcodeCaptured ? handleBarcode : undefined}
              /> : null}
              {!cameraReady ? <View style={styles.cameraLoading}><AppText style={{ color: colors.textMuted }}>Starting camera…</AppText></View> : null}
            </View>
            {cameraMode === 'photo' ? <Button label="Take photo" onPress={() => void analyzePhoto()} busy={cameraBusy} disabled={!cameraReady} /> : null}
            {cameraMode === 'barcode' ? (
              <View style={styles.scannerStatus}>
                <Button label="Type barcode" onPress={() => { closeCamera(); setShowBarcodeEntry(true); }} variant="quiet" />
                {barcodeCaptured ? <AppText style={styles.detectedBarcode}>Detected: {barcodeValue}</AppText> : null}
                {barcodeStatus ? <View accessibilityLiveRegion="polite" style={[styles.message, { backgroundColor: cameraBusy ? colors.accentSoft : colors.warningSoft }]}><AppText>{barcodeStatus}</AppText></View> : null}
                {barcodeCaptured && !cameraBusy ? <View style={styles.photoReviewActions}><Button label="Retry lookup" onPress={() => void retryScannedBarcode()} variant="secondary" /><Button label="Scan another" onPress={scanAnotherBarcode} variant="quiet" /></View> : null}
                <AppText style={[styles.attribution, { color: colors.textMuted }]}>The scanner stays open if a product is not found. Detected digits remain in the manual field.</AppText>
              </View>
            ) : null}
          </Card>
        </View>
      </Modal>

      <Modal
        visible={photoFlow.selection != null}
        animationType={Platform.OS === 'web' ? 'none' : 'slide'}
        transparent
        onShow={() => dispatchPhoto({ type: 'sheet_shown' })}
        onRequestClose={() => {}}
      >
        <View style={[styles.cameraOverlay, { backgroundColor: colors.overlay }]}>
          <Card style={[styles.cameraSheet, { backgroundColor: colors.surface }]}>
            <ScrollView
              style={styles.photoSheetScroll}
              contentContainerStyle={styles.photoSheetContent}
              keyboardShouldPersistTaps="handled"
            >
            <View style={styles.header}>
              <View style={styles.flex}>
                <AppText style={styles.sectionTitle}>{photoFlow.phase === 'succeeded' ? 'Food items added' : 'Add context, then analyze'}</AppText>
                <AppText style={{ color: colors.textMuted }}>
                  {photoFlow.phase === 'succeeded'
                    ? 'Analysis is complete. Open the preview to review the editable items.'
                    : `${photoFlow.selection?.sourceLabel ?? 'Photo'} selected. The AI provider receives this photo and description. Identified food names may be checked with USDA; the photo is not sent to USDA.`}
                </AppText>
              </View>
              {photoFlow.phase !== 'succeeded' ? <Button label="Remove photo" onPress={() => dismissPendingPhoto()} variant="quiet" disabled={cameraBusy} /> : null}
            </View>
            {photoFlow.selection ? <Image accessibilityLabel="Selected meal photo preview" source={{ uri: `data:${photoFlow.selection.mediaType};base64,${photoFlow.selection.base64}` }} resizeMode="cover" style={[styles.photoPreview, { backgroundColor: colors.surfaceMuted }]} /> : null}
            <Field
              label="What is in this meal? (optional)"
              value={photoFlow.description}
              onChangeText={(description) => dispatchPhoto({ type: 'description_changed', description })}
              placeholder="e.g. grilled chicken and rice, or the product name on this label"
              // WebKit can focus an opacity-hidden modal before its focus trap is active.
              // Enable typing only after the modal has completed its opening lifecycle.
              editable={photoFlow.sheetReady && !cameraBusy && photoFlow.phase !== 'succeeded'}
            />
            {photoFlow.phase === 'ready' && photoFlow.capability ? (
              <View
                accessibilityLiveRegion="polite"
                style={[styles.message, { backgroundColor: photoFlow.capability.available ? colors.successSoft : colors.warningSoft }]}
              >
                <AppText>{photoFlow.capability.message}</AppText>
                {!photoFlow.capability.available && photoReference ? <AppText style={{ color: colors.textMuted }}>Support reference: {photoReference}</AppText> : null}
              </View>
            ) : photoFlow.phase === 'ready' ? (
              <View accessibilityLiveRegion="polite" style={[styles.message, { backgroundColor: colors.accentSoft }]}>
                <AppText>Checking secure photo-analysis availability…</AppText>
              </View>
            ) : null}
            <AppText style={[styles.attribution, { color: colors.textMuted }]}>For a better estimate, include the dish name, cooked weight if known, sauces and how much you ate. A photo cannot reliably show hidden oil or serving weight. For packaged food, use a barcode or a clear nutrition label.</AppText>
            <AppText style={[styles.attribution, { color: colors.textMuted }]}>AI estimates can be wrong. Not medical advice. You will review and edit every portion and macro before saving.</AppText>
            {photoFlow.phase === 'analyzing' ? (
              <View accessibilityLiveRegion="assertive" style={[styles.message, { backgroundColor: colors.accentSoft }]}>
                <AppText style={{ fontWeight: '700' }}>Analyzing the visible food…</AppText>
                <AppText style={{ color: colors.textMuted }}>The selected photo and description remain available if the connection drops.</AppText>
              </View>
            ) : null}
            {photoFlow.failure ? (
              <View accessibilityRole="alert" style={[styles.message, { backgroundColor: photoFlow.failure.status === 'offline' ? colors.warningSoft : colors.dangerSoft }]}>
                <AppText style={{ color: photoFlow.failure.status === 'offline' ? colors.warning : colors.danger }}>{photoFlow.failure.message}</AppText>
                <AppText style={{ color: colors.textMuted }}>Status: {photoFlow.failure.code}</AppText>
                {photoReference ? <AppText style={{ color: colors.textMuted }}>Support reference: {photoReference}</AppText> : null}
              </View>
            ) : null}
            {photoFlow.phase === 'succeeded' && photoFlow.result ? (
              <View accessibilityLiveRegion="assertive" style={[styles.photoSuccess, { backgroundColor: colors.successSoft, borderColor: colors.success }]}>
                <AppText style={[styles.photoSuccessCount, { color: colors.success }]}>{photoFlow.result.itemCount}</AppText>
                <View style={styles.flex}>
                  <AppText style={styles.foodTitle}>editable item{photoFlow.result.itemCount === 1 ? '' : 's'} added</AppText>
                  <AppText style={{ color: colors.textMuted }}>Review the estimated portions and macros before saving this meal.</AppText>
                </View>
              </View>
            ) : null}
            {photoFlow.phase === 'succeeded' ? (
              <Button
                label={`Review ${photoFlow.result?.itemCount ?? 0} added item${photoFlow.result?.itemCount === 1 ? '' : 's'}`}
                onPress={reviewAnalyzedItems}
              />
            ) : (
              <View style={styles.photoReviewActions}>
                <Button
                  label={photoFlow.phase === 'failed'
                    ? photoFlow.failure?.retryable ? 'Try analysis again' : 'Analysis unavailable'
                    : photoFlow.capability?.available
                      ? `Analyze with ${photoFlow.capability.provider === 'anthropic' ? 'Anthropic' : 'Gemini'}`
                      : photoAccessStatus === 'consent_required'
                        ? 'AI consent required'
                        : photoAccessStatus === 'not_configured'
                          ? 'AI setup required'
                          : photoFlow.capability ? 'Analysis unavailable' : 'Checking availability...'}
                  onPress={() => void analyzePendingPhoto()}
                  busy={cameraBusy}
                  disabled={!photoCanAnalyze}
                />
                {photoAccessStatus === 'auth_required' ? (
                  <Button label="Open Account" onPress={() => router.push('/settings/account')} variant="secondary" disabled={cameraBusy} />
                ) : null}
                {photoAccessStatus === 'consent_required' ? (
                  <Button
                    label="Review AI consent"
                    onPress={() => router.push({
                      pathname: '/onboarding',
                      params: { edit: '1', section: 'ai-consent', returnTo: 'meal-photo' },
                    })}
                    variant="secondary"
                    disabled={cameraBusy}
                  />
                ) : null}
                {photoAccessStatus === 'not_configured' ? (
                  <Button
                    label="Open AI connection"
                    onPress={() => router.push('/settings/ai' as never)}
                    variant="secondary"
                    disabled={cameraBusy}
                  />
                ) : null}
                {!photoCanAnalyze && (photoFlow.capability || photoFlow.failure) ? (
                  <Button
                    label={photoAccessStatus === 'not_configured' ? 'Check connection again' : 'Check availability again'}
                    onPress={() => void refreshPhotoCapability()}
                    variant="quiet"
                    disabled={cameraBusy}
                  />
                ) : null}
                <Button label="Save photo for later" onPress={() => void queuePendingPhoto()} variant="secondary" disabled={cameraBusy} />
                <Button label="Enter manually instead" onPress={() => dismissPendingPhoto(true)} variant="secondary" disabled={cameraBusy} />
              </View>
            )}
            </ScrollView>
          </Card>
        </View>
      </Modal>

      {toolMessage ? <View accessibilityLiveRegion="polite" style={[styles.message, { backgroundColor: colors.accentSoft }]}><AppText>{toolMessage}</AppText></View> : null}
      {shownSearchStatus ? <View accessibilityLiveRegion="polite" style={[styles.message, { backgroundColor: colors.accentSoft }]}><AppText>{shownSearchStatus}</AppText></View> : null}
      {repeatNotice ? (
        <View accessibilityLiveRegion="polite" style={[styles.message, styles.repeatNotice, { backgroundColor: colors.accentSoft }]}>
          <AppText>{repeatNotice.item.name} is already in this meal as Food {repeatNotice.position}, so it wasn't added twice. To log more, change its quantity or add it again.</AppText>
          <View style={styles.repeatActions}>
            <Button label="Add it again" onPress={() => void addCatalogFood(repeatNotice.item, true)} variant="secondary" />
            <Button label="Keep one" onPress={() => setRepeatFood(null)} variant="quiet" />
          </View>
        </View>
      ) : null}
      {formError ? <View accessibilityRole="alert" style={[styles.message, { backgroundColor: colors.dangerSoft }]}><AppText style={{ color: colors.danger }}>{formError}</AppText></View> : null}

      <View onLayout={(event) => { mealItemsYRef.current = event.nativeEvent.layout.y; }} style={styles.mealItemsSection}>
      <SectionHeading title="Meal items" detail="Database and photo-analysis values remain editable" />
      {foods.map((food, index) => (
        <Card key={food.key} onLayout={(event) => handleFoodRowLayout(food.key, event.nativeEvent.layout.y)}>
          <View style={styles.header}><View style={styles.flex}><AppText style={styles.foodTitle}>Food {index + 1}</AppText>{food.sourceLabel ? <AppText style={{ color: colors.textMuted }}>{food.sourceLabel}</AppText> : null}</View>{foods.length > 1 ? <Button label="Remove" onPress={() => setFoods((current) => current.filter((item) => item.key !== food.key))} variant="quiet" /> : null}</View>
          {food.source === 'ai_photo' && food.photoReview ? <View style={styles.photoReviewNotes}>
            {food.photoReview.notes.map((note, noteIndex) => <AppText key={noteIndex} style={{ color: colors.textMuted }}>{note}</AppText>)}
            {food.photoReview.referenceDescription ? <AppText style={{ color: colors.textMuted }}>USDA reference {food.photoReview.referenceId}: {food.photoReview.referenceDescription}</AppText> : null}
          </View> : null}
          <Field
            label="Food"
            value={food.name}
            onChangeText={(value) => update(food.key, 'name', value)}
            placeholder="Chicken rice"
            inputRef={(input) => { foodInputRefs.current[food.key] = input; }}
          />
          <View style={styles.portionSection}>
            <Field
              label="Quantity"
              value={food.quantity}
              onChangeText={(value) => updateQuantity(food.key, value)}
              keyboardType="decimal-pad"
              containerStyle={styles.quantityField}
              hint={food.quantity.trim() && parsePortionQuantity(food.quantity) == null ? 'Type the amount as a number, like 0.5 or 1/2.' : undefined}
            />
            <View style={styles.unitSection}>
              <AppText style={styles.unitLabel}>Unit</AppText>
              <View style={styles.typeWrap}>{(isTypedFood(food) ? typedFoodUnitOptions(food.unit) : servingUnitOptions(food.unit)).map((unit) => <Pill key={unit} label={unit} active={food.unit === unit} onPress={() => updateUnit(food.key, unit)} />)}</View>
            </View>
          </View>
          <View style={styles.typeWrap}>{PORTION_MULTIPLIERS.map((multiplier) => <Pill key={multiplier}
            label={multiplier === 0.5 ? '½×' : multiplier === 1.5 ? '1½×' : `${multiplier}×`}
            active={food.unit === food.referenceUnit && typedQuantity(food.quantity) === multipliedPortion(food.referenceQuantity, multiplier)}
            onPress={() => usePortionMultiplier(food, multiplier)} />)}</View>
          {(() => {
            const portionCheck = checkPortion({ quantity: typedQuantity(food.quantity), unit: food.unit, referenceQuantity: food.usualQuantity ?? food.referenceQuantity, referenceUnit: food.usualUnit ?? food.referenceUnit, caloriesKcal: Number(food.calories) });
            if (!portionCheck) return null;
            const suggested = portionCheck.suggestedQuantity;
            return (
              <View accessibilityLiveRegion="polite" style={[styles.message, styles.portionCheck, { backgroundColor: colors.accentSoft }]}>
                <AppText>{portionCheck.message}</AppText>
                {suggested != null ? <Button label={`Use ${formatFoodNumber(suggested)} ${food.unit}`} onPress={() => updateQuantity(food.key, formatFoodNumber(suggested))} variant="secondary" /> : null}
              </View>
            );
          })()}
          <AppText style={[styles.autoNote, { color: colors.textMuted }]}>Changing the quantity scales calories and macros automatically. Changing compatible units keeps the same physical portion.</AppText>
          <View style={styles.fieldGrid}>
            <Field label="Calories" value={food.calories} onChangeText={(value) => updateMacro(food.key, 'calories', value)} keyboardType="decimal-pad" placeholder="kcal" containerStyle={styles.macroField} />
            <Field label="Protein (g)" value={food.protein} onChangeText={(value) => updateMacro(food.key, 'protein', value)} keyboardType="decimal-pad" containerStyle={styles.macroField} />
            <Field label="Carbs (g)" value={food.carbs} onChangeText={(value) => updateMacro(food.key, 'carbs', value)} keyboardType="decimal-pad" placeholder="Optional · 0" containerStyle={styles.macroField} />
            <Field label="Fat (g)" value={food.fat} onChangeText={(value) => updateMacro(food.key, 'fat', value)} keyboardType="decimal-pad" placeholder="Optional · 0" containerStyle={styles.macroField} />
          </View>
          {(() => {
            const calorieCheck = checkCaloriesAgainstMacros({ calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat });
            if (!calorieCheck) return null;
            return (
              <View accessibilityLiveRegion="polite" style={[styles.message, styles.portionCheck, { backgroundColor: colors.accentSoft }]}>
                <AppText>{calorieCheck.message}</AppText>
                <Button label={`Use ${calorieCheck.suggestedCalories} kcal`} onPress={() => updateMacro(food.key, 'calories', calorieCheck.suggestedCalories)} variant="secondary" />
              </View>
            );
          })()}
          <View style={styles.foodQuickActions}>
            <Button
              label={expandedFoodDetails.includes(food.key) ? 'Hide details' : 'More details'}
              expanded={expandedFoodDetails.includes(food.key)}
              onPress={() => toggleFoodDetails(food.key)}
              variant="quiet"
            />
            <Button
              label={food.isShared ? 'Update community food' : food.catalogId?.startsWith('custom-') ? 'Update private food' : 'Save as private food'}
              onPress={() => void saveFoodForReuse(food)}
              busy={savingPrivateFoodKey === food.key}
              disabled={!isCompletedFood(food) || (savingPrivateFoodKey != null && savingPrivateFoodKey !== food.key)}
              variant="quiet"
            />
          </View>
          {expandedFoodDetails.includes(food.key) ? (
            <View style={styles.foodDetails}>
              <Field label="Fibre (g)" value={food.fibre} onChangeText={(value) => updateMacro(food.key, 'fibre', value)} keyboardType="decimal-pad" placeholder="Optional · 0" />
              <Field label="Brand (optional)" value={food.brand ?? ''} onChangeText={(value) => update(food.key, 'brand', value)} maxLength={160} placeholder="Brand on the package" />
              <Field label="Product barcode (optional)" value={food.barcode ?? ''} onChangeText={(value) => update(food.key, 'barcode', value)} maxLength={32} inputMode="numeric" placeholder="8–14 digits" hint="Brand and barcode are retained when you save a reusable food." />
              {food.source === 'manual' && (!food.catalogId || food.catalogId.startsWith('custom-')) ? <>
                <AppText style={{ color: colors.textMuted }}>Community sharing makes the name, brand, barcode, serving and nutrition searchable by all signed-in accounts. Check the package or recipe first; share only details you can publish. Meal dates, notes and photos stay private.</AppText>
                <Button label={food.isShared ? 'Stop sharing' : 'Share with community'}
                  onPress={() => void saveFoodForReuse(food, !food.isShared)} variant="secondary"
                  busy={savingPrivateFoodKey === food.key}
                  disabled={(!food.isShared && !isCompletedFood(food)) || (savingPrivateFoodKey != null && savingPrivateFoodKey !== food.key)} />
              </> : null}
            </View>
          ) : null}
          {food.sourceLabel?.includes('Community') ? <AppText style={{ color: colors.warning }}>Community entry—not verified. Check the serving and nutrition before saving.</AppText> : null}
          {food.source === 'ai_photo' ? <AppText style={[styles.attribution, { color: colors.warning }]}>AI estimate—review before saving. Not medical advice.</AppText> : null}
        </Card>
      ))}
      <Button
        label="Add a blank food"
        onPress={addBlankFood}
        disabled={savingPrivateFoodKey != null}
        variant="secondary"
      />
      </View>
      <SectionHeading title="Finish" detail="Review exactly what will be saved locally, even without a connection" />
      <Card style={{ backgroundColor: draftSummary.needsAttentionCount ? colors.warningSoft : colors.surfaceMuted, borderColor: draftSummary.needsAttentionCount ? colors.warning : colors.border }}>
        <View style={styles.draftSummaryHeader}>
          <View style={styles.flex}>
            <AppText style={styles.sectionTitle}>{draftSummary.needsAttentionCount
              ? `${draftSummary.needsAttentionCount} food row${draftSummary.needsAttentionCount === 1 ? '' : 's'} need attention`
              : draftSummary.completedFoodCount ? 'Food ready to add' : 'No foods added'}</AppText>
            <AppText style={{ color: colors.textMuted }}>{draftSummary.needsAttentionCount
              ? `${rowNeedingAttention ? `${rowNeedingAttention.message} ` : ''}Every started row needs a food name, a positive portion, calories and protein. Carbs, fat and fibre are optional.`
              : `${draftSummary.blankFoodCount} untouched row${draftSummary.blankFoodCount === 1 ? '' : 's'} will be ignored.`}</AppText>
          </View>
        </View>
        <View style={styles.mealSummaryGrid}>
          <MealSummaryMetric label="foods ready" value={String(draftSummary.completedFoodCount)} />
          <MealSummaryMetric label="kcal" value={formatFoodNumber(draftSummary.totals.caloriesKcal)} />
          <MealSummaryMetric label="protein" value={`${formatFoodNumber(draftSummary.totals.proteinG)} g`} />
          <MealSummaryMetric label="carbs" value={`${formatFoodNumber(draftSummary.totals.carbohydrateG)} g`} />
          <MealSummaryMetric label="fat" value={`${formatFoodNumber(draftSummary.totals.fatG)} g`} />
        </View>
      </Card>
      {draftSummary.completedFoodCount === 0 ? <Button label="Add to day" onPress={() => void submit()} busy={saving} /> : null}
    </Screen>
  );
}

function toDraftFood(item: FoodCatalogItem): DraftFood {
  return {
    key: Crypto.randomUUID(),
    catalogId: item.id.startsWith('history:') ? null : item.id,
    name: item.name,
    brand: item.brand ?? '',
    barcode: item.barcode ?? '',
    isShared: item.isShared,
    quantity: String(item.servingQuantity),
    unit: item.servingUnit,
    calories: String(roundMacro(item.caloriesKcal)),
    protein: String(roundMacro(item.proteinG)),
    carbs: String(roundMacro(item.carbohydrateG)),
    fat: String(roundMacro(item.fatG)),
    fibre: item.fibreG == null ? '' : String(roundMacro(item.fibreG)),
    source: item.source === 'ai_photo' ? 'ai_photo' : item.source === 'starter' || item.source === 'custom' ? 'manual' : 'imported',
    sourceLabel: item.source === 'ai_photo' ? photoReviewLabel(item.photoReview) : item.isFromHistory ? 'Your history · last logged portion' : item.isShared ? 'Your community food · unverified' : sourceName(item.source),
    confidence: item.confidence,
    photoReview: item.photoReview,
    referenceQuantity: item.servingQuantity,
    referenceUnit: item.servingUnit,
    ...(item.usualServingQuantity != null && item.usualServingUnit
      ? { usualQuantity: item.usualServingQuantity, usualUnit: item.usualServingUnit } : {}),
    referenceMacros: {
      caloriesKcal: item.caloriesKcal,
      proteinG: item.proteinG,
      carbohydrateG: item.carbohydrateG,
      fatG: item.fatG,
      fibreG: item.fibreG ?? 0,
    },
  };
}

/** A typed quantity as a number: "0,5", "1/2" and "1½" included (issue 101). NaN when unreadable. */
function typedQuantity(text: string): number {
  return parsePortionQuantity(text) ?? Number(text.trim() || Number.NaN);
}

function macroStrings(scaled: ServingMacros): Pick<DraftFood, 'calories' | 'protein' | 'carbs' | 'fat' | 'fibre'> {
  // Shown as saved: whole kcal and grams to one decimal (issue 109).
  const macros = roundScaledMacros(scaled);
  return {
    calories: formatFoodNumber(macros.caloriesKcal),
    protein: formatFoodNumber(macros.proteinG),
    carbs: formatFoodNumber(macros.carbohydrateG),
    fat: formatFoodNumber(macros.fatG),
    fibre: formatFoodNumber(macros.fibreG),
  };
}

function currentMacros(food: DraftFood): ServingMacros {
  return {
    caloriesKcal: Number(food.calories) || 0,
    proteinG: Number(food.protein) || 0,
    carbohydrateG: Number(food.carbs) || 0,
    fatG: Number(food.fat) || 0,
    fibreG: Number(food.fibre) || 0,
  };
}

function macroReferenceKey(field: 'calories' | 'protein' | 'carbs' | 'fat' | 'fibre'): keyof ServingMacros {
  if (field === 'calories') return 'caloriesKcal';
  if (field === 'protein') return 'proteinG';
  if (field === 'carbs') return 'carbohydrateG';
  if (field === 'fat') return 'fatG';
  return 'fibreG';
}

function formatFoodNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

async function prepareWebPhoto(file: File): Promise<PendingMealPhoto> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    if (file.size > 2_000_000) throw new Error('This browser needs a photo under 2 MB. Try a tighter crop.');
    const dataUrl = await readFileAsDataUrl(file);
    const base64 = dataUrl.split(',')[1];
    if (!base64 || base64.length > MAX_WEB_MEAL_PHOTO_BASE64_LENGTH) {
      throw new Error('That photo is still too large. Try a tighter crop.');
    }
    return { base64, mediaType: file.type || 'image/jpeg', sourceLabel: file.name || 'Selected photo' };
  }

  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1280 / bitmap.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser could not prepare that photo.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('The browser could not compress that photo.')), 'image/jpeg', 0.68);
    });
    const dataUrl = await readFileAsDataUrl(blob);
    const base64 = dataUrl.split(',')[1];
    if (!base64 || base64.length > MAX_WEB_MEAL_PHOTO_BASE64_LENGTH) throw new Error('That photo is still too large to analyze. Try a tighter crop.');
    return { base64, mediaType: 'image/jpeg', sourceLabel: file.name || 'Selected photo' };
  } finally {
    bitmap.close();
  }
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The selected photo could not be read.'));
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('The selected photo had an unsupported format.'));
    reader.readAsDataURL(file);
  });
}

const isBlankFood = isBlankMealDraftFood;
/** Typed foods have no catalogue serving to protect, so they may switch between counts, g and ml. */
const isTypedFood = (food: DraftFood) => food.catalogId == null && food.source === 'manual';

function MealSummaryMetric({ label, value }: { label: string; value: string }) {
  const { colors } = useJienTheme();
  return <View style={styles.mealSummaryMetric}><AppText style={styles.mealSummaryValue}>{value}</AppText><AppText style={{ color: colors.textMuted }}>{label}</AppText></View>;
}

function sourceName(source: FoodCatalogItem['source']): string {
  if (source === 'community') return 'Community · unverified';
  if (source === 'custom') return 'Private food';
  if (source === 'sg_estimate') return 'JIEN estimate (SG)';
  if (source === 'usda_fdc') return 'USDA FoodData Central';
  if (source === 'open_food_facts') return 'Open Food Facts';
  if (source === 'fatsecret') return 'FatSecret Platform';
  if (source === 'ai_photo') return 'AI photo estimate';
  return 'Starter estimate';
}

function dedupeFoodSearchResults(items: FoodCatalogItem[]): FoodCatalogItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.barcode ? `barcode:${item.barcode}` : `${item.name.trim().toLocaleLowerCase()}|${item.brand?.trim().toLocaleLowerCase() ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isCompletedFood(food: DraftFood): boolean {
  return summarizeMealDraft([food]).completedFoodCount === 1;
}

function roundMacro(value: number): number {
  return Math.round(value * 10) / 10;
}

const styles = StyleSheet.create({
  screenContent: { width: '100%', maxWidth: 980, alignSelf: 'center' },
  typeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  discoveryCard: { padding: spacing.lg },
  discoveryHeader: { flexDirection: 'row', gap: spacing.sm },
  sectionTitle: { ...typography.section, fontWeight: '700' },
  toolActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  webPhotoButton: { minHeight: 48, flexDirection: 'row', gap: spacing.xxs, paddingHorizontal: spacing.xs, borderRadius: radii.control, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', position: 'relative', overflow: 'hidden' },
  webPhotoLabel: { fontWeight: '700' },
  barcodeRow: { gap: spacing.sm },
  results: { gap: 0 },
  resultHeading: { gap: spacing.xs, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  resultHeadingTitle: { ...typography.label, fontWeight: '700' },
  resultTitle: { flexDirection: 'row', gap: spacing.sm },
  resultRow: { minHeight: 68, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs, paddingVertical: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth },
  resultName: { fontWeight: '700' },
  resultCalories: { fontWeight: '700', textAlign: 'right' },
  attribution: { ...typography.caption },
  privateFoodPrompt: { minHeight: 76, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, padding: spacing.md, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  cameraFrame: { width: '100%', maxWidth: 640, alignSelf: 'center', aspectRatio: 4 / 3, overflow: 'hidden', borderRadius: radii.card },
  cameraOverlay: { flex: 1, justifyContent: 'flex-end' },
  cameraSheet: { width: '100%', maxWidth: 760, maxHeight: '96%', alignSelf: 'center', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, padding: spacing.lg },
  cameraLoading: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
  scannerStatus: { gap: spacing.xs },
  detectedBarcode: { ...typography.bodyLarge, fontWeight: '700', fontVariant: ['tabular-nums'] },
  photoPreview: { width: '100%', maxWidth: 640, alignSelf: 'center', aspectRatio: 4 / 3, borderRadius: radii.card },
  photoSheetScroll: { width: '100%' },
  photoSheetContent: { gap: spacing.sm, paddingBottom: spacing.xs },
  photoReviewNotes: { gap: spacing.xs },
  photoReviewActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  photoSuccess: { minHeight: 72, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  photoSuccessCount: { ...typography.title, fontWeight: '700', minWidth: 36, textAlign: 'center', fontVariant: ['tabular-nums'] },
  message: { padding: spacing.md, borderRadius: radii.control },
  otherDayBanner: { gap: spacing.sm, borderWidth: 1 },
  lastNightRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth },
  repeatNotice: { gap: spacing.sm },
  portionCheck: { gap: spacing.sm, alignItems: 'flex-start' },
  repeatActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  foodTitle: { ...typography.section, fontWeight: '700' },
  fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  foodQuickActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  portionSection: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: spacing.md },
  quantityField: { flexBasis: 160, flexGrow: 0 },
  unitSection: { flex: 1, minWidth: 220, gap: spacing.xs },
  unitLabel: { ...typography.label, fontWeight: '700' },
  autoNote: { ...typography.caption },
  foodDetails: { gap: spacing.sm },
  draftSummaryHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  mealSummaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  mealSummaryMetric: { flexGrow: 1, flexBasis: 112 },
  mealSummaryValue: { ...typography.section, fontWeight: '700', fontVariant: ['tabular-nums'] },
  stickySubmitRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  stickySubmitCopy: { flex: 1, minWidth: 0 },
  stickySubmitTitle: { ...typography.label, fontWeight: '700' },
  mealItemsSection: { gap: spacing.lg },
  gridField: { flexGrow: 1, flexBasis: 240, minWidth: 140 },
  macroField: { flexGrow: 1, flexBasis: 150, minWidth: 118 },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
});
