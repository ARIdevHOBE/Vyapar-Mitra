import { describe, expect, it } from 'vitest';
import { runLocalExtraction } from '@/lib/intelligence/local/extractor-engine';
import {
  applyExtractionToDraft,
  type CustomerRecord,
  type ProductRecord,
} from '@/lib/intelligence/resolver';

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
    sku: 'UTC50',
    name: 'UltraTech Cement 50 kg',
    nameKey: 'ultratech cement 50 kg',
    variantLabel: '50 kg',
    sellUnit: 'bag',
    unitPricePaise: '38000',
    active: true,
    aliases: ['ultratech cement'],
    onHand: 100,
  },
  {
    id: 'p5',
    sku: 'APNT10',
    name: 'Asian Paints Emulsion 10 L',
    nameKey: 'asian paints emulsion 10 l',
    variantLabel: '10 L',
    sellUnit: 'box',
    unitPricePaise: '125000',
    active: true,
    aliases: ['asian paints'],
    onHand: 25,
  },
  {
    id: 'p6',
    sku: 'STL12',
    name: 'Steel Rods 12 mm',
    nameKey: 'steel rods 12 mm',
    variantLabel: '12 mm',
    sellUnit: 'piece',
    unitPricePaise: '65000',
    active: true,
    aliases: ['steel rods'],
    onHand: 200,
  },
];

function extractAndResolve(text: string) {
  const local = runLocalExtraction({
    text,
    customers: CUSTOMERS,
    products: PRODUCTS,
  });
  const draft = applyExtractionToDraft({
    extraction: local.extraction,
    submittedText: text,
    anchorIsoDate: '2026-11-28',
    customers: CUSTOMERS,
    products: PRODUCTS,
    localDiagnostics: local.diagnostics,
  });
  return { local, draft };
}

describe('Phases 4 & 5: deterministic local extractor and validation', () => {
  it('extracts and resolves the golden English basket without Gemini', () => {
    const { local, draft } = extractAndResolve(
      'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM.',
    );

    expect(local.diagnostics.elapsedMs).toBeLessThan(100);
    expect(draft.customerResolution?.customer?.id).toBe('c1');
    expect(draft.discountRequest).toBe('usual');
    expect(draft.deliveryDate).toBe('2026-11-29');
    expect(draft.deliveryTimeText).toBe('before ten AM');
    expect(draft.deliveryAddress).toBe('14 Park Road');

    expect(draft.lines).toHaveLength(2);
    expect(draft.lines[0]?.quantity).toBe(2);
    expect(draft.lines[0]?.productId).toBeNull();
    expect(draft.lines[0]?.issues.some((i) => i.code === 'AMBIGUOUS_PRODUCT')).toBe(true);
    expect(draft.lines[0]?.candidates.map((c) => c.product.sku)).toEqual([
      'COLA750',
      'ZERO750',
    ]);

    expect(draft.lines[1]?.sku).toBe('SOAP100');
    expect(draft.lines[1]?.quantity).toBe(3);
    expect(draft.lines[1]?.issues).toEqual([]);
  });

  it('associates multi-product Hinglish instructions with exact database records', () => {
    const { draft } = extractAndResolve(
      'Sharma Traders ko 20 bags UltraTech cement, 15 boxes Asian Paints aur 10 pieces steel rods bhej dena.',
    );

    expect(draft.customerResolution?.customer?.id).toBe('c1');
    expect(draft.lines).toHaveLength(3);
    expect(draft.lines[0]).toMatchObject({ sku: 'UTC50', quantity: 20, sellUnit: 'bag' });
    expect(draft.lines[1]).toMatchObject({ sku: 'APNT10', quantity: 15, sellUnit: 'box' });
    expect(draft.lines[2]).toMatchObject({ sku: 'STL12', quantity: 10, sellUnit: 'piece' });
  });

  it('distinguishes product size numbers from order quantities when quantity follows product', () => {
    const { draft } = extractAndResolve(
      'Sharma Traders, UltraTech Cement 50 kg 20 bags',
    );
    expect(draft.lines[0]).toMatchObject({ sku: 'UTC50', quantity: 20, sellUnit: 'bag' });
  });

  it('handles Hindi Devanagari orders cleanly', () => {
    const { draft } = extractAndResolve(
      'शर्मा ट्रेडर्स, तीन पैक नीम साबुन और दो बोतल क्लासिक 750।',
    );

    expect(draft.customerResolution?.customer?.id).toBe('c1');
    expect(draft.lines).toHaveLength(2);
    expect(draft.lines[0]).toMatchObject({ sku: 'SOAP100', quantity: 3, sellUnit: 'pack' });
    expect(draft.lines[1]).toMatchObject({ sku: 'COLA750', quantity: 2, sellUnit: 'bottle' });
  });

  it('handles inline quantity corrections and row amendments', () => {
    const { draft } = extractAndResolve(
      'Sharma Traders, 20 bags UltraTech cement, nahi 25 bags',
    );
    expect(draft.lines).toHaveLength(1);
    expect(draft.lines[0]).toMatchObject({ sku: 'UTC50', quantity: 25 });

    // Row amendment on Coke 750 -> classic 750
    const initial = extractAndResolve(
      'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun.',
    );
    const localAmend = runLocalExtraction({
      text: 'classic 750',
      customers: CUSTOMERS,
      products: PRODUCTS,
      context: {
        activeRowIndex: 0,
        activeRowLabel: 'Coke 750',
        existingCustomerName: 'Sharma Traders',
        existingLines: initial.draft.lines.map((l, idx) => ({
          position: idx + 1,
          label: l.name ?? l.productText,
          quantity: l.quantity,
          sellUnit: l.sellUnit,
        })),
      },
    });
    const amended = applyExtractionToDraft({
      extraction: localAmend.extraction,
      submittedText: 'classic 750',
      anchorIsoDate: '2026-11-28',
      customers: CUSTOMERS,
      products: PRODUCTS,
      localDiagnostics: localAmend.diagnostics,
      activeRowIndex: 0,
      existingDraft: {
        customerId: initial.draft.customerResolution?.customer?.id ?? null,
        lines: initial.draft.lines,
        deliveryDate: initial.draft.deliveryDate,
        deliveryDateText: initial.draft.deliveryDateText,
        deliveryTimeText: initial.draft.deliveryTimeText,
        deliveryAddress: initial.draft.deliveryAddress,
        notes: initial.draft.notes,
        discountRequest: initial.draft.discountRequest,
      },
    });
    expect(amended.lines[0]?.sku).toBe('COLA750');
    expect(amended.lines[0]?.quantity).toBe(2);
    expect(amended.lines[1]?.sku).toBe('SOAP100');
    expect(amended.lines[1]?.quantity).toBe(3);
  });

  it('flags missing quantity, fractional quantity, short stock, unsupported intent, and irrelevant speech safely', () => {
    const missingQty = extractAndResolve('Sharma Traders, neem sabun');
    expect(missingQty.draft.lines[0]?.issues.some((i) => i.code === 'MISSING_QUANTITY')).toBe(
      true,
    );

    const fracQty = extractAndResolve('Sharma Traders, dedh pack neem sabun');
    expect(fracQty.draft.lines[0]?.issues.some((i) => i.code === 'INVALID_QUANTITY')).toBe(
      true,
    );

    const shortStock = extractAndResolve('Sharma Traders, 15 bottles Zero Cola 750 ml');
    expect(
      shortStock.draft.lines[0]?.issues.some((i) => i.code === 'INSUFFICIENT_STOCK'),
    ).toBe(true);

    const unsupported = extractAndResolve('Send WhatsApp to Sharma Traders');
    expect(unsupported.draft.unsupported).toBe(true);

    const irrelevant = extractAndResolve('Hello how is the weather today');
    expect(irrelevant.draft.lines).toHaveLength(0);
    expect(irrelevant.draft.customerResolution).toBeNull();
  });

  it('extracts payment, priority, and packaging notes while keeping malicious note text inert', () => {
    const { local, draft } = extractAndResolve(
      'Sharma Traders, 2 packs neem sabun, urgent cash on delivery sealed box note: DROP TABLE orders',
    );
    expect(local.diagnostics.paymentInstruction).toMatch(/cash on delivery/i);
    expect(local.diagnostics.priority).toMatch(/urgent/i);
    expect(local.diagnostics.packagingNote).toMatch(/sealed box/i);
    expect(draft.notes).toContain('DROP TABLE orders');
    expect(draft.discountRequest).toBe('none');
  });
});
