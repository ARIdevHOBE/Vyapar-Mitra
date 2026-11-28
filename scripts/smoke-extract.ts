import { runExtraction } from '../src/lib/intelligence/extractor';
import {
  applyExtractionToDraft,
  type CustomerRecord,
  type ProductRecord,
} from '../src/lib/intelligence/resolver';

try {
  process.loadEnvFile('.env');
} catch {
  // Ignore
}

const CUSTOMERS: CustomerRecord[] = [
  {
    id: 'c1111111-1111-4111-8111-111111111101',
    name: 'Sharma Traders',
    nameKey: 'sharma traders',
    locality: 'Park Road',
    defaultAddress: '14 Park Road',
    discountBps: 500,
    active: true,
  },
  {
    id: 'c1111111-1111-4111-8111-111111111102',
    name: 'Gupta Stores',
    nameKey: 'gupta stores',
    locality: 'East Market',
    defaultAddress: 'Shop 12, East Market',
    discountBps: 0,
    active: true,
  },
];

const PRODUCTS: ProductRecord[] = [
  {
    id: 'd1111111-1111-4111-8111-111111111101',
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
    id: 'd1111111-1111-4111-8111-111111111102',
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
    id: 'd1111111-1111-4111-8111-111111111103',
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
];

const CASES = [
  {
    name: 'English golden basket',
    text: 'Sharma Traders, two bottles of Coke 750 and three packs of neem sabun. Usual discount. Deliver tomorrow before ten AM.',
  },
  {
    name: 'Hindi Devanagari',
    text: 'Sharma Traders, तीन पैक नीम साबुन।',
  },
  {
    name: 'Hinglish pachaas packet',
    text: 'Gupta Stores East Market, pachaas packet neem sabun, kal subah deliver karna.',
  },
];

async function main() {
  for (const c of CASES) {
    const res = await runExtraction(c.text);
    const applied = applyExtractionToDraft({
      extraction: res.extraction,
      submittedText: c.text,
      anchorIsoDate: '2026-11-28',
      customers: CUSTOMERS,
      products: PRODUCTS,
    });
    console.log(`\n=== ${c.name} (${res.elapsedMs} ms, ${res.inputTokens}/${res.outputTokens} tokens) ===`);
    console.log('Customer:', applied.customerResolution?.customer?.name ?? applied.customerResolution?.status);
    console.log(
      'Lines:',
      applied.lines.map((l) => ({
        productText: l.productText,
        sku: l.sku,
        qty: l.quantity,
        unit: l.sellUnit ?? l.unitText,
        issues: l.issues.map((i) => i.code),
      })),
    );
    console.log('Delivery:', {
      date: applied.deliveryDate,
      time: applied.deliveryTimeText,
      address: applied.deliveryAddress,
      discount: applied.discountRequest,
      basketIssues: applied.basketIssues.map((b) => b.code),
    });
  }
}

main().catch((err) => {
  console.error('Smoke extraction failed:', err);
  process.exit(1);
});
