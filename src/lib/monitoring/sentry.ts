import type { Provider } from './index';

// Web only. Use the public ingestion endpoint without SDK auto-instrumentation,
// cookies, referrer, breadcrumbs, user context, stack traces or replay.
export function sentryProvider(dsn?: string, transport = globalThis.fetch): Provider | null {
  const match = /^https:\/\/([a-f0-9]{32})@(o\d+\.ingest(?:\.[a-z]+)?\.sentry\.io)\/(\d+)$/.exec(dsn ?? '');
  if (!match) return null;
  const [, key, host, project] = match;
  const endpoint = `https://${host}/api/${project}/envelope/?sentry_version=7&sentry_key=${key}`;
  return async ({ code, version, route }) => {
    const event_id = globalThis.crypto.randomUUID().replaceAll('-', '');
    const body = [
      { event_id }, { type: 'event' },
      { event_id, level: 'error', message: code, release: version, tags: { route } },
    ].map(item => JSON.stringify(item)).join('\n') + '\n';
    await transport(endpoint, {
      method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      body, signal: AbortSignal.timeout(5000),
    });
  };
}
