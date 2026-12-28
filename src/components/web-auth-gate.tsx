import { WelcomeLinks } from './welcome-links';
import { LaunchScreen } from '@/components/launch-screen';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { ActivityIndicator, Image, ScrollView, useWindowDimensions, Platform, Pressable, StyleSheet, Text, TextInput, useColorScheme, View } from 'react-native';

import { signInWithGoogle, signInWithPassword } from '@/lib/auth';
import {
  authKindAfterGoingOffline,
  isQaSignInPath,
  qaSignInFailureMessage,
  qaSignInInputError,
} from '@/lib/auth/web-auth-state';
import { getSupabaseClient } from '@/lib/db/supabase';
import { radii, resolveTheme, spacing, typography } from '@/theme/tokens';

type GateState =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'offline' }
  | { kind: 'error' }
  | { kind: 'ready'; session: Session };

export function WebAuthGate({ children }: PropsWithChildren) {
  if (Platform.OS !== 'web') return children;
  return <WebAuthGateContent>{children}</WebAuthGateContent>;
}

function WebAuthGateContent({ children }: PropsWithChildren) {
  const [state, setState] = useState<GateState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let client: SupabaseClient;
    const resolveSession = (session: Session | null) => {
      if (!active) return;
      if (session) setState({ kind: 'ready', session });
      else if (!navigator.onLine) setState({ kind: 'offline' });
      else setState({ kind: 'signed_out' });
    };
    try {
      client = getSupabaseClient();
      void client.auth.getSession().then(({ data, error }) => {
        if (error) throw error;
        resolveSession(data.session);
      }).catch(() => {
        if (active) setState({ kind: 'error' });
      });
      const { data } = client.auth.onAuthStateChange((_event, session) => resolveSession(session));
      const onOnlineChange = () => {
        if (!navigator.onLine) {
          setState((current) => (
            authKindAfterGoingOffline(current.kind) === 'ready'
              ? current
              : { kind: 'offline' }
          ));
        }
        else void client!.auth.getSession().then(({ data }) => resolveSession(data.session));
      };
      window.addEventListener('online', onOnlineChange);
      window.addEventListener('offline', onOnlineChange);
      return () => {
        active = false;
        data.subscription.unsubscribe();
        window.removeEventListener('online', onOnlineChange);
        window.removeEventListener('offline', onOnlineChange);
      };
    } catch {
      setState({ kind: 'error' });
      return () => { active = false; };
    }
  }, [attempt]);

  if (state.kind === 'ready') return children;
  return <WebAccountPanel state={state} onRetry={() => {
    setState({ kind: 'loading' });
    setAttempt((value) => value + 1);
  }} />;
}

function WebAccountPanel({ state, onRetry }: { state: Exclude<GateState, { kind: 'ready' }>; onRetry: () => void }) {
  const { colors } = resolveTheme(useColorScheme());
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const offline = state.kind === 'offline';
  const qaEntry = typeof window !== 'undefined' && isQaSignInPath(window.location.pathname);

  const signIn = async () => {
    setBusy(true);
    setAuthError(null);
    try { await signInWithGoogle(); }
    catch (cause) { setAuthError(cause instanceof Error ? cause.message : 'Google sign-in could not start.'); }
    finally { setBusy(false); }
  };

  const wide = useWindowDimensions().width >= 800;
  if (state.kind === 'loading') return <LaunchScreen />;
  if (state.kind === 'signed_out' && !qaEntry) {
    return (
      <ScrollView style={{backgroundColor: colors.canvas}} contentContainerStyle={styles.landing}>
        <View style={[styles.spread, wide && {flexDirection: 'row', justifyContent: 'space-evenly'}]}>
          <View style={styles.intro}>
            <View style={{flexDirection:'row', alignItems:'center',gap:spacing.sm}}>
              <Image source={{uri:'/icons/icon-192.png'}} style={styles.mark} />
              <Text style={[styles.brand, {color: colors.accent}]}>JIEN</Text>
            </View>
            <Text accessibilityRole="header" style={[styles.headline,{color: colors.text}]}>Training and food</Text>
            <Text style={[styles.body,{color: colors.textMuted}]}>Track your sets, log meals and compare your weekly progress. Keep logging offline after setup.</Text>
            <View style={{gap: spacing.xs}}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void signIn()}
                style={({pressed}) => [styles.button,{backgroundColor:colors.accent},pressed && styles.pressed]}>
                {busy ? <ActivityIndicator color={colors.textOnAccent}/> : <Text style={[styles.buttonLabel,{color: colors.textOnAccent}]}>Continue with Google</Text>}
              </Pressable>
              <Text style={[styles.note,{color: colors.textMuted}]}>Sign in or create an account to start logging.</Text>
              {authError ? <Text accessibilityRole="alert" style={[styles.error,{color: colors.danger}]}>{authError}</Text> : null}
            </View>
            <WelcomeLinks />
          </View>
          <FoodPreview />
        </View>
      </ScrollView>
    );
  }

  const recover = offline || state.kind === 'error';
  return (
    <ScrollView style={{ backgroundColor: colors.canvas }} contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {offline ? 'Connect to continue' : recover ? 'Session unavailable' : 'Sign in to JIEN'}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          {offline ? 'Reconnect to verify your account. No records were deleted.'
            : recover ? 'Your session could not be restored. No records were deleted.'
            : 'Use your email and password.'}
        </Text>
        {recover ? (
          <Pressable accessibilityRole="button" onPress={onRetry}
            style={({ pressed }) => [styles.button, { backgroundColor: colors.accent }, pressed && styles.pressed]}>
            <Text style={[styles.buttonLabel, { color: colors.textOnAccent }]}>Retry</Text>
          </Pressable>
        ) : <QaPasswordSignIn />}
      </View>
    </ScrollView>
  );
}

function FoodPreview() {
  const { colors } = resolveTheme(useColorScheme());
  return (
    <View accessibilityRole="image" accessibilityLabel="Example Food log with three foods and remaining macros"
      style={[styles.preview, { backgroundColor: colors.accentSoft }]}>
      <View style={[styles.paper, { backgroundColor: colors.surface }]}>
        <Text style={[styles.title, { color: colors.text }]}>Food</Text>
        <View style={styles.metric}>
          <Text style={[styles.headline, { color: colors.text }]}>1,234</Text>
          <Text style={[styles.label, { color: colors.textMuted }]}>of 2,020 kcal</Text>
          <View style={[styles.track, { backgroundColor: colors.accentSoft }]}>
            <View style={[styles.track, { width: '61%', backgroundColor: colors.accent }]} />
          </View>
          <Text style={[styles.label, { color: colors.accent }]}>786 kcal left</Text>
        </View>
        <View style={styles.metric}>
          <Text style={[styles.label, { color: colors.text }]}>Protein · 50 of 130 g</Text>
          <View style={[styles.track, { backgroundColor: colors.successSoft }]}>
            <View style={[styles.track, { width: '38%', backgroundColor: colors.success }]} />
          </View>
        </View>
        <View>
          {[['Katong laksa', 757], ['Teh tarik', 190], ['Kaya toast with two eggs', 287]].map(([food, kcal]) => (
            <View key={food} style={[styles.foodRow, { borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.text, flexShrink: 1 }]}>{food}</Text>
              <Text style={[styles.body, { color: colors.textMuted }]}>{kcal} kcal</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

// Unlisted tester sign-in (issue 120). The session listener above picks up the new
// session, so a successful sign-in simply mounts the app.
function QaPasswordSignIn() {
  const { colors } = resolveTheme(useColorScheme());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const inputError = qaSignInInputError(email, password);
    if (inputError) { setError(inputError); return; }
    setBusy(true);
    setError(null);
    try { await signInWithPassword(email, password); }
    catch (cause) { setError(qaSignInFailureMessage(cause)); }
    finally { setBusy(false); }
  };

  const inputStyle = [styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.canvas }];
  return (
    <View style={styles.form}>
      <Text nativeID="qa-email-label" style={[styles.label, { color: colors.text }]}>Email</Text>
      <TextInput
        accessibilityLabel="Email"
        aria-labelledby="qa-email-label"
        autoCapitalize="none"
        autoComplete="email"
        inputMode="email"
        value={email}
        onChangeText={setEmail}
        editable={!busy}
        style={inputStyle}
      />
      <Text nativeID="qa-password-label" style={[styles.label, { color: colors.text }]}>Password</Text>
      <TextInput
        accessibilityLabel="Password"
        aria-labelledby="qa-password-label"
        autoCapitalize="none"
        autoComplete="current-password"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
        onSubmitEditing={() => void submit()}
        editable={!busy}
        style={inputStyle}
      />
      {error ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Sign in" disabled={busy} onPress={() => void submit()} style={({ pressed }) => [styles.button, { backgroundColor: colors.accent }, pressed && styles.pressed]}>
        {busy ? <ActivityIndicator color={colors.textOnAccent} /> : <Text style={[styles.buttonLabel, { color: colors.textOnAccent }]}>Sign in</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  landing: { flexGrow:1, justifyContent:'center', alignItems:'center', padding:spacing.xl },
  spread: { width:'100%', maxWidth:1080, gap:spacing.xl, alignItems:'center' },
  intro: { flexShrink:1, width:'100%', maxWidth:400, gap:spacing.lg },
  mark: {width:48,height:48,borderRadius:radii.control},
  headline: {...typography.display, fontWeight:'700'},
  note: {...typography.label,textAlign:'center'},
  preview: {width:'100%',maxWidth:320, padding:spacing.md, borderRadius:radii.sheet},
  paper: { padding: spacing.md, gap: spacing.md, borderRadius: radii.card },
  metric: { gap: spacing.xs },
  track: { height: spacing.xs, borderRadius: radii.pill },
  foodRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth },
  form: { gap: spacing.sm },
  label: { ...typography.label, fontWeight: '600' },
  input: { ...typography.body, minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, paddingHorizontal: spacing.md },
  screen: { flexGrow: 1, padding: spacing.lg, justifyContent: 'center' },
  card: { width: '100%', maxWidth: 520, alignSelf: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.card, padding: spacing.xl, gap: spacing.md },
  brand: { ...typography.bodyLarge, fontWeight: '700', letterSpacing: 1.2 },
  title: { ...typography.title, fontWeight: '700' },
  body: { ...typography.body },
  error: { ...typography.label, fontWeight: '600' },
  button: { minHeight: 48, borderRadius: radii.control, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { ...typography.body, fontWeight: '700' },
  pressed: { opacity: 0.7, transform: [{ scale: 0.98 }] },
});
