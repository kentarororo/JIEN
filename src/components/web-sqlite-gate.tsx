import { useSQLiteContext } from '@/lib/db/database-context';
import { Component, createContext, type ErrorInfo, type PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import {
  createWebSQLiteOwnershipCoordinator,
  type WebSQLiteOwnershipCoordinator,
  type WebSQLiteOwnershipChannel,
} from '@/lib/web-sqlite-lifecycle';
import {
  describeWebSQLiteStartupFailure,
} from '@/lib/web-sqlite-bootstrap';
import { webSQLiteWorkerRegistry } from '@/lib/web-worker-registry';
import { radii, resolveTheme, spacing, typography } from '@/theme/tokens';

const BOOT_RELOAD_KEY = 'jien:sqlite-bootstrap-reload:v2';

type WebSQLiteOwnershipContextValue = {
  closeBeforeReload: () => void;
  registerDatabaseCloser: (closeDatabaseSync: () => void) => () => void;
};

const WebSQLiteOwnershipContext = createContext<WebSQLiteOwnershipContextValue | null>(null);

export function useWebSQLiteBeforeReload(): () => void {
  return useContext(WebSQLiteOwnershipContext)?.closeBeforeReload ?? (() => undefined);
}

type OwnershipReadiness =
  | { state: 'preparing' }
  | { state: 'ready' }
  | { state: 'unsupported'; failure: ReturnType<typeof describeWebSQLiteStartupFailure> };

function createPageId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function createOwnershipChannel(name: string): WebSQLiteOwnershipChannel {
  const channel = new BroadcastChannel(name);
  return {
    close: () => channel.close(),
    listen(listener) {
      const handleMessage = (event: MessageEvent<unknown>) => listener(event.data);
      channel.addEventListener('message', handleMessage);
      return () => channel.removeEventListener('message', handleMessage);
    },
    postMessage: (message) => channel.postMessage(message),
  };
}

async function retireLegacyIsolationServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator) || !navigator.serviceWorker.getRegistrations) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations
    .filter((registration) => {
      const scriptUrl = registration.active?.scriptURL
        ?? registration.waiting?.scriptURL
        ?? registration.installing?.scriptURL
        ?? '';
      return new URL(scriptUrl, window.location.href).pathname.endsWith('/coi-serviceworker.js');
    })
    .map((registration) => registration.unregister()));
}

type GateProps = PropsWithChildren<{ onDisplaced: () => void }>;

export function WebSQLiteGate({ children, onDisplaced }: GateProps) {
  if (Platform.OS !== 'web') return children;
  return <WebSQLiteGateContent onDisplaced={onDisplaced}>{children}</WebSQLiteGateContent>;
}

function WebSQLiteGateContent({ children, onDisplaced }: GateProps) {
  const [ownershipReadiness, setOwnershipReadiness] = useState<OwnershipReadiness>({
    state: 'preparing',
  });
  const coordinator = useRef<WebSQLiteOwnershipCoordinator | null>(null);

  const registerDatabaseCloser = useCallback((closeDatabaseSync: () => void) => {
    return coordinator.current?.registerDatabaseCloser(closeDatabaseSync) ?? (() => undefined);
  }, []);
  const closeBeforeReload = useCallback(() => coordinator.current?.closeBeforeReload(), []);
  const ownershipContext = useMemo(() => ({ closeBeforeReload, registerDatabaseCloser }), [
    closeBeforeReload,
    registerDatabaseCloser,
  ]);

  useEffect(() => {
    void retireLegacyIsolationServiceWorker().catch((error) => {
      console.warn('Could not retire the legacy JIEN isolation service worker', error);
    });
  }, []);

  useEffect(() => {
    setOwnershipReadiness({ state: 'preparing' });
    try {
      const requestLock = 'locks' in navigator
        ? (name: string, callback: (lock: unknown) => Promise<void>) => navigator.locks.request(name, callback)
        : null;
      const ownership = createWebSQLiteOwnershipCoordinator({
        owner: { startedAt: Date.now(), pageId: createPageId() },
        requestLock,
        installWorkerTracking: () => webSQLiteWorkerRegistry.install(window),
        terminateWorkers: () => webSQLiteWorkerRegistry.shutdown(),
        reload: () => window.location.reload(),
        listenPageHide(listener) {
          window.addEventListener('pagehide', listener);
          return () => window.removeEventListener('pagehide', listener);
        },
        listenPageShow(listener) {
          const handlePageShow = (event: PageTransitionEvent) => listener(event.persisted);
          window.addEventListener('pageshow', handlePageShow);
          return () => window.removeEventListener('pageshow', handlePageShow);
        },
        createChannel: typeof globalThis.BroadcastChannel === 'function'
          ? createOwnershipChannel
          : undefined,
        onReady: () => setOwnershipReadiness({ state: 'ready' }),
        onDisplaced,
        onFailure: (cause) => setOwnershipReadiness({
          state: 'unsupported',
          failure: describeWebSQLiteStartupFailure(cause),
        }),
        onChannelWarning: (error) => console.warn('Web SQLite ownership channel is unavailable', error),
        onTeardownError: (error) => console.error('Failed to close the web SQLite owner', error),
      });
      coordinator.current = ownership;

      return () => {
        ownership.dispose();
        if (coordinator.current === ownership) coordinator.current = null;
      };
    } catch (cause) {
      webSQLiteWorkerRegistry.shutdown();
      setOwnershipReadiness({
        state: 'unsupported',
        failure: describeWebSQLiteStartupFailure(cause),
      });
    }
  }, [onDisplaced]);

  if (ownershipReadiness.state === 'ready') {
    return (
      <WebSQLiteOwnershipContext.Provider value={ownershipContext}>
        {children}
      </WebSQLiteOwnershipContext.Provider>
    );
  }

  return (
    <WebSQLiteStartupPanel
      failure={ownershipReadiness.state === 'unsupported' ? ownershipReadiness.failure : null}
      onRetry={() => {
        closeBeforeReload();
        reloadForOwnership();
      }}
    />
  );
}

function reloadForOwnership() {
  try {
    window.sessionStorage.removeItem(BOOT_RELOAD_KEY);
  } catch {
    // Reload remains a non-destructive retry when session storage is restricted.
  }
  window.location.reload();
}

export function WebSQLiteHandoffPanel() {
  return (
    <WebSQLiteStartupPanel
      actionLabel="Use this tab"
      failure={{
        code: 'LOCAL_STORAGE_HANDED_OFF',
        message: 'A newer tab is using local storage. No local data was deleted. Move control back to this tab to continue here.',
      }}
      onRetry={reloadForOwnership}
    />
  );
}

export function WebSQLiteDatabaseLifecycle() {
  if (Platform.OS !== 'web') return null;
  return <WebSQLiteDatabaseLifecycleContent />;
}

function WebSQLiteDatabaseLifecycleContent() {
  const database = useSQLiteContext();
  const ownership = useContext(WebSQLiteOwnershipContext);

  useEffect(() => {
    try {
      window.sessionStorage.removeItem(BOOT_RELOAD_KEY);
    } catch {
      // A successfully opened database is authoritative when storage is restricted.
    }

    return ownership?.registerDatabaseCloser(() => database.closeSync());
  }, [database, ownership]);

  return null;
}

export class WebSQLiteProviderStartupError extends Error {
  constructor(readonly cause: unknown) {
    super('Web SQLite provider failed to start.');
    this.name = 'WebSQLiteProviderStartupError';
  }
}

export function reportWebSQLiteProviderError(cause: Error): never {
  throw new WebSQLiteProviderStartupError(cause);
}

type BoundaryState = { error: Error | null };

export class WebSQLiteProviderErrorBoundary extends Component<PropsWithChildren, BoundaryState> {
  static contextType = WebSQLiteOwnershipContext;

  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (!(error instanceof WebSQLiteProviderStartupError)) return;
    (this.context as WebSQLiteOwnershipContextValue | null)?.closeBeforeReload();
    console.error('Web SQLite provider startup failed', error.cause, info.componentStack);
    const failure = describeWebSQLiteStartupFailure(error.cause);
    let shouldReload = false;
    try {
      const hasReloaded = window.sessionStorage.getItem(BOOT_RELOAD_KEY) === '1';
      shouldReload = !hasReloaded && failure.retryWithReload;
      if (shouldReload) window.sessionStorage.setItem(BOOT_RELOAD_KEY, '1');
    } catch {
      // Without a marker, show recovery controls instead of risking a loop.
    }
    if (shouldReload) setTimeout(() => window.location.reload(), 600);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (!(error instanceof WebSQLiteProviderStartupError)) throw error;

    const retry = () => {
      (this.context as WebSQLiteOwnershipContextValue | null)?.closeBeforeReload();
      try {
        window.sessionStorage.removeItem(BOOT_RELOAD_KEY);
      } catch {
        // Reload remains a non-destructive retry when session storage is restricted.
      }
      window.location.reload();
    };

    return (
      <WebSQLiteStartupPanel
        failure={describeWebSQLiteStartupFailure(error.cause)}
        onRetry={retry}
      />
    );
  }
}

function WebSQLiteStartupPanel({
  actionLabel = 'Try again',
  failure,
  onRetry,
}: {
  actionLabel?: string;
  failure: { code: string; message: string; detail?: string } | null;
  onRetry: () => void;
}) {
  const colorScheme = useColorScheme();
  const { colors } = resolveTheme(colorScheme);
  const isPreparing = failure == null;

  return (
    <View style={[styles.screen, { backgroundColor: colors.canvas }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.eyebrow, { color: colors.accent }]}>WEB TESTER STARTUP</Text>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {isPreparing ? 'Preparing JIEN...' : 'JIEN could not start'}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          {isPreparing
            ? 'Opening local storage. This page may retry once automatically.'
            : failure?.message}
        </Text>
        {failure ? (
          <>
            <Text selectable style={[styles.code, { color: colors.warning }]}>Startup code: {failure.code}</Text>
            {failure.detail ? (
              <Text selectable style={[styles.detail, { color: colors.textMuted }]}>{failure.detail}</Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={onRetry}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: colors.accent },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.buttonLabel, { color: colors.textOnAccent }]}>{actionLabel}</Text>
            </Pressable>
          </>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: spacing.lg, justifyContent: 'center' },
  card: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.card,
    padding: spacing.xl,
    gap: spacing.sm,
  },
  eyebrow: { ...typography.caption, fontWeight: '700', letterSpacing: 0.6 },
  title: { ...typography.title, fontWeight: '700' },
  body: { ...typography.body },
  code: { ...typography.caption },
  detail: { ...typography.caption },
  button: {
    minHeight: 48,
    borderRadius: radii.control,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: { ...typography.body, fontWeight: '700' },
  pressed: { opacity: 0.72 },
});
