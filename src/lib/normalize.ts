/**
 * Text, digit, quantity, and unit normalization for English, Hindi, and Hinglish.
 * Authority: TRD.md, TESTING.md, RULES.md
 */

export const MAX_UTTERANCE_CHARS = 2000;

const DEVANAGARI_ZERO = 0x0966;
const DEVANAGARI_NINE = 0x096f;

/**
 * Converts Unicode decimal digits (including Devanagari ०-९) to ASCII 0-9.
 * NFKC handles fullwidth and compatibility forms first.
 */
export function normalizeDigits(input: string): string {
  const nfkc = input.normalize('NFKC');
  let out = '';
  for (let i = 0; i < nfkc.length; i += 1) {
    const code = nfkc.charCodeAt(i);
    if (code >= DEVANAGARI_ZERO && code <= DEVANAGARI_NINE) {
      out += String(code - DEVANAGARI_ZERO);
    } else {
      out += nfkc[i];
    }
  }
  return out;
}

/**
 * Normalizes keys for customer/product/alias lookup.
 * Preserves script, decimal points, variant numbers, and size units.
 */
export function normalizeLookupKey(input: string): string {
  return normalizeDigits(input)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateUtteranceText(raw: string): {
  ok: true;
  trimmed: string;
} | {
  ok: false;
  code: 'EMPTY_INPUT' | 'TOO_LONG';
  message: string;
} {
  const trimmed = raw.normalize('NFKC').trim();
  if (trimmed.length === 0) {
    return { ok: false, code: 'EMPTY_INPUT', message: 'Enter or dictate an order instruction.' };
  }
  const codePointLen = Array.from(trimmed).length;
  if (codePointLen > MAX_UTTERANCE_CHARS) {
    return {
      ok: false,
      code: 'TOO_LONG',
      message: `Order instruction exceeds ${MAX_UTTERANCE_CHARS} characters (${codePointLen}).`,
    };
  }
  return { ok: true, trimmed };
}

const NUMBER_WORDS: Record<string, number> = {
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
  hundred: 100,
  thousand: 1000,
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
  'सौ': 100,
  'हज़ार': 1000,
  'हजार': 1000,
  // Hinglish (Latin)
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
  sau: 100,
  hazaar: 1000,
  hazar: 1000,
};

const TENS_WORDS = new Set([
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
]);

const ONES_WORDS = new Set([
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

const REJECTED_QUANTITY_TOKENS = [
  'half',
  'quarter',
  'aadha',
  'adha',
  'dedh',
  'dhai',
  'pauna',
  'sawa',
  'आधा',
  'डेढ़',
  'ढाई',
  'पौना',
  'सवा',
  'zero',
  'shunya',
  'शून्य',
  'dozen', // handled via unitText, not standalone scalar unless paired below
];

const DOZEN_TOKENS = new Set(['dozen', 'dozens', 'darjan', 'दर्जन']);

const UNIT_SYNONYMS: Record<string, string> = {
  bottle: 'bottle',
  bottles: 'bottle',
  btl: 'bottle',
  btls: 'bottle',
  botal: 'bottle',
  'बोतल': 'bottle',
  'बोतलें': 'bottle',

  pack: 'pack',
  packs: 'pack',
  packet: 'pack',
  packets: 'pack',
  pkt: 'pack',
  pkts: 'pack',
  'पैक': 'pack',
  'पैकेट': 'pack',
  'पैकेट्स': 'pack',

  piece: 'piece',
  pieces: 'piece',
  pc: 'piece',
  pcs: 'piece',
  nag: 'piece',
  'नग': 'piece',
  'पीस': 'piece',
  unit: 'unit',
  units: 'unit',

  bag: 'bag',
  bags: 'bag',
  bori: 'bag',
  boris: 'bag',
  katta: 'bag',
  thaila: 'bag',
  'बोरी': 'bag',
  'थैला': 'bag',
  'कट्टा': 'bag',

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

  box: 'box',
  boxes: 'box',
  peti: 'box',
  petis: 'box',
  'पेटी': 'box',
  'डिब्बा': 'box',
  carton: 'carton',
  cartons: 'carton',
  ctn: 'carton',
  ctns: 'carton',
  case: 'case',
  cases: 'case',
  bundle: 'bundle',
  bundles: 'bundle',
  'बंडल': 'bundle',
};

export type QuantityParseResult =
  | { ok: true; quantity: number; isDozen: boolean }
  | { ok: false; reason: 'missing' | 'fraction_or_decimal' | 'range' | 'out_of_bounds' | 'unknown'; message: string };

/**
 * Parses a quantityText (and optional unitText for dozen handling).
 * Rejects fractions, decimals, ranges, <= 0, >= 10000, or unknown words.
 */
export function parseQuantityText(
  quantityText: string | null,
  unitText?: string | null,
): QuantityParseResult {
  if (!quantityText || !quantityText.trim()) {
    return { ok: false, reason: 'missing', message: 'Quantity is missing.' };
  }

  const normalized = normalizeLookupKey(quantityText);

  // Detect ranges like "2-3", "2 to 3", "10 se 12", "2 or 3"
  if (
    /\d\s*[-–—]\s*\d/.test(normalized) ||
    /\b(to|or|se|ya|से|या)\b/.test(normalized)
  ) {
    return { ok: false, reason: 'range', message: 'Quantity range requires an exact number.' };
  }

  // Detect fractions or decimals like "1/2", "1.5", "0.5"
  if (/[/.]/.test(normalized)) {
    return {
      ok: false,
      reason: 'fraction_or_decimal',
      message: 'Fractional or decimal quantity requires a whole integer.',
    };
  }

  // Reject explicit negative numbers like "-5"
  if (/^-\s*\d/.test(normalized)) {
    return {
      ok: false,
      reason: 'out_of_bounds',
      message: 'Quantity must be between 1 and 9999.',
    };
  }

  // Strip trailing/embedded dozen token if present in quantityText
  // Only split hyphens between letters (e.g. "twenty-five").
  const rawTokens = normalized
    .replace(/([a-z])-([a-z])/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean);
  let hasDozenInQty = false;
  const tokens: string[] = [];
  for (const tok of rawTokens) {
    if (DOZEN_TOKENS.has(tok)) {
      hasDozenInQty = true;
    } else {
      tokens.push(tok);
    }
  }

  const unitNorm = unitText ? normalizeLookupKey(unitText) : '';
  const hasDozenInUnit = unitNorm !== '' && DOZEN_TOKENS.has(unitNorm);
  const isDozen = hasDozenInQty || hasDozenInUnit;

  // Support exact half/dedh/dhai dozen -> integer pieces when unit is dozen
  if (isDozen && tokens.length === 1) {
    const t0 = tokens[0]!;
    const fracDozenMap: Record<string, number> = {
      aadha: 0.5,
      adha: 0.5,
      half: 0.5,
      'आधा': 0.5,
      dedh: 1.5,
      'डेढ़': 1.5,
      dhai: 2.5,
      'ढाई': 2.5,
    };
    if (fracDozenMap[t0] !== undefined) {
      const pieces = fracDozenMap[t0]! * 12;
      if (Number.isInteger(pieces) && pieces >= 1 && pieces <= 9999) {
        return { ok: true, quantity: pieces, isDozen: true };
      }
    }
  }

  for (const tok of tokens) {
    if (REJECTED_QUANTITY_TOKENS.includes(tok)) {
      return {
        ok: false,
        reason: tok === 'zero' || tok === 'shunya' || tok === 'शून्य' ? 'out_of_bounds' : 'fraction_or_decimal',
        message: `Quantity "${quantityText.trim()}" is not a positive whole number.`,
      };
    }
  }

  if (tokens.length === 0) {
    return { ok: false, reason: 'missing', message: 'Quantity is missing.' };
  }

  let baseQty: number | null = null;

  if (tokens.length === 1) {
    const t = tokens[0]!;
    if (/^-?\d+$/.test(t)) {
      baseQty = Number(t);
    } else if (t in NUMBER_WORDS) {
      baseQty = NUMBER_WORDS[t]!;
    }
  } else if (tokens.length === 2) {
    const [t1, t2] = tokens;
    if (t1 && t2 && TENS_WORDS.has(t1) && ONES_WORDS.has(t2)) {
      baseQty = NUMBER_WORDS[t1]! + NUMBER_WORDS[t2]!;
    } else if (
      t1 &&
      t2 &&
      NUMBER_WORDS[t1] !== undefined &&
      (t2 === 'hundred' || t2 === 'sau' || t2 === 'सौ' || t2 === 'thousand' || t2 === 'hazaar' || t2 === 'hazar' || t2 === 'हज़ार' || t2 === 'हजार')
    ) {
      baseQty = NUMBER_WORDS[t1]! * NUMBER_WORDS[t2]!;
    }
  }

  if (baseQty === null || !Number.isInteger(baseQty)) {
    return {
      ok: false,
      reason: 'unknown',
      message: `Unrecognized quantity "${quantityText.trim()}". Enter a whole number.`,
    };
  }

  const finalQty = isDozen ? baseQty * 12 : baseQty;
  if (finalQty < 1 || finalQty > 9999) {
    return {
      ok: false,
      reason: 'out_of_bounds',
      message: 'Quantity must be between 1 and 9999.',
    };
  }

  return { ok: true, quantity: finalQty, isDozen };
}

export function normalizeUnit(unitText: string | null): string | null {
  if (!unitText) return null;
  const key = normalizeLookupKey(unitText);
  if (!key) return null;
  if (DOZEN_TOKENS.has(key)) return 'dozen';
  return UNIT_SYNONYMS[key] ?? key;
}

export function isUnitCompatible(
  unitText: string | null,
  skuSellUnit: string,
): { compatible: boolean; normalizedUnit: string | null; message?: string } {
  const canonicalSellUnit = normalizeUnit(skuSellUnit) ?? skuSellUnit.toLowerCase();
  if (!unitText || !unitText.trim()) {
    return { compatible: true, normalizedUnit: canonicalSellUnit };
  }

  const normalizedUnit = normalizeUnit(unitText);
  if (!normalizedUnit) {
    return { compatible: true, normalizedUnit: canonicalSellUnit };
  }

  if (normalizedUnit === 'dozen') {
    if (canonicalSellUnit === 'piece') {
      return { compatible: true, normalizedUnit: 'piece' };
    }
    return {
      compatible: false,
      normalizedUnit: 'dozen',
      message: `Specify quantity in ${skuSellUnit}s (dozen applies only to piece-sold items).`,
    };
  }

  if (normalizedUnit === canonicalSellUnit) {
    return { compatible: true, normalizedUnit: canonicalSellUnit };
  }

  return {
    compatible: false,
    normalizedUnit,
    message: `Sold in ${skuSellUnit}s — “${unitText.trim()}” doesn’t match. Enter quantity in ${skuSellUnit}s.`,
  };
}

export type MeasurementDimension = 'mass' | 'volume';

export interface PackageMeasure {
  dimension: MeasurementDimension;
  /** Base amount in grams (mass) or millilitres (volume). */
  baseAmount: number;
  displayLabel: string;
}

const MEASUREMENT_UNITS = new Set(['kg', 'g', 'l', 'ml']);

export function isMeasurementUnit(unitText: string | null | undefined): boolean {
  if (!unitText) return false;
  const norm = normalizeUnit(unitText);
  return norm !== null && MEASUREMENT_UNITS.has(norm);
}

/**
 * Extracts package weight or volume from a product's variantLabel or name
 * (e.g. "5 kg" -> 5000 g, "200 g" -> 200 g, "1 L" -> 1000 ml, "750 ml" -> 750 ml).
 */
export function parsePackageMeasure(
  variantLabel: string | null | undefined,
  name?: string | null,
): PackageMeasure | null {
  const sources = [variantLabel, name].filter((s): s is string => Boolean(s && s.trim()));
  for (const src of sources) {
    const normalized = normalizeDigits(src);
    const match =
      /\b(\d+(?:\.\d+)?)\s*(kg|kgs|kilo|kilos|kilogram|kilograms|g|gm|gms|gram|grams|l|ltr|ltrs|litre|litres|liter|liters|ml|millilitre|millilitres|milliliter|milliliters)\b/i.exec(
        normalized,
      );
    if (!match) continue;
    const rawNum = Number(match[1]);
    const rawUnit = normalizeUnit(match[2]!);
    if (!Number.isFinite(rawNum) || rawNum <= 0 || !rawUnit) continue;

    if (rawUnit === 'kg') {
      return {
        dimension: 'mass',
        baseAmount: Math.round(rawNum * 1000),
        displayLabel: `${match[1]} kg`,
      };
    }
    if (rawUnit === 'g') {
      return {
        dimension: 'mass',
        baseAmount: Math.round(rawNum),
        displayLabel: `${match[1]} g`,
      };
    }
    if (rawUnit === 'l') {
      return {
        dimension: 'volume',
        baseAmount: Math.round(rawNum * 1000),
        displayLabel: `${match[1]} L`,
      };
    }
    if (rawUnit === 'ml') {
      return {
        dimension: 'volume',
        baseAmount: Math.round(rawNum),
        displayLabel: `${match[1]} ml`,
      };
    }
  }
  return null;
}

const MEASUREMENT_FRACTION_WORDS: Record<string, number> = {
  aadha: 0.5,
  adha: 0.5,
  half: 0.5,
  'आधा': 0.5,
  dedh: 1.5,
  'डेढ़': 1.5,
  dhai: 2.5,
  'ढाई': 2.5,
};

/**
 * Parses positive integers, decimals, number words, and half-unit Hindi words
 * when paired with a weight/volume unit (e.g. "0.5 kg", "1.5 L", "dedh kilo").
 */
export function parseMeasurementScalar(quantityText: string | null | undefined): number | null {
  if (!quantityText || !quantityText.trim()) return null;
  const normalized = normalizeLookupKey(quantityText);
  if (
    /\d\s*[-–—]\s*\d/.test(normalized) ||
    /\b(to|or|se|ya|से|या)\b/.test(normalized) ||
    /^-\s*\d/.test(normalized) ||
    normalized.includes('/')
  ) {
    return null;
  }

  if (/^\d+(?:\.\d{1,3})?$/.test(normalized)) {
    const val = Number(normalized);
    return Number.isFinite(val) && val > 0 && val < 100_000 ? val : null;
  }

  if (MEASUREMENT_FRACTION_WORDS[normalized] !== undefined) {
    return MEASUREMENT_FRACTION_WORDS[normalized]!;
  }

  const parsedInt = parseQuantityText(quantityText);
  return parsedInt.ok ? parsedInt.quantity : null;
}

export interface UnitConversionSuggestion {
  quantity: number;
  measureLabel?: string;
}

export type UnitConversionResult =
  | {
      status: 'exact';
      quantity: number;
      sellUnit: string;
      convertedFromLabel?: string;
    }
  | {
      status: 'incompatible';
      reason: 'non_exact_multiple' | 'dimension_mismatch' | 'unit_mismatch' | 'dozen_non_piece';
      message: string;
      sellUnit: string;
      packageDisplayLabel?: string;
      spokenMeasureLabel?: string;
      suggestedQuantities: UnitConversionSuggestion[];
    };

function formatMeasureTotal(
  dimension: MeasurementDimension,
  baseTotal: number,
): string {
  if (dimension === 'mass') {
    if (baseTotal >= 1000) {
      const kg = baseTotal / 1000;
      return `${Number.isInteger(kg) ? kg : Number(kg.toFixed(2))} kg`;
    }
    return `${baseTotal} g`;
  }
  if (baseTotal >= 1000) {
    const l = baseTotal / 1000;
    return `${Number.isInteger(l) ? l : Number(l.toFixed(2))} L`;
  }
  return `${baseTotal} ml`;
}

export function resolveProductUnitConversion(params: {
  quantityText: string | null | undefined;
  parsedQuantity?: number | null;
  unitText: string | null | undefined;
  sellUnit: string;
  variantLabel?: string | null;
  productName?: string | null;
}): UnitConversionResult | null {
  const { quantityText, parsedQuantity, unitText, sellUnit, variantLabel, productName } = params;
  const canonicalSell = normalizeUnit(sellUnit) ?? sellUnit.toLowerCase();
  const normUnit = unitText ? normalizeUnit(unitText) : null;

  if (!normUnit || normUnit === canonicalSell) {
    if (parsedQuantity !== null && parsedQuantity !== undefined) {
      return { status: 'exact', quantity: parsedQuantity, sellUnit };
    }
    return null;
  }

  if (normUnit === 'dozen') {
    if (canonicalSell === 'piece') {
      if (parsedQuantity !== null && parsedQuantity !== undefined) {
        return { status: 'exact', quantity: parsedQuantity, sellUnit };
      }
      return null;
    }
    return {
      status: 'incompatible',
      reason: 'dozen_non_piece',
      sellUnit,
      message: `${productName ?? 'This item'} is sold in ${sellUnit}s — dozen only applies to items sold by piece.`,
      suggestedQuantities: [{ quantity: 1 }],
    };
  }

  if (MEASUREMENT_UNITS.has(normUnit)) {
    const scalar =
      parsedQuantity !== null && parsedQuantity !== undefined
        ? parsedQuantity
        : parseMeasurementScalar(quantityText);
    if (scalar === null) {
      return null;
    }

    const pkg = parsePackageMeasure(variantLabel, productName);
    const spokenDim: MeasurementDimension =
      normUnit === 'kg' || normUnit === 'g' ? 'mass' : 'volume';
    const spokenBase =
      normUnit === 'kg' || normUnit === 'l'
        ? Math.round(scalar * 1000)
        : Math.round(scalar);
    const spokenDisplayUnit = normUnit === 'l' ? 'L' : normUnit;
    const spokenLabel = `${scalar} ${spokenDisplayUnit}`;

    if (!pkg) {
      return {
        status: 'incompatible',
        reason: 'unit_mismatch',
        sellUnit,
        spokenMeasureLabel: spokenLabel,
        message: `${productName ?? 'This item'} is sold in ${sellUnit}s — ${spokenLabel} can’t be converted automatically. Enter a quantity in ${sellUnit}s or pick another item.`,
        suggestedQuantities: [{ quantity: 1 }],
      };
    }

    if (pkg.dimension !== spokenDim) {
      return {
        status: 'incompatible',
        reason: 'dimension_mismatch',
        sellUnit,
        packageDisplayLabel: pkg.displayLabel,
        spokenMeasureLabel: spokenLabel,
        message: `${productName ?? 'This item'} is sold in ${pkg.displayLabel} ${sellUnit}s — ${spokenLabel} can’t be converted. Enter a quantity in ${sellUnit}s or pick another item.`,
        suggestedQuantities: [{ quantity: 1 }],
      };
    }

    if (spokenBase % pkg.baseAmount === 0) {
      const convertedQty = spokenBase / pkg.baseAmount;
      if (convertedQty >= 1 && convertedQty <= 9999) {
        return {
          status: 'exact',
          quantity: convertedQty,
          sellUnit,
          convertedFromLabel: spokenLabel,
        };
      }
    }

    const floorQty = Math.floor(spokenBase / pkg.baseAmount);
    const ceilQty = Math.ceil(spokenBase / pkg.baseAmount);
    const suggestions: UnitConversionSuggestion[] = [];
    if (floorQty >= 1 && floorQty <= 9999) {
      suggestions.push({
        quantity: floorQty,
        measureLabel: formatMeasureTotal(pkg.dimension, floorQty * pkg.baseAmount),
      });
    }
    if (ceilQty >= 1 && ceilQty <= 9999 && ceilQty !== floorQty) {
      suggestions.push({
        quantity: ceilQty,
        measureLabel: formatMeasureTotal(pkg.dimension, ceilQty * pkg.baseAmount),
      });
    }
    if (suggestions.length === 0) {
      suggestions.push({
        quantity: 1,
        measureLabel: pkg.displayLabel,
      });
    }

    return {
      status: 'incompatible',
      reason: 'non_exact_multiple',
      sellUnit,
      packageDisplayLabel: pkg.displayLabel,
      spokenMeasureLabel: spokenLabel,
      suggestedQuantities: suggestions,
      message: `${productName ?? 'This item'} is sold in ${pkg.displayLabel} ${sellUnit}s, so ${spokenLabel} can’t be packed evenly. Choose a quantity in ${sellUnit}s or pick another item.`,
    };
  }

  return {
    status: 'incompatible',
    reason: 'unit_mismatch',
    sellUnit,
    message: `${productName ?? 'This item'} is sold in ${sellUnit}s — “${unitText?.trim() ?? ''}” doesn’t match. Enter a quantity in ${sellUnit}s or pick another item.`,
    suggestedQuantities: [{ quantity: 1 }],
  };
}
