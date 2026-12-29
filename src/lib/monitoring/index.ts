import { permitsSync, type Decision } from '../consent';
import { classifyRuntimeDiagnostic, type RuntimeDiagnosticCode } from '../db/runtime-diagnostic-code';

const screens = new Set([
  '/', '/today', '/train', '/food', '/wellness', '/settings', '/privacy', '/onboarding',
  '/auth/callback', '/qa-sign-in', '/cardio', '/exercises', '/foods', '/meals/new',
  '/settings/account', '/settings/ai', '/settings/import-workouts', '/settings/macros',
  '/settings/privacy', '/wellness/body', '/wellness/sleep', '/workouts/new',
  '/workouts/plan', '/workouts/programme',
]);

function screenName(path: string) {
  const screen = path.split(/[?#]/, 1)[0] ?? '';
  if (screens.has(screen)) return screen;
  const group = /^\/(workouts|meals|exercises)\/[^/]+$/.exec(screen);
  return group ? `/${group[1]}/[id]` : 'unknown';
}

// Never serialize an exception, URL, navigation params or session, even locally.
export function diagnostic(cause: unknown, path: string, version: string) {
  let code: RuntimeDiagnosticCode = 'UI_RENDER_ERROR';
  try { code = classifyRuntimeDiagnostic(cause); } catch { /* Arbitrary rejection, including throwing getters. */ }
  return { code, route: screenName(path), version: /^\d+\.\d+\.\d+$/.test(version) ? version : 'unknown' };
}

export type Report = ReturnType<typeof diagnostic>;
export type Provider = (report: Report) => Promise<void>;

type Grant = { revision: string; owner: string };
let grant: Grant | null = null;
const listeners = new Set<() => void>();
export function subscribeReports(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function reportsEnabled(choice?: Decision | null) {
  return !!choice && permitsSync(choice) && grant?.revision === choice.revision && grant.owner === choice.owner;
}

// Separate, in-memory opt-in. A new account or consent revision needs a fresh choice.
export function allowReports(choice: Decision | null) {
  grant = permitsSync(choice) ? { revision: choice.revision, owner: choice.owner } : null;
  listeners.forEach(listener => listener());
}

export async function deliver(report: Report, provider: Provider | null, read: () => Promise<Decision | null>) {
  const atCapture = grant;
  if (!provider || !atCapture || globalThis.navigator?.onLine === false) return;
  try {
    const current = await read();
    if (atCapture === grant && reportsEnabled(current)) await provider(report);
  } catch {
    // Best effort only. No retry queue that can outlive withdrawal.
  }
}

type Recorder = (report: Report, occurredAt: string, localOnly: boolean) => void;
let recorder: Recorder | null = null;
let early: { code: RuntimeDiagnosticCode; time: string } | undefined;
let screen = '/';
let release = 'unknown';

export function setScreen(path: string, version: string) {
  screen = screenName(path);
  release = version;
}

export function attachRecorder(record: Recorder) {
  recorder = record;
  if (early) {
    record({ code: early.code, route: 'unknown', version: release }, early.time, true);
    early = undefined;
  }
  return () => { if (recorder === record) recorder = null; };
}

export function capture(cause: unknown, path = screen) {
  const report = diagnostic(cause, path, release);
  const time = new Date().toISOString();
  if (recorder) recorder(report, time, false);
  else early = { code: report.code, time };
}
