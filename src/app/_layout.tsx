import { isQaSignInPath } from '@/lib/auth/web-auth-state';
import Head from 'expo-router/head';
import { LaunchScreen } from '@/components/launch-screen';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useGlobalSearchParams, usePathname, useRouter } from 'expo-router';
import { SQLiteProvider, useSQLiteContext } from '@/lib/db/database-context';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { AppErrorBoundary } from '@/components/app-error-boundary';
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
  WebSQLiteHandoffPanel,
  WebSQLiteProviderErrorBoundary,
} from '@/components/web-sqlite-gate';
import {
  isNativeOAuthCallbackPath,
  parseWebOAuthCallbackUrl,
  type OAuthCallbackRequest,
} from '@/lib/auth/oauth';
import { migrateDatabase, recordRuntimeDiagnostic } from '@/lib/db';
import { configureNotificationHandling } from '@/lib/notifications';
import { prepareDailyRoutes, registerOfflineAppShell } from '@/lib/pwa';
import { syncWebChrome } from '@/lib/ui/app-shell';
import { JienThemeProvider, useJienTheme } from '@/theme';

configureNotificationHandling();

function AppNavigator() {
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
        screenLayout={Platform.OS === 'web'
          ? ({ children, navigation, options }) => (
            <WebScreenTransition navigation={navigation} presentation={options.presentation === 'modal' ? 'modal' : 'card'}>
              {children}
            </WebScreenTransition>
          )
          : undefined}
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
  useEffect(prepareDailyRoutes, []);
  const db = useSQLiteContext();
  const recordError = useCallback((error: Error) => {
    void recordRuntimeDiagnostic(db, error).catch(() => undefined);
  }, [db]);
  return (
    <AppErrorBoundary scope="runtime" onError={recordError}>
      <WebSQLiteDatabaseLifecycle />
      <WebCloudHydrationGate>
        <AppRuntime />
        <AppNavigator />
      </WebCloudHydrationGate>
    </AppErrorBoundary>
  );
}

export default function RootLayout() {
  const pathname = usePathname();
  return (
    <>
      {Platform.OS === 'web' ? (
        <Head>
          <title>JIEN</title>
          {isQaSignInPath(pathname) ? <meta name="robots" content="noindex, nofollow" /> : null}
        </Head>
      ) : null}
      <Startup />
    </>
  );
}

function Startup() {
  const pathname = usePathname();
  const params = useGlobalSearchParams<{
    code?: string | string[];
    error?: string | string[];
    error_description?: string | string[];
  }>();
  // Ownership belongs to the document. A cross-tab sign-out and sign-in
  // must not remount a displaced owner when the auth gate changes state.
  const [displaced, setDisplaced] = useState(false);
  const onDisplaced = useCallback(() => setDisplaced(true), []);
  // Check the browser URL for an OAuth return before loading SQLite.
  const [webUrlReady, setWebUrlReady] = useState(Platform.OS !== 'web');

  useEffect(() => {
    if (Platform.OS === 'web') {
      setWebUrlReady(true);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') void registerOfflineAppShell();
  }, []);

  if (!webUrlReady) {
    // On web the page canvas behind this already matches light or dark mode.
    return <LaunchScreen />;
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

  if (!callbackRequest && displaced) return <WebSQLiteHandoffPanel />;

  // Web auth uses browser storage. Only an authenticated tab needs to
  // request ownership of SQLite and wait for the previous owner to yield.
  return (
    <AppErrorBoundary scope="startup">
      {callbackRequest
        ? <OAuthCallbackCompletion request={callbackRequest} />
        : <WebAuthGate><WebSQLiteGate onDisplaced={onDisplaced}><DatabaseApp /></WebSQLiteGate></WebAuthGate>}
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  headerBack: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
