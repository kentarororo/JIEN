import { allowReports } from '@/lib/monitoring';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Network from 'expo-network';
import { useRouter } from 'expo-router';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getAccountState } from '@/lib/auth';
import { choiceStatus, NOTICE_VERSION, type Decision } from '@/lib/consent';
import { readDecision, reconcileDecision, restoreDecision, saveDecision } from '@/lib/db/consent';
import { useSQLiteContext } from '@/lib/db/database-context';
import { getSetting } from '@/lib/db/settings';
import { getSupabaseClient } from '@/lib/db/supabase';
import { subscribeToAccountSyncHealth } from '@/lib/db/sync-health';
import { syncAccountData } from '@/lib/db/cloud-sync';
import { spacing, typography, useJienTheme } from '@/theme';
import { ListGroup, ListRow } from './list';
import { PrivacyNotice } from './privacy-notice';
import { AppText, Button, pressedFeedback, Screen, ScreenHeading, StatePanel } from './ui';

function Choice({ title, body, checked, disabled, change }: {
  title: string; body: string; checked: boolean; disabled: boolean; change: () => void;
}) {
  const { colors } = useJienTheme();
  const [focus, setFocus] = useState(false);
  return (
    <Pressable accessibilityRole="checkbox" aria-checked={checked} aria-disabled={disabled} accessibilityState={{ checked, disabled }}
      accessibilityLabel={title} accessibilityHint={body} disabled={disabled} onPress={change}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      style={({ pressed }) => [styles.row, focus && { backgroundColor: colors.accentSoft }, pressed && pressedFeedback]}>
      <Ionicons size={24} color={disabled ? colors.textMuted : colors.accent} name={checked ? 'checkbox' : 'square-outline'} />
      <View style={styles.copy}>
        <AppText style={styles.title}>{title}</AppText>
        <AppText style={{ color: colors.textMuted }}>{body}</AppText>
      </View>
    </Pressable>
  );
}

export function PrivacyChoices({ owner, initial, done }: {
  owner: string; initial: Decision | null; done?: () => void;
}) {
  const db = useSQLiteContext();
  const { colors } = useJienTheme();
  const network = Network.useNetworkState();
  const offline = network.isConnected === false || network.isInternetReachable === false;
  const [choice, setChoice] = useState(initial);
  const [sync, setSync] = useState(initial?.sync ?? false);
  const [ai, setAi] = useState(initial?.ai ?? false);
  const [notice, setNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const dirty = choice?.sync !== sync || choice.ai !== ai;
  useEffect(() => {
    if (!choice?.pending || busy) return;
    let active = true;
    const refresh = async () => {
      const latest = await readDecision(db, owner);
      if (!active || !latest || latest.revision !== choice.revision || latest.pending) return;
      setChoice(latest);
      setMessage(latest.conflict ? '' : 'Choices saved.');
      if (latest.conflict) { setAi(false); setSync(false); }
    };
    const unsubscribe = subscribeToAccountSyncHealth(() => { void refresh().catch(() => undefined); });
    void refresh().catch(() => undefined);
    return () => { active = false; unsubscribe(); };
  }, [busy, choice, db, owner]);
  const save = async () => {
    setBusy(true);
    setMessage('');
    let saved = false;
    try {
      if ((await getAccountState()).user?.id !== owner) throw new Error();
      if (dirty) allowReports(null);
      const next = dirty || choice?.conflict || !choice ? await saveDecision(db, owner, sync, ai) : choice;
      saved = true;
      setChoice(next);
      if (offline) throw new Error();
      const confirmed = await reconcileDecision(db, getSupabaseClient(), owner);
      if (!confirmed) throw new Error();
      setChoice(confirmed);
      if (confirmed.conflict) {
        setSync(false);
        setAi(false);
        return;
      }
      if (done) done();
      else {
        setMessage('Choices saved.');
        void syncAccountData(db, { trigger: 'manual' }).catch(() => undefined);
      }
    } catch {
      setMessage(saved
        ? 'Saved here. Reconnect and retry to update your account. Other devices may still use the previous choices.'
        : 'Could not save on this device. Check the signed-in account and try again.');
    } finally {
      setBusy(false);
    }
  };
  if (notice) return <PrivacyNotice close={() => setNotice(false)} />;
  return (
    <Screen footer={<>
      {message || offline ? <AppText accessibilityRole="alert" style={typography.label}>
        {message || 'Offline. Changes apply here first. Reconnect to update other devices.'}
      </AppText> : null}
      <Button label={choice?.pending && !dirty ? 'Retry update' : sync ? 'Save choices' : 'Keep logs on this device'}
        onPress={() => void save()} busy={busy} disabled={busy} />
      {done && choice?.pending ? <Button label="Continue locally" variant="quiet" onPress={done} disabled={busy} /> : null}
    </>}>
      <ScreenHeading title="Privacy choices" />
      <AppText>Log on this device with both choices off. Change them anytime in Settings.</AppText>
      {choice?.conflict ? <AppText accessibilityRole="alert">Your account choices changed. Sync and AI are paused here. Review and save again.</AppText> : null}
      <ListGroup header={choiceStatus(choice)} footer="Not medical advice. AI estimates and guidance can be wrong. Consult a qualified clinician for health concerns.">
        <Choice title="Sync health records" checked={sync} disabled={busy}
          body="Store existing and future training, meals, sleep, measurements and injury notes in Supabase to restore across devices."
          change={() => { setMessage(''); setSync(!sync); if (sync) setAi(false); }} />
        <Choice title="Allow AI guidance" checked={ai} disabled={busy || !sync}
          body="Requires sync. Send relevant logs, questions and selected meal photos to Gemini or Anthropic for replies and estimates. Queued photos may retry."
          change={() => { setMessage(''); setAi(!ai); }} />
      </ListGroup>
      <ListGroup footer="Turning off sync stops new uploads and AI. Existing copies remain. Requests in progress may finish. Queued records can upload if you turn sync back on.">
        <ListRow title="Privacy notice" value={`Version ${NOTICE_VERSION}`} chevron onPress={() => setNotice(true)} />
      </ListGroup>
      <AppText style={{ color: colors.textMuted }}>Your account stores these choices and the decision time even if you decline.</AppText>
      {choice ? <AppText style={{ color: colors.textMuted }}>Last decision · {new Date(choice.time).toLocaleString()}</AppText> : null}
    </Screen>
  );
}

export function ConsentBoundary({ children, settings = false }: PropsWithChildren<{ settings?: boolean }>) {
  const db = useSQLiteContext();
  const router = useRouter();
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'signedOut' | { owner: string; choice: Decision | null }>('loading');
  useEffect(() => {
    let active = true;
    let generation = 0;
    const check = async () => {
      const id = ++generation;
      const publish = (next: typeof state) => { if (active && id === generation) setState(next); };
      try {
        const owner = (await getAccountState()).user?.id;
        if (!owner) return publish(settings ? 'signedOut' : 'ready');
        const bound = await getSetting(db, 'cloud_owner_user_id');
        if (bound && bound !== owner) return publish(settings ? 'error' : 'ready');
        const choice = await readDecision(db, owner) ?? await restoreDecision(db, getSupabaseClient(), owner).catch(() => null);
        publish(settings || !choice || choice.conflict ? { owner, choice } : 'ready');
      } catch {
        publish('error');
      }
    };
    void check();
    let unsubscribe: (() => void) | undefined;
    try {
      const { data } = getSupabaseClient().auth.onAuthStateChange(event => {
        if (event === 'SIGNED_OUT') allowReports(null);
        if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(() => { if (active) void check(); }, 0);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch { /* Native local-only mode has no Supabase client. */ }
    return () => { active = false; unsubscribe?.(); };
  }, [db, attempt, settings]);
  if (state === 'ready') return children;
  if (state === 'loading') return <Screen><StatePanel title="Checking privacy choices" body="Reading this device." loading /></Screen>;
  if (state === 'signedOut') return <Screen><StatePanel title="Sync and AI are off" body="Keep logging here or sign in to choose what to share." actionLabel="Sign in" onAction={() => router.push('/settings/account')} /></Screen>;
  if (state === 'error') return <Screen><StatePanel title="Privacy choices unavailable" body="Check the account and device storage." actionLabel="Try again" onAction={() => retry(attempt + 1)} /></Screen>;
  return <SafeAreaView style={styles.container} edges={settings ? [] : ['top', 'bottom']}>
    <PrivacyChoices key={state.owner} owner={state.owner} initial={state.choice} done={settings ? undefined : () => setState('ready')} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'flex-start', padding: spacing.md, gap: spacing.md },
  copy: { flex: 1, gap: spacing.xs },
  title: { ...typography.body, fontWeight: '600' },
});
