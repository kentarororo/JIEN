import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Linking, StyleSheet, Switch, View } from 'react-native';

import { AppText, Button, Card, Field, Pill, Screen, ScreenHeading, SectionHeading, StatePanel } from '@/components/ui';
import {
  getAiGuidanceHealth,
  type AiGuidanceHealth,
  describeAiConnectionIssue,
  getAiConnectionStatus,
  removePersonalGeminiKey,
  savePersonalGeminiKey,
  type AiConnectionIssue,
  type AiConnectionStatus,
} from '@/lib/db';
import { useSQLiteContext } from '@/lib/db/database-context';
import { radii, spacing, typography, useJienTheme } from '@/theme';

const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey';
const GEMINI_SPEND_URL = 'https://aistudio.google.com/app/billing/spend';

export default function AiSettingsScreen() {
  const { colors } = useJienTheme();
  const router = useRouter();
  const db = useSQLiteContext();
  const [health, setHealth] = useState<AiGuidanceHealth | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [status, setStatus] = useState<AiConnectionStatus | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [acknowledgesFreeTierDataUse, setAcknowledgesFreeTierDataUse] = useState(false);
  const [acknowledgesBillingControl, setAcknowledgesBillingControl] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [loadIssue, setLoadIssue] = useState<AiConnectionIssue | null>(null);
  const [actionIssue, setActionIssue] = useState<AiConnectionIssue | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadIssue(null);
    setHealthError(false);
    try {
      setHealth(await getAiGuidanceHealth(db));
    } catch { setHealthError(true); }
    try {
      setStatus(await getAiConnectionStatus());
    } catch (cause) {
      setLoadIssue(describeAiConnectionIssue(cause));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const save = async () => {
    setActionIssue(null);
    setActionMessage(null);
    if (!apiKey.trim()) {
      setActionIssue({
        code: 'AI_KEY_REQUIRED',
        title: 'Paste your Gemini key first',
        message: 'Create or copy the key in Google AI Studio, then paste the full key above.',
        requestId: null,
        retryable: false,
      });
      return;
    }
    if (!acknowledgesBillingControl || !acknowledgesFreeTierDataUse) {
      setActionIssue({
        code: 'ACKNOWLEDGEMENT_REQUIRED',
        title: 'Confirm both notes first',
        message: 'Turn on both switches before verifying and storing the key.',
        requestId: null,
        retryable: false,
      });
      return;
    }
    setBusy(true);
    try {
      const next = await savePersonalGeminiKey(apiKey);
      setStatus(next);
      setApiKey('');
      setAcknowledgesBillingControl(false);
      setAcknowledgesFreeTierDataUse(false);
      setLoadIssue(null);
      setActionMessage('Connected. Gemini now powers meal-photo estimates and contextual wellness guidance.');
    } catch (cause) {
      setActionIssue(describeAiConnectionIssue(cause));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setActionIssue(null);
    setActionMessage(null);
    try {
      setStatus(await removePersonalGeminiKey());
      setConfirmRemove(false);
      setActionMessage('Your personal Gemini key was removed from JIEN. Revoke it in Google AI Studio too if you no longer need it.');
    } catch (cause) {
      setActionIssue(describeAiConnectionIssue(cause));
    } finally {
      setBusy(false);
    }
  };

  const appManaged = status?.credentialMode === 'app';
  const providerName = status?.provider === 'anthropic' ? 'Anthropic' : 'Gemini';

  return (
    <Screen>
      <ScreenHeading eyebrow="Settings" title="AI connection" />
      <Card style={{ backgroundColor: colors.accentSoft }}>
        <AppText style={styles.cardTitle}>One connection, both AI features</AppText>
        <AppText style={{ color: colors.textMuted }}>AI provides meal-photo estimates and contextual wellness explanations. Training progression works without AI.</AppText>
      </Card>

      {loading ? <StatePanel title="Checking AI connection" body="Reading only your secure connection status—not the key itself." loading /> : null}
      {loadIssue ? (
        <StatePanel
          title={loadIssue.title}
          body={issueBody(loadIssue)}
          actionLabel="Check again"
          onAction={() => void load()}
        />
      ) : null}

      <Card>
        <AppText style={styles.cardTitle}>Guidance health on this device</AppText>
        {healthError ? <AppText>Could not read local diagnostics. Check again.</AppText> : health ? <>
          <AppText>Last successful reply: {health.lastSuccess ? new Date(health.lastSuccess).toLocaleString() : 'No successful calls recorded'}</AppText>
          <AppText>Last error: {health.lastError ? `${health.lastError.message} (${new Date(health.lastError.at).toLocaleString()})` : 'None recorded'}</AppText>
        </> : <AppText>Reading local diagnostics...</AppText>}
        <Button label="Check again" onPress={() => void load()} disabled={loading || busy} variant="secondary" />
      </Card>

      {status ? (
        <Card>
          <View style={styles.statusRow}>
            <View style={styles.flex}>
              <AppText style={styles.cardTitle}>{status.configured ? `${providerName} configured` : 'AI is not configured'}</AppText>
              <AppText style={{ color: colors.textMuted }}>
                {status.credentialSource === 'personal'
                  ? 'Your personal key is encrypted in Supabase Vault.'
                  : status.credentialSource === 'app'
                    ? 'JIEN supplies this connection. Usage is paid by the app owner.'
                    : appManaged ? 'The app owner needs to finish the server setup.' : 'Connect a personal free-tier key to enable AI features.'}
              </AppText>
            </View>
            <Pill label={status.configured ? 'Configured' : 'Off'} active={status.configured} />
          </View>
          <AppText style={{ color: colors.textMuted }}>{status.usagePolicy === 'provider_managed'
            ? `No JIEN daily request cap. ${providerName} quota, rate limits, and billing settings apply.`
            : `This deployment still limits JIEN to ${status.limits?.photoPerUtcDay ?? 5} photos and ${status.limits?.contextPerUtcDay ?? 10} contextual replies per UTC day.`}</AppText>
          {status.configured ? (
            <Button label="Test with a meal photo" onPress={() => router.push('/meals/new')} variant="secondary" />
          ) : null}
        </Card>
      ) : null}

      {appManaged ? (
        <Card>
          <AppText style={styles.cardTitle}>No personal key needed</AppText>
          <AppText>Photo analysis sends the selected image and description to the configured provider. Contextual replies use your question and relevant records. Your AI consent setting still applies.</AppText>
          <AppText style={{ color: colors.textMuted }}>Any personal Gemini key you previously saved remains stored but is not used in this mode.</AppText>
        </Card>
      ) : status && !loading && !loadIssue ? <>
      <SectionHeading title="1. Create a free-tier key" detail="Usually under a minute" />
      <Card>
        <AppText>Open Google AI Studio, sign in, choose or create a project marked <AppText style={styles.strong}>Free</AppText>, then choose <AppText style={styles.strong}>Create API key</AppText> and copy it.</AppText>
        <Button label="Open Google AI Studio" onPress={() => void Linking.openURL(GEMINI_KEY_URL)} />
        <AppText style={[styles.small, { color: colors.textMuted }]}>For $0 usage, keep the project on Gemini’s Free tier and do not attach paid billing. If you use a paid project, review its spend settings before connecting the key.</AppText>
      </Card>

      <SectionHeading title="2. Connect it securely" detail="The key is verified before storage" />
      <Card>
        <Field
          label="Gemini API key"
          value={apiKey}
          onChangeText={setApiKey}
          placeholder="Paste your key"
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          textContentType="password"
          editable={!busy}
          hint="Sent once over HTTPS to JIEN’s Edge Function, then encrypted in Supabase Vault. It is never saved in this browser or returned to the app."
        />
        <Acknowledgement
          label="I understand this app does not cap requests; Google controls this project’s quota and billing. I will keep it Free or set the lowest available project spend cap before use."
          value={acknowledgesBillingControl}
          onValueChange={setAcknowledgesBillingControl}
        />
        <Acknowledgement
          label="I understand Google says free-tier prompts and images may be used to improve its products; paid-tier content is treated differently."
          value={acknowledgesFreeTierDataUse}
          onValueChange={setAcknowledgesFreeTierDataUse}
        />
        <Button
          label={status?.credentialSource === 'personal' ? 'Verify and replace key' : 'Verify and connect key'}
          onPress={() => void save()}
          busy={busy}
        />
        <View accessibilityLiveRegion="polite">
          {busy ? <AppText style={{ color: colors.textMuted }}>Checking the key with Gemini and encrypting it for this account…</AppText> : null}
          {actionIssue ? (
            <View style={[styles.inlineResult, { backgroundColor: colors.dangerSoft }]}>
              <AppText style={styles.cardTitle}>{actionIssue.title}</AppText>
              <AppText>{issueBody(actionIssue)}</AppText>
            </View>
          ) : null}
          {actionMessage ? (
            <View style={[styles.inlineResult, { backgroundColor: colors.successSoft }]}>
              <AppText style={styles.cardTitle}>Gemini is ready</AppText>
              <AppText>{actionMessage}</AppText>
            </View>
          ) : null}
        </View>
      </Card>

      <SectionHeading title="3. Control Gemini spend" detail="Google owns the usage boundary" />
      <Card style={{ backgroundColor: colors.warningSoft, borderColor: colors.warning }}>
        <AppText style={styles.cardTitle}>No JIEN daily cap</AppText>
        <AppText style={{ color: colors.textMuted }}>Meal-photo analyses and contextual replies continue until Gemini applies the project’s own quota, rate limit, or billing boundary. Requests still use finite timeouts and bounded retries.</AppText>
        <AppText style={styles.cardTitle}>Recommended: keep the effective limit at $0</AppText>
        <AppText style={{ color: colors.textMuted }}>The safest option is a Free project with no paid billing attached. If AI Studio offers a project spend cap for your paid project, set it to $0 or the lowest value Google accepts. Google describes spend caps as experimental and says billing can lag by about ten minutes, so a cap is not a strict zero-overage guarantee.</AppText>
        <Button label="Open Gemini spend settings" onPress={() => void Linking.openURL(GEMINI_SPEND_URL)} variant="secondary" />
      </Card>

      </> : null}

      {status?.credentialSource === 'personal' ? (
        <Card>
          <AppText style={styles.cardTitle}>Disconnect personal key</AppText>
          <AppText style={{ color: colors.textMuted }}>Removing it disables your personal connection in JIEN. It does not revoke the key in Google AI Studio.</AppText>
          {confirmRemove ? (
            <View style={styles.actions}>
              <Button label="Remove from JIEN" onPress={() => void remove()} busy={busy} variant="danger" />
              <Button label="Keep connected" onPress={() => setConfirmRemove(false)} disabled={busy} variant="quiet" />
            </View>
          ) : <Button label="Disconnect personal key" onPress={() => setConfirmRemove(true)} variant="quiet" />}
        </Card>
      ) : null}
    </Screen>
  );
}

function issueBody(issue: AiConnectionIssue) {
  return issue.requestId
    ? `${issue.message} Reference: ${issue.requestId}`
    : issue.message;
}

function Acknowledgement({ label, value, onValueChange }: { label: string; value: boolean; onValueChange: (value: boolean) => void }) {
  const { colors } = useJienTheme();
  return (
    <View style={styles.ackRow}>
      <AppText style={styles.flex}>{label}</AppText>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.surfaceMuted, true: colors.wood }}
        thumbColor={colors.surfaceRaised}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cardTitle: { ...typography.bodyLarge, fontWeight: '700' },
  strong: { fontWeight: '700' },
  small: { ...typography.caption },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  ackRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52 },
  actions: { gap: spacing.sm },
  inlineResult: { borderRadius: radii.control, padding: spacing.md, gap: spacing.xs },
  flex: { flex: 1 },
});
