/**
 * Phase 3: Database-backed layered dealer/customer resolution with heuristic confidence scoring.
 */

import type { CustomerRecord } from '@/lib/intelligence/resolver';
import { normalizeDigits } from '@/lib/normalize';
import { transliterateDevanagariToLatin } from './normalizer';
import { computeEntityScore, phoneticNormalize, splitMeaningfulTokens, tokenMatchStats } from './similarity';

export const HIGH_CONFIDENCE_FLOOR = 90;
export const MEDIUM_CONFIDENCE_FLOOR = 70;
export const CANDIDATE_MARGIN_FLOOR = 10;

export interface RankedDealerCandidate {
  customer: CustomerRecord;
  score: number;
  matchSignal:
    | 'exact_name_locality'
    | 'exact_name'
    | 'exact_alias'
    | 'token'
    | 'prefix_substring'
    | 'fuzzy_phonetic';
}

export interface DealerMatchResult {
  status: 'resolved' | 'ambiguous' | 'unresolved';
  decision: 'auto' | 'confirm' | 'unresolved';
  customer: CustomerRecord | null;
  score: number;
  candidates: RankedDealerCandidate[];
  matchedPhrase: string | null;
  issueMessage?: string;
}

export interface CustomerWithOptionalAliases extends CustomerRecord {
  aliases?: string[];
}

export function scoreDealerCandidates(
  queryPhrase: string,
  customers: ReadonlyArray<CustomerWithOptionalAliases>,
  fullContextText = '',
): DealerMatchResult {
  const active = customers.filter((c) => c.active);
  const trimmed = queryPhrase.trim();
  if (!trimmed) {
    return {
      status: 'unresolved',
      decision: 'unresolved',
      customer: null,
      score: 0,
      candidates: [],
      matchedPhrase: null,
      issueMessage: 'Please select a customer for this order.',
    };
  }

  const qNorm = normalizeDigits(trimmed).toLowerCase().replace(/\s+/g, ' ').trim();
  const qLatin = transliterateDevanagariToLatin(qNorm).replace(/\s+/g, ' ').trim();
  const qTokens = splitMeaningfulTokens(qNorm);
  const fullLatin = transliterateDevanagariToLatin(normalizeDigits(fullContextText).toLowerCase());

  const scored: RankedDealerCandidate[] = [];

  for (const c of active) {
    const nameWithLoc = `${c.name} ${c.locality}`.toLowerCase();
    const locNorm = normalizeDigits(c.locality).toLowerCase().trim();
    const locTokens = splitMeaningfulTokens(locNorm);
    const hasLocalityInQueryOrContext =
      locTokens.length > 0 &&
      locTokens.every((lt) => qLatin.includes(lt) || fullLatin.includes(lt));

    let bestScore = 0;
    let signal: RankedDealerCandidate['matchSignal'] = 'fuzzy_phonetic';

    // 1. Exact normalized name + locality
    if (
      qNorm === nameWithLoc ||
      qLatin === transliterateDevanagariToLatin(nameWithLoc)
    ) {
      bestScore = 100;
      signal = 'exact_name_locality';
    }
    // 2. Exact normalized name_key
    else if (
      qNorm === c.nameKey ||
      qLatin === transliterateDevanagariToLatin(c.nameKey)
    ) {
      bestScore = hasLocalityInQueryOrContext ? 98 : 95;
      signal = 'exact_name';
    }
    // 3. Registered aliases (when present)
    else if (
      c.aliases?.some(
        (a) =>
          normalizeDigits(a).toLowerCase().trim() === qNorm ||
          transliterateDevanagariToLatin(a.toLowerCase()) === qLatin,
      )
    ) {
      bestScore = 95;
      signal = 'exact_alias';
    } else {
      // 4-6. Layered token, prefix/substring, fuzzy & phonetic matching
      const nameScore = computeEntityScore(trimmed, c.name);
      const nameLocScore = computeEntityScore(trimmed, `${c.name} ${c.locality}`);
      const aliasBest = (c.aliases ?? []).reduce(
        (max, a) => Math.max(max, computeEntityScore(trimmed, a)),
        0,
      );

      let raw = Math.max(nameScore, nameLocScore, aliasBest);
      if (hasLocalityInQueryOrContext && nameScore >= 75) {
        raw = Math.min(97, raw + 6);
      }

      const targetTokens = splitMeaningfulTokens(c.name);
      const tokStats = tokenMatchStats(qTokens, targetTokens);
      if (tokStats.queryCoverage >= 0.85 && tokStats.targetCoverage >= 0.85) {
        signal =
          tokStats.exactTokenHits === targetTokens.length ? 'token' : 'fuzzy_phonetic';
      } else if (
        c.nameKey.startsWith(qLatin) ||
        qLatin.includes(c.nameKey) ||
        phoneticNormalize(c.name).includes(phoneticNormalize(trimmed))
      ) {
        signal = 'prefix_substring';
      }
      bestScore = raw;
    }

    if (bestScore >= 45) {
      scored.push({ customer: c, score: bestScore, matchSignal: signal });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.customer.name.localeCompare(b.customer.name) ||
      a.customer.locality.localeCompare(b.customer.locality),
  );

  if (scored.length === 0) {
    return {
      status: 'unresolved',
      decision: 'unresolved',
      customer: null,
      score: 0,
      candidates: [],
      matchedPhrase: trimmed,
      issueMessage: `New customer “${trimmed}” — search existing customers or add them.`,
    };
  }

  const top = scored[0]!;
  const second = scored[1];
  const margin = second ? top.score - second.score : 100;

  // Check if multiple active dealers share the same nameKey without locality disambiguation
  const sameNameCount = scored.filter((s) => s.customer.nameKey === top.customer.nameKey).length;
  if (sameNameCount > 1 && margin < 3) {
    const sameNameCandidates = scored
      .filter((s) => s.customer.nameKey === top.customer.nameKey)
      .slice(0, 3);
    return {
      status: 'ambiguous',
      decision: 'confirm',
      customer: null,
      score: top.score,
      candidates: sameNameCandidates,
      matchedPhrase: trimmed,
      issueMessage: `Multiple “${top.customer.name}” locations found — choose the right locality.`,
    };
  }

  if (top.score >= HIGH_CONFIDENCE_FLOOR && margin >= CANDIDATE_MARGIN_FLOOR) {
    return {
      status: 'resolved',
      decision: 'auto',
      customer: top.customer,
      score: top.score,
      candidates: [top],
      matchedPhrase: trimmed,
    };
  }

  if (top.score >= MEDIUM_CONFIDENCE_FLOOR) {
    return {
      status: second && top.score - second.score < CANDIDATE_MARGIN_FLOOR ? 'ambiguous' : 'unresolved',
      decision: 'confirm',
      customer: null,
      score: top.score,
      candidates: scored.slice(0, 3),
      matchedPhrase: trimmed,
      issueMessage:
        second && margin < CANDIDATE_MARGIN_FLOOR
          ? `Multiple customers match “${trimmed}” — please choose one.`
          : `Confirm customer match for “${trimmed}”.`,
    };
  }

  return {
    status: 'unresolved',
    decision: 'unresolved',
    customer: null,
    score: top.score,
    candidates: scored.slice(0, 3),
    matchedPhrase: trimmed,
    issueMessage: `Customer “${trimmed}” wasn’t an exact match — pick a suggestion, search, or add them.`,
  };
}
