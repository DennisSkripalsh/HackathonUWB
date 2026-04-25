import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type SupabaseFailureCode =
  | 'MISSING_ENV'
  | 'INVALID_ENV'
  | 'CLIENT_INIT_FAILED'
  | 'REALTIME_SUBSCRIBE_FAILED'
  | 'REALTIME_SEND_FAILED'
  | 'UNKNOWN';

export class SupabaseFailure extends Error {
  code: SupabaseFailureCode;
  userMessage: string;
  cause?: unknown;

  constructor(
    code: SupabaseFailureCode,
    technicalMessage: string,
    userMessage: string,
    cause?: unknown,
  ) {
    super(technicalMessage);
    this.name = 'SupabaseFailure';
    this.code = code;
    this.userMessage = userMessage;
    this.cause = cause;
  }
}

function hasValidUrlShape(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createSupabaseFailure(
  code: SupabaseFailureCode,
  technicalMessage: string,
  userMessage: string,
  cause?: unknown,
): SupabaseFailure {
  return new SupabaseFailure(code, technicalMessage, userMessage, cause);
}

export function toSupabaseFailure(error: unknown): SupabaseFailure {
  if (error instanceof SupabaseFailure) {
    return error;
  }
  if (error instanceof Error) {
    const fallbackUserMessage =
      error.message.trim().length > 0
        ? error.message
        : 'Supabase signaling failed. Check connection and `.env.local` values.';
    return createSupabaseFailure(
      'UNKNOWN',
      error.message,
      fallbackUserMessage,
      error,
    );
  }
  return createSupabaseFailure(
    'UNKNOWN',
    'Unknown Supabase signaling failure',
    'Supabase signaling failed. Check connection and `.env.local` values.',
    error,
  );
}

export function getSupabaseUserMessage(error: unknown): string {
  return toSupabaseFailure(error).userMessage;
}

/**
 * Single Supabase client for signaling (anon key, no auth flows).
 * Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `.env.local` (or your RN env pipeline)
 * so Metro/babel exposes them on `process.env`.
 */
let cached: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (cached) {
    return cached;
  }
  const url = process.env.SUPABASE_URL ?? '';
  const anonKey = process.env.SUPABASE_ANON_KEY ?? '';
  if (!url || !anonKey) {
    throw createSupabaseFailure(
      'MISSING_ENV',
      'Missing SUPABASE_URL or SUPABASE_ANON_KEY',
      'Missing Supabase env. Add SUPABASE_URL and SUPABASE_ANON_KEY to `.env.local`, then restart Metro.',
    );
  }
  if (!hasValidUrlShape(url)) {
    throw createSupabaseFailure(
      'INVALID_ENV',
      `Invalid SUPABASE_URL value: "${url}"`,
      'SUPABASE_URL is invalid. Use the full project URL (for example `https://xyzcompany.supabase.co`).',
    );
  }
  try {
    cached = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  } catch (error) {
    throw createSupabaseFailure(
      'CLIENT_INIT_FAILED',
      'Failed to create Supabase client',
      'Could not initialize Supabase signaling client. Verify `.env.local` values and restart the app.',
      error,
    );
  }
  return cached;
}
