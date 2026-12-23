import { ScreenSkeleton } from '@/components/motion';
import { getNetworkStateAsync, useNetworkState } from 'expo-network';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from '@/lib/db/database-context';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Platform, StyleSheet, Switch, View } from 'react-native';

import { ListGroup, ListRow, Sheet } from '@/components/list';
import { AppText, Button, Field, Pill, Screen, ScreenHeading, StatePanel } from '@/components/ui';
import { useScreenData } from '@/hooks/use-screen-data';
import { getAccountState, signOut } from '@/lib/auth';
import { CONNECTION_REQUIRED, deletionAction, deletionFailure } from '@/lib/account-deletion-state';
import { resumeAfterDeletion } from '@/lib/db/account-deletion-guard';
import { pauseAccountSyncForDeletion } from '@/lib/db/cloud-sync';
import { EdgeFunctionError } from '@/lib/db/supabase';
import { finishAccountDeletionOnDevice } from '@/lib/account-deletion';
import { exportAllJson, exportNutritionCsv, exportToGoogleSheets, exportWorkoutsCsv, GoogleSheetsExportError } from '@/lib/export';
import { clearRuntimeDiagnostics, deleteCloudAccount, getAccountSyncHealth, getRuntimeDiagnostics, getSyncStatus, getUserProfile, listNotificationPreferences, saveNotificationPreference, subscribeToAccountSyncHealth, syncAccountData } from '@/lib/db';
import { reconcileMealGapNotification, reconcileSyncAttentionNotification, reconcileWorkoutPlanNotification } from '@/lib/notifications';
import { APPEARANCE_OPTIONS, appearanceLabel } from '@/lib/ui/list-model';
import { radii, spacing, useJienTheme } from '@/theme';

async function loadSettings(db: ReturnType<typeof useSQLiteContext>) {
  const [sync, syncHealth, diagnostics, notifications, account, profile] = await Promise.all([getSyncStatus(db), getAccountSyncHealth(db), getRuntimeDiagnostics(db), listNotificationPreferences(db), getAccountState(), getUserProfile(db)]);
  return {
    sync,
    syncHealth,
    diagnostics,
    account,
    profile,
    mealGap: notifications.find((item) => item.type === 'meal_gap') ?? null,
    workoutPlan: notifications.find((item) => item.type === 'workout_plan') ?? null,
    syncIssue: notifications.find((item) => item.type === 'sync_issue') ?? null,
  };
}

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useJienTheme();
  const loader = useCallback(() => loadSettings(db), [db]);
  const { data, error, loading, reload } = useScreenData(loader);
  const [settingsView, setSettingsView] = useState<'general' | 'reminders' | 'data'>('general');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTone, setMessageTone] = useState<'success' | 'warning'>('success');
  const network = useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const deleting = useRef(false);
  const [deletionOwner, setDeletionOwner] = useState<string | null>(null);
  const [deletionError, setDeletionError] = useState<string | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [cloudDeletedForUserId, setCloudDeletedForUserId] = useState<string | null>(null);
  const [sheetExport, setSheetExport] = useState<
    | { state: 'idle' }
    | { state: 'exporting' }
    | { state: 'done'; url: string; created: boolean }
    | { state: 'offline' | 'failed'; message: string }
  >({ state: 'idle' });

  useEffect(() => subscribeToAccountSyncHealth(() => { void reload(); }), [reload]);

  const selectSettingsView = (view: 'general' | 'reminders' | 'data') => {
    setSettingsView(view);
    setMessage(null);
  };

  const showMessage = (value: string, tone: 'success' | 'warning' = 'success') => {
    setMessageTone(tone);
    setMessage(value);
  };

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    setMessage(null);
    try {
      await task();
    } catch (cause) {
      Alert.alert('Couldn’t complete that', cause instanceof Error ? cause.message : 'Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const toggleMealGap = async (enabled: boolean) => {
    await run('notification', async () => {
      await saveNotificationPreference(db, 'meal_gap', enabled);
      const outcome = await reconcileMealGapNotification(db, enabled);
      showMessage(
        !enabled ? 'Meal-gap reminders are off.' : outcome === 'scheduled' ? 'A reminder will appear only if today still looks incomplete.' : outcome === 'permission_denied' ? 'Notification permission was not granted.' : outcome === 'unsupported' ? 'Local reminders are available on iOS and Android.' : 'No reminder is needed for today.',
        outcome === 'permission_denied' || outcome === 'unsupported' ? 'warning' : 'success',
      );
      await reload();
    });
  };

  const toggleSyncAttention = async (enabled: boolean) => {
    await run('sync-notification', async () => {
      await saveNotificationPreference(db, 'sync_issue', enabled);
      const outcome = await reconcileSyncAttentionNotification(db, enabled);
      showMessage(
        !enabled
          ? 'Sync-attention reminders are off.'
          : outcome === 'scheduled'
            ? 'A notification appears once when saved changes require action.'
            : outcome === 'permission_denied'
              ? 'Notification permission was not granted.'
              : outcome === 'unsupported'
                ? 'Local reminders are available on iOS and Android.'
                : 'No sync action is needed right now.',
        outcome === 'permission_denied' || outcome === 'unsupported' ? 'warning' : 'success',
      );
      await reload();
    });
  };

  const toggleWorkoutPlan = async (enabled: boolean) => {
    await run('workout-notification', async () => {
      await saveNotificationPreference(db, 'workout_plan', enabled);
      const outcome = await reconcileWorkoutPlanNotification(db, enabled);
      showMessage(
        !enabled
          ? 'Planned-workout reminders are off.'
          : outcome === 'scheduled'
            ? 'The next planned session will remind you about one hour before it starts.'
            : outcome === 'permission_denied'
              ? 'Notification permission was not granted.'
              : outcome === 'unsupported'
                ? 'Local reminders are available on iOS and Android.'
                : 'Plan a future workout before a reminder is needed.',
        outcome === 'permission_denied' || outcome === 'unsupported' ? 'warning' : 'success',
      );
      await reload();
    });
  };

  const performSync = async () => {
    await run('sync', async () => {
      const result = await syncAccountData(db, { trigger: 'manual' });
      switch (result.state) {
        case 'synced':
          showMessage(result.pushed || result.pulled
            ? `${result.pushed} uploaded · ${result.pulled} restored from cloud.`
            : 'Cloud sync is current.');
          break;
        case 'signed_out':
          showMessage('Local records remain on this device. Sign in to enable cloud sync.', 'warning');
          break;
        case 'not_configured':
          showMessage('Add Supabase environment variables to enable cloud sync.', 'warning');
          break;
        case 'offline':
          showMessage('You’re offline. Changes remain queued on this device.', 'warning');
          break;
        case 'partial':
          showMessage(`Uploaded ${result.pushed}, then paused: ${result.error}`, 'warning');
          break;
        case 'action_required':
          showMessage(`${result.error} Queued records remain on this device.`, 'warning');
          break;
        case 'account_conflict':
          showMessage('This device belongs to a different JIEN account. Sign back in with the original account; records were not merged.', 'warning');
          break;
      }
      await reload();
    });
  };

  const performGoogleSheetsExport = async () => {
    setSheetExport({ state: 'exporting' });
    try {
      const result = await exportToGoogleSheets(db);
      setSheetExport({ state: 'done', url: result.url, created: result.created });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Google Sheets could not update the export. Try again.';
      setSheetExport({
        state: cause instanceof GoogleSheetsExportError && cause.code === 'OFFLINE' ? 'offline' : 'failed',
        message,
      });
    }
  };

  const confirmClearRecoveryHistory = () => {
    Alert.alert(
      'Clear recovery history?',
      'Only local recovery codes and timestamps will be removed. Workout, meal, wellness, account, and sync records will not change.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => void run('diagnostics', async () => {
            await clearRuntimeDiagnostics(db);
            showMessage('Recovery history cleared.');
            await reload();
          }),
        },
      ],
    );
  };

  const action = deletionAction(deleteConfirmation, offline, !!deletionError, !!cloudDeletedForUserId);
  const closeDeletion = () => {
    if (deleting.current || cloudDeletedForUserId) return;
    setDeletionOwner(null);
    setDeleteConfirmation('');
    setDeletionError(null);
  };

  const performAccountDeletion = async () => {
    const userId = cloudDeletedForUserId ?? deletionOwner;
    if (!userId || deleting.current || action.disabled) return;
    deleting.current = true;
    setBusy('delete-account');
    setDeletionError(null);
    let cleanupPending = !!cloudDeletedForUserId;
    try {
      if (!cleanupPending) {
        await pauseAccountSyncForDeletion(db, userId);
        const connection = await getNetworkStateAsync();
        if (connection.isConnected === false || connection.isInternetReachable === false) {
          setDeletionError(CONNECTION_REQUIRED);
          return;
        }
        await deleteCloudAccount(userId);
        cleanupPending = true;
        setCloudDeletedForUserId(userId);
      }
      await finishAccountDeletionOnDevice(db, userId);
      cleanupPending = false;
      setDeletionOwner(null);
      setDeleteConfirmation('');
      setCloudDeletedForUserId(null);
      if (Platform.OS !== 'web') router.replace('/onboarding');
    } catch (cause) {
      setDeletionError(cleanupPending
        ? 'Your account was deleted. Keep this screen open and retry clearing this device.'
        : deletionFailure(cause instanceof EdgeFunctionError ? cause.code : undefined));
    } finally {
      if (!cleanupPending) resumeAfterDeletion(db);
      deleting.current = false;
      setBusy(null);
    }
  };

  const profileSummary = data?.profile
    ? [data.profile.goals[0]?.replaceAll('_', ' '), data.profile.trainingExperience, data.profile.preferredLoadUnit].filter(Boolean).join(' · ')
    : null;
  const reminderSwitch = (label: string, key: string, value: boolean, onChange: (value: boolean) => void) => (
    <Switch accessibilityLabel={label} disabled={busy === key} value={value} onValueChange={onChange} trackColor={{ false: theme.colors.surfaceMuted, true: theme.colors.wood }} thumbColor={theme.colors.surfaceRaised} />
  );

  return (
    <Screen>
      <ScreenHeading title="Settings" />
      {loading && !data ? <ScreenSkeleton layout="train" label="Loading settings" /> : null}
      {error ? <StatePanel title="Settings are unavailable" body={error} actionLabel="Try again" onAction={() => void reload()} /> : null}
      {message ? (
        <View accessibilityLiveRegion="polite" style={[styles.message, { backgroundColor: messageTone === 'warning' ? theme.colors.warningSoft : theme.colors.successSoft }]}>
          <AppText style={{ color: messageTone === 'warning' ? theme.colors.warning : theme.colors.success }}>{message}</AppText>
        </View>
      ) : null}

      <View accessibilityRole="tablist" style={[styles.viewSwitcher, { backgroundColor: theme.colors.surfaceMuted }]}>
        <Pill label="General" active={settingsView === 'general'} onPress={() => selectSettingsView('general')} />
        <Pill label="Reminders" active={settingsView === 'reminders'} onPress={() => selectSettingsView('reminders')} />
        <Pill label="Data" active={settingsView === 'data'} onPress={() => selectSettingsView('data')} />
      </View>

      {settingsView === 'general' ? <>
        <ListGroup header="Profile">
          <ListRow
            title={data?.profile ? 'Review profile' : 'Start guided setup'}
            subtitle={profileSummary ?? 'Goal, experience and units'}
            chevron
            onPress={() => router.push({ pathname: '/onboarding', params: { edit: '1' } })}
          />
        </ListGroup>

        <ListGroup header="Preferences" withIcons>
          <ListRow title="Appearance" icon="contrast-outline" value={appearanceLabel(theme.preference)} chevron onPress={() => setAppearanceOpen(true)} />
          <ListRow title="AI connection" icon="sparkles-outline" subtitle="Meal photos and wellness replies" chevron onPress={() => router.push('/settings/ai' as never)} />
        </ListGroup>

        <ListGroup header="Health guidance" footer="Not medical advice. AI guidance can support reflection and planning. It does not diagnose, treat, or replace a qualified clinician.">
          <ListRow title="Open wellness" chevron onPress={() => router.push('/wellness' as never)} />
        </ListGroup>

        <Sheet visible={appearanceOpen} title="Appearance" onClose={() => setAppearanceOpen(false)}>
          <ListGroup>
            {APPEARANCE_OPTIONS.map((option) => (
              <ListRow
                key={option.value}
                title={option.label}
                selected={theme.preference === option.value}
                onPress={() => {
                  theme.setPreference(option.value);
                  setAppearanceOpen(false);
                }}
              />
            ))}
          </ListGroup>
        </Sheet>
      </> : null}

      {settingsView === 'reminders' ? <>
        <ListGroup
          header="Contextual reminders"
          footer={Platform.OS === 'web' ? 'Off until you turn them on. Reminders are scheduled in the iOS and Android apps.' : 'Off until you turn them on.'}
        >
          <ListRow
            title="Possible missing meal"
            subtitle="8 pm, only when today’s log is below your usual meals."
            accessory={reminderSwitch('Possible missing meal reminder', 'notification', data?.mealGap?.enabled ?? false, (value) => void toggleMealGap(value))}
          />
          <ListRow
            title="Planned workout approaching"
            subtitle="About an hour before a planned session."
            accessory={reminderSwitch('Planned workout reminder', 'workout-notification', data?.workoutPlan?.enabled ?? false, (value) => void toggleWorkoutPlan(value))}
          />
          <ListRow
            title="Sync needs attention"
            subtitle="Only for account, permission or data problems. Offline retries stay silent."
            accessory={reminderSwitch('Sync needs attention reminder', 'sync-notification', data?.syncIssue?.enabled ?? false, (value) => void toggleSyncAttention(value))}
          />
        </ListGroup>
      </> : null}

      {settingsView === 'data' ? <>
        <ListGroup header="Account and sync">
          <ListRow
            title={data?.account.user?.email ?? (data?.account.configured ? 'Not signed in' : 'Supabase not configured')}
            subtitle={data?.syncHealth?.lastSuccessAt
              ? `Last successful cloud sync ${formatSyncTimestamp(data.syncHealth.lastSuccessAt)}.`
              : data?.account.user
                ? 'No successful cloud sync is recorded on this device yet.'
                : data?.account.configured ? 'Local logging remains available.' : 'Add the public URL and publishable key in your environment.'}
            value={syncHealthLabel(data)}
          />
          {data?.syncHealth?.safeMessage ? <ListRow tone="warning" title="Sync needs attention" subtitle={`${data.syncHealth.safeMessage} Queued records remain on this device.`} /> : null}
          <ListRow
            title={`${data?.sync.pendingCount ?? 0} queued`}
            subtitle={data?.sync.actionRequiredCount ? `${data.sync.actionRequiredCount} need attention. Sync now retries them after you sign in or update the app.` : data?.sync.failedCount ? `${data.sync.failedCount} waiting for an automatic retry` : 'No records are waiting for upload.'}
          />
          <ListRow title="Sync now" tone="accent" busy={busy === 'sync'} onPress={() => void performSync()} />
          {data?.account.user
            ? <ListRow title="Sign out" tone="accent" busy={busy === 'account'} onPress={() => void run('account', async () => { await signOut(); await reload(); })} />
            : data?.account.configured ? <ListRow title="Sign in or create account" tone="accent" chevron onPress={() => router.push('/settings/account')} /> : null}
        </ListGroup>

        <ListGroup header="App recovery" footer="Holds only recovery codes and timestamps, on this device. No training, nutrition, wellness, AI, account or exception details.">
          <ListRow
            title={data?.diagnostics ? `${data.diagnostics.totalCount} app ${data.diagnostics.totalCount === 1 ? 'error' : 'errors'} recorded` : 'No app recovery errors recorded'}
            subtitle={data?.diagnostics ? `Latest code: ${formatRecoveryCode(data.diagnostics.lastCode)} · ${formatSyncTimestamp(data.diagnostics.lastOccurredAt)}` : null}
          />
          {data?.diagnostics ? <ListRow title="Clear recovery history" tone="accent" busy={busy === 'diagnostics'} onPress={confirmClearRecoveryHistory} /> : null}
        </ListGroup>

        <ListGroup header="Export" footer="Exports contain sensitive health, nutrition, training and AI records. Store and share them carefully.">
          <ListRow title="Workout CSV" tone="accent" busy={busy === 'workouts'} onPress={() => void run('workouts', () => exportWorkoutsCsv(db))} />
          <ListRow title="Nutrition CSV" tone="accent" busy={busy === 'nutrition'} onPress={() => void run('nutrition', () => exportNutritionCsv(db))} />
          <ListRow title="Full data JSON" tone="accent" busy={busy === 'all'} onPress={() => void run('all', async () => { await exportAllJson(db); setMessage(Platform.OS === 'web' ? 'Your full data JSON was downloaded by this browser.' : 'Your full data JSON was passed to the system share sheet.'); })} />
        </ListGroup>

        <ListGroup header="Google Sheets">
          <View style={{ padding: spacing.md, gap: spacing.xs }}>
            {Platform.OS !== 'web' ? <AppText style={{ color: theme.colors.textMuted }}>Google Sheets export is available in the web app.</AppText> : null}
            {sheetExport.state === 'idle' ? <AppText style={{ color: theme.colors.textMuted }}>Not connected. Google will ask for access to files created by JIEN only. The export contains Workouts and Nutrition tabs.</AppText> : null}
            {sheetExport.state === 'exporting' ? <AppText style={{ color: theme.colors.textMuted }}>Exporting local training and nutrition records to JIEN export…</AppText> : null}
            {sheetExport.state === 'done' ? <AppText style={{ color: theme.colors.success }}>{sheetExport.created ? 'JIEN export was created in Google Drive.' : 'JIEN export was updated without duplicate rows.'}</AppText> : null}
            {sheetExport.state === 'offline' || sheetExport.state === 'failed' ? <AppText style={{ color: theme.colors.warning }}>{sheetExport.message}</AppText> : null}
            <AppText style={{ color: theme.colors.textMuted }}>Google access is requested with the drive.file scope. JIEN cannot read unrelated Drive files.</AppText>
          </View>
          <View style={styles.dataActions}>
            {sheetExport.state === 'done' ? <Button label="Open Google Sheet" onPress={() => void Linking.openURL(sheetExport.url)} variant="secondary" /> : null}
            <Button
              label={sheetExport.state === 'offline' || sheetExport.state === 'failed' ? 'Retry Google Sheets export' : 'Export to Google Sheets'}
              onPress={() => void performGoogleSheetsExport()}
              busy={sheetExport.state === 'exporting'}
              disabled={sheetExport.state === 'exporting' || Platform.OS !== 'web'}
              variant="secondary"
            />
          </View>
        </ListGroup>
        <ListGroup header="Import">
          <ListRow title="Import workout history" subtitle="Preview a Hevy or Strong CSV and resolve exercise names before saving. Re-importing the same file will not duplicate sessions." chevron onPress={() => router.push('/settings/import-workouts' as never)} />
        </ListGroup>

        <ListGroup header="Your data" footer={offline && data?.account.user ? CONNECTION_REQUIRED : undefined}>
          <ListRow
            title="Delete account"
            subtitle={data?.account.user ? undefined : 'Sign in to delete your account.'}
            tone="danger"
            disabled={!data?.account.user || offline || !!busy || sheetExport.state === 'exporting'}
            onPress={() => setDeletionOwner(data?.account.user?.id ?? null)}
          />
        </ListGroup>
        <Sheet
          visible={!!deletionOwner}
          title={cloudDeletedForUserId ? 'Clear this device' : 'Delete account?'}
          closeLabel="Cancel"
          dismissible={!cloudDeletedForUserId && busy !== 'delete-account'}
          onClose={closeDeletion}
        >
          {!cloudDeletedForUserId ? <>
            <AppText>
              This permanently deletes your JIEN account, synced records and saved AI key. It also clears records on this device, including unsynced changes.
            </AppText>
            <AppText style={{ color: theme.colors.danger }}>This cannot be undone.</AppText>
            <Field
              label="Type DELETE to continue"
              value={deleteConfirmation}
              editable={!busy}
              onChangeText={setDeleteConfirmation}
              autoCapitalize="characters"
              autoCorrect={false}
            />
          </> : null}
          <View accessibilityLiveRegion="polite">
            {busy === 'delete-account' ? (
              <AppText>{cloudDeletedForUserId ? 'Clearing this device…' : 'Deleting account…'}</AppText>
            ) : offline && !cloudDeletedForUserId ? (
              <AppText style={{ color: theme.colors.danger }}>{CONNECTION_REQUIRED}</AppText>
            ) : deletionError ? (
              <AppText role="alert" style={{ color: theme.colors.danger }}>{deletionError}</AppText>
            ) : null}
          </View>
          <Button
            label={cloudDeletedForUserId ? 'Finish clearing this device' : action.retry ? 'Retry' : 'Permanently delete account'}
            onPress={() => void performAccountDeletion()}
            disabled={action.disabled}
            busy={busy === 'delete-account'}
            variant="danger"
          />
        </Sheet>
      </> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  viewSwitcher: { alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', borderRadius: radii.pill, padding: spacing.xxs, gap: spacing.xxs },
  message: { padding: spacing.md, borderRadius: radii.card },
  dataActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});

function syncHealthLabel(data: Awaited<ReturnType<typeof loadSettings>> | null): string {
  if (!data?.account.configured) return 'Local only';
  if (!data.account.user) return 'Not signed in';
  if (data.sync.actionRequiredCount > 0 || data.syncHealth?.state === 'action_required') return 'Needs attention';
  if (data.syncHealth?.state === 'partial') return 'Retry scheduled';
  if (data.sync.pendingCount > 0) {
    if (data.syncHealth?.state === 'offline') return 'Saved offline';
    return 'Upload queued';
  }
  if (data.syncHealth?.state === 'synced') return 'Cloud current';
  if (data.syncHealth?.state === 'offline') return 'Offline';
  return 'Checking sync';
}

function formatSyncTimestamp(value: string): string {
  const date = new Date(value);
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function formatRecoveryCode(value: string): string {
  return value.toLocaleLowerCase().replaceAll('_', ' ').replace(/(^|\s)\S/g, (letter) => letter.toLocaleUpperCase());
}
