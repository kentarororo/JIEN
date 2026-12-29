import type { SQLiteDatabase } from 'expo-sqlite';
import { permitsSync } from '../consent';
import { readDecision, reconcileDecision } from './consent';
import 'react-native-url-polyfill/auto';

import { createClient, processLock, type SupabaseClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';

import { getAuthStorage } from '@/lib/auth/storage';

import { parseApiEnvelope } from './api-contract';

let client: SupabaseClient | undefined;

export function getSupabaseClient(): SupabaseClient {
  if (client) {
    return client;
  }

  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error('Supabase is not configured. Set the EXPO_PUBLIC_SUPABASE_* variables.');
  }

  client = createClient(url, publishableKey, {
    auth: {
      storage: getAuthStorage(),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
      lock: processLock,
    },
  });

  return client;
}

export class EdgeFunctionError extends Error {
  code: string;
  retryable: boolean;
  requestId: string | null;

  constructor(message: string, code = 'EDGE_FUNCTION_FAILED', retryable = false, requestId: string | null = null) {
    super(message);
    this.name = 'EdgeFunctionError';
    this.code = code;
    this.retryable = retryable;
    this.requestId = requestId;
  }
}

export type EdgeFunctionMessages = {
  notConfigured: string;
  authRequired: string;
  timeout: string;
  networkRequired: string;
};

const DEFAULT_EDGE_FUNCTION_MESSAGES: EdgeFunctionMessages = {
  notConfigured: 'This AI feature needs Supabase configuration. Your local logs remain available.',
  authRequired: 'Sign in to request new AI guidance.',
  timeout: 'The AI request timed out. You can retry it.',
  networkRequired: 'AI needs a working connection. Try again when you’re online.',
};

export async function invokeEdgeFunction<T>(
  name: string,
  data: Record<string, unknown>,
  timeoutMs = 25_000,
): Promise<T> {
  const result = await invokeEdgeFunctionEnvelope<T>(name, data, timeoutMs);
  return result.data;
}

export async function invokeEdgeFunctionEnvelope<T>(
  name: string,
  data: Record<string, unknown>,
  options: number | { db: SQLiteDatabase; timeoutMs: number } = 25_000,
  messages: EdgeFunctionMessages = DEFAULT_EDGE_FUNCTION_MESSAGES,
): Promise<{ data: T; requestId: string }> {
  const { db, timeoutMs } = typeof options === 'number' ? { db: undefined, timeoutMs: options } : options;
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new EdgeFunctionError(
      messages.notConfigured,
      'NOT_CONFIGURED',
    );
  }
  const { data: sessionData, error: sessionError } = await getSupabaseClient().auth.getSession();
  if (sessionError || !sessionData.session) {
    throw new EdgeFunctionError(messages.authRequired, 'AUTH_REQUIRED');
  }

  if (name === 'wellness-chat' || name === 'analyze-food-photo' || (name === 'ai-settings' && data.action === 'save')) {
    const current = db && await readDecision(db, sessionData.session.user.id);
    const decision = db && current && permitsSync(current) && current.ai && await reconcileDecision(db, getSupabaseClient(), sessionData.session.user.id)
      .catch(() => { throw new EdgeFunctionError('AI needs a connection. Try again.', 'NETWORK_REQUIRED', true); });
    if (!decision || !permitsSync(decision) || !decision.ai || decision.revision !== current?.revision) {
      throw new EdgeFunctionError('Review privacy choices in Settings before using AI.', 'AI_CONSENT_REQUIRED');
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const requestId = Crypto.randomUUID();
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/functions/v1/${name}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sessionData.session.access_token}`,
        apikey: publishableKey,
        'x-request-id': requestId,
      },
      body: JSON.stringify({ version: 1, data }),
    });
    const payload = await response.json().catch(() => ({}));
    const envelope = parseApiEnvelope<T>(payload, response.status, requestId);
    if (!envelope.ok) {
      throw new EdgeFunctionError(
        envelope.error.message,
        envelope.error.code,
        envelope.error.retryable,
        envelope.requestId,
      );
    }
    return { data: envelope.data, requestId: envelope.requestId };
  } catch (error) {
    if (error instanceof EdgeFunctionError) throw error;
    if (error instanceof Error && error.name === 'AbortError') {
      throw new EdgeFunctionError(messages.timeout, 'REQUEST_TIMEOUT', true, requestId);
    }
    throw new EdgeFunctionError(messages.networkRequired, 'NETWORK_REQUIRED', true, requestId);
  } finally {
    clearTimeout(timeout);
  }
}
