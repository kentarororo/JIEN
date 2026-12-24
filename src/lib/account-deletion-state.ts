export const CONNECTION_REQUIRED = 'Needs a connection to delete your synced data';

export function deletionAction(confirmation: string, offline: boolean, failed: boolean, cloudDeleted: boolean) {
  if (cloudDeleted) return { retry: false, disabled: false };
  return {
    retry: failed,
    disabled: offline || confirmation.trim() !== 'DELETE',
  };
}

export function deletionFailure(code?: string) {
  if (code === 'AUTH_REQUIRED') return 'Check which account is signed in before trying again. Local records are unchanged.';
  if (code === 'REQUEST_TIMEOUT') return 'The request timed out. Deletion is unconfirmed. Local records are unchanged.';
  return 'Deletion wasn’t confirmed. Local records are unchanged. Check your connection and retry.';
}
