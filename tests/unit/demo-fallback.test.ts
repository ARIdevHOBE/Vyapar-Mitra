import { afterEach, describe, expect, it } from 'vitest';
import { requireSessionUser } from '@/lib/auth';
import { getSigningConfig, isSupabaseConfigured } from '@/lib/env';
import { AppError } from '@/lib/errors';
import { runExtraction } from '@/lib/intelligence/extractor';

describe('credential-free local demo fallback', () => {
  const savedEnv = {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ORDERFLOW_SIGNING_SECRET: process.env.ORDERFLOW_SIGNING_SECRET,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  };

  afterEach(() => {
    for (const [key, val] of Object.entries(savedEnv)) {
      if (val === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = val;
      }
    }
  });

  it('detects missing Supabase config and falls back to local demo operator', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    expect(isSupabaseConfigured()).toBe(false);
    const user = await requireSessionUser();
    expect(user).toEqual({
      userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      email: 'operator.a@orderflow.local',
    });
  });

  it('uses local demo signing secret when Supabase and signing secret are both absent', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.ORDERFLOW_SIGNING_SECRET;

    const cfg = getSigningConfig();
    expect(cfg.secret.length).toBeGreaterThanOrEqual(32);
    expect(cfg.keyId).toBe('v1');
  });

  it('still rejects explicitly short ORDERFLOW_SIGNING_SECRET', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.ORDERFLOW_SIGNING_SECRET = 'too-short';

    expect(() => getSigningConfig()).toThrow(/at least 32 characters/);
  });

  it('degrades gracefully with PROVIDER_UNAVAILABLE when GEMINI_API_KEY is missing', async () => {
    delete process.env.GEMINI_API_KEY;

    await expect(
      runExtraction('Sharma Traders, two bottles of Coke 750'),
    ).rejects.toMatchObject<Partial<AppError>>({
      status: 503,
      code: 'PROVIDER_UNAVAILABLE',
    });
  });
});
