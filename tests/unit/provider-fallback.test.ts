import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { isGeminiConfigured } from '@/lib/env';
import {
  extractOrderWithFallback,
  type ModelProvider,
} from '@/lib/intelligence/extractor';
import type { CustomerRecord, ProductRecord } from '@/lib/intelligence/resolver';
import {
  getCachedWorkspaceCatalog,
  invalidateWorkspaceCatalogCache,
} from '@/lib/orders/catalog';

const ORIGINAL_GEMINI_KEY = process.env.GEMINI_API_KEY;

afterEach(() => {
  if (ORIGINAL_GEMINI_KEY === undefined) {
    delete process.env.GEMINI_API_KEY;
  } else {
    process.env.GEMINI_API_KEY = ORIGINAL_GEMINI_KEY;
  }
  invalidateWorkspaceCatalogCache();
});

const CUSTOMERS: CustomerRecord[] = [
  {
    id: 'c1',
    name: 'Sharma Traders',
    nameKey: 'sharma traders',
    locality: 'Park Road',
    defaultAddress: '14 Park Road',
    discountBps: 500,
    active: true,
  },
];

const PRODUCTS: ProductRecord[] = [
  {
    id: 'p1',
    sku: 'COLA750',
    name: 'Classic Cola 750 ml',
    nameKey: 'classic cola 750 ml',
    variantLabel: '750 ml',
    sellUnit: 'bottle',
    unitPricePaise: '4000',
    active: true,
    aliases: ['coke 750'],
    onHand: 30,
  },
  {
    id: 'p2',
    sku: 'SOAP100',
    name: 'Neem Soap 100 g',
    nameKey: 'neem soap 100 g',
    variantLabel: '100 g',
    sellUnit: 'pack',
    unitPricePaise: '3000',
    active: true,
    aliases: ['neem sabun'],
    onHand: 50,
  },
];

describe('Phase 6: Provider selection, fallback, and workspace catalog cache', () => {
  it('treats missing, empty, or placeholder GEMINI_API_KEY as unconfigured', () => {
    delete process.env.GEMINI_API_KEY;
    expect(isGeminiConfigured()).toBe(false);

    for (const placeholder of [
      '',
      '   ',
      'your_gemini_api_key_here',
      'YOUR-API-KEY',
      'placeholder_secret_value',
      '<GEMINI_API_KEY>',
      'dummy_key_12345',
      'none',
    ]) {
      process.env.GEMINI_API_KEY = placeholder;
      expect(isGeminiConfigured()).toBe(false);
    }

    process.env.GEMINI_API_KEY = 'AQ.ValidRealLookingGeminiKey12345';
    expect(isGeminiConfigured()).toBe(true);
  });

  it('uses local engine directly without external calls when GEMINI_API_KEY is missing or placeholder', async () => {
    process.env.GEMINI_API_KEY = 'your_gemini_api_key_here';

    const outcome = await extractOrderWithFallback({
      text: 'Sharma Traders, two bottles Coke 750 and 3 packs Neem Soap',
      customers: CUSTOMERS,
      products: PRODUCTS,
    });

    expect(outcome.providerUsed).toBe('local');
    expect(outcome.fallbackUsed).toBe(false);
    expect(outcome.model).toBe('local-deterministic-v1');
    expect(outcome.extraction.customerText).toBe('Sharma Traders');
    expect(outcome.extraction.lines).toHaveLength(2);
  });

  it('prefers Gemini when configured and working', async () => {
    process.env.GEMINI_API_KEY = 'AQ.ValidRealLookingGeminiKey12345';

    const okProvider: ModelProvider = {
      async extractRaw() {
        return {
          rawText: JSON.stringify({
            intent: 'create',
            customerText: 'Sharma Traders',
            deliveryDateText: null,
            deliveryTimeText: null,
            addressText: null,
            instructions: null,
            discountRequest: 'none',
            lines: [
              {
                productText: 'Coke 750',
                variantText: null,
                quantityText: 'two',
                unitText: 'bottles',
                evidence: 'two bottles Coke 750',
                operation: 'add',
              },
            ],
            missing: [],
            ambiguities: [],
          }),
          model: 'gemini-3.5-flash-lite',
          inputTokens: 100,
          outputTokens: 40,
        };
      },
    };

    const outcome = await extractOrderWithFallback({
      text: 'Sharma Traders, two bottles Coke 750',
      customers: CUSTOMERS,
      products: PRODUCTS,
      geminiProvider: okProvider,
    });

    expect(outcome.providerUsed).toBe('gemini');
    expect(outcome.fallbackUsed).toBe(false);
    expect(outcome.model).toBe('gemini-3.5-flash-lite');
  });

  it('falls back to local engine across Gemini timeout, 429 rate-limit, 401 auth, network, and invalid JSON errors', async () => {
    process.env.GEMINI_API_KEY = 'AQ.ValidRealLookingGeminiKey12345';

    const scenarios: Array<{ label: string; provider: ModelProvider; expectedReason: string }> = [
      {
        label: 'timeout',
        expectedReason: 'gemini_timeout',
        provider: {
          async extractRaw({ signal }) {
            return await new Promise((_, reject) => {
              signal.addEventListener('abort', () => {
                const e = new Error('Aborted');
                e.name = 'AbortError';
                reject(e);
              });
            });
          },
        },
      },
      {
        label: 'rate limit',
        expectedReason: 'gemini_rate_limit',
        provider: {
          async extractRaw() {
            throw new Error('429 RESOURCE_EXHAUSTED quota exceeded');
          },
        },
      },
      {
        label: 'auth error',
        expectedReason: 'gemini_auth_error',
        provider: {
          async extractRaw() {
            throw new Error('401 Unauthorized: API_KEY_INVALID');
          },
        },
      },
      {
        label: 'network failure',
        expectedReason: 'gemini_network_error',
        provider: {
          async extractRaw() {
            throw new Error('fetch failed ECONNRESET');
          },
        },
      },
      {
        label: 'invalid JSON',
        expectedReason: 'gemini_invalid_output',
        provider: {
          async extractRaw() {
            return {
              rawText: '{not valid json',
              model: 'gemini-3.5-flash-lite',
              inputTokens: 10,
              outputTokens: 5,
            };
          },
        },
      },
    ];

    for (const scenario of scenarios) {
      const outcome = await extractOrderWithFallback({
        text: 'Sharma Traders, 4 packs Neem Soap',
        customers: CUSTOMERS,
        products: PRODUCTS,
        geminiProvider: scenario.provider,
        timeoutMs: 30,
      });

      expect(outcome.providerUsed, scenario.label).toBe('local');
      expect(outcome.fallbackUsed, scenario.label).toBe(true);
      expect(outcome.fallbackReason, scenario.label).toBe(scenario.expectedReason);
      expect(outcome.extraction.customerText, scenario.label).toBe('Sharma Traders');
      expect(outcome.extraction.lines, scenario.label).toHaveLength(1);
    }
  });

  it('caches active workspace catalog by (actorUserId, workspaceId) and invalidates cleanly', async () => {
    const queryMock = vi.fn(async (sql: string, params: unknown[]) => {
      const ws = params[0] as string;
      if (sql.includes('FROM orderflow.customers')) {
        return {
          rows: [
            {
              id: `${ws}-c1`,
              name: `Dealer-${ws}`,
              name_key: `dealer-${ws}`,
              locality: 'Main',
              default_address: null,
              discount_bps: 0,
              active: true,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const fakeClient = { query: queryMock } as unknown as PoolClient;

    const first = await getCachedWorkspaceCatalog(fakeClient, 'ws-a', 'user-1', 5000);
    expect(first.cacheHit).toBe(false);
    expect(first.customers[0]?.name).toBe('Dealer-ws-a');

    const second = await getCachedWorkspaceCatalog(fakeClient, 'ws-a', 'user-1', 5000);
    expect(second.cacheHit).toBe(true);
    expect(queryMock).toHaveBeenCalledTimes(2); // not re-queried

    // Different workspace is isolated and never receives ws-a data
    const otherWs = await getCachedWorkspaceCatalog(fakeClient, 'ws-b', 'user-1', 5000);
    expect(otherWs.cacheHit).toBe(false);
    expect(otherWs.customers[0]?.name).toBe('Dealer-ws-b');

    // Invalidate ws-a only -> ws-b stays cached
    invalidateWorkspaceCatalogCache('ws-a');
    const afterInvalidA = await getCachedWorkspaceCatalog(fakeClient, 'ws-a', 'user-1', 5000);
    const afterInvalidB = await getCachedWorkspaceCatalog(fakeClient, 'ws-b', 'user-1', 5000);
    expect(afterInvalidA.cacheHit).toBe(false);
    expect(afterInvalidB.cacheHit).toBe(true);
  });
});
