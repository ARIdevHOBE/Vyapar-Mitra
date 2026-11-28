/**
 * Phase 2: Transcript normalization, Devanagari-to-Latin transliteration,
 * multilingual Indian number parsing, unit lexicon, and span tokenization.
 */

import { normalizeDigits } from '@/lib/normalize';

export interface TranscriptToken {
  raw: string;
  norm: string;
  latin: string;
  start: number;
  end: number;
}

export interface NormalizedTranscript {
  original: string;
  nfkc: string;
  normalized: string;
  latinNormalized: string;
  tokens: TranscriptToken[];
}

const CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  क़: 'q',
  ख़: 'kh',
  ग़: 'gh',
  ज़: 'z',
  ड़: 'r',
  ढ़: 'rh',
  फ़: 'f',
  य़: 'y',
};

const INDEPENDENT_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
};

const VOWEL_MATRAS: Record<string, string> = {
  'ा': 'a',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e',
};

const NASAL_SIGNS: Record<string, string> = {
  'ं': 'n',
  'ँ': 'n',
  'ः': 'h',
};

const VIRAMA = '्';
const NUKTA = '़';

function isDevanagariChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 0x0900 && code <= 0x097f;
}

/**
 * Deterministic Devanagari -> Romanized Hindi transliteration for cross-script
 * dealer and product matching without any external model or hardcoded names.
 */
export function transliterateDevanagariToLatin(input: string): string {
  const digitsNormalized = normalizeDigits(input);
  let out = '';

  for (let i = 0; i < digitsNormalized.length; i += 1) {
    const ch = digitsNormalized[i]!;
    const next = digitsNormalized[i + 1];

    // Check consonant + nukta pair first
    if (next === NUKTA && CONSONANTS[ch + NUKTA]) {
      const base = CONSONANTS[ch + NUKTA]!;
      i += 1;
      const afterNukta = digitsNormalized[i + 1];
      if (afterNukta === VIRAMA) {
        out += base;
        i += 1;
      } else if (afterNukta && VOWEL_MATRAS[afterNukta]) {
        out += base + VOWEL_MATRAS[afterNukta];
        i += 1;
      } else if (afterNukta && isDevanagariChar(afterNukta) && !NASAL_SIGNS[afterNukta]) {
        out += `${base}a`;
      } else {
        out += base;
      }
      continue;
    }

    if (INDEPENDENT_VOWELS[ch]) {
      out += INDEPENDENT_VOWELS[ch];
      continue;
    }

    if (CONSONANTS[ch]) {
      const base = CONSONANTS[ch]!;
      if (next === VIRAMA) {
        out += base;
        i += 1;
      } else if (next && VOWEL_MATRAS[next]) {
        out += base + VOWEL_MATRAS[next];
        i += 1;
      } else if (
        next &&
        (isDevanagariChar(next) || (NASAL_SIGNS[next] && isDevanagariChar(digitsNormalized[i + 2])))
      ) {
        // Inherent schwa inside word (including before anusvara within word)
        out += `${base}a`;
      } else {
        out += base;
      }
      continue;
    }

    if (VOWEL_MATRAS[ch]) {
      out += VOWEL_MATRAS[ch];
      continue;
    }

    if (NASAL_SIGNS[ch]) {
      out += NASAL_SIGNS[ch];
      continue;
    }

    if (ch === '।' || ch === '॥') {
      out += '.';
      continue;
    }

    if (ch === VIRAMA || ch === NUKTA) {
      continue;
    }

    out += ch;
  }

  return out;
}

const COMMON_TRANSCRIPTION_FIXES: Array<[RegExp, string]> = [
  [/\b(\d+)(ml|g|gm|gms|kg|kgs|l|ltr)\b/gi, '$1 $2'],
  [/\bbottles?\b/gi, 'bottle'],
  [/\bpackets?\b/gi, 'packet'],
  [/\bpacks?\b/gi, 'pack'],
  [/\bpieces?\b/gi, 'piece'],
  [/\bboxes\b/gi, 'box'],
  [/\bcartons?\b/gi, 'carton'],
  [/\bbags?\b/gi, 'bag'],
  [/\bkilograms?\b/gi, 'kg'],
  [/\bkilos?\b/gi, 'kg'],
  [/\bgrams?\b/gi, 'g'],
  [/\blitres?\b|\bliters?\b/gi, 'l'],
  [/\bmillilitres?\b|\bmilliliters?\b/gi, 'ml'],
  [/\bdozens?\b/gi, 'dozen'],
  [/\bbundles?\b/gi, 'bundle'],
  [/\bcases\b/gi, 'case'],
  [/\bunits\b/gi, 'unit'],
];

export const FILLER_WORDS = new Set([
  'please',
  'kindly',
  'bhai',
  'bhaiya',
  'ji',
  'sir',
  'madam',
  'hello',
  'hi',
  'hey',
  'um',
  'uh',
  'hmm',
  'basically',
  'actually',
  'kar',
  'karo',
  'karna',
  'dena',
  'dijiye',
  'do', // careful: "do" can mean 2! Do NOT put "do" in filler words!
  'chahiye',
  'chaiye',
  'bhejna',
  'bhejo',
  'bhej',
  'bhejwa',
  'lagao',
  'laga',
  'likho',
  'note',
  'please',
  'कृपया',
  'भाई',
  'भैया',
  'जी',
  'चाहिए',
  'देना',
  'दीजिए',
  'करना',
  'लिखो',
]);

// Note: "do" means 2 in Hindi so it is strictly excluded from FILLER_WORDS.
FILLER_WORDS.delete('do');

export function normalizeForMatching(input: string): string {
  let text = normalizeDigits(input).toLowerCase();
  for (const [pattern, replacement] of COMMON_TRANSCRIPTION_FIXES) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, ' ').trim();
}

export function tokenizeTranscript(raw: string): NormalizedTranscript {
  const nfkc = raw.normalize('NFKC');
  const digitFixed = normalizeDigits(nfkc);

  const tokens: TranscriptToken[] = [];
  // Split into word/number or punctuation tokens while keeping exact character offsets into nfkc
  const tokenRe = /[\p{L}\p{M}\p{N}]+(?:[./-][\p{L}\p{M}\p{N}]+)*|[.,;!?।]/gu;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(nfkc)) !== null) {
    const tokenRaw = match[0];
    const start = match.index;
    const end = start + tokenRaw.length;
    const norm = normalizeDigits(tokenRaw).toLowerCase();
    const latin = transliterateDevanagariToLatin(norm).toLowerCase();
    tokens.push({
      raw: tokenRaw,
      norm,
      latin,
      start,
      end,
    });
  }

  const normalized = normalizeForMatching(digitFixed);
  const latinNormalized = normalizeForMatching(transliterateDevanagariToLatin(digitFixed));

  return {
    original: raw,
    nfkc,
    normalized,
    latinNormalized,
    tokens,
  };
}

export const MULTILINGUAL_UNIT_WORDS: Record<string, string> = {
  piece: 'piece',
  pieces: 'piece',
  pc: 'piece',
  pcs: 'piece',
  nag: 'piece',
  'नग': 'piece',
  'पीस': 'piece',
  pees: 'piece',
  unit: 'unit',
  units: 'unit',
  'यूनिट': 'unit',

  pack: 'pack',
  packs: 'pack',
  packet: 'pack',
  packets: 'pack',
  pkt: 'pack',
  pkts: 'pack',
  paik: 'pack',
  paiket: 'pack',
  'पैक': 'pack',
  'पैकेट': 'pack',
  'पैकेट्स': 'pack',

  bottle: 'bottle',
  bottles: 'bottle',
  btl: 'bottle',
  btls: 'bottle',
  botal: 'bottle',
  'बोतल': 'bottle',
  'बोतलें': 'bottle',

  box: 'box',
  boxes: 'box',
  peti: 'box',
  petis: 'box',
  dibba: 'box',
  'पेटी': 'box',
  'डिब्बा': 'box',
  'बॉक्स': 'box',

  carton: 'carton',
  cartons: 'carton',
  ctn: 'carton',
  ctns: 'carton',
  'कार्टन': 'carton',

  case: 'case',
  cases: 'case',
  'केस': 'case',

  bag: 'bag',
  bags: 'bag',
  bori: 'bag',
  boris: 'bag',
  katta: 'bag',
  thaila: 'bag',
  'बोरी': 'bag',
  'थैला': 'bag',
  'कट्टा': 'bag',
  'बैग': 'bag',

  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  'किलो': 'kg',
  'किलोग्राम': 'kg',

  g: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  'ग्राम': 'g',

  l: 'l',
  ltr: 'l',
  ltrs: 'l',
  litre: 'l',
  litres: 'l',
  liter: 'l',
  liters: 'l',
  'लीटर': 'l',

  ml: 'ml',
  millilitre: 'ml',
  millilitres: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  'मिलीलीटर': 'ml',

  dozen: 'dozen',
  dozens: 'dozen',
  darjan: 'dozen',
  'दर्जन': 'dozen',

  bundle: 'bundle',
  bundles: 'bundle',
  gaddi: 'bundle',
  'बंडल': 'bundle',
  'गड्डी': 'bundle',
};

const BASE_NUMBERS: Record<string, number> = {
  zero: 0,
  shunya: 0,
  'शून्य': 0,
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  // Hindi Devanagari
  'एक': 1,
  'दो': 2,
  'तीन': 3,
  'चार': 4,
  'पांच': 5,
  'पाँच': 5,
  'छह': 6,
  'छः': 6,
  'छे': 6,
  'सात': 7,
  'आठ': 8,
  'नौ': 9,
  'दस': 10,
  'ग्यारह': 11,
  'बारह': 12,
  'तेरह': 13,
  'चौदह': 14,
  'पंद्रह': 15,
  'पन्द्रह': 15,
  'सोलह': 16,
  'सत्रह': 17,
  'अठारह': 18,
  'उन्नीस': 19,
  'बीस': 20,
  'इक्कीस': 21,
  'बाईस': 22,
  'तेईस': 23,
  'चौबीस': 24,
  'पच्चीस': 25,
  'तीस': 30,
  'पैंतीस': 35,
  'चालीस': 40,
  'पैंतालीस': 45,
  'पचास': 50,
  'साठ': 60,
  'सत्तर': 70,
  'अस्सी': 80,
  'नब्बे': 90,
  // Hinglish
  ek: 1,
  ik: 1,
  do: 2,
  teen: 3,
  tin: 3,
  chaar: 4,
  char: 4,
  paanch: 5,
  panch: 5,
  che: 6,
  chhe: 6,
  chhah: 6,
  saat: 7,
  sat: 7,
  aath: 8,
  ath: 8,
  nau: 9,
  das: 10,
  gyarah: 11,
  barah: 12,
  terah: 13,
  chaudah: 14,
  pandrah: 15,
  solah: 16,
  satrah: 17,
  atharah: 18,
  unnees: 19,
  unnis: 19,
  bees: 20,
  bis: 20,
  ikkees: 21,
  baees: 22,
  teees: 23,
  chaubees: 24,
  pachis: 25,
  pachchis: 25,
  tees: 30,
  tis: 30,
  paintees: 35,
  chalis: 40,
  chaalis: 40,
  paintalis: 45,
  pachaas: 50,
  pachas: 50,
  saath: 60,
  sath: 60,
  sattar: 70,
  assi: 80,
  nabbe: 90,
};

const MULTIPLIER_WORDS: Record<string, number> = {
  hundred: 100,
  sau: 100,
  so: 100,
  'सौ': 100,
  thousand: 1000,
  hazaar: 1000,
  hazar: 1000,
  'हज़ार': 1000,
  'हजार': 1000,
  lakh: 100_000,
  lac: 100_000,
  'लाख': 100_000,
};

const FRACTIONAL_STANDALONE: Record<string, number> = {
  half: 0.5,
  aadha: 0.5,
  adha: 0.5,
  aadhe: 0.5,
  'आधा': 0.5,
  'आधे': 0.5,
  quarter: 0.25,
  pauna: 0.75,
  paune: 0.75,
  'पौना': 0.75,
  'पौने': 0.75,
  dedh: 1.5,
  'डेढ़': 1.5,
  dhai: 2.5,
  'ढाई': 2.5,
};

const FRACTIONAL_PREFIX: Record<string, number> = {
  saadhe: 0.5,
  sadhe: 0.5,
  'साढ़े': 0.5,
  sawa: 0.25,
  'सवा': 0.25,
  paune: -0.25,
  'पौने': -0.25,
};

const ENGLISH_TENS = new Set([
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
]);

const ENGLISH_ONES = new Set([
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
]);

export interface NumberSpanResult {
  value: number;
  consumedTokens: number;
  isFractional: boolean;
  isNegative: boolean;
  isRange: boolean;
}

/**
 * Attempts to parse an Indian / English / Hinglish numeric expression starting at tokenIndex.
 * Supports integers, decimals, fractions (dedh, dhai, aadha, pauna, saadhe X), and multipliers (sau, hazaar, lakh).
 */
export function parseNumberSpanAt(
  tokens: ReadonlyArray<TranscriptToken>,
  startIndex: number,
): NumberSpanResult | null {
  const tok = tokens[startIndex];
  if (!tok) return null;

  const t0 = tok.norm;

  // Range like "2-3"
  if (/^\d+\s*[-–—]\s*\d+$/.test(t0)) {
    return {
      value: NaN,
      consumedTokens: 1,
      isFractional: false,
      isNegative: false,
      isRange: true,
    };
  }

  // Numeric literal (integer or decimal or slash fraction)
  if (/^-?\d+(?:\.\d+)?$/.test(t0)) {
    const val = Number(t0);
    if (!Number.isFinite(val)) return null;
    // Check if followed by a multiplier (e.g., "2 sau", "1.5 hazaar")
    const next = tokens[startIndex + 1];
    if (next && MULTIPLIER_WORDS[next.norm] !== undefined) {
      const mult = MULTIPLIER_WORDS[next.norm]!;
      const total = val * mult;
      // Check optional trailing base number (e.g. "1 hazaar 500")
      const third = tokens[startIndex + 2];
      if (third && /^\d+$/.test(third.norm) && Number(third.norm) < mult) {
        return {
          value: total + Number(third.norm),
          consumedTokens: 3,
          isFractional: !Number.isInteger(total + Number(third.norm)),
          isNegative: total < 0,
          isRange: false,
        };
      }
      return {
        value: total,
        consumedTokens: 2,
        isFractional: !Number.isInteger(total),
        isNegative: total < 0,
        isRange: false,
      };
    }

    // Check range like "2 to 3" or "10 se 12"
    const nextWord = next?.norm;
    const afterNext = tokens[startIndex + 2];
    if (
      (nextWord === 'to' || nextWord === 'se' || nextWord === 'or' || nextWord === 'ya' || nextWord === 'से' || nextWord === 'या') &&
      afterNext &&
      /^\d+$/.test(afterNext.norm)
    ) {
      return {
        value: NaN,
        consumedTokens: 3,
        isFractional: false,
        isNegative: false,
        isRange: true,
      };
    }

    return {
      value: val,
      consumedTokens: 1,
      isFractional: !Number.isInteger(val),
      isNegative: val < 0,
      isRange: false,
    };
  }

  if (/^\d+\/\d+$/.test(t0)) {
    const [numStr, denStr] = t0.split('/');
    const den = Number(denStr);
    const val = den > 0 ? Number(numStr) / den : NaN;
    return {
      value: val,
      consumedTokens: 1,
      isFractional: true,
      isNegative: false,
      isRange: false,
    };
  }

  // Fractional prefix: "saadhe teen" -> 3.5, "sawa do" -> 2.25, "paune char" -> 3.75
  if (FRACTIONAL_PREFIX[t0] !== undefined) {
    const offset = FRACTIONAL_PREFIX[t0]!;
    const next = tokens[startIndex + 1];
    if (!next) {
      return null;
    }
    let nextVal: number | null = null;
    if (/^\d+$/.test(next.norm)) {
      nextVal = Number(next.norm);
    } else if (BASE_NUMBERS[next.norm] !== undefined) {
      nextVal = BASE_NUMBERS[next.norm]!;
    }
    if (nextVal !== null) {
      const value = nextVal + offset;
      return {
        value,
        consumedTokens: 2,
        isFractional: !Number.isInteger(value),
        isNegative: value < 0,
        isRange: false,
      };
    }
    return null;
  }

  // Standalone fractional word: "dedh", "dhai", "aadha", "pauna", "half"
  if (FRACTIONAL_STANDALONE[t0] !== undefined) {
    const val = FRACTIONAL_STANDALONE[t0]!;
    const next = tokens[startIndex + 1];
    if (next && MULTIPLIER_WORDS[next.norm] !== undefined) {
      const total = val * MULTIPLIER_WORDS[next.norm]!;
      return {
        value: total,
        consumedTokens: 2,
        isFractional: !Number.isInteger(total),
        isNegative: false,
        isRange: false,
      };
    }
    return {
      value: val,
      consumedTokens: 1,
      isFractional: true,
      isNegative: false,
      isRange: false,
    };
  }

  // Standalone multiplier ("sau", "hundred", "hazaar", "lakh") -> implicit 1 * multiplier
  if (MULTIPLIER_WORDS[t0] !== undefined) {
    const mult = MULTIPLIER_WORDS[t0]!;
    return {
      value: mult,
      consumedTokens: 1,
      isFractional: false,
      isNegative: false,
      isRange: false,
    };
  }

  // Base number word
  if (BASE_NUMBERS[t0] !== undefined) {
    let total = BASE_NUMBERS[t0]!;
    let consumed = 1;

    const next = tokens[startIndex + 1];
    // English tens + ones: "twenty five"
    if (
      next &&
      ENGLISH_TENS.has(t0) &&
      ENGLISH_ONES.has(next.norm) &&
      BASE_NUMBERS[next.norm] !== undefined
    ) {
      total += BASE_NUMBERS[next.norm]!;
      consumed = 2;
    } else if (next && MULTIPLIER_WORDS[next.norm] !== undefined) {
      // "do sau", "paanch hazaar", "two hundred"
      const mult = MULTIPLIER_WORDS[next.norm]!;
      total *= mult;
      consumed = 2;

      const third = tokens[startIndex + 2];
      if (third) {
        if (/^\d+$/.test(third.norm) && Number(third.norm) < mult) {
          total += Number(third.norm);
          consumed = 3;
        } else if (
          BASE_NUMBERS[third.norm] !== undefined &&
          BASE_NUMBERS[third.norm]! < mult
        ) {
          total += BASE_NUMBERS[third.norm]!;
          consumed = 3;
        }
      }
    }

    return {
      value: total,
      consumedTokens: consumed,
      isFractional: false,
      isNegative: total < 0,
      isRange: false,
    };
  }

  return null;
}

export function isKnownUnitToken(tokenNorm: string): string | null {
  return MULTILINGUAL_UNIT_WORDS[tokenNorm] ?? null;
}
