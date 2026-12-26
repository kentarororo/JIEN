export function aiGuidanceErrorMessage(code: string, fallback: string): string {
  switch (code) {
    case 'NETWORK_REQUIRED': return 'AI needs a connection. Reconnect and retry.';
    case 'AI_NOT_CONFIGURED': return 'Connect an AI key in Settings → AI connection.';
    case 'AI_KEY_INVALID': return 'Your AI key was rejected: reconnect it in Settings → AI connection.';
    case 'AI_KEY_QUOTA_EXCEEDED': return 'AI quota is exhausted. Check your provider quota and billing, then retry.';
    case 'AUTH_REQUIRED':
    case 'HTTP_401': return 'Sign in again, then retry AI guidance.';
    case 'AI_PROVIDER_CONFIGURATION_INVALID': return 'The AI model or server configuration needs attention. Contact the app owner.';
    case 'HTTP_404': return 'AI guidance is unavailable in this deployment. Contact the app owner.';
    case 'REQUEST_TIMEOUT':
    case 'AI_PROVIDER_TIMEOUT':
    case 'AI_PROVIDER_UNAVAILABLE':
    case 'AI_EMPTY_RESPONSE':
    case 'INVALID_RESPONSE':
    case 'HTTP_500':
    case 'HTTP_502':
    case 'HTTP_503': return 'AI is unavailable right now: try again.';
    default: return fallback;
  }
}
