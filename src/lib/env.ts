/**
 * Server environment configuration and strict validation.
 * Client bundles must never import this file directly.
 */

export function getRuntimeDatabaseUrl(): string {
  const url = process.env.DATABASE_RUNTIME_URL || process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_RUNTIME_URL is not configured.');
  }
  return url;
}

export function getMigrationDatabaseUrl(): string {
  const url = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_MIGRATION_URL is not configured.');
  }
  return url;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

const GEMINI_PLACEHOLDER_PATTERNS = [
  /^your[_-]?/i,
  /replace[_-]?me/i,
  /placeholder/i,
  /changeme/i,
  /^dummy/i,
  /^example/i,
  /^fake/i,
  /^test[_-]?key/i,
  /^gemini[_-]?api[_-]?key/i,
  /^<.*>$/,
];

export function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (apiKey.length < 12) return false;
  if (/^(none|null|undefined|empty|na|n\/a)$/i.test(apiKey)) return false;
  return !GEMINI_PLACEHOLDER_PATTERNS.some((re) => re.test(apiKey));
}

export function getGeminiConfig(): { apiKey: string; model: string } {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || !isGeminiConfigured()) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
  return { apiKey, model };
}

export function getSigningConfig(): { secret: string; keyId: string } {
  const secret = process.env.ORDERFLOW_SIGNING_SECRET;
  if (!secret) {
    if (!isSupabaseConfigured()) {
      return {
        secret: 'orderflow-local-demo-signing-secret-32bytes',
        keyId: process.env.ORDERFLOW_SIGNING_KEY_ID || 'v1',
      };
    }
    throw new Error('ORDERFLOW_SIGNING_SECRET must be set to at least 32 characters.');
  }
  if (secret.length < 32) {
    throw new Error('ORDERFLOW_SIGNING_SECRET must be set to at least 32 characters.');
  }
  const keyId = process.env.ORDERFLOW_SIGNING_KEY_ID || 'v1';
  return { secret, keyId };
}

export function getSupabasePublicConfig(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be configured.');
  }
  return { url, anonKey };
}
