/**
 * Phase 3: Database-backed layered product & variant resolution with confidence scoring.
 */

import type { ProductRecord } from '@/lib/intelligence/resolver';
import { isMeasurementUnit, isUnitCompatible, normalizeDigits, parsePackageMeasure } from '@/lib/normalize';
import { HIGH_CONFIDENCE_FLOOR, MEDIUM_CONFIDENCE_FLOOR, CANDIDATE_MARGIN_FLOOR } from './dealer-resolver';
import { transliterateDevanagariToLatin } from './normalizer';
import {
  computeEntityScore,
  phoneticNormalize,
  splitMeaningfulTokens,
  tokenMatchStats,
} from './similarity';

export interface RankedProductCandidate {
  product: ProductRecord;
  score: number;
  matchSignal:
    | 'exact_sku'
    | 'exact_name'
    | 'exact_alias'
    | 'variant_token'
    | 'fuzzy_phonetic';
}

export interface ProductMatchResult {
  status: 'resolved' | 'ambiguous' | 'unresolved';
  decision: 'auto' | 'confirm' | 'unresolved';
  product: ProductRecord | null;
  score: number;
  candidates: RankedProductCandidate[];
  issueMessage?: string;
}

const GENERIC_CONNECTOR_WORDS = new Set(['of', 'ka', 'ke', 'ki', 'in', 'the', 'for', 'and', 'aur']);

function extractVariantTokens(phrase: string): string[] {
  return splitMeaningfulTokens(phrase).filter((t) => !GENERIC_CONNECTOR_WORDS.has(t));
}

export function scoreProductCandidates(
  productPhrase: string,
  variantText: string | null,
  unitText: string | null,
  products: ReadonlyArray<ProductRecord>,
): ProductMatchResult {
  const active = products.filter((p) => p.active);
  const combinedPhrase = variantText && !productPhrase.toLowerCase().includes(variantText.toLowerCase())
    ? `${productPhrase} ${variantText}`.trim()
    : productPhrase.trim();

  if (!combinedPhrase) {
    return {
      status: 'unresolved',
      decision: 'unresolved',
      product: null,
      score: 0,
      candidates: [],
      issueMessage: 'Please choose an item from the catalogue.',
    };
  }

  const qNorm = normalizeDigits(combinedPhrase).toLowerCase().replace(/\s+/g, ' ').trim();
  const qLatin = transliterateDevanagariToLatin(qNorm).replace(/\s+/g, ' ').trim();
  const qTokens = extractVariantTokens(combinedPhrase);

  // Precompute products whose name+variant or aliases contain ALL query tokens (allowing phonetic transliteration matches)
  const matchingTokenProductIds = new Set<string>();
  if (qTokens.length > 0) {
    for (const prod of active) {
      const pToks = extractVariantTokens(`${prod.name} ${prod.variantLabel}`);
      const pStats = tokenMatchStats(qTokens, pToks);
      if (
        pStats.exactTokenHits + pStats.fuzzyTokenHits === qTokens.length &&
        pStats.queryCoverage >= 0.82
      ) {
        matchingTokenProductIds.add(prod.id);
        continue;
      }
      if (
        prod.aliases.some((a) => {
          const aStats = tokenMatchStats(qTokens, extractVariantTokens(a));
          return (
            aStats.exactTokenHits + aStats.fuzzyTokenHits === qTokens.length &&
            aStats.queryCoverage >= 0.82
          );
        })
      ) {
        matchingTokenProductIds.add(prod.id);
      }
    }
  }

  const scored: RankedProductCandidate[] = [];

  for (const p of active) {
    const skuNorm = normalizeDigits(p.sku).toLowerCase().trim();
    const pNameTokens = extractVariantTokens(`${p.name} ${p.variantLabel}`);
    const pAliasTokensList = p.aliases.map((a) => extractVariantTokens(a));

    let bestScore = 0;
    let signal: RankedProductCandidate['matchSignal'] = 'fuzzy_phonetic';

    // 1. Exact SKU
    if (qNorm === skuNorm || qLatin === skuNorm) {
      bestScore = 100;
      signal = 'exact_sku';
    }
    // 2. Exact full name / normalized name_key
    else if (
      qNorm === p.nameKey ||
      qLatin === transliterateDevanagariToLatin(p.nameKey)
    ) {
      bestScore = 99;
      signal = 'exact_name';
    }
    // 3. Exact curated alias
    else if (
      p.aliases.some((a) => {
        const aNorm = normalizeDigits(a).toLowerCase().trim();
        return (
          aNorm === qNorm ||
          transliterateDevanagariToLatin(aNorm) === qLatin ||
          (phoneticNormalize(aNorm) !== '' && phoneticNormalize(aNorm) === phoneticNormalize(qNorm))
        );
      })
    ) {
      bestScore = 95;
      signal = 'exact_alias';
    } else {
      // 4. Layered token, variant, fuzzy & phonetic scoring
      const nameScore = computeEntityScore(combinedPhrase, p.name);
      const nameVariantScore = computeEntityScore(
        combinedPhrase,
        `${p.name} ${p.variantLabel}`,
      );
      const aliasBest = p.aliases.reduce(
        (max, a) => Math.max(max, computeEntityScore(combinedPhrase, a)),
        0,
      );

      let raw = Math.max(nameScore, nameVariantScore, aliasBest);

      // Check token containment against product name + variant and aliases
      const nameTokStats = tokenMatchStats(qTokens, pNameTokens);
      let bestTargetCoverage = nameTokStats.targetCoverage;
      let bestQueryCoverage = nameTokStats.queryCoverage;

      for (const aliasTokens of pAliasTokensList) {
        const aStats = tokenMatchStats(qTokens, aliasTokens);
        if (aStats.queryCoverage >= bestQueryCoverage) {
          bestQueryCoverage = aStats.queryCoverage;
          bestTargetCoverage = Math.max(bestTargetCoverage, aStats.targetCoverage);
        }
      }

      // Generic partial phrase guard (Section 7 & 10):
      // If user said only "cement" (1 token) vs "UltraTech Cement 50 kg" (4 tokens),
      // queryCoverage is 1.0 but targetCoverage is 0.25 -> prevent auto-select!
      if (qTokens.length > 0 && bestQueryCoverage >= 0.85 && bestTargetCoverage < 0.55) {
        raw = Math.min(raw, 84);
        signal = 'variant_token';
      } else if (bestQueryCoverage >= 0.85 && bestTargetCoverage >= 0.75) {
        signal = 'variant_token';
      }

      // Check explicit numeric/size/variant mismatch (e.g., query says "25 kg" vs "50 kg", or "750" vs "500")
      const queryNumericSizes = qTokens.filter((t) => /^\d+$/.test(t));
      let allSizesMatch = true;
      if (queryNumericSizes.length > 0) {
        const targetText = `${p.sku} ${p.name} ${p.variantLabel} ${p.aliases.join(' ')}`.toLowerCase();
        allSizesMatch = queryNumericSizes.every((num) => targetText.includes(num));
        if (!allSizesMatch) {
          raw = Math.max(0, raw - 28);
        }
      }

      // If user named >=2 distinct tokens matching ALL tokens of ONLY this one product in the workspace
      // (e.g. "Neem Soap" -> "Neem Soap 100 g" when no other Neem Soap exists), promote to high confidence.
      if (
        allSizesMatch &&
        qTokens.length >= 2 &&
        bestQueryCoverage >= 0.82 &&
        matchingTokenProductIds.size === 1 &&
        matchingTokenProductIds.has(p.id)
      ) {
        raw = Math.max(raw, Math.round(90 + 6 * bestTargetCoverage));
        signal = 'variant_token';
      }

      // Subtle unit compatibility signal (+2 compatible or convertible dimension, -6 incompatible) without overriding variant collisions
      if (unitText && raw >= 55) {
        const uCheck = isUnitCompatible(unitText, p.sellUnit);
        if (uCheck.compatible) {
          raw = Math.min(99, raw + 2);
        } else if (isMeasurementUnit(unitText)) {
          const pkg = parsePackageMeasure(p.variantLabel, p.name);
          const normU = uCheck.normalizedUnit;
          const dimMatch =
            pkg &&
            ((pkg.dimension === 'mass' && (normU === 'kg' || normU === 'g')) ||
              (pkg.dimension === 'volume' && (normU === 'l' || normU === 'ml')));
          raw = dimMatch ? Math.min(99, raw + 1) : Math.max(0, raw - 6);
        } else {
          raw = Math.max(0, raw - 6);
        }
      }

      bestScore = raw;
    }

    if (bestScore >= 40) {
      scored.push({ product: p, score: bestScore, matchSignal: signal });
    }
  }

  scored.sort(
    (a, b) => b.score - a.score || a.product.sku.localeCompare(b.product.sku),
  );

  if (scored.length === 0) {
    return {
      status: 'unresolved',
      decision: 'unresolved',
      product: null,
      score: 0,
      candidates: [],
      issueMessage: `Couldn’t find “${combinedPhrase}” — search the catalogue to pick the right item.`,
    };
  }

  const top = scored[0]!;
  const second = scored[1];
  const margin = second ? top.score - second.score : 100;

  // Shared exact alias or close variant collision -> always request operator choice
  if (second && top.score >= 85 && margin < CANDIDATE_MARGIN_FLOOR) {
    const closeCandidates = scored
      .filter((c) => top.score - c.score < CANDIDATE_MARGIN_FLOOR)
      .slice(0, 3);
    return {
      status: 'ambiguous',
      decision: 'confirm',
      product: null,
      score: top.score,
      candidates: closeCandidates,
      issueMessage: `Choose a variant for “${productPhrase.trim()}”.`,
    };
  }

  // Also prevent auto-selection when multiple products share all query tokens (e.g. "cement")
  if (
    matchingTokenProductIds.size > 1 &&
    top.matchSignal !== 'exact_name' &&
    top.matchSignal !== 'exact_sku' &&
    top.matchSignal !== 'exact_alias'
  ) {
    return {
      status: 'ambiguous',
      decision: 'confirm',
      product: null,
      score: Math.min(top.score, 84),
      candidates: scored.slice(0, 3),
      issueMessage: `Choose a variant for “${productPhrase.trim()}”.`,
    };
  }

  if (top.score >= HIGH_CONFIDENCE_FLOOR && margin >= CANDIDATE_MARGIN_FLOOR) {
    return {
      status: 'resolved',
      decision: 'auto',
      product: top.product,
      score: top.score,
      candidates: [top],
    };
  }

  if (top.score >= MEDIUM_CONFIDENCE_FLOOR) {
    return {
      status: second && margin < CANDIDATE_MARGIN_FLOOR ? 'ambiguous' : 'unresolved',
      decision: 'confirm',
      product: null,
      score: top.score,
      candidates: scored.slice(0, 3),
      issueMessage: `Multiple items are similar to “${productPhrase.trim()}” — pick one or search the catalogue.`,
    };
  }

  return {
    status: 'unresolved',
    decision: 'unresolved',
    product: null,
    score: top.score,
    candidates: scored.slice(0, 3),
    issueMessage: `Couldn’t match “${productPhrase.trim()}” automatically — search the catalogue to select it.`,
  };
}
