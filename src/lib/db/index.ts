export { getAiGuidanceHealth } from './ai-guidance-health';
export type { AiGuidanceHealth } from './ai-guidance-health';
export { getDashboardSummary } from './dashboard';
export { describeAiConnectionIssue, getAiConnectionStatus, removePersonalGeminiKey, savePersonalGeminiKey } from './ai-settings';
export type { AiConnectionIssue, AiConnectionStatus } from './ai-settings';
export { syncAccountData } from './cloud-sync';
export type { AccountSyncResult } from './cloud-sync';
export { resetLocalAccountData } from './account-data-reset';
export { deleteCloudAccount } from './account-deletion-api';
export { getAccountSyncHealth, subscribeToAccountSyncHealth } from './sync-health';
export type { AccountSyncHealth, AccountSyncHealthState } from './sync-health';
export { clearRuntimeDiagnostics, getRuntimeDiagnostics, recordRuntimeDiagnostic } from './runtime-diagnostics';
export type { RuntimeDiagnosticCode, RuntimeDiagnostics } from './runtime-diagnostics';
export { listCalendarActivity } from './calendar';
export {
  createCustomExercise,
  exerciseTargetsNeedReview,
  isStarterExerciseId,
  listExercises,
  normalizeExerciseTargets,
  updateExerciseTargets,
} from './exercises';
export type { UpdateExerciseTargetsInput } from './exercises';
export { getCompleteExportSnapshot } from './export';
export { getGoogleSheetsExportData } from './google-sheets-export';
export type { GoogleSheetsExportData, GoogleSheetsNutritionExportRow } from './google-sheets-export';
export { GoogleSheetsApiError, replaceGoogleSheetExport } from './google-sheets-api';
export type { GoogleSheetExportResult, GoogleSheetTabValues } from './google-sheets-api';
export {
  analyzeMealPhoto,
  cacheFoodCatalogItems,
  findUsualFoodServing,
  getMealPhotoAnalysisCapability,
  lookupFoodBarcode,
  lookupLocalFoodBarcode,
  markFoodCatalogItemUsed,
  rankFoodCatalogMatches,
  searchFoodDatabase,
  searchLocalFoodCatalog,
} from './food-catalog';
export { listPrivateFoods, removePrivateFood, savePrivateFood, stopSharingPrivateFood } from './private-food';
export type { SavePrivateFoodInput } from './private-food';
export { classifyMealPhotoAnalysisError } from './meal-photo-api';
export type {
  MealPhotoAnalysisFailure,
  MealPhotoCapability,
  MealPhotoCapabilityStatus,
} from './meal-photo-api';
export {
  consumeQueuedMealPhotoResult,
  discardQueuedMealPhoto,
  externalizeLegacyMealPhotoPayloads,
  getMealPhotoQueueSummary,
  getQueuedMealPhotoResult,
  processPendingMealPhotoJobs,
  queueMealPhotoAnalysis,
  retryQueuedMealPhotos,
} from './meal-photo-queue';
export type { MealPhotoQueueSummary, QueuedMealPhotoResult } from './meal-photo-queue';
export { migrateDatabase } from './migrate';
export { deleteWorkoutDraft, getWorkoutDraft, getWorkoutDraftOwnerId, saveWorkoutDraft } from './workout-drafts';
export { getUserProfile, hasCompletedOnboarding, saveUserProfile } from './profile';
export { getTrainingAdherence, getTrainingProgrammeProgress, saveTrainingProgramme } from './training-programme';
export { importWorkoutHistory } from './workout-import';
export type { WorkoutImportExerciseChoice, WorkoutImportResult } from './workout-import';
export {
  acknowledgeMedicalDisclaimer,
  deleteSleepLog,
  getLatestBodyMeasurement,
  getLatestWellnessCheckIn,
  getSleepLog,
  getWellnessHubSummary,
  listBodyMeasurements,
  listBodyMeasurementsForDate,
  listSleepLogs,
  listSleepLogsForDate,
  saveBodyMeasurement,
  saveSleepLog,
  saveWellnessCheckIn,
  updateSleepLog,
} from './wellness';
export { retryWellnessMessage, sendWellnessMessage } from './wellness-chat';
export {
  addFoodCatalogItemsToDay,
  changeDailyFoodPortion,
  copyFoodHistoryToDay,
  getLatestFoodCopyMeal,
  listDailyFoodItems,
  listRecentFoodCopyDays,
  moveDailyFoodItem,
  removeDailyFoodItem,
  restoreDailyFoodItem,
  undoDailyFoodMove,
  undoFoodCopy,
  type DailyFoodItem,
  type DailyFoodMove,
  type DailyFoodRemoval,
  type FoodCopyDay,
  type FoodCopyMeal,
  type PreviousFoodCopyMeal,
} from './daily-food';
export {
  deleteMeal,
  ensureStartingNutritionTarget,
  getAdaptiveNutritionHistory,
  getDailyNutrition,
  getMealLoggingPattern,
  getMealDetail,
  getNutritionDayState,
  getNutritionTarget,
  listMealsForDate,
  listNutritionExportRows,
  saveMeal,
  saveMeals,
  saveNutritionTarget,
  setNutritionDayState,
  updateMeal,
} from './nutrition';
export {
  getNotificationPreference,
  getScheduledNotificationId,
  getSetting,
  listNotificationPreferences,
  markNotificationDelivered,
  saveNotificationPreference,
  setScheduledNotificationId,
  setSetting,
} from './settings';
export { getSupabaseClient } from './supabase';
export { getSyncStatus, syncPendingChanges } from './sync-queue';
export {
  completePlannedWorkout,
  deleteWorkout,
  getExerciseHistory,
  getExerciseSessionHistory,
  getLatestMainSetWorkoutStartedAt,
  getMissedPlannedWorkout,
  getNextPlannedWorkout,
  getRecentExerciseSessionSets,
  getWorkoutProgressComparison,
  getWorkoutDetail,
  listRecentWorkouts,
  listUpcomingPlannedWorkouts,
  listPlannedWorkoutsForDate,
  listWorkoutsForDate,
  listVolumeHistory,
  listWorkoutExportRows,
  saveWorkout,
  updateWorkout,
  savePlannedWorkout,
  reschedulePlannedWorkout,
  skipPlannedWorkout,
} from './workouts';
export type * from './types';
