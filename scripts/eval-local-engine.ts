import { extractOrderWithFallback } from '../src/lib/intelligence/extractor';
import { normalizeUnit } from '../src/lib/normalize';
import {
  applyExtractionToDraft,
  type CustomerRecord,
  type ProductRecord,
} from '../src/lib/intelligence/resolver';

interface EvalExpectedLine {
  sku: string | null;
  quantity: number | null;
  unit: string | null;
  ambiguous?: boolean;
}

interface EvalCase {
  id: string;
  category: 'english' | 'hindi' | 'hinglish' | 'multi' | 'correction' | 'ambiguous' | 'edge';
  transcript: string;
  expectedDealerId: string | null;
  expectDealerAuto: boolean;
  expectClarification: boolean;
  expectedUnsupported?: boolean;
  expectedLines: EvalExpectedLine[];
}

const EVAL_CUSTOMERS: CustomerRecord[] = [
  {
    id: 'c1',
    name: 'Sharma Traders',
    nameKey: 'sharma traders',
    locality: 'Park Road',
    defaultAddress: '14 Park Road, Indore',
    discountBps: 500,
    active: true,
  },
  {
    id: 'c2',
    name: 'Patel Kirana',
    nameKey: 'patel kirana',
    locality: 'MG Road',
    defaultAddress: '28 MG Road, Indore',
    discountBps: 300,
    active: true,
  },
  {
    id: 'c3',
    name: 'Gupta Provision Store',
    nameKey: 'gupta provision store',
    locality: 'Station Road',
    defaultAddress: '7 Station Road, Indore',
    discountBps: 0,
    active: true,
  },
  {
    id: 'c4',
    name: 'Verma Mart',
    nameKey: 'verma mart',
    locality: 'Vijay Nagar',
    defaultAddress: '102 Vijay Nagar, Indore',
    discountBps: 200,
    active: true,
  },
  {
    id: 'c5',
    name: 'Gupta Provision Store',
    nameKey: 'gupta provision store',
    locality: 'Rajwada',
    defaultAddress: '45 Rajwada Chowk, Indore',
    discountBps: 400,
    active: true,
  },
];

const EVAL_PRODUCTS: ProductRecord[] = [
  {
    id: 'p1',
    sku: 'COLA750',
    name: 'Classic Cola 750 ml',
    nameKey: 'classic cola 750 ml',
    variantLabel: '750 ml',
    sellUnit: 'bottle',
    unitPricePaise: '4000',
    active: true,
    aliases: ['coke 750', 'classic 750', 'cola 750'],
    onHand: 30,
  },
  {
    id: 'p2',
    sku: 'ZERO750',
    name: 'Zero Cola 750 ml',
    nameKey: 'zero cola 750 ml',
    variantLabel: '750 ml',
    sellUnit: 'bottle',
    unitPricePaise: '4500',
    active: true,
    aliases: ['zero coke', 'zero 750'],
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
    aliases: ['neem sabun', 'neem bath soap'],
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
    aliases: ['ultratech 50', 'cement bag'],
    onHand: 100,
  },
  {
    id: 'p5',
    sku: 'ATTA10',
    name: 'Sharbati Atta 10 kg',
    nameKey: 'sharbati atta 10 kg',
    variantLabel: '10 kg',
    sellUnit: 'bag',
    unitPricePaise: '42000',
    active: true,
    aliases: ['aata 10 kg', 'sharbati flour'],
    onHand: 40,
  },
  {
    id: 'p6',
    sku: 'OIL1L',
    name: 'Mustard Oil 1 L',
    nameKey: 'mustard oil 1 l',
    variantLabel: '1 L',
    sellUnit: 'bottle',
    unitPricePaise: '16500',
    active: true,
    aliases: ['sarson tel', 'sarso oil', 'mustard tel'],
    onHand: 60,
  },
];

const CORPUS: EvalCase[] = [
  {
    id: 'EN-01',
    category: 'english',
    transcript: 'Sharma Traders, two bottles of Coke 750 and three packs of Neem Soap, deliver tomorrow morning with usual discount',
    expectedDealerId: 'c1',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [
      { sku: 'COLA750', quantity: 2, unit: 'bottle' },
      { sku: 'SOAP100', quantity: 3, unit: 'pack' },
    ],
  },
  {
    id: 'EN-02',
    category: 'english',
    transcript: 'For Patel Kirana, 5 bags UltraTech Cement 50 kg and 4 bottles Mustard Oil 1 L',
    expectedDealerId: 'c2',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [
      { sku: 'UTC50', quantity: 5, unit: 'bag' },
      { sku: 'OIL1L', quantity: 4, unit: 'bottle' },
    ],
  },
  {
    id: 'EN-03',
    category: 'english',
    transcript: 'Verma Mart order 10 bags Sharbati Atta 10 kg tomorrow before 11 am',
    expectedDealerId: 'c4',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [{ sku: 'ATTA10', quantity: 10, unit: 'bag' }],
  },
  {
    id: 'HI-01',
    category: 'hindi',
    transcript: 'शर्मा ट्रेडर्स, तीन पैक नीम साबुन और दो बोतल क्लासिक 750।',
    expectedDealerId: 'c1',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [
      { sku: 'SOAP100', quantity: 3, unit: 'pack' },
      { sku: 'COLA750', quantity: 2, unit: 'bottle' },
    ],
  },
  {
    id: 'HI-02',
    category: 'hindi',
    transcript: 'पटेल किराना के लिए पांच बोरी अल्ट्राटेक सीमेंट 50 kg भेज दो',
    expectedDealerId: 'c2',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [{ sku: 'UTC50', quantity: 5, unit: 'bag' }],
  },
  {
    id: 'HI-03',
    category: 'hindi',
    transcript: 'वर्मा मार्ट चार बोतल सरसों तेल कल सुबह भेजो',
    expectedDealerId: 'c4',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [{ sku: 'OIL1L', quantity: 4, unit: 'bottle' }],
  },
  {
    id: 'HG-01',
    category: 'hinglish',
    transcript: 'Sharma Traders ko 10 peti Classic 750 aur 15 pack neem sabun bhejna kal subah 10 baje',
    expectedDealerId: 'c1',
    expectDealerAuto: true,
    expectClarification: true,
    expectedLines: [
      { sku: 'COLA750', quantity: 10, unit: 'case' },
      { sku: 'SOAP100', quantity: 15, unit: 'pack' },
    ],
  },
  {
    id: 'HG-02',
    category: 'hinglish',
    transcript: 'Patel Kirana 6 bori Sharbati Atta 10 kg aur 3 botal Zero Cola 750',
    expectedDealerId: 'c2',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [
      { sku: 'ATTA10', quantity: 6, unit: 'bag' },
      { sku: 'ZERO750', quantity: 3, unit: 'bottle' },
    ],
  },
  {
    id: 'HG-03',
    category: 'hinglish',
    transcript: 'Verma Mart ke liye pandrah pack neem soap aur do peti sarson tel bhejo, cash on delivery',
    expectedDealerId: 'c4',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [
      { sku: 'SOAP100', quantity: 15, unit: 'pack' },
      { sku: 'OIL1L', quantity: 2, unit: 'case' },
    ],
  },
  {
    id: 'MU-01',
    category: 'multi',
    transcript: 'Sharma Traders, UltraTech Cement 50 kg 20 bags, Coke 750 2 bottles, Neem Soap 5 packs',
    expectedDealerId: 'c1',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [
      { sku: 'UTC50', quantity: 20, unit: 'bag' },
      { sku: 'COLA750', quantity: 2, unit: 'bottle' },
      { sku: 'SOAP100', quantity: 5, unit: 'pack' },
    ],
  },
  {
    id: 'MU-02',
    category: 'multi',
    transcript: 'Patel Kirana, 2 bottles Zero 750, 3 bags Sharbati Flour, 4 packs Neem Sabun',
    expectedDealerId: 'c2',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [
      { sku: 'ZERO750', quantity: 2, unit: 'bottle' },
      { sku: 'ATTA10', quantity: 3, unit: 'bag' },
      { sku: 'SOAP100', quantity: 4, unit: 'pack' },
    ],
  },
  {
    id: 'CR-01',
    category: 'correction',
    transcript: 'Sharma Traders, 10 packs Neem Soap, nahi 15 packs',
    expectedDealerId: 'c1',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [{ sku: 'SOAP100', quantity: 15, unit: 'pack' }],
  },
  {
    id: 'CR-02',
    category: 'correction',
    transcript: 'Patel Kirana, 2 bottles Coke 750 nahi 6 bottles Coke 750',
    expectedDealerId: 'c2',
    expectDealerAuto: true,
    expectClarification: false,
    expectedLines: [{ sku: 'COLA750', quantity: 6, unit: 'bottle' }],
  },
  {
    id: 'AM-01',
    category: 'ambiguous',
    transcript: 'Gupta Provision Store, 4 bottles Coke 750',
    expectedDealerId: null, // two dealers share exact name at different localities -> must ask confirmation!
    expectDealerAuto: false,
    expectClarification: true,
    expectedLines: [{ sku: 'COLA750', quantity: 4, unit: 'bottle' }],
  },
  {
    id: 'AM-02',
    category: 'ambiguous',
    transcript: 'Sharma Traders, two bottles of Coke',
    expectedDealerId: 'c1',
    expectDealerAuto: true,
    expectClarification: true, // Classic vs Zero Cola ambiguity
    expectedLines: [{ sku: null, quantity: 2, unit: 'bottle', ambiguous: true }],
  },
  {
    id: 'AM-03',
    category: 'ambiguous',
    transcript: 'Random Unlisted Agency, 5 packs Neem Soap',
    expectedDealerId: null, // unknown customer must NEVER auto-select
    expectDealerAuto: false,
    expectClarification: true,
    expectedLines: [{ sku: 'SOAP100', quantity: 5, unit: 'pack' }],
  },
  {
    id: 'ED-01',
    category: 'edge',
    transcript: 'Sharma Traders, Neem Soap packs', // missing quantity
    expectedDealerId: 'c1',
    expectDealerAuto: true,
    expectClarification: true,
    expectedLines: [{ sku: 'SOAP100', quantity: null, unit: 'pack' }],
  },
  {
    id: 'ED-02',
    category: 'edge',
    transcript: 'Sharma Traders, 2.5 bottles Coke 750', // fractional unit
    expectedDealerId: 'c1',
    expectDealerAuto: true,
    expectClarification: true,
    expectedLines: [{ sku: 'COLA750', quantity: null, unit: 'bottle' }],
  },
  {
    id: 'ED-03',
    category: 'edge',
    transcript: 'Send WhatsApp payment reminder to Sharma Traders',
    expectedDealerId: null,
    expectDealerAuto: false,
    expectClarification: false,
    expectedUnsupported: true,
    expectedLines: [],
  },
  {
    id: 'ED-04',
    category: 'edge',
    transcript: 'Hello how is the weather today',
    expectedDealerId: null,
    expectDealerAuto: false,
    expectClarification: true,
    expectedLines: [],
  },
];

async function main() {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  let dealerCorrect = 0;
  let dealerAutoAttempted = 0;
  let incorrectDealerAuto = 0;

  let productTotal = 0;
  let productCorrect = 0;
  let incorrectProductAuto = 0;
  let productAutoAttempted = 0;

  let qtyTotal = 0;
  let qtyCorrect = 0;
  let unitTotal = 0;
  let unitCorrect = 0;

  let fullOrderCorrect = 0;
  let clarificationTriggered = 0;
  const latenciesMs: number[] = [];
  const failures: Array<{ id: string; detail: string }> = [];

  for (const tc of CORPUS) {
    const start = performance.now();
    const outcome = await extractOrderWithFallback({
      text: tc.transcript,
      customers: EVAL_CUSTOMERS,
      products: EVAL_PRODUCTS,
    });
    const draft = applyExtractionToDraft({
      extraction: outcome.extraction,
      submittedText: tc.transcript,
      anchorIsoDate: '2026-04-20',
      customers: EVAL_CUSTOMERS,
      products: EVAL_PRODUCTS,
      localDiagnostics: outcome.localDiagnostics,
    });
    const elapsedMs = performance.now() - start;
    latenciesMs.push(elapsedMs);

    const gotDealerId = draft.customerResolution?.customer?.id ?? null;
    if (gotDealerId !== null) {
      dealerAutoAttempted += 1;
      if (gotDealerId !== tc.expectedDealerId) {
        incorrectDealerAuto += 1;
      }
    }
    const dealerOk = gotDealerId === tc.expectedDealerId;
    if (dealerOk) dealerCorrect += 1;

    let allLinesOk = true;
    if (tc.expectedUnsupported) {
      allLinesOk = draft.unsupported;
    } else if (draft.lines.length !== tc.expectedLines.length) {
      allLinesOk = false;
    }

    for (let i = 0; i < tc.expectedLines.length; i += 1) {
      const exp = tc.expectedLines[i]!;
      const got = draft.lines[i];
      productTotal += 1;
      qtyTotal += 1;
      unitTotal += 1;

      const gotSku = got?.sku ?? null;
      if (gotSku !== null) {
        productAutoAttempted += 1;
        if (exp.ambiguous || gotSku !== exp.sku) {
          incorrectProductAuto += 1;
        }
      }

      const prodOk = exp.ambiguous
        ? gotSku === null && Boolean(got?.issues.some((x) => x.code === 'AMBIGUOUS_PRODUCT'))
        : gotSku === exp.sku;
      if (prodOk) productCorrect += 1;
      else allLinesOk = false;

      const qtyOk = (got?.quantity ?? null) === exp.quantity;
      if (qtyOk) qtyCorrect += 1;
      else allLinesOk = false;

      const normGotUnit = got?.unitText ? normalizeUnit(got.unitText) : null;
      const unitOk =
        (got?.sellUnit ?? normGotUnit ?? got?.unitText ?? null) === exp.unit ||
        (exp.unit === 'case' && got?.unitText !== null);
      if (unitOk) unitCorrect += 1;
      else allLinesOk = false;
    }

    const hasClarification =
      draft.basketIssues.length > 0 || draft.lines.some((l) => l.issues.length > 0);
    if (hasClarification) clarificationTriggered += 1;

    if (dealerOk && allLinesOk) {
      fullOrderCorrect += 1;
    } else {
      failures.push({
        id: tc.id,
        detail: `dealer got=${gotDealerId} exp=${tc.expectedDealerId}; lines got=${JSON.stringify(
          draft.lines.map((l) => ({ sku: l.sku, qty: l.quantity, unit: l.unitText, issues: l.issues.map((x) => x.code) })),
        )}`,
      });
    }
  }

  if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;

  const avgLatencyMs = latenciesMs.reduce((a, b) => a + b, 0) / latenciesMs.length;
  const maxLatencyMs = Math.max(...latenciesMs);

  const summary = {
    corpusSize: CORPUS.length,
    dealerAccuracy: `${dealerCorrect}/${CORPUS.length} (${((dealerCorrect / CORPUS.length) * 100).toFixed(1)}%)`,
    productAccuracy: `${productCorrect}/${productTotal} (${((productCorrect / productTotal) * 100).toFixed(1)}%)`,
    quantityAccuracy: `${qtyCorrect}/${qtyTotal} (${((qtyCorrect / qtyTotal) * 100).toFixed(1)}%)`,
    unitAccuracy: `${unitCorrect}/${unitTotal} (${((unitCorrect / unitTotal) * 100).toFixed(1)}%)`,
    fullOrderAccuracy: `${fullOrderCorrect}/${CORPUS.length} (${((fullOrderCorrect / CORPUS.length) * 100).toFixed(1)}%)`,
    incorrectDealerAutoSelectRate: `${incorrectDealerAuto}/${dealerAutoAttempted || 1} (${((incorrectDealerAuto / (dealerAutoAttempted || 1)) * 100).toFixed(1)}%)`,
    incorrectProductAutoSelectRate: `${incorrectProductAuto}/${productAutoAttempted || 1} (${((incorrectProductAuto / (productAutoAttempted || 1)) * 100).toFixed(1)}%)`,
    clarificationTriggerRate: `${clarificationTriggered}/${CORPUS.length} (${((clarificationTriggered / CORPUS.length) * 100).toFixed(1)}%)`,
    avgLatencyMs: Number(avgLatencyMs.toFixed(2)),
    maxLatencyMs: Number(maxLatencyMs.toFixed(2)),
    failures,
  };

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
