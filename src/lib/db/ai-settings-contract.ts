export type AiConnectionStatus = {
  configured: boolean;
  credentialSource: 'personal' | 'app' | null;
  provider: 'gemini' | 'anthropic' | null;
  credentialMode?: 'app' | 'personal-first';
  model: string;
  usagePolicy: 'provider_managed' | 'legacy_daily_cap';
  limits: null | {
    photoPerUtcDay: number;
    contextPerUtcDay: number;
  };
  requestId: string;
};

export type AiConnectionIssue = {
  code: string;
  title: string;
  message: string;
  requestId: string | null;
  retryable: boolean;
};

export function describeAiConnectionIssue(cause: unknown): AiConnectionIssue {
  const edge = asRecord(cause);
  const code = typeof edge?.code === 'string' ? edge.code : null;
  if (!code) {
    return {
      code: 'AI_CONNECTION_FAILED',
      title: 'AI connection unavailable',
      message: cause instanceof Error && cause.message
        ? cause.message
        : 'The AI connection could not be checked. Try again.',
      requestId: null,
      retryable: false,
    };
  }

  const issue = {
    code,
    requestId: typeof edge?.requestId === 'string' ? edge.requestId : null,
    retryable: edge?.retryable === true,
  };
  switch (code) {
    case 'AI_CONSENT_REQUIRED':
      return { ...issue, title: 'AI is off', message: 'Review privacy choices in Settings to use AI.' };
    case 'AI_MANAGED_BY_APP':
      return { ...issue, title: 'AI is supplied by JIEN', message: 'A personal key is not needed. Refresh this page to see the current connection.' };
    case 'AI_KEY_INVALID':
      return { ...issue, title: 'Google rejected this key', message: 'Copy an active Gemini API key from Google AI Studio, then paste it again.' };
    case 'AI_MODEL_UNAVAILABLE':
      return { ...issue, title: 'Gemini model unavailable', message: 'The key works, but its Google project cannot use JIEN’s current multimodal model. Choose an eligible project in AI Studio and create a new key.' };
    case 'AI_KEY_QUOTA_EXCEEDED':
      return { ...issue, title: 'Gemini quota unavailable', message: 'The key is recognized, but this Google project has no available Gemini quota. Check its Free/Paid tier and quota page.' };
    case 'AI_KEY_VERIFICATION_TIMEOUT':
    case 'REQUEST_TIMEOUT':
      return { ...issue, title: 'Gemini took too long to respond', message: 'Your key is still in the field. Check your connection and try again.' };
    case 'NETWORK_REQUIRED':
      return { ...issue, title: 'A connection is required', message: 'Your key is still in the field. Reconnect to the internet and try again.' };
    case 'AUTH_REQUIRED':
      return { ...issue, title: 'Sign in again first', message: 'Your JIEN session expired. Sign in with Google again, then reconnect the key.' };
    case 'HTTP_404':
      return { ...issue, title: 'AI connector not deployed', message: 'This build is missing the ai-settings Edge Function. Deploy the current Supabase functions, then try again.' };
    case 'AI_KEY_SAVE_FAILED':
    case 'AI_KEY_STATUS_FAILED':
      return { ...issue, title: 'Secure key store unavailable', message: 'The current Supabase AI-credentials migration has not been applied successfully. Apply it, then try again.' };
    case 'SERVICE_NOT_CONFIGURED':
      return { ...issue, title: 'Secure AI service unavailable', message: 'The Edge Function cannot reach its protected Supabase server credentials. This is a deployment issue, not a problem with your key.' };
    case 'AI_KEY_VERIFICATION_FAILED':
      return { ...issue, title: 'Gemini could not verify the key', message: 'Google’s key check is temporarily unavailable. Your key was not stored; try again shortly.' };
    default:
      return {
        ...issue,
        title: 'AI connection unavailable',
        message: typeof edge?.message === 'string' && edge.message
          ? edge.message
          : 'The AI connection could not be checked. Try again.',
      };
  }
}

export function parseAiConnectionStatus(value: unknown): Omit<AiConnectionStatus, 'requestId'> {
  const row = asRecord(value);
  const limits = asRecord(row?.limits);
  const model = typeof row?.model === 'string' ? row.model.trim() : '';
  const source = row?.credentialSource;
  if (!row || typeof row.configured !== 'boolean'
    || (source !== 'personal' && source !== 'app' && source !== null)
    || (row.provider !== 'gemini' && row.provider !== 'anthropic' && row.provider !== null)
    || (row.credentialMode !== undefined && row.credentialMode !== 'app' && row.credentialMode !== 'personal-first')
    || !model) {
    throw new Error('AI connection status could not be read.');
  }
  if (row.usagePolicy === 'provider_managed') {
    return {
      configured: row.configured,
      ...(row.credentialMode ? { credentialMode: row.credentialMode } : {}),
      credentialSource: source,
      provider: row.provider,
      model,
      usagePolicy: 'provider_managed',
      limits: null,
    };
  }
  const photoPerUtcDay = positiveInteger(limits?.photoPerUtcDay);
  const contextPerUtcDay = positiveInteger(limits?.contextPerUtcDay);
  if (photoPerUtcDay == null || contextPerUtcDay == null) {
    throw new Error('AI connection status could not be read.');
  }
  return {
    configured: row.configured,
    credentialSource: source,
    provider: row.provider,
    model,
    usagePolicy: 'legacy_daily_cap',
    limits: { photoPerUtcDay, contextPerUtcDay },
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 1000
    ? value
    : null;
}
