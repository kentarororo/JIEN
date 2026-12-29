import { PrivacyNotice } from './privacy-notice';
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
import { getSupabaseClient } from '@/lib/db';
import { radii, resolveTheme, spacing, typography } from '@/theme/tokens';

type GateState =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }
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
      }).catch((cause) => {
        if (active) setState({ kind: 'error', message: cause instanceof Error ? cause.message : 'Could not restore your session.' });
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
    } catch (cause) {
      setState({ kind: 'error', message: cause instanceof Error ? cause.message : 'Account service is unavailable.' });
      return () => { active = false; };
    }
  }, [attempt]);

  if (state.kind === 'ready') return children;
  return <WebAccountPanel state={state} onRetry={() => setAttempt((value) => value + 1)} />;
}

function WebAccountPanel({ state, onRetry }: { state: Exclude<GateState, { kind: 'ready' }>; onRetry: () => void }) {
  const { colors } = resolveTheme(useColorScheme());
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const loading = state.kind === 'loading';
  const offline = state.kind === 'offline';
  const error = authError ?? (state.kind === 'error' ? state.message : null);
  const qaEntry = typeof window !== 'undefined' && isQaSignInPath(window.location.pathname);

  const signIn = async () => {
    setBusy(true);
    setAuthError(null);
    try { await signInWithGoogle(); }
    catch (cause) { setAuthError(cause instanceof Error ? cause.message : 'Google sign-in could not start.'); }
    finally { setBusy(false); }
  };

  const [notice, showNotice] = useState(() => typeof window !== 'undefined' && window.location.pathname === '/privacy');
  const wide = useWindowDimensions().width >= 800;
  if (notice) return <PrivacyNotice close={() => {
    if (window.location.pathname === '/privacy') window.history.replaceState(null, '', '/');
    showNotice(false);
  }} />;
  const privacyLink = <Pressable accessibilityRole="button" onPress={() => showNotice(true)}
    style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
    <Text style={[styles.buttonLabel, { color: colors.accent }]}>Privacy notice</Text>
  </Pressable>;
  if (state.kind === 'signed_out' && !qaEntry) {
    return (
      <ScrollView style={{backgroundColor: colors.canvas}} contentContainerStyle={styles.landing}>
        <View style={[styles.spread, wide && {flexDirection: 'row', justifyContent: 'space-evenly'}]}>
          <View style={styles.intro}>
            <View style={{flexDirection:'row', alignItems:'center',gap:spacing.sm}}>
              <Image source={{uri:'/icons/icon-192.png'}} style={styles.mark} />
              <Text style={[styles.brand, {color: colors.accent}]}>JIEN</Text>
            </View>
            <Text accessibilityRole="header" style={[styles.headline,{color: colors.text}]}>Your training record, on every device</Text>
            <Text style={[styles.body,{color: colors.textMuted}]}>Log a meal, repeat a set and see how your weekly training lines up with food and weight. Keep logging offline.</Text>
            <View style={{gap: spacing.xs}}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void signIn()}
                style={({pressed}) => [styles.button,{backgroundColor:colors.accent},pressed && styles.pressed]}>
                {busy ? <ActivityIndicator color={colors.textOnAccent}/> : <Text style={[styles.buttonLabel,{color: colors.textOnAccent}]}>Continue with Google</Text>}
              </Pressable>
              <Text style={[styles.note,{color: colors.textMuted}]}>Create an account or sign in. Sync and AI are optional.</Text>
              {privacyLink}
              {error ? <Text accessibilityRole="alert" style={[styles.error,{color: colors.danger}]}>{error}</Text> : null}
            </View>
          </View>
          <View style={[styles.preview,{backgroundColor:colors.accentSoft}]}>
            <Image accessibilityLabel="Example Food log with three foods and remaining macros" source={{uri:'/food-preview.png'}} resizeMode="contain" style={styles.previewImage} />
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.brand, { color: colors.accent }]}>JIEN</Text>
        {loading ? <ActivityIndicator color={colors.accent} /> : null}
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {offline ? 'Connect to continue' : loading ? 'Restoring your session' : 'Your training record, on every device'}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          {offline
            ? 'Reconnect to verify this browser’s account.'
            : qaEntry
              ? 'Tester sign-in. Use the account Ken set up for you.'
              : 'Sign in to open your local records. Choose whether to sync them.'}
        </Text>
        {error ? <Text accessibilityRole="alert" style={[styles.error, { color: colors.danger }]}>{error}</Text> : null}
        {!loading ? privacyLink : null}
        {!loading && !offline && qaEntry ? <QaPasswordSignIn /> : null}
        {!loading && !offline && !qaEntry ? (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void signIn()} style={({ pressed }) => [styles.button, { backgroundColor: colors.accent }, pressed && styles.pressed]}>
            {busy ? <ActivityIndicator color={colors.textOnAccent} /> : <Text style={[styles.buttonLabel, { color: colors.textOnAccent }]}>Continue with Google</Text>}
          </Pressable>
        ) : null}
        {(offline || state.kind === 'error') ? (
          <Pressable accessibilityRole="button" onPress={onRetry} style={[styles.button, { borderColor: colors.border, borderWidth: 1 }]}>
            <Text style={[styles.buttonLabel, { color: colors.text }]}>Try again</Text>
          </Pressable>
        ) : null}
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
  intro: { width:'100%', maxWidth:400, gap:spacing.lg },
  mark: {width:48,height:48,borderRadius:radii.control},
  headline: {...typography.display, fontWeight:'700'},
  note: {...typography.label,textAlign:'center'},
  preview: {width:'100%',maxWidth:320, padding:spacing.md, borderRadius:radii.sheet},
  previewImage: {width:'100%',aspectRatio:390/844,borderRadius:radii.card},
  form: { gap: spacing.sm },
  label: { ...typography.label, fontWeight: '600' },
  input: { ...typography.body, minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, paddingHorizontal: spacing.md },
  screen: { flex: 1, padding: spacing.lg, justifyContent: 'center' },
  card: { width: '100%', maxWidth: 520, alignSelf: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.card, padding: spacing.xl, gap: spacing.md },
  brand: { ...typography.bodyLarge, fontWeight: '700', letterSpacing: 1.2 },
  title: { ...typography.title, fontWeight: '700' },
  body: { ...typography.body },
  error: { ...typography.label, fontWeight: '600' },
  button: { minHeight: 48, borderRadius: radii.control, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { ...typography.body, fontWeight: '700' },
  pressed: { opacity: 0.72 },
});
