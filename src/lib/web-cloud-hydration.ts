import type { AccountSyncResult } from '@/lib/db';

export function canOpenCachedWebDatabase(input: {
  result: AccountSyncResult;
  authenticatedUserId: string | null;
  localOwnerUserId: string | null;
  hasCompletedProfile: boolean;
  requiresCloudRebuild?: boolean;
}): boolean {
  if (input.result.state === 'synced') return true;
  if (input.requiresCloudRebuild) return false;
  if (input.result.state === 'action_required' && input.result.code === 'PRIVACY') {
    return Boolean(input.authenticatedUserId && input.authenticatedUserId === input.localOwnerUserId);
  }
  if (input.result.state !== 'offline' && input.result.state !== 'partial') return false;
  return Boolean(
    input.authenticatedUserId
    && input.localOwnerUserId === input.authenticatedUserId
    && input.hasCompletedProfile,
  );
}

export function hydrationCopy(result: AccountSyncResult | null): { title: string; body: string } {
  if (!result) return { title: 'Restoring account', body: 'Loading your profile and history before the app opens.' };
  if (result.state === 'synced') return { title: 'Account restored', body: 'Your training record is available.' };
  if (result.state === 'offline') return { title: 'Connection required', body: 'Connect to restore this account if it has not been cached on this browser yet.' };
  if (result.state === 'account_conflict') return { title: 'This account does not match', body: 'No local records were changed. Sign out, then use the Google account that owns this training record.' };
  if (result.state === 'signed_out') return { title: 'Your session ended', body: 'Sign in with Google again to restore your training record.' };
  if (result.state === 'not_configured') return { title: 'Account service is unavailable', body: 'This tester build is missing its public Supabase configuration.' };
  if ('error' in result) return { title: 'Cloud restore needs attention', body: result.error };
  return { title: 'Cloud restore needs attention', body: 'Your account could not be restored yet. Try again.' };
}
