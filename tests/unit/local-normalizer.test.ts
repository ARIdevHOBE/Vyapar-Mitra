import { describe, expect, it } from 'vitest';
import {
  isKnownUnitToken,
  normalizeForMatching,
  parseNumberSpanAt,
  tokenizeTranscript,
  transliterateDevanagariToLatin,
} from '@/lib/intelligence/local/normalizer';
import { parseQuantityText } from '@/lib/normalize';

describe('Phase 2: local transcript normalization and Indian number lexicon', () => {
  it('transliterates Devanagari business text into phonetically matchable Latin', () => {
    expect(transliterateDevanagariToLatin('शर्मा ट्रेडर्स')).toBe('sharma tredars');
    expect(transliterateDevanagariToLatin('नीम साबुन')).toBe('neem sabun');
    expect(transliterateDevanagariToLatin('क्लासिक ७५०')).toBe('klasik 750');
  });

  it('normalizes equivalent 20 expressions across English, digits, Hinglish, and Hindi', () => {
    for (const expr of ['twenty', '20', 'bees', 'बीस']) {
      const tok = tokenizeTranscript(expr);
      const parsed = parseNumberSpanAt(tok.tokens, 0);
      expect(parsed?.value).toBe(20);
      expect(parsed?.isFractional).toBe(false);
    }
  });

  it('parses sau, hazaar, lakh, dedh, dhai, saadhe, aadha, pauna accurately', () => {
    const parseSingle = (s: string) => {
      const tok = tokenizeTranscript(s);
      return parseNumberSpanAt(tok.tokens, 0);
    };

    expect(parseSingle('sau')?.value).toBe(100);
    expect(parseSingle('do sau')?.value).toBe(200);
    expect(parseSingle('ek hazaar')?.value).toBe(1000);
    expect(parseSingle('paanch sau')?.value).toBe(500);
    expect(parseSingle('ek lakh')?.value).toBe(100000);
    expect(parseSingle('dedh')).toMatchObject({ value: 1.5, isFractional: true });
    expect(parseSingle('dhai')).toMatchObject({ value: 2.5, isFractional: true });
    expect(parseSingle('aadha')).toMatchObject({ value: 0.5, isFractional: true });
    expect(parseSingle('pauna')).toMatchObject({ value: 0.75, isFractional: true });
    expect(parseSingle('saadhe teen')).toMatchObject({ value: 3.5, isFractional: true });
    expect(parseSingle('साढ़े चार')).toMatchObject({ value: 4.5, isFractional: true });
  });

  it('handles dedh dozen -> 18 pieces while flagging fractional non-dozen quantities', () => {
    expect(parseQuantityText('dedh', 'dozen')).toEqual({
      ok: true,
      quantity: 18,
      isDozen: true,
    });
    expect(parseQuantityText('aadha', 'dozen')).toEqual({
      ok: true,
      quantity: 6,
      isDozen: true,
    });
    expect(parseQuantityText('dedh', 'packs').ok).toBe(false);
  });

  it('preserves variants and sizes while fixing spacing and singular/plural units', () => {
    expect(normalizeForMatching('20 Bags  UltraTech  750ml!!')).toBe(
      '20 bag ultratech 750 ml!!',
    );
    expect(isKnownUnitToken('peti')).toBe('box');
    expect(isKnownUnitToken('कार्टन')).toBe('carton');
    expect(isKnownUnitToken('किलो')).toBe('kg');
    expect(isKnownUnitToken('मिलीलीटर')).toBe('ml');
  });

  it('preserves exact character offsets into original transcript for grounding', () => {
    const raw = '  Sharma Traders ko 20 bags UltraTech cement  ';
    const tok = tokenizeTranscript(raw);
    for (const t of tok.tokens) {
      expect(tok.nfkc.slice(t.start, t.end)).toBe(t.raw);
    }
  });
});
