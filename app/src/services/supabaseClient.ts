import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://pummgziabdgoxyhjiybg.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB1bW1nemlhYmRnb3h5aGppeWJnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcwNTc5ODYsImV4cCI6MjA5MjYzMzk4Nn0.mlpZ2ezSgkO-5_R67f_MCdaLeYlhMkLeebCStOYpPmU';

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
        : 'Supabase signaling failed.';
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
    'Supabase signaling failed.',
    error,
  );
}

export function getSupabaseUserMessage(error: unknown): string {
  return toSupabaseFailure(error).userMessage;
}

let cached: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (cached) {
    return cached;
  }
  cached = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return cached;
}
