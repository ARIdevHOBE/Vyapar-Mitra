import {
  formatDeliveryDateDisplay,
  parseDeliveryDateText,
  parseDeliveryTimeText,
} from '@/lib/dates';
import {
  isMeasurementUnit,
  isUnitCompatible,
  normalizeLookupKey,
  normalizeUnit,
  parseQuantityText,
  resolveProductUnitConversion,
  type UnitConversionSuggestion,
} from '@/lib/normalize';
import type {
  LocalExtractionDiagnostics,
  LocalLineDiagnostics,
} from './local/extractor-engine';
import type { ExtractionLine, ExtractionResult } from './schema';
import { trigramSimilarity } from './trigram';

export const TRIGRAM_SUGGESTION_FLOOR = 0.3;
export const MAX_SUGGESTIONS = 3;

export interface CustomerRecord {
  id: string;
  name: string;
  nameKey: string;
  locality: string;
  defaultAddress: string | null;
  discountBps: number;
  active: boolean;
}

export interface ProductRecord {
  id: string;
  sku: string;
  name: string;
  nameKey: string;
  variantLabel: string;
  sellUnit: string;
  unitPricePaise: string;
  active: boolean;
  aliases: string[];
  onHand: number | null;
}

export interface CustomerResolution {
  status: 'resolved' | 'ambiguous' | 'unresolved';
  customer: CustomerRecord | null;
  candidates: CustomerRecord[];
  extractedCustomerText?: string | null;
  confidenceScore?: number;
  decision?: 'auto' | 'confirm' | 'unresolved';
  issueMessage?: string;
}

export interface ProductCandidate {
  product: ProductRecord;
  score: number;
  matchType: 'exact_sku' | 'exact_name' | 'exact_alias' | 'trigram';
}

export interface ProductResolution {
  status: 'resolved' | 'ambiguous' | 'unresolved';
  product: ProductRecord | null;
  candidates: ProductCandidate[];
  issueMessage?: string;
}

export interface ProposedDraftLine {
  clientLineId: string;
  originalMention: string;
  productText: string;
  variantText: string | null;
  quantityText: string | null;
  unitText: string | null;
  productId: string | null;
  sku: string | null;
  name: string | null;
  variantLabel: string | null;
  sellUnit: string | null;
  unitPricePaise: string | null;
  onHand: number | null;
  quantity: number | null;
  confidenceScore?: number;
  matchDecision?: 'auto' | 'confirm' | 'unresolved';
  unitConversion?: {
    convertedFromLabel?: string;
    packageDisplayLabel?: string;
    spokenMeasureLabel?: string;
    suggestedQuantities: UnitConversionSuggestion[];
  };
  candidates: ProductCandidate[];
  issues: LineIssue[];
}

export interface LineIssue {
  code:
    | 'AMBIGUOUS_PRODUCT'
    | 'UNKNOWN_PRODUCT'
    | 'MISSING_QUANTITY'
    | 'INVALID_QUANTITY'
    | 'INCOMPATIBLE_UNIT'
    | 'INSUFFICIENT_STOCK'
    | 'MISSING_STOCK'
    | 'DUPLICATE_SKU';
  message: string;
}

export interface BasketIssue {
  code:
    | 'UNSUPPORTED_INTENT'
    | 'AMBIGUOUS_TARGET_ROW'
    | 'MISSING_CUSTOMER'
    | 'AMBIGUOUS_CUSTOMER'
    | 'UNKNOWN_CUSTOMER'
    | 'DISCOUNT_UNSUPPORTED'
    | 'DELIVERY_ADDRESS_REQUIRED'
    | 'DELIVERY_DATE_REVIEW'
    | 'DELIVERY_TIME_AMPM'
    | 'NO_LINES'
    | 'TOO_MANY_LINES';
  field?: string;
  message: string;
}

export function resolveCustomerFromRecords(
  customerText: string | null,
  customers: ReadonlyArray<CustomerRecord>,
): CustomerResolution {
  const activeCustomers = customers.filter((c) => c.active);
  if (!customerText || !customerText.trim()) {
    return {
      status: 'unresolved',
      customer: null,
      candidates: [],
      extractedCustomerText: null,
      issueMessage: 'Select a customer for this order.',
    };
  }

  const trimmedCustomerText = customerText.trim();
  const query = normalizeLookupKey(customerText);

  // 1. Exact full match on "name locality"
  const fullMatches = activeCustomers.filter((c) => {
    const withLocality = normalizeLookupKey(`${c.name} ${c.locality}`);
    return withLocality === query;
  });
  if (fullMatches.length === 1) {
    return {
      status: 'resolved',
      customer: fullMatches[0]!,
      candidates: fullMatches,
      extractedCustomerText: trimmedCustomerText,
    };
  }

  // 2. Exact match on name_key
  const nameMatches = activeCustomers.filter((c) => c.nameKey === query);
  if (nameMatches.length === 1) {
    return {
      status: 'resolved',
      customer: nameMatches[0]!,
      candidates: nameMatches,
      extractedCustomerText: trimmedCustomerText,
    };
  }

  if (nameMatches.length > 1) {
    // Disambiguate if locality keyword is contained in customerText
    const localityFiltered = nameMatches.filter((c) =>
      query.includes(normalizeLookupKey(c.locality)),
    );
    if (localityFiltered.length === 1) {
      return {
        status: 'resolved',
        customer: localityFiltered[0]!,
        candidates: localityFiltered,
        extractedCustomerText: trimmedCustomerText,
      };
    }
    return {
      status: 'ambiguous',
      customer: null,
      candidates: nameMatches,
      extractedCustomerText: trimmedCustomerText,
      issueMessage: `Multiple “${nameMatches[0]!.name}” locations found — choose the right locality.`,
    };
  }

  // 3. Name_key contained in query with locality
  const prefixMatches = activeCustomers.filter(
    (c) => query.startsWith(c.nameKey) && query.includes(normalizeLookupKey(c.locality)),
  );
  if (prefixMatches.length === 1) {
    return {
      status: 'resolved',
      customer: prefixMatches[0]!,
      candidates: prefixMatches,
      extractedCustomerText: trimmedCustomerText,
    };
  }

  // 4. Trigram suggestion ranking (never auto-selected)
  const ranked = activeCustomers
    .map((c) => ({
      customer: c,
      score: Math.max(
        trigramSimilarity(query, c.nameKey),
        trigramSimilarity(query, `${c.nameKey} ${normalizeLookupKey(c.locality)}`),
      ),
    }))
    .filter((entry) => entry.score >= TRIGRAM_SUGGESTION_FLOOR)
    .sort((a, b) => b.score - a.score || a.customer.name.localeCompare(b.customer.name))
    .slice(0, MAX_SUGGESTIONS)
    .map((e) => e.customer);

  return {
    status: 'unresolved',
    customer: null,
    candidates: ranked,
    extractedCustomerText: trimmedCustomerText,
    issueMessage:
      ranked.length > 0
        ? `Customer “${trimmedCustomerText}” wasn’t an exact match — pick a suggestion, search, or add them.`
        : `New customer “${trimmedCustomerText}” — search existing customers or add them.`,
  };
}

function matchesVariantTerms(product: ProductRecord, variantTerms: string[]): boolean {
  if (variantTerms.length === 0) return true;
  const haystack = normalizeLookupKey(
    `${product.sku} ${product.name} ${product.variantLabel} ${product.aliases.join(' ')}`,
  );
  return variantTerms.every((term) => haystack.includes(term));
}

export function resolveProductFromRecords(
  productText: string,
  variantText: string | null,
  products: ReadonlyArray<ProductRecord>,
): ProductResolution {
  const activeProducts = products.filter((p) => p.active);
  const query = normalizeLookupKey(productText);
  const variantNorm = variantText ? normalizeLookupKey(variantText) : '';
  const combinedQuery = variantNorm && !query.includes(variantNorm) ? `${query} ${variantNorm}` : query;
  const variantTokens = variantNorm ? variantNorm.split(/\s+/).filter(Boolean) : [];

  // 1. Exact SKU
  const skuMatches = activeProducts.filter(
    (p) => normalizeLookupKey(p.sku) === query || normalizeLookupKey(p.sku) === combinedQuery,
  );
  if (skuMatches.length === 1) {
    return {
      status: 'resolved',
      product: skuMatches[0]!,
      candidates: [{ product: skuMatches[0]!, score: 1, matchType: 'exact_sku' }],
    };
  }

  // 2. Exact full name / normalized name_key
  const nameMatches = activeProducts.filter(
    (p) => p.nameKey === query || p.nameKey === combinedQuery,
  );
  if (nameMatches.length === 1) {
    return {
      status: 'resolved',
      product: nameMatches[0]!,
      candidates: [{ product: nameMatches[0]!, score: 1, matchType: 'exact_name' }],
    };
  }

  // 3. Exact curated alias (try combinedQuery first, then query)
  let aliasMatches = activeProducts.filter((p) =>
    p.aliases.some((a) => normalizeLookupKey(a) === combinedQuery),
  );
  if (aliasMatches.length === 0) {
    aliasMatches = activeProducts.filter((p) =>
      p.aliases.some((a) => normalizeLookupKey(a) === query),
    );
  }
  if (variantTokens.length > 0 && aliasMatches.length > 1) {
    const filtered = aliasMatches.filter((p) => matchesVariantTerms(p, variantTokens));
    if (filtered.length > 0) aliasMatches = filtered;
  }

  if (aliasMatches.length === 1) {
    return {
      status: 'resolved',
      product: aliasMatches[0]!,
      candidates: [{ product: aliasMatches[0]!, score: 1, matchType: 'exact_alias' }],
    };
  }
  if (aliasMatches.length > 1) {
    return {
      status: 'ambiguous',
      product: null,
      candidates: aliasMatches
        .sort((a, b) => a.sku.localeCompare(b.sku))
        .map((p) => ({ product: p, score: 1, matchType: 'exact_alias' })),
      issueMessage: `Choose a variant for “${productText.trim()}”.`,
    };
  }

  // 4. Strict exact-token single-product match (handles Gemini outputs like "Turmeric Powder" without size suffix)
  const queryTokens = combinedQuery.split(/\s+/).filter(Boolean);
  if (queryTokens.length >= 2) {
    const exactTokenMatches = activeProducts.filter((p) => {
      const nameTokens = new Set(p.nameKey.split(/\s+/).filter(Boolean));
      return queryTokens.every((qt) => nameTokens.has(qt));
    });
    if (exactTokenMatches.length === 1) {
      return {
        status: 'resolved',
        product: exactTokenMatches[0]!,
        candidates: [
          { product: exactTokenMatches[0]!, score: 0.95, matchType: 'exact_name' },
        ],
      };
    }
  }

  // 5. Trigram ranking (floor 0.30, descending score then SKU). Never auto-select fuzzy hits.
  const fuzzyRanked: ProductCandidate[] = activeProducts
    .filter((p) => matchesVariantTerms(p, variantTokens))
    .map((p) => {
      const nameScore = trigramSimilarity(combinedQuery, p.nameKey);
      const aliasBest = p.aliases.reduce(
        (best, a) => Math.max(best, trigramSimilarity(combinedQuery, a)),
        0,
      );
      return {
        product: p,
        score: Math.max(nameScore, aliasBest),
        matchType: 'trigram' as const,
      };
    })
    .filter((c) => c.score >= TRIGRAM_SUGGESTION_FLOOR)
    .sort((a, b) => b.score - a.score || a.product.sku.localeCompare(b.product.sku))
    .slice(0, MAX_SUGGESTIONS);

  return {
    status: 'unresolved',
    product: null,
    candidates: fuzzyRanked,
    issueMessage:
      fuzzyRanked.length > 0
        ? `Multiple items are similar to “${productText.trim()}” — pick one or search the catalogue.`
        : `Couldn’t find “${productText.trim()}” — search the catalogue to pick the right item.`,
  };
}

function mapLocalProductMatch(diag: LocalLineDiagnostics): ProductResolution {
  const pm = diag.productMatch;
  const matchTypeMap = {
    exact_sku: 'exact_sku',
    exact_name: 'exact_name',
    exact_alias: 'exact_alias',
    variant_token: 'trigram',
    fuzzy_phonetic: 'trigram',
  } as const;

  return {
    status: pm.status,
    product: pm.decision === 'auto' ? pm.product : null,
    candidates: pm.candidates.map((c) => ({
      product: c.product,
      score: c.score / 100,
      matchType: matchTypeMap[c.matchSignal],
    })),
    issueMessage: pm.issueMessage,
  };
}

function buildLineProposal(
  clientLineId: string,
  extracted: ExtractionLine,
  products: ReadonlyArray<ProductRecord>,
  fallback?: {
    productId?: string | null;
    quantity: number | null;
    unitText: string | null;
    hadIncompatibleUnit?: boolean;
  },
  localLineDiag?: LocalLineDiagnostics,
): ProposedDraftLine {
  const normProdText = normalizeLookupKey(extracted.productText);
  const normQtyPart = extracted.quantityText ? normalizeLookupKey(extracted.quantityText) : '';
  const normUnitPart = extracted.unitText ? normalizeLookupKey(extracted.unitText) : '';
  const isPureQtyOrUnitAmend =
    extracted.operation === 'replace' &&
    Boolean(fallback?.productId) &&
    (normProdText === '' ||
      normProdText === normQtyPart ||
      normProdText === `${normQtyPart} ${normUnitPart}`.trim());

  const fallbackProduct = fallback?.productId
    ? products.find((p) => p.id === fallback.productId && p.active) ?? null
    : null;

  let prodRes: ProductResolution =
    isPureQtyOrUnitAmend && fallbackProduct
      ? {
          status: 'resolved',
          product: fallbackProduct,
          candidates: [{ product: fallbackProduct, score: 1, matchType: 'exact_name' }],
        }
      : localLineDiag
        ? mapLocalProductMatch(localLineDiag)
        : resolveProductFromRecords(
            extracted.productText,
            extracted.variantText,
            products,
          );

  if (
    extracted.operation === 'replace' &&
    prodRes.status === 'unresolved' &&
    prodRes.candidates.length === 0 &&
    fallbackProduct
  ) {
    prodRes = {
      status: 'resolved',
      product: fallbackProduct,
      candidates: [{ product: fallbackProduct, score: 1, matchType: 'exact_name' }],
    };
  }

  let effectiveUnitText =
    extracted.unitText ??
    (extracted.operation === 'replace' && !fallback?.hadIncompatibleUnit
      ? fallback?.unitText ?? null
      : extracted.operation === 'replace' && prodRes.product
        ? prodRes.product.sellUnit
        : null);

  const product = prodRes.product;
  let parsedQty: number | null = null;
  const qtyIssues: LineIssue[] = [];
  const issues: LineIssue[] = [];
  let unitConversion: ProposedDraftLine['unitConversion'] | undefined;

  if (prodRes.status === 'ambiguous') {
    issues.push({
      code: 'AMBIGUOUS_PRODUCT',
      message: prodRes.issueMessage ?? 'Choose a variant.',
    });
  } else if (prodRes.status === 'unresolved') {
    issues.push({
      code: 'UNKNOWN_PRODUCT',
      message: prodRes.issueMessage ?? 'Search the catalogue to select this item.',
    });
  }

  if (
    product &&
    effectiveUnitText &&
    isMeasurementUnit(effectiveUnitText) &&
    extracted.quantityText &&
    extracted.quantityText.trim()
  ) {
    const conv = resolveProductUnitConversion({
      quantityText: extracted.quantityText,
      parsedQuantity: null,
      unitText: effectiveUnitText,
      sellUnit: product.sellUnit,
      variantLabel: product.variantLabel,
      productName: product.name,
    });
    if (conv?.status === 'exact') {
      parsedQty = conv.quantity;
      effectiveUnitText = conv.sellUnit;
      if (conv.convertedFromLabel) {
        unitConversion = {
          convertedFromLabel: conv.convertedFromLabel,
          packageDisplayLabel: product.variantLabel,
          suggestedQuantities: [],
        };
      }
    } else if (conv?.status === 'incompatible') {
      parsedQty = null;
      issues.push({
        code: 'INCOMPATIBLE_UNIT',
        message: conv.message,
      });
      unitConversion = {
        packageDisplayLabel: conv.packageDisplayLabel,
        spokenMeasureLabel: conv.spokenMeasureLabel,
        suggestedQuantities: conv.suggestedQuantities,
      };
    }
  }

  const hasIncompatibleUnit = issues.some((i) => i.code === 'INCOMPATIBLE_UNIT');

  if (parsedQty === null && !hasIncompatibleUnit) {
    if (extracted.quantityText && extracted.quantityText.trim()) {
      const qRes = parseQuantityText(extracted.quantityText, effectiveUnitText);
      if (qRes.ok) {
        parsedQty = qRes.quantity;
      } else if (
        localLineDiag?.quantityNumeric !== null &&
        localLineDiag?.quantityNumeric !== undefined &&
        localLineDiag.quantityIssueReason === 'fraction_or_decimal'
      ) {
        qtyIssues.push({
          code: 'INVALID_QUANTITY',
          message: `Quantity (${localLineDiag.quantityNumeric}) must be a whole number in ${product?.sellUnit ?? 'selling units'}.`,
        });
      } else {
        qtyIssues.push({ code: 'INVALID_QUANTITY', message: qRes.message });
      }
    } else if (extracted.operation === 'replace' && fallback?.quantity != null) {
      parsedQty = fallback.quantity;
    } else {
      qtyIssues.push({ code: 'MISSING_QUANTITY', message: 'Please enter a whole-number quantity.' });
    }
  }

  issues.push(...qtyIssues);

  if (product) {
    if (!hasIncompatibleUnit && effectiveUnitText) {
      const conv = resolveProductUnitConversion({
        quantityText: extracted.quantityText,
        parsedQuantity: parsedQty,
        unitText: effectiveUnitText,
        sellUnit: product.sellUnit,
        variantLabel: product.variantLabel,
        productName: product.name,
      });
      if (conv?.status === 'incompatible') {
        if (conv.reason !== 'unit_mismatch' || isMeasurementUnit(effectiveUnitText)) {
          parsedQty = null;
        }
        issues.push({
          code: 'INCOMPATIBLE_UNIT',
          message: conv.message,
        });
        unitConversion = {
          packageDisplayLabel: conv.packageDisplayLabel,
          spokenMeasureLabel: conv.spokenMeasureLabel,
          suggestedQuantities: conv.suggestedQuantities,
        };
      } else {
        const unitCheck = isUnitCompatible(effectiveUnitText, product.sellUnit);
        if (!unitCheck.compatible) {
          if (normalizeUnit(effectiveUnitText) === 'dozen') {
            parsedQty = null;
          }
          issues.push({
            code: 'INCOMPATIBLE_UNIT',
            message: unitCheck.message ?? `Specify quantity in ${product.sellUnit}s.`,
          });
        } else {
          effectiveUnitText = product.sellUnit;
        }
      }
    }

    if (product.onHand === null) {
      issues.push({
        code: 'MISSING_STOCK',
        message: 'Stock count is missing for this item.',
      });
    } else if (parsedQty !== null && parsedQty > product.onHand) {
      issues.push({
        code: 'INSUFFICIENT_STOCK',
        message: `Only ${product.onHand} ${product.sellUnit}s available (you entered ${parsedQty}).`,
      });
    }
  }

  return {
    clientLineId,
    originalMention: extracted.evidence,
    productText: extracted.productText,
    variantText: extracted.variantText,
    quantityText: extracted.quantityText,
    unitText: effectiveUnitText,
    productId: product?.id ?? null,
    sku: product?.sku ?? null,
    name: product?.name ?? null,
    variantLabel: product?.variantLabel ?? null,
    sellUnit: product?.sellUnit ?? null,
    unitPricePaise: product?.unitPricePaise ?? null,
    onHand: product?.onHand ?? null,
    quantity: parsedQty,
    ...(localLineDiag
      ? {
          confidenceScore: localLineDiag.productMatch.score,
          matchDecision: localLineDiag.productMatch.decision,
        }
      : {}),
    ...(unitConversion ? { unitConversion } : {}),
    candidates: prodRes.candidates,
    issues,
  };
}

export interface AppliedExtractionDraft {
  unsupported: boolean;
  unsupportedReason?: string;
  customerResolution: CustomerResolution | null;
  lines: ProposedDraftLine[];
  deliveryDate: string | null;
  deliveryDateText: string | null;
  deliveryTimeText: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  discountRequest: 'none' | 'usual' | 'other';
  basketIssues: BasketIssue[];
}

export function applyExtractionToDraft(params: {
  extraction: ExtractionResult;
  submittedText: string;
  anchorIsoDate: string;
  customers: ReadonlyArray<CustomerRecord>;
  products: ReadonlyArray<ProductRecord>;
  localDiagnostics?: LocalExtractionDiagnostics;
  existingDraft?: {
    customerId: string | null;
    lines: ProposedDraftLine[];
    deliveryDate: string | null;
    deliveryDateText: string | null;
    deliveryTimeText: string | null;
    deliveryAddress: string | null;
    notes: string | null;
    discountRequest: 'none' | 'usual' | 'other';
  };
  activeRowIndex?: number | null;
}): AppliedExtractionDraft {
  const {
    extraction,
    submittedText,
    anchorIsoDate,
    customers,
    products,
    localDiagnostics,
    existingDraft,
    activeRowIndex,
  } = params;

  const basketIssues: BasketIssue[] = [];

  if (extraction.intent === 'unsupported') {
    return {
      unsupported: true,
      unsupportedReason:
        'OrderFlow Stage A supports creating or updating an order draft only. Sending messages, cancelling saved orders, shipment tracking, and price edits are not supported here.',
      customerResolution: null,
      lines: existingDraft?.lines ?? [],
      deliveryDate: existingDraft?.deliveryDate ?? null,
      deliveryDateText: existingDraft?.deliveryDateText ?? null,
      deliveryTimeText: existingDraft?.deliveryTimeText ?? null,
      deliveryAddress: existingDraft?.deliveryAddress ?? null,
      notes: existingDraft?.notes ?? null,
      discountRequest: existingDraft?.discountRequest ?? 'none',
      basketIssues: [
        {
          code: 'UNSUPPORTED_INTENT',
          message:
            'Supported workflow: create or amend an order draft, review stock and totals, and confirm.',
        },
      ],
    };
  }

  // Customer resolution (for amend without new customerText, preserve existing)
  let customerResolution: CustomerResolution | null = null;
  if (localDiagnostics?.dealerMatch) {
    const dm = localDiagnostics.dealerMatch;
    const extractedCustomerText =
      extraction.customerText?.trim() || dm.matchedPhrase?.trim() || null;
    customerResolution = {
      status: dm.status,
      customer: dm.decision === 'auto' ? dm.customer : null,
      candidates: dm.candidates.map((c) => c.customer),
      extractedCustomerText,
      confidenceScore: dm.score,
      decision: dm.decision,
      issueMessage: dm.issueMessage,
    };
    if (customerResolution.status === 'ambiguous') {
      basketIssues.push({
        code: 'AMBIGUOUS_CUSTOMER',
        field: 'customer',
        message: customerResolution.issueMessage ?? 'Select customer locality.',
      });
    } else if (customerResolution.status === 'unresolved' || dm.decision === 'confirm') {
      basketIssues.push({
        code: 'UNKNOWN_CUSTOMER',
        field: 'customer',
        message: customerResolution.issueMessage ?? 'Confirm customer.',
      });
    }
  } else if (extraction.customerText) {
    customerResolution = resolveCustomerFromRecords(extraction.customerText, customers);
    if (customerResolution.status === 'ambiguous') {
      basketIssues.push({
        code: 'AMBIGUOUS_CUSTOMER',
        field: 'customer',
        message: customerResolution.issueMessage ?? 'Select customer locality.',
      });
    } else if (customerResolution.status === 'unresolved') {
      basketIssues.push({
        code: 'UNKNOWN_CUSTOMER',
        field: 'customer',
        message: customerResolution.issueMessage ?? 'Select customer.',
      });
    }
  } else if (existingDraft?.customerId) {
    const existingCustomer = customers.find((c) => c.id === existingDraft.customerId) ?? null;
    customerResolution = existingCustomer
      ? { status: 'resolved', customer: existingCustomer, candidates: [existingCustomer] }
      : null;
  } else {
    basketIssues.push({
      code: 'MISSING_CUSTOMER',
      field: 'customer',
      message: 'Please select a customer for this order.',
    });
  }

  // Lines merge / replacement
  let lines: ProposedDraftLine[] = existingDraft ? [...existingDraft.lines] : [];
  if (extraction.intent === 'create' && !existingDraft) {
    lines = extraction.lines.map((line, idx) =>
      buildLineProposal(
        `line-${idx + 1}`,
        line,
        products,
        undefined,
        localDiagnostics?.lines.find((l) => l.lineIndex === idx),
      ),
    );
  } else {
    for (let i = 0; i < extraction.lines.length; i += 1) {
      const extLine = extraction.lines[i]!;
      const lineDiag = localDiagnostics?.lines.find((l) => l.lineIndex === i);
      if (extLine.operation === 'add') {
        lines.push(
          buildLineProposal(
            `line-${lines.length + 1}-${Date.now()}`,
            extLine,
            products,
            undefined,
            lineDiag,
          ),
        );
      } else if (extLine.operation === 'replace' || extLine.operation === 'remove') {
        const targetIdx =
          activeRowIndex !== null && activeRowIndex !== undefined
            ? activeRowIndex
            : lines.length === 1
              ? 0
              : null;

        if (targetIdx === null || targetIdx < 0 || targetIdx >= lines.length) {
          basketIssues.push({
            code: 'AMBIGUOUS_TARGET_ROW',
            field: 'lines',
            message: 'Please choose which item this correction applies to.',
          });
          continue;
        }

        if (extLine.operation === 'remove') {
          lines.splice(targetIdx, 1);
        } else {
          const prev = lines[targetIdx]!;
          const prevHadIncompatible = prev.issues.some((i) => i.code === 'INCOMPATIBLE_UNIT');
          lines[targetIdx] = buildLineProposal(
            prev.clientLineId,
            extLine,
            products,
            {
              productId: prev.productId,
              quantity: prev.quantity,
              unitText: prevHadIncompatible ? prev.sellUnit : prev.unitText ?? prev.sellUnit,
              hadIncompatibleUnit: prevHadIncompatible,
            },
            lineDiag,
          );
        }
      }
    }
  }

  // Duplicate SKU detection across resolved lines
  const seenProducts = new Map<string, number>();
  lines.forEach((line, idx) => {
    if (!line.productId) return;
    if (seenProducts.has(line.productId)) {
      const dupLabel = line.name ?? line.sku ?? 'This item';
      line.issues.push({
        code: 'DUPLICATE_SKU',
        message: `${dupLabel} is added twice — combine the quantities or remove one.`,
      });
      const firstIdx = seenProducts.get(line.productId)!;
      if (!lines[firstIdx]!.issues.some((i) => i.code === 'DUPLICATE_SKU')) {
        lines[firstIdx]!.issues.push({
          code: 'DUPLICATE_SKU',
          message: `${dupLabel} is added twice — combine the quantities or remove one.`,
        });
      }
    } else {
      seenProducts.set(line.productId, idx);
    }
  });

  if (lines.length === 0) {
    basketIssues.push({
      code: 'NO_LINES',
      field: 'lines',
      message: 'Please add at least one item to the order.',
    });
  } else if (lines.length > 20) {
    basketIssues.push({
      code: 'TOO_MANY_LINES',
      field: 'lines',
      message: 'You can add up to 20 items per order.',
    });
  }

  // Discount request
  const discountRequest =
    extraction.discountRequest !== 'none'
      ? extraction.discountRequest
      : existingDraft?.discountRequest ?? 'none';

  if (discountRequest === 'other') {
    basketIssues.push({
      code: 'DISCOUNT_UNSUPPORTED',
      field: 'discount',
      message:
        'Custom discount percentages aren’t supported — choose the customer’s usual discount or no discount.',
    });
  }

  // Delivery date & time
  const rawDateText = extraction.deliveryDateText ?? existingDraft?.deliveryDateText ?? null;
  let resolvedDeliveryDate = existingDraft?.deliveryDate ?? null;
  if (extraction.deliveryDateText) {
    const dateRes = parseDeliveryDateText(extraction.deliveryDateText, anchorIsoDate, submittedText);
    resolvedDeliveryDate = dateRes.resolvedDate;
    if (dateRes.requiresExplicitReview) {
      basketIssues.push({
        code: 'DELIVERY_DATE_REVIEW',
        field: 'deliveryDate',
        message:
          dateRes.message ??
          (dateRes.resolvedDate
            ? `Confirm delivery date ${formatDeliveryDateDisplay(dateRes.resolvedDate)}.`
            : 'Select delivery date.'),
      });
    }
  }

  const rawTimeText = extraction.deliveryTimeText ?? existingDraft?.deliveryTimeText ?? null;
  let normalizedTime = rawTimeText;
  if (rawTimeText) {
    const timeRes = parseDeliveryTimeText(rawTimeText);
    normalizedTime = timeRes.normalizedTime;
    if (timeRes.needsAmPmClarification) {
      basketIssues.push({
        code: 'DELIVERY_TIME_AMPM',
        field: 'deliveryTime',
        message: timeRes.message ?? 'Clarify AM or PM for delivery time.',
      });
    }
  }

  const resolvedCustomer = customerResolution?.customer ?? null;
  const deliveryAddress =
    extraction.addressText ??
    existingDraft?.deliveryAddress ??
    resolvedCustomer?.defaultAddress ??
    null;

  const hasDeliveryRequest = Boolean(rawDateText || rawTimeText || extraction.addressText);
  if (hasDeliveryRequest && (!deliveryAddress || !deliveryAddress.trim())) {
    basketIssues.push({
      code: 'DELIVERY_ADDRESS_REQUIRED',
      field: 'deliveryAddress',
      message: 'Please enter a delivery address.',
    });
  }

  const notes = extraction.instructions ?? existingDraft?.notes ?? null;

  return {
    unsupported: false,
    customerResolution,
    lines,
    deliveryDate: resolvedDeliveryDate,
    deliveryDateText: rawDateText,
    deliveryTimeText: normalizedTime,
    deliveryAddress,
    notes,
    discountRequest,
    basketIssues,
  };
}
