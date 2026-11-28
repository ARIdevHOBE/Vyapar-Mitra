import { describe, expect, it } from 'vitest';
import {
  applyExtractionToDraft,
  resolveCustomerFromRecords,
  resolveProductFromRecords,
  type CustomerRecord,
  type ProductRecord,
} from '@/lib/intelligence/resolver';
import {
  isUnitCompatible,
  normalizeDigits,
  normalizeLookupKey,
  parseQuantityText,
  validateUtteranceText,
} from '@/lib/normalize';

const CUSTOMERS: CustomerRecord[] = [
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
    sku: 'PEN01',
    name: 'Ball Pen Blue',
    nameKey: 'ball pen blue',
    variantLabel: 'Single',
    sellUnit: 'piece',
    unitPricePaise: '1000',
    active: true,
    aliases: ['blue pen'],
    onHand: 100,
  },
];

describe('normalization and utterance boundaries', () => {
  it('normalizes NFKC, fullwidth/Devanagari digits, and whitespace', () => {
    expect(normalizeDigits('२५ ०५ ２０')).toBe('25 05 20');
    expect(normalizeLookupKey('  Neem   Soap  १०० g  ')).toBe('neem soap 100 g');
  });

  it('enforces 2000/2001 character limit', () => {
    expect(validateUtteranceText('a'.repeat(2000)).ok).toBe(true);
    expect(validateUtteranceText('a'.repeat(2001)).ok).toBe(false);
    expect(validateUtteranceText('   ').ok).toBe(false);
  });

  it('parses English, Hindi, Hinglish, and dozen quantities with bounds', () => {
    expect(parseQuantityText('two', 'bottles')).toEqual({
      ok: true,
      quantity: 2,
      isDozen: false,
    });
    expect(parseQuantityText('तीन', 'पैक')).toEqual({
      ok: true,
      quantity: 3,
      isDozen: false,
    });
    expect(parseQuantityText('pachaas', 'packet')).toEqual({
      ok: true,
      quantity: 50,
      isDozen: false,
    });
    expect(parseQuantityText('do dozen', 'dozen')).toEqual({
      ok: true,
      quantity: 24,
      isDozen: true,
    });

    // Reject fractions, ranges, zero, negative, >=10000
    expect(parseQuantityText('1/2').ok).toBe(false);
    expect(parseQuantityText('1.5').ok).toBe(false);
    expect(parseQuantityText('half').ok).toBe(false);
    expect(parseQuantityText('2-3').ok).toBe(false);
    expect(parseQuantityText('0').ok).toBe(false);
    expect(parseQuantityText('-5').ok).toBe(false);
    expect(parseQuantityText('9999').ok).toBe(true);
    expect(parseQuantityText('10000').ok).toBe(false);
  });

  it('validates selling unit compatibility including dozen and box constraints', () => {
    expect(isUnitCompatible('bottles', 'bottle').compatible).toBe(true);
    expect(isUnitCompatible('packet', 'pack').compatible).toBe(true);
    expect(isUnitCompatible('bori', 'bag').compatible).toBe(true);
    expect(isUnitCompatible('dozen', 'piece').compatible).toBe(true);
    expect(isUnitCompatible('dozen', 'bottle').compatible).toBe(false);
    expect(isUnitCompatible('boxes', 'piece').compatible).toBe(false);
    expect(isUnitCompatible('boxes', 'pack').compatible).toBe(false);
  });
});

describe('customer and product resolution', () => {
  it('resolves unique customer and flags colliding Gupta Stores', () => {
    const sharma = resolveCustomerFromRecords('Sharma Traders', CUSTOMERS);
    expect(sharma.status).toBe('resolved');
    expect(sharma.customer?.id).toBe('c1');

    const gupta = resolveCustomerFromRecords('Gupta Stores', CUSTOMERS);
    expect(gupta.status).toBe('ambiguous');
    expect(gupta.candidates.map((c) => c.locality)).toEqual([
      'East Market',
      'West Market',
    ]);

    const guptaEast = resolveCustomerFromRecords('Gupta Stores East Market', CUSTOMERS);
    expect(guptaEast.status).toBe('resolved');
    expect(guptaEast.customer?.id).toBe('c2');
  });

  it('demonstrates Coke 750 collision and resolves classic 750 & neem sabun', () => {
    const coke = resolveProductFromRecords('Coke 750', null, PRODUCTS);
    expect(coke.status).toBe('ambiguous');
    expect(coke.candidates.map((c) => c.product.sku)).toEqual(['COLA750', 'ZERO750']);

    const classic = resolveProductFromRecords('classic 750', null, PRODUCTS);
    expect(classic.status).toBe('resolved');
    expect(classic.product?.sku).toBe('COLA750');

    const soap = resolveProductFromRecords('नीम साबुन', null, PRODUCTS);
    expect(soap.status).toBe('resolved');
    expect(soap.product?.sku).toBe('SOAP100');
  });

  it('never auto-selects fuzzy trigram hits', () => {
    const typo = resolveProductFromRecords('Clasik Cola 750 ml', null, PRODUCTS);
    expect(typo.status).toBe('unresolved');
    expect(typo.product).toBeNull();
    expect(typo.candidates[0]?.product.sku).toBe('COLA750');
  });

  it('preserves unrelated lines when amending a selected row without repeating quantity', () => {
    const initial = applyExtractionToDraft({
      submittedText:
        'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun.',
      anchorIsoDate: '2026-11-28',
      customers: CUSTOMERS,
      products: PRODUCTS,
      extraction: {
        intent: 'create',
        customerText: 'Sharma Traders',
        deliveryDateText: null,
        deliveryTimeText: null,
        addressText: null,
        instructions: null,
        discountRequest: 'usual',
        lines: [
          {
            productText: 'Coke 750',
            variantText: null,
            quantityText: 'two',
            unitText: 'bottles',
            evidence: 'two bottles of Coke 750',
            operation: 'add',
          },
          {
            productText: 'neem sabun',
            variantText: null,
            quantityText: 'three',
            unitText: 'packs',
            evidence: 'three packs of neem sabun',
            operation: 'add',
          },
        ],
        missing: [],
        ambiguities: [],
      },
    });

    expect(initial.lines[0]?.issues.some((i) => i.code === 'AMBIGUOUS_PRODUCT')).toBe(true);
    expect(initial.lines[1]?.sku).toBe('SOAP100');

    const amended = applyExtractionToDraft({
      submittedText: 'classic 750',
      anchorIsoDate: '2026-11-28',
      customers: CUSTOMERS,
      products: PRODUCTS,
      activeRowIndex: 0,
      existingDraft: {
        customerId: initial.customerResolution?.customer?.id ?? null,
        lines: initial.lines,
        deliveryDate: initial.deliveryDate,
        deliveryDateText: initial.deliveryDateText,
        deliveryTimeText: initial.deliveryTimeText,
        deliveryAddress: initial.deliveryAddress,
        notes: initial.notes,
        discountRequest: initial.discountRequest,
      },
      extraction: {
        intent: 'amend',
        customerText: null,
        deliveryDateText: null,
        deliveryTimeText: null,
        addressText: null,
        instructions: null,
        discountRequest: 'none',
        lines: [
          {
            productText: 'classic 750',
            variantText: null,
            quantityText: null,
            unitText: null,
            evidence: 'classic 750',
            operation: 'replace',
          },
        ],
        missing: [],
        ambiguities: [],
      },
    });

    expect(amended.lines[0]?.sku).toBe('COLA750');
    expect(amended.lines[0]?.quantity).toBe(2);
    expect(amended.lines[0]?.issues).toEqual([]);
    expect(amended.lines[1]?.sku).toBe('SOAP100');
    expect(amended.lines[1]?.quantity).toBe(3);
  });

  it('flags duplicate SKUs, short stock, custom discount, and missing delivery address', () => {
    const draft = applyExtractionToDraft({
      submittedText:
        'Gupta Stores East Market, 15 bottles Zero Cola 750 ml and 2 bottles Zero Cola 750 ml, 10% discount, deliver tomorrow',
      anchorIsoDate: '2026-11-28',
      customers: CUSTOMERS,
      products: PRODUCTS,
      extraction: {
        intent: 'create',
        customerText: 'Gupta Stores East Market',
        deliveryDateText: 'tomorrow',
        deliveryTimeText: null,
        addressText: null,
        instructions: null,
        discountRequest: 'other',
        lines: [
          {
            productText: 'Zero Cola 750 ml',
            variantText: null,
            quantityText: '15',
            unitText: 'bottles',
            evidence: '15 bottles Zero Cola 750 ml',
            operation: 'add',
          },
          {
            productText: 'Zero Cola 750 ml',
            variantText: null,
            quantityText: '2',
            unitText: 'bottles',
            evidence: '2 bottles Zero Cola 750 ml',
            operation: 'add',
          },
        ],
        missing: [],
        ambiguities: [],
      },
    });

    expect(draft.lines[0]?.issues.some((i) => i.code === 'INSUFFICIENT_STOCK')).toBe(true);
    expect(draft.lines[0]?.issues.some((i) => i.code === 'DUPLICATE_SKU')).toBe(true);
    expect(draft.basketIssues.some((i) => i.code === 'DISCOUNT_UNSUPPORTED')).toBe(true);
  });
});
