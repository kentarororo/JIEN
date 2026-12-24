let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function registerOfflineAppShell(): Promise<ServiceWorkerRegistration | null> {
  if (process.env.NODE_ENV !== 'production'
    || typeof navigator === 'undefined'
    || !('serviceWorker' in navigator)) return Promise.resolve(null);
  registrationPromise ??= navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .catch((error) => {
      registrationPromise = null;
      console.warn('Offline app shell is unavailable', error);
      return null;
    });
  return registrationPromise;
}

// A tab can lose connectivity before the first worker takes control, or run
// without one in private browsing. Load daily screens into Metro's module
// cache while signed in. Do not mount them or gate local data on a download.
export function prepareDailyRoutes() {
  if (process.env.NODE_ENV !== 'production' || process.env.EXPO_OS !== 'web') return;
  void Promise.allSettled([
    import('../app/(tabs)/_layout'),
    import('../app/(tabs)/today'),
    import('../app/(tabs)/food'),
    import('../app/(tabs)/train'),
    import('../app/meals/new'),
    import('../app/meals/[id]'),
    import('../app/workouts/new'),
    import('../app/workouts/[id]'),
  ]);
}
