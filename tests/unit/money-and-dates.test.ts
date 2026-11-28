import { describe, expect, it } from 'vitest';
import {
  addDaysToIsoDate,
  formatDeliveryDateDisplay,
  getKolkataDateString,
  parseDeliveryDateText,
  parseDeliveryTimeText,
} from '@/lib/dates';
import {
  computeLineAmounts,
  computeOrderTotals,
  formatInrPaise,
  MAX_UNIT_PRICE_PAISE,
} from '@/lib/money';

describe('money arithmetic & INR formatting', () => {
  it('computes the golden fixture totals with exact paise rounding', () => {
    const totals = computeOrderTotals(
      [
        { quantity: 2, unitPricePaise: 4000n },
        { quantity: 3, unitPricePaise: 3000n },
      ],
      500,
    );

    expect(totals.grossPaise).toBe(17000n);
    expect(totals.discountPaise).toBe(850n);
    expect(totals.totalPaise).toBe(16150n);

    expect(formatInrPaise(totals.grossPaise)).toBe('₹170.00');
    expect(formatInrPaise(totals.discountPaise)).toBe('₹8.50');
    expect(formatInrPaise(totals.totalPaise)).toBe('₹161.50');
  });

  it('rounds 1-paise line at 5000 bps half-up to 1 paise discount', () => {
    const line = computeLineAmounts(1, 1n, 5000);
    expect(line.grossPaise).toBe(1n);
    expect(line.discountPaise).toBe(1n);
    expect(line.netPaise).toBe(0n);
  });

  it('yields zero discount when customer discount_bps is 0', () => {
    const line = computeLineAmounts(5, 3000n, 0);
    expect(line.discountPaise).toBe(0n);
    expect(line.netPaise).toBe(15000n);
  });

  it('enforces quantity, unit price, and line count boundaries', () => {
    expect(() => computeLineAmounts(0, 100n, 0)).toThrow();
    expect(() => computeLineAmounts(10000, 100n, 0)).toThrow();
    expect(computeLineAmounts(9999, MAX_UNIT_PRICE_PAISE, 0).grossPaise).toBe(
      999_900_000_000n,
    );
    expect(() => computeLineAmounts(1, MAX_UNIT_PRICE_PAISE + 1n, 0)).toThrow();

    const twenty = Array.from({ length: 20 }, () => ({ quantity: 1, unitPricePaise: 100n }));
    expect(computeOrderTotals(twenty, 0).totalPaise).toBe(2000n);
    const twentyOne = Array.from({ length: 21 }, () => ({ quantity: 1, unitPricePaise: 100n }));
    expect(() => computeOrderTotals(twentyOne, 0)).toThrow();
  });
});

describe('Asia/Kolkata date anchoring and time parsing', () => {
  it('anchors 28 Nov 2026 09:00 Asia/Kolkata and resolves tomorrow', () => {
    const frozen = new Date('2026-11-28T09:00:00+05:30');
    const anchor = getKolkataDateString(frozen);
    expect(anchor).toBe('2026-11-28');

    const tomorrow = parseDeliveryDateText('tomorrow', anchor);
    expect(tomorrow.resolvedDate).toBe('2026-11-29');
    expect(tomorrow.requiresExplicitReview).toBe(false);
    expect(formatDeliveryDateDisplay(tomorrow.resolvedDate!)).toBe('29 Nov 2026');
  });

  it('handles month and year rollovers accurately', () => {
    expect(addDaysToIsoDate('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDaysToIsoDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(parseDeliveryDateText('1 Jan', '2026-12-31').resolvedDate).toBe('2027-01-01');
  });

  it('flags ambiguous kal for explicit review', () => {
    const futureKal = parseDeliveryDateText(
      'kal',
      '2026-11-28',
      'kal subah deliver kar dena',
    );
    expect(futureKal.resolvedDate).toBe('2026-11-29');
    expect(futureKal.requiresExplicitReview).toBe(true);

    const bareKal = parseDeliveryDateText('kal', '2026-11-28', 'kal ka order');
    expect(bareKal.resolvedDate).toBeNull();
    expect(bareKal.requiresExplicitReview).toBe(true);
  });

  it('preserves before-10 deadline and requires AM/PM clarification when missing', () => {
    const missingAmPm = parseDeliveryTimeText('before 10');
    expect(missingAmPm.normalizedTime).toBe('before 10');
    expect(missingAmPm.needsAmPmClarification).toBe(true);

    const withAm = parseDeliveryTimeText('before 10 AM');
    expect(withAm.normalizedTime).toBe('before 10 AM');
    expect(withAm.needsAmPmClarification).toBe(false);
  });
});
