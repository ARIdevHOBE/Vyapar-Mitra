import { z } from 'zod';
import { normalizeDigits, normalizeLookupKey } from '@/lib/normalize';

export const ExtractionLineSchema = z
  .object({
    productText: z.string().trim().min(1).max(240),
    variantText: z.string().trim().max(120).nullable(),
    quantityText: z.string().trim().max(80).nullable(),
    unitText: z.string().trim().max(80).nullable(),
    evidence: z.string().trim().min(1).max(400),
    operation: z.enum(['add', 'replace', 'remove']),
  })
  .strict();

export const ExtractionResultSchema = z
  .object({
    intent: z.enum(['create', 'amend', 'unsupported']),
    customerText: z.string().trim().max(240).nullable(),
    deliveryDateText: z.string().trim().max(240).nullable(),
    deliveryTimeText: z.string().trim().max(240).nullable(),
    addressText: z.string().trim().max(240).nullable(),
    instructions: z.string().trim().max(240).nullable(),
    discountRequest: z.enum(['none', 'usual', 'other']),
    lines: z.array(ExtractionLineSchema).max(20),
    missing: z.array(z.string().trim().max(120)).max(20),
    ambiguities: z.array(z.string().trim().max(120)).max(20),
  })
  .strict();

export type ExtractionLine = z.infer<typeof ExtractionLineSchema>;
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;

export const GEMINI_EXTRACTION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'intent',
    'customerText',
    'deliveryDateText',
    'deliveryTimeText',
    'addressText',
    'instructions',
    'discountRequest',
    'lines',
    'missing',
    'ambiguities',
  ],
  properties: {
    intent: { type: 'string', enum: ['create', 'amend', 'unsupported'] },
    customerText: { type: ['string', 'null'], maxLength: 240 },
    deliveryDateText: { type: ['string', 'null'], maxLength: 240 },
    deliveryTimeText: { type: ['string', 'null'], maxLength: 240 },
    addressText: { type: ['string', 'null'], maxLength: 240 },
    instructions: { type: ['string', 'null'], maxLength: 240 },
    discountRequest: { type: 'string', enum: ['none', 'usual', 'other'] },
    lines: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'productText',
          'variantText',
          'quantityText',
          'unitText',
          'evidence',
          'operation',
        ],
        properties: {
          productText: { type: 'string', minLength: 1, maxLength: 240 },
          variantText: { type: ['string', 'null'], maxLength: 120 },
          quantityText: { type: ['string', 'null'], maxLength: 80 },
          unitText: { type: ['string', 'null'], maxLength: 80 },
          evidence: { type: 'string', minLength: 1, maxLength: 400 },
          operation: { type: 'string', enum: ['add', 'replace', 'remove'] },
        },
      },
    },
    missing: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 120 } },
    ambiguities: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 120 } },
  },
} as const;

export interface GroundingValidationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Validates that every extracted line's evidence is a verbatim substring of
 * submittedText and that numeric quantity assertions are grounded in the text.
 */
export function validateExtractionGrounding(
  extraction: ExtractionResult,
  submittedText: string,
): GroundingValidationResult {
  const submittedNfkc = submittedText.normalize('NFKC');
  const submittedNorm = normalizeLookupKey(submittedText);

  for (let i = 0; i < extraction.lines.length; i += 1) {
    const line = extraction.lines[i]!;
    const evidenceNfkc = line.evidence.normalize('NFKC');

    if (!submittedNfkc.includes(evidenceNfkc)) {
      return {
        ok: false,
        reason: `Line ${i + 1} evidence is not a substring of submitted text.`,
      };
    }

    if (line.quantityText) {
      const qtyDigitsNorm = normalizeDigits(line.quantityText).trim();
      const evidenceNorm = normalizeLookupKey(line.evidence);
      const digitMatches = qtyDigitsNorm.match(/\d+/g);
      if (digitMatches) {
        for (const digits of digitMatches) {
          if (!evidenceNorm.includes(digits) && !submittedNorm.includes(digits)) {
            return {
              ok: false,
              reason: `Line ${i + 1} contains ungrounded numeric quantity "${digits}".`,
            };
          }
        }
      } else {
        // Word quantity must appear in normalized evidence or submitted text
        const qtyWords = normalizeLookupKey(line.quantityText).split(/\s+/).filter(Boolean);
        const allPresent = qtyWords.every(
          (w) => evidenceNorm.includes(w) || submittedNorm.includes(w),
        );
        if (!allPresent) {
          return {
            ok: false,
            reason: `Line ${i + 1} contains ungrounded quantity "${line.quantityText}".`,
          };
        }
      }
    }
  }

  return { ok: true };
}
