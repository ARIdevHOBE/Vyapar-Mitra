import { describe, expect, it } from 'vitest';
import { scoreDealerCandidates } from '@/lib/intelligence/local/dealer-resolver';
import { scoreProductCandidates } from '@/lib/intelligence/local/product-resolver';
import type { CustomerRecord, ProductRecord } from '@/lib/intelligence/resolver';

const DEALERS: CustomerRecord[] = [
  {
    id: 'c1',
    name: 'Sharma Traders',
    nameKey: 'sharma traders',
    locality: 'Park Road',
    defaultAddress: '14 Park Road',
    discountBps: 500,
    active: true,
  },
  {
    id: 'c2',
    name: 'Gupta Stores',
    nameKey: 'gupta stores',
    locality: 'East Market',
    defaultAddress: 'Shop 12, East Market',
    discountBps: 0,
    active: true,
  },
  {
    id: 'c3',
    name: 'Gupta Stores',
    nameKey: 'gupta stores',
    locality: 'West Market',
    defaultAddress: 'Plot 7, West Market',
    discountBps: 250,
    active: true,
  },
  {
    id: 'c4',
    name: 'Inactive Dealer',
    nameKey: 'inactive dealer',
    locality: 'Old Town',
    defaultAddress: null,
    discountBps: 0,
    active: false,
  },
];

const PRODUCTS: ProductRecord[] = [
  {
    id: 'p1',
    sku: 'COLA750',
    name: 'Classic Cola 750 ml',
    nameKey: 'classic cola 750 ml',
    variantLabel: 'Classic 750 ml',
    sellUnit: 'bottle',
    unitPricePaise: '4000',
    active: true,
    aliases: ['coke 750', 'classic 750'],
    onHand: 30,
  },
  {
    id: 'p2',
    sku: 'ZERO750',
    name: 'Zero Cola 750 ml',
    nameKey: 'zero cola 750 ml',
    variantLabel: 'Zero 750 ml',
    sellUnit: 'bottle',
    unitPricePaise: '4500',
    active: true,
    aliases: ['coke 750'],
    onHand: 12,
  },
  {
    id: 'p3',
    sku: 'SOAP100',
    name: 'Neem Soap 100 g',
    nameKey: 'neem soap 100 g',
    variantLabel: '100 g',
    sellUnit: 'pack',
    unitPricePaise: '3000',
    active: true,
    aliases: ['neem sabun', 'नीम साबुन'],
    onHand: 50,
  },
  {
    id: 'p4',
    sku: 'UTC50',
    name: 'UltraTech Cement 50 kg',
    nameKey: 'ultratech cement 50 kg',
    variantLabel: '50 kg bag',
    sellUnit: 'bag',
    unitPricePaise: '38000',
    active: true,
    aliases: ['ultratech 50kg'],
    onHand: 100,
  },
  {
    id: 'p5',
    sku: 'ACC50',
    name: 'ACC Cement 50 kg',
    nameKey: 'acc cement 50 kg',
    variantLabel: '50 kg bag',
    sellUnit: 'bag',
    unitPricePaise: '37500',
    active: true,
    aliases: ['acc 50kg'],
    onHand: 80,
  },
  {
    id: 'p6',
    sku: 'UTWC25',
    name: 'UltraTech White Cement 25 kg',
    nameKey: 'ultratech white cement 25 kg',
    variantLabel: '25 kg bag',
    sellUnit: 'bag',
    unitPricePaise: '52000',
    active: true,
    aliases: ['white cement 25kg'],
    onHand: 40,
  },
];

describe('Phase 3: database-backed dealer and product resolvers', () => {
  it('auto-selects high-confidence dealer across exact, Devanagari, and disambiguates localities', () => {
    const exact = scoreDealerCandidates('Sharma Traders', DEALERS);
    expect(exact.decision).toBe('auto');
    expect(exact.customer?.id).toBe('c1');
    expect(exact.score).toBeGreaterThanOrEqual(90);

    const hindi = scoreDealerCandidates('शर्मा ट्रेडर्स', DEALERS);
    expect(hindi.candidates[0]?.customer.id).toBe('c1');
    expect(hindi.score).toBeGreaterThanOrEqual(80);

    const ambiguous = scoreDealerCandidates('Gupta Stores', DEALERS);
    expect(ambiguous.status).toBe('ambiguous');
    expect(ambiguous.decision).toBe('confirm');
    expect(ambiguous.customer).toBeNull();
    expect(ambiguous.candidates).toHaveLength(2);

    const east = scoreDealerCandidates('Gupta Stores East Market', DEALERS);
    expect(east.decision).toBe('auto');
    expect(east.customer?.id).toBe('c2');
  });

  it('never selects inactive or unrelated dealers', () => {
    const inactive = scoreDealerCandidates('Inactive Dealer', DEALERS);
    expect(inactive.customer).toBeNull();

    const unrelated = scoreDealerCandidates('Random Electronics Pvt Ltd', DEALERS);
    expect(unrelated.customer).toBeNull();
    expect(unrelated.decision).toBe('unresolved');
  });

  it('suggests misspelled dealer for confirmation instead of blind auto-select', () => {
    const typo = scoreDealerCandidates('Shrama Traderz', DEALERS);
    expect(typo.candidates[0]?.customer.id).toBe('c1');
    expect(typo.score).toBeGreaterThanOrEqual(70);
  });

  it('distinguishes product variants and flags generic or shared-alias ambiguity', () => {
    const coke = scoreProductCandidates('Coke 750', null, 'bottle', PRODUCTS);
    expect(coke.status).toBe('ambiguous');
    expect(coke.decision).toBe('confirm');
    expect(coke.product).toBeNull();
    expect(coke.candidates.map((c) => c.product.sku)).toEqual(['COLA750', 'ZERO750']);

    const classic = scoreProductCandidates('classic 750', null, 'bottle', PRODUCTS);
    expect(classic.decision).toBe('auto');
    expect(classic.product?.sku).toBe('COLA750');

    const genericCement = scoreProductCandidates('cement', null, 'bag', PRODUCTS);
    expect(genericCement.status).toBe('ambiguous');
    expect(genericCement.product).toBeNull();
    expect(genericCement.candidates.length).toBeGreaterThanOrEqual(2);

    const brandCement = scoreProductCandidates('UltraTech cement', null, 'bag', PRODUCTS);
    expect(brandCement.status).toBe('ambiguous');
    expect(brandCement.product).toBeNull();

    const whiteCement = scoreProductCandidates(
      'UltraTech White Cement 25 kg',
      null,
      'bag',
      PRODUCTS,
    );
    expect(whiteCement.decision).toBe('auto');
    expect(whiteCement.product?.sku).toBe('UTWC25');
  });

  it('handles misspelled product names without crossing explicit pack sizes', () => {
    const typo = scoreProductCandidates('Ultratake White Cement 25 kg', null, 'bag', PRODUCTS);
    expect(typo.candidates[0]?.product.sku).toBe('UTWC25');
  });
});
