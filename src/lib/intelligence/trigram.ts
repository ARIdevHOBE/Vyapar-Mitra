import { normalizeLookupKey } from '@/lib/normalize';

function padForTrigrams(text: string): string {
  const norm = normalizeLookupKey(text);
  if (!norm) return '';
  return `  ${norm} `;
}

export function extractTrigrams(text: string): Set<string> {
  const padded = padForTrigrams(text);
  const trigrams = new Set<string>();
  if (padded.length < 3) return trigrams;
  for (let i = 0; i <= padded.length - 3; i += 1) {
    trigrams.add(padded.slice(i, i + 3));
  }
  return trigrams;
}

/**
 * Computes pg_trgm-equivalent trigram similarity in [0, 1].
 */
export function trigramSimilarity(a: string, b: string): number {
  const ta = extractTrigrams(a);
  const tb = extractTrigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;

  let intersection = 0;
  for (const t of ta) {
    if (tb.has(t)) intersection += 1;
  }
  const union = ta.size + tb.size - intersection;
  if (union === 0) return 0;
  return intersection / union;
}
