import { router } from 'expo-router';
import { Component, useEffect, useState, type PropsWithChildren } from 'react';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { capture, diagnostic } from '@/lib/monitoring';
import { controls, radii, resolveTheme, spacing, typography, type ThemeColors } from '@/theme/tokens';
import { pressedFeedback } from './ui';

type Props = PropsWithChildren<{
  scope: 'startup' | 'runtime' | 'route';
  colors?: ThemeColors;
  path?: string;
}>;
type State = { code: string | null };

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { code: null };

  static getDerivedStateFromError(error: unknown): State {
    return { code: diagnostic(error, '/', '').code };
  }

  componentDidCatch(error: Error) {
    capture(error, this.props.path);
  }

  render() {
    if (!this.state.code) return this.props.children;
    return <Recovery {...this.props} code={this.state.code} retry={() => this.setState({ code: null })} />;
  }
}

// When the entire navigator has failed, wait for the replacement stack.
// Keep authentication, database and consent checks in the normal mount path.
let pendingToday = false;
export function useRecoveryNavigation() {
  useEffect(() => {
    if (pendingToday) {
      pendingToday = false;
      router.replace('/(tabs)/today');
    }
  }, []);
}

function Recovery({ scope, colors: override, code, retry }: Props & { code: string; retry: () => void }) {
  const system = useColorScheme();
  const colors = override ?? resolveTheme(system).colors;
  const today = () => {
    if (scope === 'route') router.replace('/(tabs)/today');
    else pendingToday = true;
    retry();
  };
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.content}>
          <Text accessibilityRole="header" accessibilityLiveRegion="assertive" style={[styles.title, { color: colors.text }]}>
            {scope === 'startup' ? 'JIEN couldn’t start' : 'This screen stopped'}
          </Text>
          <Text style={[typography.body, { color: colors.textMuted }]}>
            Saved records on this device are unchanged. Unsaved edits may be missing.
          </Text>
          <Text selectable style={[styles.code, { color: colors.textMuted, borderColor: colors.border }]}>Recovery code: {code}</Text>
          <Pressable accessibilityRole="button" onPress={retry}
            style={({ pressed }) => [styles.button, { backgroundColor: colors.accent }, pressed && pressedFeedback]}>
            <Text style={[styles.label, { color: colors.textOnAccent }]}>Reload</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={today}
            style={({ pressed }) => [styles.button, pressed && pressedFeedback]}>
            <Text style={[styles.label, { color: colors.accent }]}>Go to Today</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// The synthetic build can exercise React's real render failure path without
// shipping a crash URL, route or query parameter in production.
export function RenderProbe({ event = 'jien-test-render-failure' }: { event?: string }) {
  const [failed, fail] = useState(false);
  useEffect(() => {
    const crash = () => fail(true);
    window.addEventListener(event, crash);
    return () => window.removeEventListener(event, crash);
  }, [event]);
  if (failed) throw new Error('Synthetic render failure');
  return null;
}

export function RouteBoundary({ children, path, colors, focused }: PropsWithChildren<{
  path: string; colors: ThemeColors; focused: boolean;
}>) {
  return (
    <AppErrorBoundary scope="route" path={path} colors={colors}>
      {process.env.EXPO_PUBLIC_JIEN_E2E === '1' && focused ? <RenderProbe /> : null}
      {children}
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { flexGrow: 1, justifyContent: 'center', padding: spacing.xl },
  content: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: spacing.sm },
  title: { ...typography.title, fontWeight: '700' },
  code: { ...typography.label, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: spacing.md },
  button: { minHeight: controls.height, alignItems: 'center', justifyContent: 'center', borderRadius: radii.control },
  label: { ...typography.body, fontWeight: '600' },
});
