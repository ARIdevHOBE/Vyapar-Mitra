import dns from 'node:dns';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { getGeminiConfig, isGeminiConfigured } from '@/lib/env';
import { AppError } from '@/lib/errors';
import {
  ExtractionResultSchema,
  GEMINI_EXTRACTION_JSON_SCHEMA,
  validateExtractionGrounding,
  type ExtractionResult,
} from './schema';
import {
  runLocalExtraction,
  type LocalExtractionDiagnostics,
} from './local/extractor-engine';
import type { CustomerRecord, ProductRecord } from './resolver';

export const EXTRACTION_TIMEOUT_MS = 12_000;
export const MAX_OUTPUT_TOKENS = 2_048;

export interface ExtractDraftContext {
  activeRowIndex?: number | null;
  activeRowLabel?: string | null;
  existingCustomerName?: string | null;
  existingLines?: ReadonlyArray<{
    position: number;
    label: string;
    quantity: number | null;
    sellUnit: string | null;
  }>;
}

export type ExtractionProviderKind = 'gemini' | 'local';

export interface ExtractorOutcome {
  extraction: ExtractionResult;
  model: string;
  elapsedMs: number;
  inputTokens: number;
  outputTokens: number;
  providerUsed?: ExtractionProviderKind;
  fallbackUsed?: boolean;
  fallbackReason?: string;
  localDiagnostics?: LocalExtractionDiagnostics;
}

export interface ModelProvider {
  extractRaw(params: {
    text: string;
    context?: ExtractDraftContext;
    signal: AbortSignal;
  }): Promise<{
    rawText: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
  }>;
}

function buildSystemInstruction(): string {
  return [
    'You are an order mention extractor for an Indian B2B FMCG distributor.',
    'Extract ONLY structured order mentions explicitly stated in the operator text (English, Hindi in Devanagari, or Hinglish in Latin script).',
    'Rules:',
    '1. Never invent SKUs, prices, stock counts, customer names, quantities, or calendar dates.',
    '2. Every line.evidence MUST be an exact verbatim substring of the user input text.',
    '3. Preserve corrections such as "Nahi, 10 nahi, 15 packet" by extracting the final intended quantity ("15") and full correction evidence.',
    '4. For discountRequest: use "usual" if the speaker asks for usual/regular/standard discount; "none" if no discount is requested; "other" if they ask for a specific percentage, flat rupee discount, free items, or custom rate.',
    '5. For intent: use "create" for a new order basket; "amend" for correcting, replacing, adding to, or removing from an existing draft line; "unsupported" for requests to send WhatsApp/SMS, cancel a saved order, check shipment tracking, or change a price, or if conflicting actions cannot be resolved.',
    '6. Keep scalar fields null when absent, and empty arrays [] when absent. Never output extra keys.',
    '7. When an item mentions a weight or volume (such as "3 kg dal", "400 g haldi", "2 litres oil"), extract quantityText ("3", "400", "2") and unitText ("kg", "g", "litres") separately from productText.',
  ].join('\n');
}

function buildUserPrompt(text: string, context?: ExtractDraftContext): string {
  const parts: string[] = [];
  if (context?.existingCustomerName || (context?.existingLines && context.existingLines.length > 0)) {
    parts.push('Current draft labels (for amendment context only):');
    if (context.existingCustomerName) {
      parts.push(`- Customer: ${context.existingCustomerName}`);
    }
    if (context.activeRowLabel) {
      parts.push(`- Selected row: ${context.activeRowLabel}`);
    }
    if (context.existingLines && context.existingLines.length > 0) {
      for (const line of context.existingLines) {
        parts.push(
          `- Row ${line.position}: ${line.label} (qty=${line.quantity ?? 'unset'} ${line.sellUnit ?? ''})`,
        );
      }
    }
  }
  parts.push('Operator input text:');
  parts.push(text);
  return parts.join('\n');
}

export function createGeminiProvider(): ModelProvider {
  dns.setDefaultResultOrder('ipv4first');
  const { apiKey, model } = getGeminiConfig();
  const ai = new GoogleGenAI({ apiKey });

  return {
    async extractRaw({ text, context, signal }) {
      const response = await ai.models.generateContent({
        model,
        contents: buildUserPrompt(text, context),
        config: {
          systemInstruction: buildSystemInstruction(),
          temperature: 0,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseJsonSchema: GEMINI_EXTRACTION_JSON_SCHEMA as Record<string, unknown>,
          abortSignal: signal,
        },
      });

      const rawText = response.text ?? '';
      const inputTokens = response.usageMetadata?.promptTokenCount ?? 0;
      const outputTokens = response.usageMetadata?.candidatesTokenCount ?? 0;

      return { rawText, model, inputTokens, outputTokens };
    },
  };
}

const rawErrorReasons = new WeakMap<object, string>();

/**
 * Executes one schema-constrained, grounded extraction call with 12s timeout.
 * Zero tools, zero database privileges, and zero prompt/token logging.
 */
export async function runExtraction(
  text: string,
  context?: ExtractDraftContext,
  provider?: ModelProvider,
  timeoutMs: number = EXTRACTION_TIMEOUT_MS,
): Promise<ExtractorOutcome> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let activeProvider: ModelProvider;
  try {
    activeProvider = provider ?? createGeminiProvider();
  } catch {
    clearTimeout(timer);
    throw new AppError(
      503,
      'PROVIDER_UNAVAILABLE',
      'Order extraction service is not configured. Continue with manual entry.',
    );
  }

  try {
    const raw = await activeProvider.extractRaw({
      text,
      context,
      signal: controller.signal,
    });

    const elapsedMs = Date.now() - start;

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw.rawText);
    } catch {
      throw new AppError(
        503,
        'EXTRACTION_INVALID',
        'Extraction returned unreadable JSON. Retry or select items manually.',
      );
    }

    const validated = ExtractionResultSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new AppError(
        503,
        'EXTRACTION_INVALID',
        'Extraction did not match the order contract. Retry or select items manually.',
      );
    }

    const grounding = validateExtractionGrounding(validated.data, text);
    if (!grounding.ok) {
      throw new AppError(
        503,
        'EXTRACTION_INVALID',
        grounding.reason ?? 'Extraction could not be verified against the input text.',
      );
    }

    return {
      extraction: validated.data,
      model: raw.model,
      elapsedMs,
      inputTokens: raw.inputTokens,
      outputTokens: raw.outputTokens,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    const isAbort =
      controller.signal.aborted ||
      (err instanceof Error &&
        (err.name === 'AbortError' || /abort|timed out|timeout/i.test(err.message)));
    if (isAbort) {
      throw new AppError(
        503,
        'EXTRACTION_TIMEOUT',
        'Order extraction timed out. Retry or fill fields manually.',
      );
    }
    throw (() => {
      const appErr = new AppError(
        503,
        'PROVIDER_UNAVAILABLE',
        'Order extraction service is temporarily unavailable. Use manual selection or retry.',
      );
      if (err instanceof Error) {
        rawErrorReasons.set(appErr, err.message);
      }
      return appErr;
    })();
  } finally {
    clearTimeout(timer);
  }
}

function classifyGeminiFailure(err: unknown): string {
  if (err instanceof AppError) {
    if (err.code === 'EXTRACTION_TIMEOUT') return 'gemini_timeout';
    if (err.code === 'EXTRACTION_INVALID') return 'gemini_invalid_output';
    const rawMsg = rawErrorReasons.get(err) ?? '';
    if (/429|rate.?limit|quota|resource.?exhausted/i.test(rawMsg)) return 'gemini_rate_limit';
    if (/401|403|api.?key|unauth|permission|invalid.?key/i.test(rawMsg)) return 'gemini_auth_error';
    if (/fetch|network|econn|enotfound|etimedout|socket|offline/i.test(rawMsg)) {
      return 'gemini_network_error';
    }
    return 'gemini_unavailable';
  }
  const msg = err instanceof Error ? err.message : '';
  if (/abort|timed out|timeout/i.test(msg)) return 'gemini_timeout';
  if (/429|rate.?limit|quota|resource.?exhausted/i.test(msg)) return 'gemini_rate_limit';
  if (/401|403|api.?key|unauth|permission|invalid.?key/i.test(msg)) return 'gemini_auth_error';
  if (/fetch|network|econn|enotfound|etimedout|socket|offline/i.test(msg)) {
    return 'gemini_network_error';
  }
  return 'gemini_unavailable';
}

export interface ExtractWithFallbackParams {
  text: string;
  customers: ReadonlyArray<CustomerRecord>;
  products: ReadonlyArray<ProductRecord>;
  context?: ExtractDraftContext;
  geminiProvider?: ModelProvider;
  timeoutMs?: number;
}

/**
 * Primary extraction orchestrator:
 * 1. If a valid Gemini API key is configured (or a custom Gemini provider is injected), tries Gemini first.
 * 2. If the Gemini key is missing/empty/placeholder, runs the deterministic local engine directly with zero external requests.
 * 3. If Gemini fails (auth error, network error, rate limit, timeout, invalid response, unavailability), gracefully falls back to the local engine.
 */
export async function extractOrderWithFallback(
  params: ExtractWithFallbackParams,
): Promise<ExtractorOutcome> {
  const { text, customers, products, context, geminiProvider, timeoutMs } = params;
  const startedAt = Date.now();
  const hasKey = isGeminiConfigured();

  if (hasKey || geminiProvider) {
    try {
      const geminiOutcome = await runExtraction(text, context, geminiProvider, timeoutMs);
      return {
        ...geminiOutcome,
        providerUsed: 'gemini',
        fallbackUsed: false,
      };
    } catch (err) {
      const reason = classifyGeminiFailure(err);
      const local = runLocalExtraction({ text, customers, products, context });
      return {
        extraction: local.extraction,
        model: 'local-deterministic-v1',
        elapsedMs: Date.now() - startedAt,
        inputTokens: 0,
        outputTokens: 0,
        providerUsed: 'local',
        fallbackUsed: true,
        fallbackReason: reason,
        localDiagnostics: local.diagnostics,
      };
    }
  }

  const local = runLocalExtraction({ text, customers, products, context });
  return {
    extraction: local.extraction,
    model: 'local-deterministic-v1',
    elapsedMs: local.diagnostics.elapsedMs,
    inputTokens: 0,
    outputTokens: 0,
    providerUsed: 'local',
    fallbackUsed: false,
    localDiagnostics: local.diagnostics,
  };
}
