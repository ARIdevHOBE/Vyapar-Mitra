/**
 * Phase 3: Fuzzy, token, prefix, and phonetic/transliteration similarity helpers.
 */

import { trigramSimilarity } from '@/lib/intelligence/trigram';
import { normalizeDigits } from '@/lib/normalize';
import { transliterateDevanagariToLatin } from './normalizer';

export function phoneticNormalize(input: string): string {
  const latin = transliterateDevanagariToLatin(normalizeDigits(input).toLowerCase());
  return latin
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/bh/g, 'b')
    .replace(/dh/g, 'd')
    .replace(/th/g, 't')
    .replace(/sh/g, 's')
    .replace(/ee|ii/g, 'i')
    .replace(/oo|uu/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/ai|ei/g, 'e')
    .replace(/au|ou/g, 'o')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/(.)\1+/g, '$1')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function damerauLevenshteinDistance(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const dp: number[][] = Array.from({ length: la + 1 }, () =>
    new Array<number>(lb + 1).fill(0),
  );

  for (let i = 0; i <= la; i += 1) dp[i]![0] = i;
  for (let j = 0; j <= lb; j += 1) dp[0]![j] = j;

  for (let i = 1; i <= la; i += 1) {
    for (let j = 1; j <= lb; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] === b[j - 2] &&
        a[i - 2] === b[j - 1]
      ) {
        val = Math.min(val, dp[i - 2]![j - 2]! + cost);
      }
      dp[i]![j] = val;
    }
  }
  return dp[la]![lb]!;
}

export function editSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  const dist = damerauLevenshteinDistance(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

export function splitMeaningfulTokens(input: string): string[] {
  const latin = transliterateDevanagariToLatin(normalizeDigits(input).toLowerCase());
  return latin
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function tokenMatchStats(
  queryTokens: ReadonlyArray<string>,
  targetTokens: ReadonlyArray<string>,
): {
  queryCoverage: number;
  targetCoverage: number;
  exactTokenHits: number;
  fuzzyTokenHits: number;
} {
  if (queryTokens.length === 0 || targetTokens.length === 0) {
    return { queryCoverage: 0, targetCoverage: 0, exactTokenHits: 0, fuzzyTokenHits: 0 };
  }

  let queryScoreSum = 0;
  let exactTokenHits = 0;
  let fuzzyTokenHits = 0;
  const matchedTargetIndices = new Set<number>();

  for (const qt of queryTokens) {
    const qtPhon = phoneticNormalize(qt);
    let best = 0;
    let bestIdx = -1;

    for (let j = 0; j < targetTokens.length; j += 1) {
      const tt = targetTokens[j]!;
      const ttPhon = phoneticNormalize(tt);
      let sim = 0;
      if (qt === tt) {
        sim = 1;
      } else if (qtPhon && qtPhon === ttPhon) {
        sim = 0.96;
      } else if (qt.length >= 3 && tt.startsWith(qt)) {
        sim = 0.9;
      } else if (tt.length >= 3 && qt.startsWith(tt)) {
        sim = 0.85;
      } else {
        const ed = editSimilarity(qt, tt);
        const phEd = qtPhon && ttPhon ? editSimilarity(qtPhon, ttPhon) : 0;
        sim = Math.max(ed, phEd * 0.95);
      }

      if (sim > best) {
        best = sim;
        bestIdx = j;
      }
    }

    if (best >= 0.72 && bestIdx >= 0) {
      queryScoreSum += best;
      matchedTargetIndices.add(bestIdx);
      if (best >= 0.99) exactTokenHits += 1;
      else fuzzyTokenHits += 1;
    }
  }

  return {
    queryCoverage: queryScoreSum / queryTokens.length,
    targetCoverage: matchedTargetIndices.size / targetTokens.length,
    exactTokenHits,
    fuzzyTokenHits,
  };
}

export function consonantSkeleton(input: string): string {
  const phon = phoneticNormalize(input);
  return phon
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length <= 2 ? w : w[0]! + w.slice(1).replace(/[aeiou]/g, '')))
    .join(' ');
}

/**
 * Computes a 0-100 heuristic similarity score between two strings using
 * exact, phonetic/transliteration, prefix/substring, token, edit, and trigram signals.
 */
export function computeEntityScore(query: string, target: string): number {
  const qNorm = normalizeDigits(query).toLowerCase().replace(/\s+/g, ' ').trim();
  const tNorm = normalizeDigits(target).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!qNorm || !tNorm) return 0;

  if (qNorm === tNorm) return 100;

  const qLatin = transliterateDevanagariToLatin(qNorm).replace(/\s+/g, ' ').trim();
  const tLatin = transliterateDevanagariToLatin(tNorm).replace(/\s+/g, ' ').trim();
  if (qLatin === tLatin) return 97;

  const qPhon = phoneticNormalize(qNorm);
  const tPhon = phoneticNormalize(tNorm);
  if (qPhon && qPhon === tPhon) return 94;

  const qSkel = consonantSkeleton(qNorm);
  const tSkel = consonantSkeleton(tNorm);
  if (qSkel && qSkel.length >= 4 && qSkel === tSkel && editSimilarity(qPhon, tPhon) >= 0.72) {
    return 91;
  }

  const qTokens = splitMeaningfulTokens(qNorm);
  const tTokens = splitMeaningfulTokens(tNorm);
  const tokStats = tokenMatchStats(qTokens, tTokens);

  const charSim = Math.max(editSimilarity(qLatin, tLatin), editSimilarity(qPhon, tPhon) * 0.97);
  const trigram = Math.max(trigramSimilarity(qNorm, tNorm), trigramSimilarity(qLatin, tLatin));

  // Prefix/substring signal (for partial queries like "Sharma" vs "Sharma Traders")
  let substringBonus = 0;
  if (qLatin.length >= 4 && tLatin.startsWith(qLatin)) {
    substringBonus = 0.9;
  } else if (qLatin.length >= 4 && tLatin.includes(qLatin)) {
    substringBonus = 0.82;
  }

  // Weighted combination
  const tokenHarmonic =
    tokStats.queryCoverage > 0 && tokStats.targetCoverage > 0
      ? (2 * tokStats.queryCoverage * tokStats.targetCoverage) /
        (tokStats.queryCoverage + tokStats.targetCoverage)
      : tokStats.queryCoverage * 0.5;

  const combined =
    Math.max(
      tokenHarmonic * 0.65 + charSim * 0.25 + trigram * 0.1,
      charSim * 0.65 + trigram * 0.35,
      substringBonus * 0.62 + tokStats.queryCoverage * 0.14 + tokStats.targetCoverage * 0.2,
    ) * 100;

  return Math.round(Math.min(99, Math.max(0, combined)));
}
