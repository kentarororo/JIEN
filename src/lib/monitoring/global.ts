import { capture } from './index';

type Handler = (error: Error, fatal?: boolean) => void;

export function observeErrors() {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const error = (event: ErrorEvent) => capture(event.error);
    const rejection = (event: PromiseRejectionEvent) => capture(event.reason);
    window.addEventListener('error', error);
    window.addEventListener('unhandledrejection', rejection);
    return () => {
      window.removeEventListener('error', error);
      window.removeEventListener('unhandledrejection', rejection);
    };
  }
  const { ErrorUtils, HermesInternal } = globalThis as typeof globalThis & {
    ErrorUtils?: { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void };
    HermesInternal?: { enablePromiseRejectionTracker?(options: {
      allRejections: boolean; onUnhandled(id: number, reason: unknown): void;
    }): void };
  };
  const previous = ErrorUtils?.getGlobalHandler();
  const handler: Handler = (error, fatal) => {
    capture(error);
    previous?.(error, fatal);
  };
  if (previous) ErrorUtils?.setGlobalHandler(handler);
  // React Native owns the Hermes tracker in development.
  if (!__DEV__) HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true, onUnhandled: (_, reason) => capture(reason),
  });
  return () => {
    if (previous && ErrorUtils?.getGlobalHandler() === handler) ErrorUtils.setGlobalHandler(previous);
  };
}
