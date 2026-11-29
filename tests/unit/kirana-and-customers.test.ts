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
];

const KIRANA_PRODUCTS: ProductRecord[] = [
  {
    id: 'd1',
    sku: 'RICE5KG',
    name: 'Basmati Rice 5 kg',
    nameKey: 'basmati rice 5 kg',
    variantLabel: '5 kg',
    sellUnit: 'bag',
    unitPricePaise: '48000',
    active: true,
    aliases: ['basmati chawal', 'chawal', 'basmati rice', 'rice', 'बासमती चावल', 'चावल'],
    onHand: 40,
  },
  {
    id: 'd2',
    sku: 'ATTA10K',
    name: 'Chakki Atta 10 kg',
    nameKey: 'chakki atta 10 kg',
    variantLabel: '10 kg',
    sellUnit: 'bag',
    unitPricePaise: '39000',
    active: true,
    aliases: ['chakki atta', 'gehu atta', 'atta', 'aata', 'आटा', 'चक्की आटा'],
    onHand: 35,
  },
  {
    id: 'd3',
    sku: 'MOIL1L',
    name: 'Mustard Oil 1 L',
    nameKey: 'mustard oil 1 l',
    variantLabel: '1 L',
    sellUnit: 'bottle',
    unitPricePaise: '17500',
    active: true,
    aliases: ['mustard oil', 'sarson tel', 'सरसों तेल', 'सरसों का तेल'],
    onHand: 45,
  },
  {
    id: 'd4',
    sku: 'HALDI200',
    name: 'Turmeric Powder 200 g',
    nameKey: 'turmeric powder 200 g',
    variantLabel: '200 g',
    sellUnit: 'pack',
    unitPricePaise: '6500',
    active: true,
    aliases: ['haldi', 'haldi powder', 'turmeric', 'हल्दी', 'हल्दी पाउडर'],
    onHand: 70,
  },
  {
    id: 'd5',
    sku: 'NOOD280',
    name: 'Masala Instant Noodles 280 g',
    nameKey: 'masala instant noodles 280 g',
    variantLabel: '280 g',
    sellUnit: 'pack',
    unitPricePaise: '5600',
    active: true,
    aliases: ['maggi', 'instant noodles', 'noodles', 'मैगी', 'नूडल्स'],
    onHand: 90,
  },
  {
    id: 'd6',
    sku: 'PARLE250',
    name: 'Parle-G Glucose Biscuit 250 g',
    nameKey: 'parle-g glucose biscuit 250 g',
    variantLabel: '250 g',
    sellUnit: 'pack',
    unitPricePaise: '2500',
    active: true,
    aliases: ['parle g', 'parle-g', 'biscuit', 'biskut', 'पारले जी', 'बिस्कुट'],
    onHand: 120,
  },
  {
    id: 'd7',
    sku: 'TEA250',
    name: 'CTC Leaf Tea 250 g',
    nameKey: 'ctc leaf tea 250 g',
    variantLabel: '250 g',
    sellUnit: 'pack',
    unitPricePaise: '12000',
    active: true,
    aliases: ['chai patti', 'chai', 'tea', 'चाय पत्ती', 'चाय'],
    onHand: 55,
  },
  {
    id: 'd8',
    sku: 'DET1KG',
    name: 'Washing Detergent Powder 1 kg',
    nameKey: 'washing detergent powder 1 kg',
    variantLabel: '1 kg',
    sellUnit: 'pack',
    unitPricePaise: '13500',
    active: true,
    aliases: ['detergent', 'surf', 'सर्फ', 'डिटर्जेंट पाउडर'],
    onHand: 55,
  },
  {
    id: 'd9',
    sku: 'TOOR1KG',
    name: 'Toor Dal 1 kg',
    nameKey: 'toor dal 1 kg',
    variantLabel: '1 kg',
    sellUnit: 'pack',
    unitPricePaise: '16500',
    active: true,
    aliases: ['toor dal', 'arhar dal', 'dal', 'तूर दाल', 'दाल'],
    onHand: 60,
  },
];

describe('Expanded Kirana catalogue & unfamiliar customer detection', () => {
  it('resolves English, Hinglish, and Hindi Kirana products in local mode', () => {
    const hinglishText =
      'Sharma Traders, 2 bags chawal, 3 packs haldi, 4 packs maggi aur 1 bottle sarson tel';
    const local = runLocalExtraction({
      text: hinglishText,
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
    });
    const draft = applyExtractionToDraft({
      extraction: local.extraction,
      submittedText: hinglishText,
      anchorIsoDate: '2026-11-29',
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
      localDiagnostics: local.diagnostics,
    });

    expect(draft.customerResolution?.customer?.id).toBe('c1');
    expect(draft.lines).toHaveLength(4);
    expect(draft.lines[0]).toMatchObject({ sku: 'RICE5KG', quantity: 2, sellUnit: 'bag' });
    expect(draft.lines[1]).toMatchObject({ sku: 'HALDI200', quantity: 3, sellUnit: 'pack' });
    expect(draft.lines[2]).toMatchObject({ sku: 'NOOD280', quantity: 4, sellUnit: 'pack' });
    expect(draft.lines[3]).toMatchObject({ sku: 'MOIL1L', quantity: 1, sellUnit: 'bottle' });

    const hindiText = 'शर्मा ट्रेडर्स, दो बोरी आटा, तीन पैक चाय पत्ती और चार पैक सर्फ।';
    const hindiLocal = runLocalExtraction({
      text: hindiText,
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
    });
    const hindiDraft = applyExtractionToDraft({
      extraction: hindiLocal.extraction,
      submittedText: hindiText,
      anchorIsoDate: '2026-11-29',
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
      localDiagnostics: hindiLocal.diagnostics,
    });
    expect(hindiDraft.lines).toHaveLength(3);
    expect(hindiDraft.lines[0]).toMatchObject({ sku: 'ATTA10K', quantity: 2, sellUnit: 'bag' });
    expect(hindiDraft.lines[1]).toMatchObject({ sku: 'TEA250', quantity: 3, sellUnit: 'pack' });
    expect(hindiDraft.lines[2]).toMatchObject({ sku: 'DET1KG', quantity: 4, sellUnit: 'pack' });
  });

  it('resolves multilingual Kirana aliases and stock limits in Gemini resolver mode', () => {
    const draft = applyExtractionToDraft({
      extraction: {
        intent: 'create',
        customerText: 'Anand Kirana',
        deliveryDateText: null,
        deliveryTimeText: null,
        addressText: null,
        instructions: null,
        discountRequest: 'none',
        lines: [
          {
            productText: 'पारले जी',
            variantText: null,
            quantityText: '5',
            unitText: 'packs',
            evidence: '5 packs पारले जी',
            operation: 'add',
          },
          {
            productText: 'chawal',
            variantText: null,
            quantityText: '99',
            unitText: 'bags',
            evidence: '99 bags chawal',
            operation: 'add',
          },
        ],
        missing: [],
        ambiguities: [],
      },
      submittedText: 'Anand Kirana, 5 packs पारले जी and 99 bags chawal',
      anchorIsoDate: '2026-11-29',
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
    });

    expect(draft.customerResolution?.status).toBe('unresolved');
    expect(draft.customerResolution?.customer).toBeNull();
    expect(draft.customerResolution?.extractedCustomerText).toBe('Anand Kirana');
    expect(draft.lines[0]).toMatchObject({ sku: 'PARLE250', quantity: 5 });
    expect(draft.lines[1]).toMatchObject({ sku: 'RICE5KG', quantity: 99 });
    expect(draft.lines[1]?.issues.some((i) => i.code === 'INSUFFICIENT_STOCK')).toBe(true);
  });

  it('detects unfamiliar customer names cleanly in local mode without corrupting product lines', () => {
    const cases = [
      'Anand Kirana, 2 packs maggi and 3 packs haldi',
      'Kaveri Supermart 31406, 2 packs maggi and 3 packs haldi',
      'Order for New Bharat Mart, 5 bags Basmati Rice 5 kg',
      'आनंद किराना, दो पैक मैगी।',
    ];

    for (const text of cases) {
      const local = runLocalExtraction({
        text,
        customers: CUSTOMERS,
        products: KIRANA_PRODUCTS,
      });
      const draft = applyExtractionToDraft({
        extraction: local.extraction,
        submittedText: text,
        anchorIsoDate: '2026-11-29',
        customers: CUSTOMERS,
        products: KIRANA_PRODUCTS,
        localDiagnostics: local.diagnostics,
      });

      expect(draft.customerResolution?.customer).toBeNull();
      expect(draft.customerResolution?.extractedCustomerText).toBeTruthy();
      expect(draft.lines.length).toBeGreaterThanOrEqual(1);
      expect(draft.lines.every((l) => l.productId !== null)).toBe(true);
    }
  });

  it('auto-converts exact weight and volume units into catalogue selling units in both local and Gemini modes', () => {
    const text =
      'Sharma Traders, 3 kg toor dal, 10 kg basmati rice, 2 litres mustard oil and 400 g haldi';
    const local = runLocalExtraction({
      text,
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
    });
    const localDraft = applyExtractionToDraft({
      extraction: local.extraction,
      submittedText: text,
      anchorIsoDate: '2026-11-29',
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
      localDiagnostics: local.diagnostics,
    });

    expect(localDraft.lines).toHaveLength(4);
    expect(localDraft.lines[0]).toMatchObject({
      sku: 'TOOR1KG',
      quantity: 3,
      unitText: 'pack',
      issues: [],
    });
    expect(localDraft.lines[1]).toMatchObject({
      sku: 'RICE5KG',
      quantity: 2,
      unitText: 'bag',
      issues: [],
    });
    expect(localDraft.lines[2]).toMatchObject({
      sku: 'MOIL1L',
      quantity: 2,
      unitText: 'bottle',
      issues: [],
    });
    expect(localDraft.lines[3]).toMatchObject({
      sku: 'HALDI200',
      quantity: 2,
      unitText: 'pack',
      issues: [],
    });

    // Also verify Gemini-style structured extraction passes through identical conversion
    const geminiDraft = applyExtractionToDraft({
      extraction: {
        intent: 'create',
        customerText: 'Sharma Traders',
        deliveryDateText: null,
        deliveryTimeText: null,
        addressText: null,
        instructions: null,
        discountRequest: 'none',
        lines: [
          {
            productText: 'Toor Dal',
            variantText: null,
            quantityText: '3',
            unitText: 'kg',
            evidence: '3 kg toor dal',
            operation: 'add',
          },
          {
            productText: 'Basmati Rice',
            variantText: null,
            quantityText: '10',
            unitText: 'kg',
            evidence: '10 kg basmati rice',
            operation: 'add',
          },
          {
            productText: 'Mustard Oil',
            variantText: null,
            quantityText: '2',
            unitText: 'litres',
            evidence: '2 litres mustard oil',
            operation: 'add',
          },
          {
            productText: 'Turmeric Powder',
            variantText: null,
            quantityText: '400',
            unitText: 'g',
            evidence: '400 g haldi',
            operation: 'add',
          },
        ],
        missing: [],
        ambiguities: [],
      },
      submittedText: text,
      anchorIsoDate: '2026-11-29',
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
    });
    expect(geminiDraft.lines.map((l) => ({ sku: l.sku, qty: l.quantity, unit: l.unitText, issues: l.issues }))).toEqual([
      { sku: 'TOOR1KG', qty: 3, unit: 'pack', issues: [] },
      { sku: 'RICE5KG', qty: 2, unit: 'bag', issues: [] },
      { sku: 'MOIL1L', qty: 2, unit: 'bottle', issues: [] },
      { sku: 'HALDI200', qty: 2, unit: 'pack', issues: [] },
    ]);
  });

  it('flags non-exact package mismatches cleanly without retaining raw quantity, and resolves via voice correction', () => {
    const text = 'Sharma Traders, 3 kg chawal and 2 kg mustard oil';
    const local = runLocalExtraction({
      text,
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
    });
    const draft = applyExtractionToDraft({
      extraction: local.extraction,
      submittedText: text,
      anchorIsoDate: '2026-11-29',
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
      localDiagnostics: local.diagnostics,
    });

    // 3 kg Basmati Rice (5 kg/bag): must NOT blindly retain quantity=3 bags
    expect(draft.lines[0]?.sku).toBe('RICE5KG');
    expect(draft.lines[0]?.quantity).toBeNull();
    expect(draft.lines[0]?.issues.some((i) => i.code === 'INCOMPATIBLE_UNIT')).toBe(true);
    expect(draft.lines[0]?.unitConversion?.suggestedQuantities).toEqual([
      { quantity: 1, measureLabel: '5 kg' },
    ]);

    // 2 kg Mustard Oil (1 L/bottle): dimension mismatch
    expect(draft.lines[1]?.sku).toBe('MOIL1L');
    expect(draft.lines[1]?.quantity).toBeNull();
    expect(draft.lines[1]?.issues.some((i) => i.code === 'INCOMPATIBLE_UNIT')).toBe(true);

    // Voice correction "2 bags" on row 0 keeps Basmati Rice 5 kg and clears error
    const amendLocal = runLocalExtraction({
      text: '2 bags',
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
      context: {
        activeRowIndex: 0,
        activeRowLabel: 'Basmati Rice 5 kg',
        existingCustomerName: 'Sharma Traders',
        existingLines: draft.lines.map((l, idx) => ({
          position: idx + 1,
          label: l.name ?? l.productText,
          quantity: l.quantity,
          sellUnit: l.sellUnit,
        })),
      },
    });
    const amended = applyExtractionToDraft({
      extraction: amendLocal.extraction,
      submittedText: '2 bags',
      anchorIsoDate: '2026-11-29',
      customers: CUSTOMERS,
      products: KIRANA_PRODUCTS,
      localDiagnostics: amendLocal.diagnostics,
      activeRowIndex: 0,
      existingDraft: {
        customerId: draft.customerResolution?.customer?.id ?? null,
        lines: draft.lines,
        deliveryDate: draft.deliveryDate,
        deliveryDateText: draft.deliveryDateText,
        deliveryTimeText: draft.deliveryTimeText,
        deliveryAddress: draft.deliveryAddress,
        notes: draft.notes,
        discountRequest: draft.discountRequest,
      },
    });

    expect(amended.lines[0]).toMatchObject({
      sku: 'RICE5KG',
      quantity: 2,
      unitText: 'bag',
      issues: [],
    });
    expect(amended.lines[1]?.sku).toBe('MOIL1L');
  });
});
