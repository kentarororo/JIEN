export type WebAuthGateKind = 'loading' | 'signed_out' | 'offline' | 'error' | 'ready';

/**
 * A browser losing its network must not evict an already-restored Supabase
 * session. The account-scoped database remains usable offline and will sync
 * after connectivity returns.
 */
export function authKindAfterGoingOffline(current: WebAuthGateKind): WebAuthGateKind {
  return current === 'ready' ? 'ready' : 'offline';
}

/**
 * Unlisted entry for tester accounts (#120). Google blocks automated browsers,
 * so QA agents sign in with an email and password that Ken creates in Supabase
 * Auth. Normal visitors never see this form: only this exact path shows it.
 * Who can sign in is decided by Supabase (sign-ups off, accounts created by Ken),
 * not by anything in this repo.
 */
export const QA_SIGN_IN_PATH = '/qa-sign-in';

export function isQaSignInPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return trimmed.toLowerCase() === QA_SIGN_IN_PATH;
}

export function qaSignInInputError(email: string, password: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return 'Enter the tester email.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'That email doesn’t look right.';
  if (!password) return 'Enter the tester password.';
  return null;
}

/** Plain-English copy for Supabase password sign-in failures. */
export function qaSignInFailureMessage(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  const message = raw.toLowerCase();
  if (message.includes('invalid login credentials')) return 'Email or password is wrong.';
  if (message.includes('email not confirmed')) return 'This tester account isn’t confirmed yet. Confirm it in Supabase Auth.';
  if (message.includes('email logins are disabled') || message.includes('provider is not enabled')) {
    return 'Email sign-in is switched off for this project. Turn on the Email provider in Supabase Auth.';
  }
  if (message.includes('failed to fetch') || message.includes('network')) return 'Couldn’t reach the account service. Check the connection and try again.';
  return 'Sign-in didn’t finish. Try again.';
}
