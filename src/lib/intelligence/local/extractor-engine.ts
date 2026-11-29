/**
 * Phases 4 & 5: Deterministic Local Order Extraction Engine.
 * Performs multilingual segmentation, dealer/product/quantity/unit association,
 * inline quantity corrections, metadata extraction, confidence scoring, and validation
 * against real workspace database records with zero external API dependencies.
 */

import type { ExtractDraftContext } from '@/lib/intelligence/extractor';
import type { CustomerRecord, ProductRecord } from '@/lib/intelligence/resolver';
import {
  validateExtractionGrounding,
  type ExtractionLine,
  type ExtractionResult,
} from '@/lib/intelligence/schema';
import { normalizeDigits } from '@/lib/normalize';
import { scoreDealerCandidates, type DealerMatchResult } from './dealer-resolver';
import {
  FILLER_WORDS,
  isKnownUnitToken,
  parseNumberSpanAt,
  tokenizeTranscript,
  type TranscriptToken,
} from './normalizer';
import { scoreProductCandidates, type ProductMatchResult } from './product-resolver';
import {
  editSimilarity,
  phoneticNormalize,
  splitMeaningfulTokens,
} from './similarity';

export interface LocalLineDiagnostics {
  lineIndex: number;
  productMatch: ProductMatchResult;
  quantityNumeric: number | null;
  quantityIssueReason?: string;
  unitNormalized: string | null;
  wasCorrected: boolean;
}

export interface LocalExtractionDiagnostics {
  originalTranscript: string;
  normalizedTranscript: string;
  dealerMatch: DealerMatchResult | null;
  lines: LocalLineDiagnostics[];
  paymentInstruction: string | null;
  priority: string | null;
  packagingNote: string | null;
  unresolvedFragments: string[];
  elapsedMs: number;
}

export interface LocalExtractionOutput {
  extraction: ExtractionResult;
  diagnostics: LocalExtractionDiagnostics;
}

interface CharSpan {
  start: number;
  end: number;
}

function overlapsSpan(a: CharSpan, b: CharSpan): boolean {
  return a.start < b.end && b.start < a.end;
}

function markConsumed(consumed: CharSpan[], span: CharSpan): void {
  consumed.push(span);
}

function isTokenConsumed(tok: TranscriptToken, consumed: ReadonlyArray<CharSpan>): boolean {
  return consumed.some((s) => overlapsSpan({ start: tok.start, end: tok.end }, s));
}

function detectUnsupportedIntent(text: string): boolean {
  const lower = normalizeDigits(text).toLowerCase();
  const patterns = [
    /\b(send|bhej|bhejo|forward)\s+(a\s+)?(whatsapp|sms|message|msg|email)\b/i,
    /\bwhatsapp\s+(kar|karo|bhej|bhejo|send)\b/i,
    /\b(cancel|delete)\s+(the\s+)?(saved\s+|confirmed\s+|existing\s+|previous\s+)?order\b/i,
    /\border\s+cancel\b/i,
    /\b(track|tracking|status\s+of)\s+(my\s+)?(shipment|delivery|order)\b/i,
    /\b(change|update|modify|edit)\s+(the\s+)?(catalogue\s+|product\s+)?price\b/i,
  ];
  return patterns.some((re) => re.test(lower));
}

function extractMetadata(nfkc: string): {
  deliveryDateText: string | null;
  deliveryTimeText: string | null;
  addressText: string | null;
  discountRequest: 'none' | 'usual' | 'other';
  paymentInstruction: string | null;
  priority: string | null;
  packagingNote: string | null;
  instructions: string | null;
  consumedSpans: CharSpan[];
} {
  const consumedSpans: CharSpan[] = [];
  let deliveryDateText: string | null = null;
  let deliveryTimeText: string | null = null;
  let addressText: string | null = null;
  let discountRequest: 'none' | 'usual' | 'other' = 'none';
  let paymentInstruction: string | null = null;
  let priority: string | null = null;
  let packagingNote: string | null = null;

  // 1. Discount extraction
  const usualDiscRe = /\b(usual|regular|standard|purana)\s+discount\b/i;
  const customDiscRe =
    /\b(\d+(?:\.\d+)?\s*(?:%|percent|pct|rs|rupees?)\s*(?:off|discount)|discount\s*(?:of\s*)?\d+(?:\.\d+)?\s*(?:%|percent|rs|rupees?)|extra\s+discount)\b/i;

  const customDiscMatch = customDiscRe.exec(nfkc);
  if (customDiscMatch) {
    discountRequest = 'other';
    markConsumed(consumedSpans, {
      start: customDiscMatch.index,
      end: customDiscMatch.index + customDiscMatch[0].length,
    });
  } else {
    const usualMatch = usualDiscRe.exec(nfkc);
    if (usualMatch) {
      discountRequest = 'usual';
      markConsumed(consumedSpans, {
        start: usualMatch.index,
        end: usualMatch.index + usualMatch[0].length,
      });
    }
  }

  // 2. Delivery date extraction
  const datePatterns = [
    /\b\d{4}-\d{2}-\d{2}\b/i,
    /\b\d{1,2}[/-]\d{1,2}[/-]\d{4}\b/i,
    /\b\d{1,2}\s+(?:jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)(?:\s+\d{4})?\b/i,
    /\bday\s+after\s+tomorrow\b/i,
    /\b(tomorrow|tmrw|today|aaj|kal|parso|parson)\b/i,
    /(?:आज|कल|परसों)/u,
  ];
  for (const re of datePatterns) {
    const m = re.exec(nfkc);
    if (m) {
      deliveryDateText = m[0].trim();
      markConsumed(consumedSpans, { start: m.index, end: m.index + m[0].length });
      break;
    }
  }

  // 3. Delivery time extraction (anchored before item number parsing so "before 10 AM" is never a quantity!)
  const timePatterns = [
    /\b(?:before|by|after|around|at)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?\b/i,
    /\b(?:(?:subah|shaam|sham|dopahar|raat)\s+)?(?:\d{1,2}|ek|do|teen|char|paanch|chhe|saat|aath|nau|das|gyarah|barah)\s*baje(?:\s*(?:tak|se\s+(?:pahle|pehle)))?\b/i,
    /\b(?:by\s+)?(?:morning|evening|afternoon|night|noon|subah|shaam|sham|dopahar)\b/i,
    /(?:सुबह|शाम|दोपहर)(?:\s+\d{1,2}\s*बजे(?:\s+से\s+पहले)?)?/u,
  ];
  for (const re of timePatterns) {
    const m = re.exec(nfkc);
    if (m) {
      deliveryTimeText = m[0].trim();
      markConsumed(consumedSpans, { start: m.index, end: m.index + m[0].length });
      break;
    }
  }

  // 4. Explicit address phrases (avoid consuming dealer name unless explicit warehouse/address phrase)
  const warehouseRe = /\b(?:deliver(?:y)?\s+(?:to|at)\s+(?:the\s+)?(?:warehouse|godown|main\s+gate)|(?:address|at)\s*:\s*([^,.;\n]+))\b/i;
  const addrExplicit = warehouseRe.exec(nfkc);
  if (addrExplicit) {
    addressText = (addrExplicit[1] ?? addrExplicit[0]).trim();
    markConsumed(consumedSpans, {
      start: addrExplicit.index,
      end: addrExplicit.index + addrExplicit[0].length,
    });
  } else {
    const addrWithStreet =
      /\b(?:address|deliver\s+at|delivery\s+at)\s+([a-z0-9\s/-]{4,80})(?=[,.;\n]|$)/i.exec(
        nfkc,
      );
    if (addrWithStreet && addrWithStreet[1]) {
      addressText = addrWithStreet[1].trim();
      markConsumed(consumedSpans, {
        start: addrWithStreet.index,
        end: addrWithStreet.index + addrWithStreet[0].length,
      });
    }
  }

  // 5. Payment, priority, packaging & customer note extraction
  const noteParts: string[] = [];

  const noteExplicitRe = /\bnote\s*:\s*([^,.;\n]+)/i;
  const noteMatch = noteExplicitRe.exec(nfkc);
  if (noteMatch && noteMatch[1]) {
    noteParts.push(noteMatch[1].trim());
    markConsumed(consumedSpans, {
      start: noteMatch.index,
      end: noteMatch.index + noteMatch[0].length,
    });
  }

  const payRe = /\b(cash\s+on\s+delivery|cod|upi|credit|udhaar|on\s+credit)\b|उधार/iu;
  const payMatch = payRe.exec(nfkc);
  if (payMatch) {
    paymentInstruction = payMatch[0].trim();
    noteParts.push(`Payment: ${paymentInstruction}`);
    markConsumed(consumedSpans, {
      start: payMatch.index,
      end: payMatch.index + payMatch[0].length,
    });
  }

  const prioRe = /\b(urgent|urgently|high\s+priority|priority|jaldi)\b|तुरंत|जल्दी/iu;
  const prioMatch = prioRe.exec(nfkc);
  if (prioMatch) {
    priority = prioMatch[0].trim();
    noteParts.push(`Priority: ${priority}`);
    markConsumed(consumedSpans, {
      start: prioMatch.index,
      end: prioMatch.index + prioMatch[0].length,
    });
  }

  const packRe = /\b(sealed\s+box|gift\s+wrap|double\s+pack(?:ing)?|waterproof\s+pack(?:ing)?)\b/i;
  const packMatch = packRe.exec(nfkc);
  if (packMatch) {
    packagingNote = packMatch[0].trim();
    noteParts.push(`Packaging: ${packagingNote}`);
    markConsumed(consumedSpans, {
      start: packMatch.index,
      end: packMatch.index + packMatch[0].length,
    });
  }

  // Also consume standalone delivery verbs like "deliver" / "delivery"
  const deliverVerbRe = /\b(deliver|delivery)\b/gi;
  let dm: RegExpExecArray | null;
  while ((dm = deliverVerbRe.exec(nfkc)) !== null) {
    markConsumed(consumedSpans, { start: dm.index, end: dm.index + dm[0].length });
  }

  const instructions =
    noteParts.length > 0 ? noteParts.join(' | ').slice(0, 240) : null;

  return {
    deliveryDateText,
    deliveryTimeText,
    addressText,
    discountRequest,
    paymentInstruction,
    priority,
    packagingNote,
    instructions,
    consumedSpans,
  };
}

const BUSINESS_NAME_KEYWORDS = new Set([
  'traders',
  'trader',
  'stores',
  'store',
  'kirana',
  'mart',
  'supermart',
  'agencies',
  'agency',
  'provision',
  'provisions',
  'general',
  'enterprise',
  'enterprises',
  'supermarket',
  'bazaar',
  'bazar',
  'brothers',
  'bros',
  'sons',
  'associates',
  'distributors',
  'distributor',
  'wholesale',
  'emporium',
  'corner',
  'depot',
  'ट्रेडर्स',
  'स्टोर',
  'स्टोर्स',
  'किराना',
  'मार्ट',
  'एजेंसी',
  'जनरल',
  'प्रोविजन',
]);

const NON_CUSTOMER_HEAD_WORDS = new Set([
  'hello',
  'hi',
  'hey',
  'how',
  'what',
  'why',
  'when',
  'where',
  'who',
  'namaste',
  'good',
  'kya',
  'kaise',
]);

function detectDealerInTranscript(
  nfkc: string,
  tokens: ReadonlyArray<TranscriptToken>,
  consumed: CharSpan[],
  customers: ReadonlyArray<CustomerRecord>,
  products: ReadonlyArray<ProductRecord>,
): {
  customerText: string | null;
  dealerMatch: DealerMatchResult | null;
  dealerSpan: CharSpan | null;
} {
  // 1. Explicit dealer cue phrases
  const prefixCueRe =
    /\b(?:send\s+to|deliver\s+to|order\s+for|for\s+dealer|dealer|customer|party)\s+([\p{L}\p{N}\s]+?)(?=\s*(?:,|।|\.|;|\bko\b|\bke\b|\band\b|\baur\b|\b\d+\b|$))/iu;
  const suffixCueRe =
    /([\p{L}\p{N}\s]+?)\s+(?:ko\s+bhejo|ko\s+bhejna|ko\s+de\s+dena|ke\s+paas\s+bhejna|ke\s+liye|ko|को\s+भेजो|को\s+भेजना|को\s+दे\s+देना|के\s+पास\s+भेजना|के\s+लिए|को)\b/iu;

  const cueCandidates: Array<{ phrase: string; start: number; end: number }> = [];
  const pm = prefixCueRe.exec(nfkc);
  if (pm && pm[1]) {
    const phraseStart = pm.index + pm[0].indexOf(pm[1]);
    cueCandidates.push({
      phrase: pm[1].trim(),
      start: phraseStart,
      end: phraseStart + pm[1].trim().length,
    });
  }

  const sm = suffixCueRe.exec(nfkc);
  if (sm && sm[1]) {
    const phrase = sm[1].trim();
    const phraseStart = sm.index + sm[0].indexOf(phrase);
    cueCandidates.push({
      phrase,
      start: phraseStart,
      end: phraseStart + phrase.length,
    });
  }

  // Evaluate explicit cue spans first (making sure cue phrase isn't purely a product/quantity)
  for (const cand of cueCandidates) {
    const res = scoreDealerCandidates(cand.phrase, customers, nfkc);
    if (res.candidates.length > 0 && res.score >= 55) {
      return {
        customerText: cand.phrase.slice(0, 240),
        dealerMatch: res,
        dealerSpan: { start: cand.start, end: cand.end },
      };
    }
    // Even if unmatched against DB, if explicitly prefixed/suffixed with dealer cue and doesn't look like product/qty
    const prodCheck = scoreProductCandidates(cand.phrase, null, null, products);
    if (prodCheck.score < 70 && !/\b\d+\b/.test(cand.phrase)) {
      return {
        customerText: cand.phrase.slice(0, 240),
        dealerMatch: res,
        dealerSpan: { start: cand.start, end: cand.end },
      };
    }
  }

  // 2. Scan unconsumed n-grams (1 to 5 tokens) across tokens, preferring earlier positions & higher scores
  let bestGram: {
    phrase: string;
    span: CharSpan;
    res: DealerMatchResult;
    rankScore: number;
  } | null = null;

  const usableTokens = tokens.filter(
    (t) =>
      !isTokenConsumed(t, consumed) &&
      !/^[.,;!?।]$/.test(t.raw),
  );

  for (let i = 0; i < usableTokens.length; i += 1) {
    const firstTok = usableTokens[i]!;
    if (FILLER_WORDS.has(firstTok.norm) || isKnownUnitToken(firstTok.norm)) continue;
    if (parseNumberSpanAt(usableTokens, i)) continue;

    for (let len = 1; len <= 5 && i + len <= usableTokens.length; len += 1) {
      const slice = usableTokens.slice(i, i + len);
      // Stop extending n-gram if it crosses punctuation, number, unit, or connector
      const lastTok = slice[slice.length - 1]!;
      if (
        len > 1 &&
        (/^[.,;!?।]$/.test(lastTok.raw) ||
          isKnownUnitToken(lastTok.norm) !== null ||
          /^(ko|aur|and|plus|bhejo|bhejna|deliver)$/i.test(lastTok.norm))
      ) {
        break;
      }
      // Ensure tokens are contiguous in original text (no punctuation separator between them)
      if (len > 1) {
        const between = nfkc.slice(slice[slice.length - 2]!.end, lastTok.start);
        if (/[.,;!?।]/.test(between)) break;
      }

      const span = { start: firstTok.start, end: lastTok.end };
      const phrase = nfkc.slice(span.start, span.end).trim();
      const res = scoreDealerCandidates(phrase, customers, nfkc);
      if (res.score >= 70) {
        // Check this phrase isn't actually an exact product match
        const prodCheck = scoreProductCandidates(phrase, null, null, products);
        if (prodCheck.score > res.score + 5) continue;

        const positionBonus = i === 0 ? 4 : i <= 3 ? 2 : 0;
        const rankScore = res.score + positionBonus + len * 0.5;
        if (!bestGram || rankScore > bestGram.rankScore) {
          bestGram = { phrase, span, res, rankScore };
        }
      }
    }
  }

  if (bestGram) {
    return {
      customerText: bestGram.phrase.slice(0, 240),
      dealerMatch: bestGram.res,
      dealerSpan: bestGram.span,
    };
  }

  // 3. Detect unfamiliar customer in leading clause (e.g. "Anand Kirana, 2 packs Maggi")
  const unconsumedAll = tokens.filter((t) => !isTokenConsumed(t, consumed));
  const headTokens: TranscriptToken[] = [];
  let boundaryIndex = -1;
  let hasClauseSeparator = false;

  for (let i = 0; i < unconsumedAll.length; i += 1) {
    const t = unconsumedAll[i]!;
    if (/^[,;।]$/.test(t.raw)) {
      hasClauseSeparator = true;
      boundaryIndex = i;
      break;
    }
    if (/^[.!?]$/.test(t.raw)) {
      boundaryIndex = i;
      break;
    }
    const numHere = parseNumberSpanAt(unconsumedAll, i);
    const nextAfterNum = numHere ? unconsumedAll[i + numHere.consumedTokens] : null;
    const unitAfterNum = nextAfterNum ? isKnownUnitToken(nextAfterNum.norm) : null;
    if ((numHere && (i === 0 || unitAfterNum)) || isKnownUnitToken(t.norm)) {
      boundaryIndex = i;
      break;
    }
    if (/^(and|aur|और|plus)$/i.test(t.norm)) {
      boundaryIndex = i;
      break;
    }
    if (headTokens.length === 0 && FILLER_WORDS.has(t.norm)) {
      continue;
    }
    headTokens.push(t);
    if (headTokens.length > 5) break;
  }

  if (
    headTokens.length >= 1 &&
    headTokens.length <= 5 &&
    boundaryIndex !== -1 &&
    !NON_CUSTOMER_HEAD_WORDS.has(headTokens[0]!.norm)
  ) {
    const tailTokens = unconsumedAll.slice(boundaryIndex + (hasClauseSeparator ? 1 : 0));
    const tailHasOrderContent = tailTokens.some(
      (t, idx) =>
        parseNumberSpanAt(tailTokens, idx) !== null ||
        isKnownUnitToken(t.norm) !== null,
    );
    const hasBusinessWord = headTokens.some((t) => BUSINESS_NAME_KEYWORDS.has(t.norm));

    if ((hasClauseSeparator && tailHasOrderContent) || (hasBusinessWord && tailTokens.length > 0)) {
      const span = {
        start: headTokens[0]!.start,
        end: headTokens[headTokens.length - 1]!.end,
      };
      const phrase = nfkc.slice(span.start, span.end).trim();
      const prodCheck = scoreProductCandidates(phrase, null, null, products);
      if (prodCheck.score < 60 && !/^\d+$/.test(phrase)) {
        const res = scoreDealerCandidates(phrase, customers, nfkc);
        return {
          customerText: phrase.slice(0, 240),
          dealerMatch: res,
          dealerSpan: span,
        };
      }
    }
  }

  return { customerText: null, dealerMatch: null, dealerSpan: null };
}

const CONNECTOR_TOKENS = new Set([
  'and',
  'aur',
  'और',
  'plus',
  'also',
  'tatha',
  'तथा',
  'evam',
]);

const MULTI_WORD_CONNECTORS = ['saath mein', 'iske alawa', 'साथ में', 'इसके अलावा'];

const CORRECTION_TOKENS = new Set(['nahi', 'नहीं', 'instead', 'actually']);

const STOP_CLAUSE_WORDS = new Set([
  'ko',
  'ke',
  'ki',
  'liye',
  'bhejo',
  'bhejna',
  'bhej',
  'bhejwa',
  'dena',
  'dijiye',
  'chahiye',
  'chaiye',
  'please',
  'kindly',
  'order',
  'send',
  'deliver',
  'to',
  'for',
  'of',
  'the',
  'with',
  'karo',
  'karna',
  'lagao',
  'laga',
  'चाहिए',
  'देना',
  'भेजो',
  'भेजना',
  'भेज',
  'के',
  'लिए',
  'को',
  'की',
  'कृपया',
]);

const SIZE_UNITS = new Set(['ml', 'g', 'l']);

interface RawSegment {
  tokens: TranscriptToken[];
  start: number;
  end: number;
}

function isVerbDo(tokens: ReadonlyArray<TranscriptToken>, idx: number): boolean {
  const tok = tokens[idx];
  const prev = tokens[idx - 1];
  if (!tok || !prev) return false;
  return (
    (tok.norm === 'do' || tok.norm === 'दो') &&
    ['bhej', 'de', 'kar', 'laga', 'भेज', 'दे', 'कर', 'लगा'].includes(prev.norm)
  );
}

function splitIntoItemSegments(
  nfkc: string,
  allTokens: ReadonlyArray<TranscriptToken>,
  consumed: ReadonlyArray<CharSpan>,
  products: ReadonlyArray<ProductRecord>,
): RawSegment[] {
  const remaining = allTokens.filter(
    (t, idx) => !isTokenConsumed(t, consumed) && !isVerbDo(allTokens, idx),
  );
  const segments: RawSegment[] = [];
  let current: TranscriptToken[] = [];

  const flush = () => {
    const meaningful = current.filter((t) => !/^[.,;!?।]$/.test(t.raw));
    if (meaningful.length > 0) {
      segments.push({
        tokens: meaningful,
        start: meaningful[0]!.start,
        end: meaningful[meaningful.length - 1]!.end,
      });
    }
    current = [];
  };

  for (let i = 0; i < remaining.length; i += 1) {
    const tok = remaining[i]!;
    const next = remaining[i + 1];

    // Hard punctuation boundary (unless followed closely by "nahi" correction)
    if (/^[.,;!?।]$/.test(tok.raw)) {
      const lookahead = remaining.slice(i + 1, i + 4).map((t) => t.norm);
      if (lookahead.some((w) => CORRECTION_TOKENS.has(w))) {
        continue; // Keep inline correction joined to the segment it corrects
      }
      flush();
      continue;
    }

    // Two-word connectors like "saath mein", "iske alawa"
    if (next && MULTI_WORD_CONNECTORS.includes(`${tok.norm} ${next.norm}`)) {
      flush();
      i += 1;
      continue;
    }

    // Single-word connectors ("and", "aur", "plus")
    if (CONNECTOR_TOKENS.has(tok.norm)) {
      flush();
      continue;
    }

    current.push(tok);
  }
  flush();

  // Further split a single segment if it contains multiple distinct <qty><unit> <prod> runs without connectors
  const refined: RawSegment[] = [];
  for (const seg of segments) {
    // Don't split if segment contains correction words ("nahi")
    if (seg.tokens.some((t) => CORRECTION_TOKENS.has(t.norm))) {
      refined.push(seg);
      continue;
    }

    const subSegments: RawSegment[] = [];
    let subStartIdx = 0;
    let seenProductWordInSub = false;
    let seenOrderQtyInSub = false;

    for (let i = 0; i < seg.tokens.length; i += 1) {
      const numSpan = parseNumberSpanAt(seg.tokens, i);
      const isSizeNum = numSpan ? isProductSizeNumber(seg.tokens, i, numSpan, products) : false;
      const afterNumIdx = numSpan ? i + numSpan.consumedTokens : i;
      const unitAfter = seg.tokens[afterNumIdx]
        ? isKnownUnitToken(seg.tokens[afterNumIdx]!.norm)
        : null;

      // Only split on a new quantity+unit AFTER we already saw BOTH an order qty and product words
      if (
        numSpan &&
        !isSizeNum &&
        unitAfter &&
        seenOrderQtyInSub &&
        seenProductWordInSub &&
        i > subStartIdx
      ) {
        const subToks = seg.tokens.slice(subStartIdx, i);
        subSegments.push({
          tokens: subToks,
          start: subToks[0]!.start,
          end: subToks[subToks.length - 1]!.end,
        });
        subStartIdx = i;
        seenProductWordInSub = false;
        seenOrderQtyInSub = true;
        continue;
      }

      if (numSpan && !isSizeNum) {
        seenOrderQtyInSub = true;
      }

      const t = seg.tokens[i]!;
      if (
        !numSpan &&
        !isKnownUnitToken(t.norm) &&
        !STOP_CLAUSE_WORDS.has(t.norm) &&
        !FILLER_WORDS.has(t.norm)
      ) {
        seenProductWordInSub = true;
      }
    }

    const tail = seg.tokens.slice(subStartIdx);
    if (tail.length > 0) {
      subSegments.push({
        tokens: tail,
        start: tail[0]!.start,
        end: tail[tail.length - 1]!.end,
      });
    }

    for (const s of subSegments) {
      // Ensure non-empty meaningful tokens (not just filler/dealer leftovers)
      const hasContent = s.tokens.some(
        (t) => !STOP_CLAUSE_WORDS.has(t.norm) && !FILLER_WORDS.has(t.norm),
      );
      if (hasContent) {
        refined.push(s);
      }
    }
  }

  void nfkc;
  return refined;
}

function isProductSizeNumber(
  tokens: ReadonlyArray<TranscriptToken>,
  numIdx: number,
  numSpan: NonNullable<ReturnType<typeof parseNumberSpanAt>>,
  products: ReadonlyArray<ProductRecord>,
): boolean {
  const afterIdx = numIdx + numSpan.consumedTokens;
  const afterTok = tokens[afterIdx];
  const unitAfter = afterTok ? isKnownUnitToken(afterTok.norm) : null;

  // Check if there are already preceding product tokens or an order quantity before this number.
  // Leading measurements like "400 g Turmeric Powder" or "2 litres Mustard Oil" are order quantities, not pack sizes.
  let hasPriorOrderQty = false;
  let hasPriorProductWord = false;
  for (let k = 0; k < numIdx; k += 1) {
    const tk = tokens[k]!;
    if (parseNumberSpanAt(tokens, k)) {
      hasPriorOrderQty = true;
    } else if (
      !isKnownUnitToken(tk.norm) &&
      !STOP_CLAUSE_WORDS.has(tk.norm) &&
      !FILLER_WORDS.has(tk.norm)
    ) {
      hasPriorProductWord = true;
    }
  }

  // Trailing size unit after an existing order quantity+product (e.g. "3 packs Neem Soap 100 g")
  if (unitAfter && SIZE_UNITS.has(unitAfter) && hasPriorProductWord && hasPriorOrderQty) {
    return true;
  }

  // Check if this number appears in any active product's name, variantLabel, sku, or aliases (e.g. "750" in "Coke 750", "50" in "50 kg")
  const prevTok = tokens[numIdx - 1];
  if (prevTok && !isKnownUnitToken(prevTok.norm) && !STOP_CLAUSE_WORDS.has(prevTok.norm)) {
    const numStr = String(numSpan.value);
    const prevPlusNum = `${prevTok.norm} ${numStr}`;
    const prevPhon = phoneticNormalize(prevTok.norm);
    const matchesProductSize = products.some((p) => {
      if (!p.active) return false;
      const hay = `${p.sku} ${p.name} ${p.variantLabel} ${p.aliases.join(' ')}`.toLowerCase();
      if (!hay.includes(numStr)) return false;
      if (hay.includes(prevPlusNum) || hay.includes(prevTok.latin)) return true;
      return splitMeaningfulTokens(hay).some(
        (ht) => prevPhon.length >= 3 && editSimilarity(phoneticNormalize(ht), prevPhon) >= 0.72,
      );
    });
    if (matchesProductSize && (!unitAfter || unitAfter === 'kg' || unitAfter === 'g' || unitAfter === 'ml' || unitAfter === 'l')) {
      return true;
    }
  }

  return false;
}

function parseSingleSegment(
  nfkc: string,
  segment: RawSegment,
  products: ReadonlyArray<ProductRecord>,
  isAmendMode: boolean,
): {
  line: ExtractionLine | null;
  productMatch: ProductMatchResult | null;
  quantityNumeric: number | null;
  quantityIssueReason?: string;
  unitNormalized: string | null;
  wasCorrected: boolean;
  unresolvedText?: string;
} {
  const toks = segment.tokens;

  // Detect inline correction: e.g. "20 bags cement, nahi 25 bags" or "nahi, 10 nahi, 15 packet"
  const correctionIndices: number[] = [];
  toks.forEach((t, idx) => {
    if (CORRECTION_TOKENS.has(t.norm)) correctionIndices.push(idx);
  });

  const wasCorrected = correctionIndices.length > 0;
  let activeTokens = toks;
  let preservedProductTokens: TranscriptToken[] = [];

  if (wasCorrected) {
    const lastCorrIdx = correctionIndices[correctionIndices.length - 1]!;
    const beforeCorr = toks.slice(0, lastCorrIdx);
    const afterCorr = toks.slice(lastCorrIdx + 1);

    // Collect product tokens from before the correction if afterCorr only states new quantity/unit
    preservedProductTokens = beforeCorr.filter((t, i) => {
      if (CORRECTION_TOKENS.has(t.norm)) return false;
      if (STOP_CLAUSE_WORDS.has(t.norm) || FILLER_WORDS.has(t.norm)) return false;
      if (isKnownUnitToken(t.norm)) return false;
      // Exclude old quantity digits/words unless it's a product size number
      const ns = parseNumberSpanAt(beforeCorr, i);
      if (ns && !isProductSizeNumber(beforeCorr, i, ns, products)) return false;
      // Also exclude token inside multi-token number span
      if (i > 0) {
        const prevNs = parseNumberSpanAt(beforeCorr, i - 1);
        if (prevNs && prevNs.consumedTokens >= 2 && !isProductSizeNumber(beforeCorr, i - 1, prevNs, products)) {
          return false;
        }
      }
      return true;
    });

    activeTokens = afterCorr;
  }

  // Extract quantity + unit from activeTokens (skipping product-size numbers like "750", "50 kg")
  let quantityText: string | null = null;
  let quantityNumeric: number | null = null;
  let quantityIssueReason: string | undefined;
  let unitText: string | null = null;
  let unitNormalized: string | null = null;

  const qtyConsumedIndices = new Set<number>();

  for (let i = 0; i < activeTokens.length; i += 1) {
    const numSpan = parseNumberSpanAt(activeTokens, i);
    if (!numSpan) continue;

    if (isProductSizeNumber(activeTokens, i, numSpan, products)) {
      continue;
    }

    const qStart = activeTokens[i]!.start;
    const qLastIdx = i + numSpan.consumedTokens - 1;
    const qEnd = activeTokens[qLastIdx]!.end;
    quantityText = nfkc.slice(qStart, qEnd).trim();

    for (let k = i; k <= qLastIdx; k += 1) qtyConsumedIndices.add(k);

    if (numSpan.isRange) {
      quantityIssueReason = 'range';
    } else if (numSpan.isNegative || numSpan.value <= 0 || numSpan.value > 9999) {
      quantityIssueReason = 'out_of_bounds';
    } else if (numSpan.isFractional) {
      quantityNumeric = numSpan.value;
      quantityIssueReason = 'fraction_or_decimal';
    } else {
      quantityNumeric = numSpan.value;
    }

    // Look for unit immediately following quantity
    const unitTok = activeTokens[qLastIdx + 1];
    if (unitTok) {
      const uNorm = isKnownUnitToken(unitTok.norm);
      if (uNorm) {
        unitText = unitTok.raw;
        unitNormalized = uNorm;
        qtyConsumedIndices.add(qLastIdx + 1);
      }
    }
    break;
  }

  // Collect product tokens (either from activeTokens excluding qty/unit/stop words, or merged with preservedProductTokens)
  let productTokens = activeTokens.filter((t, idx) => {
    if (qtyConsumedIndices.has(idx)) return false;
    if (STOP_CLAUSE_WORDS.has(t.norm) || FILLER_WORDS.has(t.norm)) return false;
    if (isVerbDo(activeTokens, idx)) return false;
    // Also strip standalone unit words only if we already bound unitText
    if (unitText && isKnownUnitToken(t.norm) && idx === Math.max(...qtyConsumedIndices)) {
      return false;
    }
    return true;
  });

  // If no explicit number was spoken (e.g. "Neem Soap packs"), still capture standalone selling unit cleanly
  if (unitText === null && productTokens.length > 1) {
    const kept: TranscriptToken[] = [];
    for (const pt of productTokens) {
      const uNorm = isKnownUnitToken(pt.norm);
      if (uNorm && !SIZE_UNITS.has(uNorm) && unitText === null) {
        unitText = pt.raw;
        unitNormalized = uNorm;
      } else {
        kept.push(pt);
      }
    }
    if (kept.length > 0) {
      productTokens = kept;
    }
  }

  if (productTokens.length === 0 && preservedProductTokens.length > 0) {
    productTokens = preservedProductTokens;
  }

  // Strip leading unit token if someone wrote "bottles of Coke 750" after qty was consumed
  while (
    productTokens.length > 0 &&
    (STOP_CLAUSE_WORDS.has(productTokens[0]!.norm) ||
      FILLER_WORDS.has(productTokens[0]!.norm))
  ) {
    productTokens.shift();
  }

  const evidence = nfkc.slice(segment.start, segment.end).trim();
  if (!evidence) {
    return {
      line: null,
      productMatch: null,
      quantityNumeric: null,
      unitNormalized: null,
      wasCorrected,
    };
  }

  // If no product tokens AND in amend mode with quantity/unit (e.g. "15 packet"), create replace line
  if (productTokens.length === 0) {
    if (isAmendMode && quantityText) {
      return {
        line: {
          productText: evidence.slice(0, 240),
          variantText: null,
          quantityText,
          unitText,
          evidence: evidence.slice(0, 400),
          operation: 'replace',
        },
        productMatch: null,
        quantityNumeric,
        quantityIssueReason,
        unitNormalized,
        wasCorrected,
      };
    }

    return {
      line: null,
      productMatch: null,
      quantityNumeric,
      quantityIssueReason,
      unitNormalized,
      wasCorrected,
      unresolvedText: evidence,
    };
  }

  const productPhrase = productTokens.map((t) => t.raw).join(' ').trim();
  const productMatch = scoreProductCandidates(productPhrase, null, unitNormalized, products);

  // Ignore irrelevant chitchat/noise clauses with no quantity, no unit, and no recognizable product
  if (!isAmendMode && !wasCorrected && !quantityText && !unitText && productMatch.score < 45) {
    return {
      line: null,
      productMatch: null,
      quantityNumeric: null,
      unitNormalized: null,
      wasCorrected,
      unresolvedText: evidence,
    };
  }

  const operation: ExtractionLine['operation'] = isAmendMode ? 'replace' : 'add';

  return {
    line: {
      productText: productPhrase.slice(0, 240),
      variantText: null,
      quantityText,
      unitText,
      evidence: evidence.slice(0, 400),
      operation,
    },
    productMatch,
    quantityNumeric,
    quantityIssueReason,
    unitNormalized,
    wasCorrected,
  };
}

/**
 * Runs deterministic local multilingual extraction against real workspace customers & products.
 */
export function runLocalExtraction(params: {
  text: string;
  customers: ReadonlyArray<CustomerRecord>;
  products: ReadonlyArray<ProductRecord>;
  context?: ExtractDraftContext;
}): LocalExtractionOutput {
  const startedAt = Date.now();
  const { text, customers, products, context } = params;

  const tokenized = tokenizeTranscript(text);
  const { nfkc, tokens, normalized } = tokenized;

  const isAmendMode = Boolean(
    context?.existingLines &&
      context.existingLines.length > 0 &&
      (context.activeRowIndex !== null && context.activeRowIndex !== undefined ||
        /\b(nahi|instead|replace|change|remove)\b|नहीं/i.test(nfkc)),
  );

  // 1. Unsupported intents
  if (detectUnsupportedIntent(nfkc)) {
    return {
      extraction: {
        intent: 'unsupported',
        customerText: null,
        deliveryDateText: null,
        deliveryTimeText: null,
        addressText: null,
        instructions: null,
        discountRequest: 'none',
        lines: [],
        missing: [],
        ambiguities: [],
      },
      diagnostics: {
        originalTranscript: text,
        normalizedTranscript: normalized,
        dealerMatch: null,
        lines: [],
        paymentInstruction: null,
        priority: null,
        packagingNote: null,
        unresolvedFragments: [],
        elapsedMs: Date.now() - startedAt,
      },
    };
  }

  // 2. Metadata extraction (dates, times, discounts, addresses, notes)
  const meta = extractMetadata(nfkc);
  const consumed: CharSpan[] = [...meta.consumedSpans];

  // 3. Dealer identification (skip in pure row-amendment when existing customer exists and no new dealer cue)
  let customerText: string | null = null;
  let dealerMatch: DealerMatchResult | null = null;
  if (!isAmendMode || /\b(send to|deliver to|dealer|customer|ko bhejo|ke liye)\b/i.test(nfkc)) {
    const dealerRes = detectDealerInTranscript(nfkc, tokens, consumed, customers, products);
    customerText = dealerRes.customerText;
    dealerMatch = dealerRes.dealerMatch;
    if (dealerRes.dealerSpan) {
      markConsumed(consumed, dealerRes.dealerSpan);
    }
  }

  // 4. Item segmentation & contextual association
  const segments = splitIntoItemSegments(nfkc, tokens, consumed, products);
  const lines: ExtractionLine[] = [];
  const lineDiagnostics: LocalLineDiagnostics[] = [];
  const unresolvedFragments: string[] = [];

  for (const seg of segments) {
    if (lines.length >= 20) break;
    const parsed = parseSingleSegment(nfkc, seg, products, isAmendMode);
    if (parsed.line) {
      lines.push(parsed.line);
      if (parsed.productMatch) {
        lineDiagnostics.push({
          lineIndex: lines.length - 1,
          productMatch: parsed.productMatch,
          quantityNumeric: parsed.quantityNumeric,
          quantityIssueReason: parsed.quantityIssueReason,
          unitNormalized: parsed.unitNormalized,
          wasCorrected: parsed.wasCorrected,
        });
      }
    } else if (parsed.unresolvedText) {
      unresolvedFragments.push(parsed.unresolvedText);
    }
  }

  const missing: string[] = [];
  const ambiguities: string[] = [];

  if (!customerText && !isAmendMode) {
    missing.push('customer');
  } else if (dealerMatch?.status === 'ambiguous') {
    ambiguities.push(`customer:${customerText}`);
  }

  if (lines.length === 0) {
    missing.push('lines');
  }

  for (const ld of lineDiagnostics) {
    if (ld.productMatch.status === 'ambiguous') {
      ambiguities.push(`line_${ld.lineIndex + 1}:product`);
    }
    if (ld.quantityIssueReason) {
      ambiguities.push(`line_${ld.lineIndex + 1}:${ld.quantityIssueReason}`);
    }
  }

  if (unresolvedFragments.length > 0) {
    ambiguities.push(`unresolved:${unresolvedFragments.join('; ').slice(0, 80)}`);
  }

  const extraction: ExtractionResult = {
    intent: isAmendMode ? 'amend' : 'create',
    customerText,
    deliveryDateText: meta.deliveryDateText,
    deliveryTimeText: meta.deliveryTimeText,
    addressText: meta.addressText,
    instructions: meta.instructions,
    discountRequest: meta.discountRequest,
    lines,
    missing: missing.slice(0, 20),
    ambiguities: ambiguities.slice(0, 20),
  };

  // Enforce identical grounding invariant as Gemini output
  const grounding = validateExtractionGrounding(extraction, nfkc);
  if (!grounding.ok) {
    // Fallback safe evidence sanitization if needed (guaranteed substring)
    extraction.lines = extraction.lines.map((l) => ({
      ...l,
      evidence: nfkc.includes(l.evidence) ? l.evidence : nfkc.slice(0, 400),
    }));
  }

  return {
    extraction,
    diagnostics: {
      originalTranscript: text,
      normalizedTranscript: normalized,
      dealerMatch,
      lines: lineDiagnostics,
      paymentInstruction: meta.paymentInstruction,
      priority: meta.priority,
      packagingNote: meta.packagingNote,
      unresolvedFragments,
      elapsedMs: Date.now() - startedAt,
    },
  };
}
