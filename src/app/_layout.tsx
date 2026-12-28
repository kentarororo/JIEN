import Constants from 'expo-constants';
import { attachRecorder, deliver, setScreen } from '@/lib/monitoring';
import { provider } from '@/lib/monitoring/config';
import { observeErrors } from '@/lib/monitoring/global';
import { getAccountState } from '@/lib/auth';
import { readDecision } from '@/lib/db/consent';
import { recordDiagnosticCode } from '@/lib/db/runtime-diagnostics';
import { ConsentBoundary } from '@/components/consent';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { SQLiteProvider, useSQLiteContext } from '@/lib/db/database-context';
import { StatusBar } from 'expo-status-bar';
import { useLayoutEffect, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { AppErrorBoundary, RenderProbe, RouteBoundary, useRecoveryNavigation } from '@/components/app-error-boundary';
import { AppRuntime } from '@/components/app-runtime';
import { GlobalTabBar } from '@/components/global-tab-bar';
import { WebScreenTransition } from '@/components/motion';
import { pressedFeedback } from '@/components/ui';
import { OAuthCallbackCompletion } from '@/components/oauth-callback-completion';
import { WebAuthGate } from '@/components/web-auth-gate';
import { WebCloudHydrationGate } from '@/components/web-cloud-hydration-gate';
import { WebUpdateBanner } from '@/components/web-update-banner';
import {
  reportWebSQLiteProviderError,
  WebSQLiteDatabaseLifecycle,
  WebSQLiteGate,
  WebSQLiteProviderErrorBoundary,
} from '@/components/web-sqlite-gate';
import {
  isNativeOAuthCallbackPath,
  parseWebOAuthCallbackUrl,
  type OAuthCallbackRequest,
} from '@/lib/auth/oauth';
import { migrateDatabase } from '@/lib/db';
import { configureNotificationHandling } from '@/lib/notifications';
import { registerOfflineAppShell } from '@/lib/pwa';
import { syncWebChrome } from '@/lib/ui/app-shell';
import { JienThemeProvider, themes, useJienTheme } from '@/theme';

configureNotificationHandling();

function AppNavigator() {
  useRecoveryNavigation();
  const router = useRouter();
  const { colors, isDark } = useJienTheme();
  useEffect(() => {
    // The status bar and overscroll area follow the app's own light/dark choice.
    if (Platform.OS === 'web' && typeof document !== 'undefined') syncWebChrome(document, colors.canvas);
  }, [colors.canvas]);
  return (
    <View style={[styles.app, { backgroundColor: colors.canvas }]}>
      <Stack
        // Native stacks already use the platform's own push and sheet
        // transitions; the web stack swaps instantly, so it gets the same
        // movement here (issue 206).
        screenLayout={({ children, navigation, options, route }) => {
          const content = Platform.OS === 'web'
            ? <WebScreenTransition navigation={navigation} presentation={options.presentation === 'modal' ? 'modal' : 'card'}>
                {children}
              </WebScreenTransition>
            : children;
          return route.name === '(tabs)' ? content : (
            <RouteBoundary colors={colors} path={'/' + route.name.replace(/(^|\/)index$/, '')} focused={navigation.isFocused()}>
              {content}
            </RouteBoundary>
          );
        }}
        screenOptions={{
          contentStyle: { backgroundColor: colors.canvas },
          headerStyle: { backgroundColor: colors.canvas },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          headerLeft: ({ canGoBack }) => canGoBack ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() => router.back()}
              style={({ pressed }) => [styles.headerBack, pressed && pressedFeedback]}
            >
              <Ionicons name="chevron-back" size={24} color={colors.text} />
            </Pressable>
          ) : undefined,
        }}
      >
        <Stack.Screen name="privacy" options={{ headerShown: false }} />
        <Stack.Screen name="settings/privacy" options={{ title: 'Privacy', presentation: 'modal' }} />
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
        <Stack.Screen name="workouts/new" options={{ title: 'Log workout', presentation: 'modal' }} />
        <Stack.Screen name="workouts/plan" options={{ title: 'Plan workout', presentation: 'modal' }} />
        <Stack.Screen name="workouts/programme" options={{ title: 'Training targets', presentation: 'modal' }} />
        <Stack.Screen name="workouts/[id]" options={{ title: 'Workout' }} />
        <Stack.Screen name="cardio" options={{ title: 'Cardio' }} />
        <Stack.Screen name="exercises/index" options={{ title: 'Exercise targets', presentation: 'modal' }} />
        <Stack.Screen name="exercises/[id]" options={{ title: 'Exercise history' }} />
        <Stack.Screen name="foods/index" options={{ title: 'My foods', presentation: 'modal' }} />
        <Stack.Screen name="meals/new" options={{ title: 'Add food', presentation: 'modal' }} />
        <Stack.Screen name="meals/[id]" options={{ title: 'Meal' }} />
        <Stack.Screen name="wellness/progress" options={{ title: 'Weekly review' }} />
        <Stack.Screen name="wellness/body" options={{ title: 'Body measurements', presentation: 'modal' }} />
        <Stack.Screen name="settings/macros" options={{ title: 'Macro targets', presentation: 'modal' }} />
        <Stack.Screen name="settings/import-workouts" options={{ title: 'Import workouts', presentation: 'modal' }} />
        <Stack.Screen name="settings/account" options={{ title: 'Account', presentation: 'modal' }} />
        <Stack.Screen name="settings/ai" options={{ title: 'AI connection', presentation: 'modal' }} />
      </Stack>
      <WebUpdateBanner />
      <GlobalTabBar />
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </View>
  );
}

function firstParam(value: string | string[] | undefined): string | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function DatabaseApp() {
  const database = (
    <SQLiteProvider
      databaseName="jien.db"
      onError={Platform.OS === 'web' ? reportWebSQLiteProviderError : undefined}
      onInit={migrateDatabase}
    >
      <JienThemeProvider>
        <DatabaseRuntime />
      </JienThemeProvider>
    </SQLiteProvider>
  );

  return Platform.OS === 'web'
    ? <WebSQLiteProviderErrorBoundary>{database}</WebSQLiteProviderErrorBoundary>
    : database;
}

function DatabaseRuntime() {
  const db = useSQLiteContext();
  useLayoutEffect(() => {
    let writes = Promise.resolve();
    return attachRecorder((report, time, localOnly) => {
      writes = writes.then(async () => {
        await recordDiagnosticCode(db, report.code, time);
      }).catch(() => undefined);
      if (!localOnly) void deliver(report, provider, async () => {
        const owner = (await getAccountState()).user?.id;
        return owner ? readDecision(db, owner) : null;
      });
    });
  }, [db]);
  return (
    <AppErrorBoundary scope="runtime">
      {process.env.EXPO_PUBLIC_JIEN_E2E === '1' ? <RenderProbe event="jien-test-runtime-failure" /> : null}
      <WebSQLiteDatabaseLifecycle />
      <ConsentBoundary>
        <WebCloudHydrationGate>
          <AppRuntime />
          <AppNavigator />
        </WebCloudHydrationGate>
      </ConsentBoundary>
    </AppErrorBoundary>
  );
}

export default function RootLayout() {
  useLayoutEffect(observeErrors, []);
  return <AppErrorBoundary scope="startup"><RootContent /></AppErrorBoundary>;
}

function RootContent() {
  const pathname = usePathname();
  useLayoutEffect(() => setScreen(pathname, Constants.expoConfig?.version ?? 'unknown'), [pathname]);
  const params = useGlobalSearchParams<{
    code?: string | string[];
    error?: string | string[];
    error_description?: string | string[];
  }>();
  // Match the static server render on web and, critically, do not let SQLite
  // begin loading until the browser URL has been checked for an OAuth return.
  const [webUrlReady, setWebUrlReady] = useState(Platform.OS !== 'web');

  useEffect(() => {
    if (Platform.OS === 'web') setWebUrlReady(true);
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') void registerOfflineAppShell();
  }, []);

  if (!webUrlReady) {
    // On web the page canvas behind this already matches light or dark mode.
    return <View style={[styles.boot, Platform.OS !== 'web' && { backgroundColor: themes.light.colors.canvas }]}><ActivityIndicator color={themes.light.colors.accent} /></View>;
  }

  let callbackRequest: OAuthCallbackRequest | null = null;
  if (Platform.OS === 'web' && typeof globalThis.location !== 'undefined') {
    callbackRequest = parseWebOAuthCallbackUrl(globalThis.location.href);
  }
  if (!callbackRequest && isNativeOAuthCallbackPath(pathname)) {
    callbackRequest = {
      code: firstParam(params.code),
      errorCode: firstParam(params.error),
      errorDescription: firstParam(params.error_description),
    };
  }

  return (
    <>
      {callbackRequest
        ? <OAuthCallbackCompletion request={callbackRequest} />
        : <WebSQLiteGate><WebAuthGate><DatabaseApp /></WebAuthGate></WebSQLiteGate>}
    </>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  boot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  headerBack: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
