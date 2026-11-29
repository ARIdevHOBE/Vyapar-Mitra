import type { PoolClient } from 'pg';
import { isValidIsoDate, parseDeliveryTimeText } from '@/lib/dates';
import { computeOrderTotals, MAX_LINE_QUANTITY, MAX_ORDER_LINES } from '@/lib/money';
import { isMeasurementUnit, isUnitCompatible, resolveProductUnitConversion } from '@/lib/normalize';
import {
  createSignedPreviewToken,
  type ReviewedOrderContent,
  type ReviewedOrderLine,
} from './token';

export interface PreviewLineInput {
  clientLineId: string;
  productId: string | null;
  quantity: number | null;
  unitText?: string | null;
}

export interface PreviewOrderInput {
  draftId: string;
  customerId: string | null;
  discountRequest: 'none' | 'usual' | 'other';
  deliveryDate: string | null;
  deliveryTimeText: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  lines: PreviewLineInput[];
}

export interface PreviewIssue {
  code: string;
  field?: string;
  lineIndex?: number;
  message: string;
}

export interface PreviewLineView {
  clientLineId: string;
  position: number;
  productId: string | null;
  sku: string | null;
  name: string | null;
  variantLabel: string | null;
  sellUnit: string | null;
  quantity: number | null;
  onHand: number | null;
  unitPricePaise: string | null;
  grossPaise: string | null;
  discountPaise: string | null;
  netPaise: string | null;
  issues: PreviewIssue[];
}

export interface PreviewResult {
  valid: boolean;
  token: string | null;
  expiresAt: string | null;
  reviewedDigest: string | null;
  customer: {
    id: string;
    name: string;
    locality: string;
    defaultAddress: string | null;
    discountBps: number;
  } | null;
  discountBps: number;
  grossPaise: string;
  discountPaise: string;
  totalPaise: string;
  deliveryDate: string | null;
  timeInstruction: string | null;
  deliveryAddress: string | null;
  notes: string | null;
  lines: PreviewLineView[];
  issues: PreviewIssue[];
}

export async function buildOrderPreview(
  client: PoolClient,
  params: {
    actorId: string;
    workspaceId: string;
    input: PreviewOrderInput;
    now?: Date;
    signingOverride?: { secret: string; keyId: string };
  },
): Promise<PreviewResult> {
  const { actorId, workspaceId, input, now = new Date(), signingOverride } = params;
  const issues: PreviewIssue[] = [];

  // 1. Resolve customer
  let customer: PreviewResult['customer'] = null;
  if (!input.customerId) {
    issues.push({
      code: 'MISSING_CUSTOMER',
      field: 'customer',
      message: 'Select a customer before confirming.',
    });
  } else {
    const custRes = await client.query<{
      id: string;
      name: string;
      locality: string;
      default_address: string | null;
      discount_bps: number;
      active: boolean;
    }>(
      `SELECT id, name, locality, default_address, discount_bps, active
       FROM orderflow.customers
       WHERE workspace_id = $1 AND id = $2
       LIMIT 1`,
      [workspaceId, input.customerId],
    );

    const row = custRes.rows[0];
    if (!row || !row.active) {
      issues.push({
        code: 'INVALID_CUSTOMER',
        field: 'customer',
        message: 'Selected customer is unavailable in this workspace.',
      });
    } else {
      customer = {
        id: row.id,
        name: row.name,
        locality: row.locality,
        defaultAddress: row.default_address,
        discountBps: row.discount_bps,
      };
    }
  }

  // 2. Discount validation
  if (input.discountRequest === 'other') {
    issues.push({
      code: 'DISCOUNT_UNSUPPORTED',
      field: 'discount',
      message: 'Only authorized usual discount or no discount is permitted.',
    });
  }
  const discountRequested = input.discountRequest === 'usual';
  const discountBps = discountRequested && customer ? customer.discountBps : 0;

  // 3. Delivery validation
  let deliveryDate: string | null = null;
  if (input.deliveryDate && input.deliveryDate.trim()) {
    if (!isValidIsoDate(input.deliveryDate.trim())) {
      issues.push({
        code: 'INVALID_DELIVERY_DATE',
        field: 'deliveryDate',
        message: 'Please enter a valid delivery date.',
      });
    } else {
      deliveryDate = input.deliveryDate.trim();
    }
  }

  let timeInstruction: string | null = null;
  if (input.deliveryTimeText && input.deliveryTimeText.trim()) {
    const timeRes = parseDeliveryTimeText(input.deliveryTimeText);
    timeInstruction = timeRes.normalizedTime;
    if (timeRes.needsAmPmClarification) {
      issues.push({
        code: 'DELIVERY_TIME_AMPM',
        field: 'deliveryTime',
        message: timeRes.message ?? 'Please specify AM or PM for the delivery time.',
      });
    }
  }

  const deliveryAddress =
    input.deliveryAddress && input.deliveryAddress.trim()
      ? input.deliveryAddress.trim()
      : customer?.defaultAddress ?? null;

  const hasDeliveryRequest = Boolean(deliveryDate || timeInstruction || input.deliveryAddress);
  if (hasDeliveryRequest && !deliveryAddress) {
    issues.push({
      code: 'DELIVERY_ADDRESS_REQUIRED',
      field: 'deliveryAddress',
      message: 'Please enter a delivery address or select a customer with an address.',
    });
  }

  // 4. Lines validation & product lookup
  if (input.lines.length === 0) {
    issues.push({
      code: 'NO_LINES',
      field: 'lines',
      message: 'Please add at least one item to the order.',
    });
  } else if (input.lines.length > MAX_ORDER_LINES) {
    issues.push({
      code: 'TOO_MANY_LINES',
      field: 'lines',
      message: `You can add up to ${MAX_ORDER_LINES} items per order.`,
    });
  }

  const productIds = Array.from(
    new Set(
      input.lines
        .map((l) => l.productId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const productMap = new Map<
    string,
    {
      id: string;
      sku: string;
      name: string;
      variantLabel: string;
      sellUnit: string;
      unitPricePaise: string;
      active: boolean;
      onHand: number | null;
    }
  >();

  if (productIds.length > 0) {
    const prodRes = await client.query<{
      id: string;
      sku: string;
      name: string;
      variant_label: string;
      sell_unit: string;
      unit_price_paise: string;
      active: boolean;
      on_hand: number | null;
    }>(
      `SELECT p.id, p.sku, p.name, p.variant_label, p.sell_unit,
              p.unit_price_paise::text, p.active, s.on_hand
       FROM orderflow.products p
       LEFT JOIN orderflow.stock s
         ON s.workspace_id = p.workspace_id AND s.product_id = p.id
       WHERE p.workspace_id = $1 AND p.id = ANY($2::uuid[])`,
      [workspaceId, productIds],
    );

    for (const r of prodRes.rows) {
      productMap.set(r.id, {
        id: r.id,
        sku: r.sku,
        name: r.name,
        variantLabel: r.variant_label,
        sellUnit: r.sell_unit,
        unitPricePaise: r.unit_price_paise,
        active: r.active,
        onHand: r.on_hand,
      });
    }
  }

  const seenSkus = new Map<string, number>();
  const lineViews: PreviewLineView[] = [];

  for (let i = 0; i < input.lines.length; i += 1) {
    const rawLine = input.lines[i]!;
    const lineIssues: PreviewIssue[] = [];
    const prod = rawLine.productId ? productMap.get(rawLine.productId) ?? null : null;

    if (!rawLine.productId) {
      lineIssues.push({
        code: 'MISSING_PRODUCT',
        lineIndex: i,
        message: 'Please choose a product for this item.',
      });
    } else if (!prod || !prod.active) {
      lineIssues.push({
        code: 'INVALID_PRODUCT',
        lineIndex: i,
        message: 'This item is no longer available — please choose another.',
      });
    }

    if (prod && prod.active) {
      if (seenSkus.has(prod.id)) {
        lineIssues.push({
          code: 'DUPLICATE_SKU',
          lineIndex: i,
          message: `${prod.name} is added twice — combine the quantities or remove one.`,
        });
      } else {
        seenSkus.set(prod.id, i);
      }

      if (rawLine.unitText) {
        if (isMeasurementUnit(rawLine.unitText) && rawLine.quantity !== null) {
          const conv = resolveProductUnitConversion({
            quantityText: String(rawLine.quantity),
            parsedQuantity: rawLine.quantity,
            unitText: rawLine.unitText,
            sellUnit: prod.sellUnit,
            variantLabel: prod.variantLabel,
            productName: prod.name,
          });
          if (conv?.status === 'incompatible') {
            lineIssues.push({
              code: 'INCOMPATIBLE_UNIT',
              lineIndex: i,
              message: conv.message,
            });
          } else if (!conv) {
            const unitCheck = isUnitCompatible(rawLine.unitText, prod.sellUnit);
            if (!unitCheck.compatible) {
              lineIssues.push({
                code: 'INCOMPATIBLE_UNIT',
                lineIndex: i,
                message: unitCheck.message ?? `Specify quantity in ${prod.sellUnit}s.`,
              });
            }
          }
        } else if (isMeasurementUnit(rawLine.unitText) && rawLine.quantity === null) {
          lineIssues.push({
            code: 'INCOMPATIBLE_UNIT',
            lineIndex: i,
            message: `${prod.name} is sold in ${prod.variantLabel} ${prod.sellUnit}s. Enter a quantity in ${prod.sellUnit}s or pick another item.`,
          });
        } else {
          const unitCheck = isUnitCompatible(rawLine.unitText, prod.sellUnit);
          if (!unitCheck.compatible) {
            lineIssues.push({
              code: 'INCOMPATIBLE_UNIT',
              lineIndex: i,
              message: unitCheck.message ?? `Specify quantity in ${prod.sellUnit}s.`,
            });
          }
        }
      }
    }

    const qty = rawLine.quantity;
    const hasUnitIssue = lineIssues.some((li) => li.code === 'INCOMPATIBLE_UNIT');
    if (
      !(hasUnitIssue && qty === null) &&
      (qty === null || !Number.isInteger(qty) || qty < 1 || qty > MAX_LINE_QUANTITY)
    ) {
      lineIssues.push({
        code: 'INVALID_QUANTITY',
        lineIndex: i,
        message: `Quantity must be a whole number between 1 and ${MAX_LINE_QUANTITY}.`,
      });
    }

    if (prod && prod.active) {
      if (prod.onHand === null) {
        lineIssues.push({
          code: 'MISSING_STOCK',
          lineIndex: i,
          message: 'Stock count is missing for this item.',
        });
      } else if (qty !== null && Number.isInteger(qty) && qty >= 1 && qty > prod.onHand) {
        lineIssues.push({
          code: 'INSUFFICIENT_STOCK',
          lineIndex: i,
          message: `Only ${prod.onHand} ${prod.sellUnit}s available (you entered ${qty}).`,
        });
      }
    }

    issues.push(...lineIssues);

    lineViews.push({
      clientLineId: rawLine.clientLineId,
      position: i + 1,
      productId: prod?.id ?? null,
      sku: prod?.sku ?? null,
      name: prod?.name ?? null,
      variantLabel: prod?.variantLabel ?? null,
      sellUnit: prod?.sellUnit ?? null,
      quantity: qty,
      onHand: prod?.onHand ?? null,
      unitPricePaise: prod?.unitPricePaise ?? null,
      grossPaise: null,
      discountPaise: null,
      netPaise: null,
      issues: lineIssues,
    });
  }

  // Compute partial/full line pricing for display
  let grossTotal = 0n;
  let discountTotal = 0n;
  let netTotal = 0n;

  const priceableIndices: number[] = [];
  const priceableInputs: Array<{ quantity: number; unitPricePaise: bigint }> = [];

  lineViews.forEach((lv, idx) => {
    if (
      lv.unitPricePaise !== null &&
      lv.quantity !== null &&
      Number.isInteger(lv.quantity) &&
      lv.quantity >= 1 &&
      lv.quantity <= MAX_LINE_QUANTITY
    ) {
      priceableIndices.push(idx);
      priceableInputs.push({
        quantity: lv.quantity,
        unitPricePaise: BigInt(lv.unitPricePaise),
      });
    }
  });

  if (priceableInputs.length > 0 && priceableInputs.length <= MAX_ORDER_LINES) {
    const totals = computeOrderTotals(priceableInputs, discountBps);
    grossTotal = totals.grossPaise;
    discountTotal = totals.discountPaise;
    netTotal = totals.totalPaise;

    priceableIndices.forEach((lineIdx, calcIdx) => {
      const calc = totals.lines[calcIdx]!;
      const view = lineViews[lineIdx]!;
      view.grossPaise = calc.grossPaise.toString();
      view.discountPaise = calc.discountPaise.toString();
      view.netPaise = calc.netPaise.toString();
    });
  }

  const notes = input.notes && input.notes.trim() ? input.notes.trim() : null;

  if (issues.length > 0 || !customer) {
    return {
      valid: false,
      token: null,
      expiresAt: null,
      reviewedDigest: null,
      customer,
      discountBps,
      grossPaise: grossTotal.toString(),
      discountPaise: discountTotal.toString(),
      totalPaise: netTotal.toString(),
      deliveryDate,
      timeInstruction,
      deliveryAddress,
      notes,
      lines: lineViews,
      issues,
    };
  }

  const reviewedLines: ReviewedOrderLine[] = lineViews.map((lv) => ({
    position: lv.position,
    productId: lv.productId!,
    sku: lv.sku!,
    name: lv.name!,
    variantLabel: lv.variantLabel!,
    sellUnit: lv.sellUnit!,
    quantity: lv.quantity!,
    unitPricePaise: lv.unitPricePaise!,
    grossPaise: lv.grossPaise!,
    discountPaise: lv.discountPaise!,
    netPaise: lv.netPaise!,
  }));

  const content: ReviewedOrderContent = {
    version: 1,
    workspaceId,
    draftId: input.draftId,
    customer: {
      id: customer.id,
      name: customer.name,
      locality: customer.locality,
    },
    deliveryDate,
    timeInstruction,
    deliveryAddress,
    notes,
    discountRequested,
    discountBps,
    grossPaise: grossTotal.toString(),
    discountPaise: discountTotal.toString(),
    totalPaise: netTotal.toString(),
    lines: reviewedLines,
  };

  const signed = createSignedPreviewToken({ actorId, content, now }, signingOverride);

  return {
    valid: true,
    token: signed.token,
    expiresAt: signed.expiresAt,
    reviewedDigest: signed.reviewedDigest,
    customer,
    discountBps,
    grossPaise: content.grossPaise,
    discountPaise: content.discountPaise,
    totalPaise: content.totalPaise,
    deliveryDate,
    timeInstruction,
    deliveryAddress,
    notes,
    lines: lineViews,
    issues: [],
  };
}
